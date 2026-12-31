import { expect, test, type Page } from '@playwright/test';
import { whiteNodes } from '../../src/opponent/statistics';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { clickMove } from './board';

const graph = buildGraph(repertoireSpec);
const TOTAL = whiteNodes(graph).length;
const byLine = new Map([...graph.decisionsById.values()].map((n) => [n.line.join(' '), n]));
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const line = (page: Page) => page.getByTestId('line');

/** Stands in for Lichess. White always chooses the first covered move, except 2.d4 in 90% of the games. */
async function mockLichess(page: Page, explorer: (n: number) => number = () => 200) {
  const requests: URL[] = [];
  await page.route('https://lichess.org/oauth?**', (route) => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ contentType: 'text/html', body: `<a href="${query.get('redirect_uri')}?code=c&state=${query.get('state')}">Authorize</a>` });
  });
  await page.route('https://lichess.org/api/token', (route) =>
    route.request().method() === 'DELETE' ? route.fulfill({ status: 204 }) : route.fulfill({ json: { token_type: 'Bearer', access_token: 'test-token', expires_in: 3600 } }));
  await page.route('https://explorer.lichess.org/**', (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const status = explorer(requests.length);
    if (status !== 200) return route.fulfill({ status });
    const node = [...graph.nodes.values()].find((n) => n.fen === url.searchParams.get('fen'))!;
    const share = node.line.length === 2 ? 900 : 1000;
    return route.fulfill({ json: { white: 1000, draws: 0, black: 0, moves: [{ san: node.edges[0]!.san, white: share, draws: 0, black: 0 }] } });
  });
  return requests;
}
async function signIn(page: Page) {
  await page.goto('./#settings');
  await button(page, 'Sign in with Lichess').click();
  await page.getByRole('link', { name: 'Authorize' }).click();
}

test('plays a simulated game that flows on after correct moves', async ({ page }) => {
  // White always takes the first move: some rare second moves have only one answer, which ends the game.
  await page.addInitScript(() => { Math.random = () => 0; });
  await page.goto('./');
  await expect(page.getByTestId('source')).toContainText('app\'s estimates');
  await button(page, 'Start simulation').click();
  await expect(page.getByTestId('game')).toHaveText('Game 1');
  await expect(line(page)).toHaveText('1.e4');
  await clickMove(page, 'c7', 'c6');
  await expect(line(page)).toContainText('1.e4 c6 2.');
  // A miss is corrected, and the game goes on after a click.
  const node = byLine.get((await line(page).textContent())!.replace(/\d+\./g, ''))!;
  await button(page, 'Show answer').click();
  await expect(page.getByTestId('game-status')).toContainText(`goes on with ${node.decision!.play}`);
  await button(page, 'Continue').click();
  await expect(line(page)).toContainText(`${node.decision!.play} 3.`);
});

test('announces replies, can wait for a click, and can be stopped during the pause', async ({ page }) => {
  await page.goto('./#settings');
  await page.getByLabel('Continue by itself after a correct move').uncheck();
  await page.getByRole('link', { name: 'Train' }).click();
  await button(page, 'Start simulation').click();
  await clickMove(page, 'c7', 'c6');
  await expect(page.getByTestId('game-status')).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(line(page)).toHaveText('1.e4 c6');
  await button(page, 'Continue').click();
  await expect(page.getByTestId('announcement')).toContainText('Correct. White plays');

  await button(page, 'End session').click();
  await button(page, 'Done').click();
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Continue by itself after a correct move').check();
  await page.getByRole('link', { name: 'Train' }).click();
  await button(page, 'Start simulation').click();
  await clickMove(page, 'c7', 'c6');
  await button(page, 'End session').click();
  await page.waitForTimeout(1000);
  await expect(page.getByTestId('result')).toHaveText('1 of 1 answered unaided.');
});

test('downloads master games without a sign-in and keeps them when the page is closed', async ({ page }) => {
  let closed = false;
  const requests = await mockLichess(page, (n) => (n > 25 && !closed ? 429 : 200));
  await page.clock.install();
  await page.goto('./#settings');
  await page.getByLabel('Games to follow').selectOption('masters');
  await button(page, 'Download statistics').click();
  await expect(async () => {
    await page.clock.runFor(1000);
    expect(requests.length).toBeGreaterThan(25);
  }).toPass({ intervals: [10] });
  expect(requests.every((u) => u.pathname === '/masters')).toBe(true);
  await page.reload();
  await expect(page.getByTestId('statistics')).toContainText(`Statistics for 20 of ${TOTAL} positions`);
  closed = true;
  const before = requests.length;
  await button(page, 'Continue download').click();
  await expect(async () => {
    await page.clock.runFor(1000);
    await expect(page.getByTestId('statistics')).toContainText(`${TOTAL} of ${TOTAL}`, { timeout: 50 });
  }).toPass({ intervals: [10] });
  expect(requests.length - before).toBe(TOTAL - 20);
  await expect(button(page, 'Update statistics')).toBeVisible();
});

test('starts exactly the daily training that was announced', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('plan')).toContainText('12 new positions, 3 extra exercises');
  await button(page, 'Start training').click();
  await expect(page.getByTestId('progress')).toHaveText('Exercise 1 of 15');
});

test('starts a simulation from a chosen opening', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Opening').selectOption('panov');
  await button(page, 'Start simulation').click();
  await expect(line(page)).toContainText('4.c4');
});

test('signs in, downloads the statistics and uses them, also offline', async ({ page, context }) => {
  // More than a hundred requests take a while on slow machines.
  test.setTimeout(90_000);
  const requests = await mockLichess(page);
  // Skips the pauses between the requests.
  await page.clock.install();
  await signIn(page);
  await expect(async () => {
    await page.clock.runFor(2000);
    await expect(page.getByTestId('statistics')).toContainText(`Statistics for ${TOTAL} of ${TOTAL} positions`, { timeout: 50 });
  }).toPass({ intervals: [10] });
  await expect(page).toHaveURL(/caro-kann-trainer\/#settings$/);
  expect(requests).toHaveLength(TOTAL);
  expect(requests[0]!.searchParams.get('ratings')).toBe('1400,1600');
  expect(requests.every((u) => !u.href.includes('test-token'))).toBe(true);

  await page.getByRole('link', { name: 'Learn' }).click();
  await button(page, 'e4').click();
  await button(page, 'c6').click();
  await expect(page.getByTestId('shares')).toContainText('d4 90%');
  await expect(page.getByTestId('shares')).toContainText('other moves 10%');

  await context.setOffline(true);
  await page.getByRole('link', { name: 'Train' }).click();
  await expect(page.getByTestId('source')).toHaveText("White's moves follow games of Lichess players rated 1400 to 1800 (blitz, rapid). Change");
  await button(page, 'Start simulation').click();
  await clickMove(page, 'c7', 'c6');
  await expect(line(page)).toHaveText('1.e4 c6 2.d4');
  await context.setOffline(false);

  // Other filters have no data yet, so the app says that it estimates.
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Rating from').selectOption('2000');
  await expect(page.getByLabel('Rating up to')).toHaveValue('2000');
  await expect(page.getByTestId('statistics')).toContainText('No statistics downloaded');
  await page.getByLabel('Rating from').selectOption('1400');
  await page.getByLabel('Rating up to').selectOption({ label: '1800' });
  await expect(page.getByTestId('statistics')).toContainText(`${TOTAL} of ${TOTAL}`);

  await button(page, 'Sign out of Lichess').click();
  await expect(page.getByText('Signed out. Downloaded statistics stay available.')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Sign in with Lichess')).toBeVisible();
  await expect(page.getByTestId('statistics')).toContainText(`${TOTAL} of ${TOTAL}`);
});

test('keeps partial statistics and asks for a new sign-in when the old one ends', async ({ page }) => {
  await mockLichess(page, (n) => (n <= 3 ? 200 : 401));
  await signIn(page);
  await expect(page.getByText('Lichess no longer accepts the sign-in.')).toBeVisible();
  await expect(page.getByTestId('statistics')).toContainText(`3 of ${TOTAL}`);
  await page.getByRole('link', { name: 'Train' }).click();
  await expect(page.getByTestId('source')).toContainText(`in 3 of ${TOTAL} positions, and the app's estimates in the others`);
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(button(page, 'Sign in with Lichess')).toBeVisible();
});

test('rejects a sign-in answer that was not asked for', async ({ page }) => {
  await mockLichess(page);
  await page.goto('./?code=c&state=forged');
  await expect(page.getByText('The sign-in did not work.')).toBeVisible();
  await expect(page).toHaveURL(/caro-kann-trainer\/#settings$/);
  await expect(button(page, 'Sign in with Lichess')).toBeVisible();
});
