import { expect, test, type Page } from '@playwright/test';
import { playMove } from '../../src/chess/position';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { clickMove, square } from './board';

const graph = buildGraph(repertoireSpec);
const byLine = new Map([...graph.decisionsById.values()].map((n) => [n.line.join(' '), n]));
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const feedback = (page: Page) => page.getByTestId('feedback');

async function current(page: Page) {
  const node = byLine.get((await page.getByTestId('line').textContent())!.replace(/\d+\./g, ''))!;
  return { node, solution: playMove(node.fen, node.decision!.play)! };
}
async function solve(page: Page) {
  const { solution } = await current(page);
  await clickMove(page, solution.from, solution.to);
  await expect(feedback(page)).toContainText('Correct');
}
async function settings(page: Page, change: () => Promise<unknown>) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await change();
  await page.getByRole('link', { name: 'Train' }).click();
}
const setNumber = async (page: Page, label: RegExp, value: number) => {
  await page.getByLabel(label).fill(String(value));
  await page.getByLabel(label).press('Enter');
};
/** Counts the tones that the page starts. */
const countTones = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { tones: number };
    w.tones = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      w.tones++;
      start.call(this, when);
    };
  });
const tones = (page: Page) => page.evaluate(() => (window as unknown as { tones: number }).tones);

test('shows no Continue button while a game goes on by itself', async ({ page }) => {
  await page.goto('./');
  await button(page, 'Start simulation').click();
  await page.evaluate(() => {
    const w = window as unknown as { flashed: boolean };
    w.flashed = false;
    new MutationObserver(() => {
      if ([...document.querySelectorAll('button')].some((b) => b.textContent === 'Continue')) w.flashed = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await clickMove(page, 'c7', 'c6');
  await expect(feedback(page)).toContainText('Correct.');
  await expect(page.getByTestId('line')).toContainText('1.e4 c6 2.');
  expect(await page.evaluate(() => (window as unknown as { flashed: boolean }).flashed)).toBe(false);
});

test('a solved mistake leaves the list and is announced for another day', async ({ page }) => {
  await page.goto('./');
  await button(page, 'Start training').click();
  await button(page, 'Show answer').click();
  await button(page, 'Continue').click();
  await button(page, 'End session').click();
  await button(page, 'Done').click();
  await expect(page.getByLabel('Mistakes to practise')).toContainText('All open (1)');
  await button(page, 'Practise mistakes').click();
  await solve(page);
  await button(page, 'Continue').click();
  await button(page, 'Done').click();
  await expect(page.getByTestId('mistakes')).toHaveText('All mistakes solved!');
  await expect(page.getByTestId('confirming')).toContainText('1 solved position will come back in the daily training on another day');
  await page.reload();
  await expect(page.getByTestId('mistakes')).toHaveText('All mistakes solved!');
});

test('the daily training is filled up and offers more when it is done', async ({ page }) => {
  await page.goto('./');
  await settings(page, async () => {
    await setNumber(page, /New positions, at most/, 2);
    await setNumber(page, /Exercises, at least/, 3);
  });
  await expect(page.getByTestId('plan')).toContainText('2 new positions, 1 extra exercise.');
  await button(page, 'Start training').click();
  for (let i = 0; i < 3; i++) {
    await solve(page);
    await button(page, 'Continue').click();
  }
  await expect(page.getByRole('heading', { name: 'Perfect session!' })).toBeVisible();
  await expect(page.getByTestId('rewards')).toContainText('3 in a row');
  await button(page, 'Done').click();
  await expect(page.getByTestId('all-done')).toBeVisible();
  await expect(page.getByTestId('plan')).toContainText('3 extra exercises');
  await expect(page.getByTestId('streaks')).toContainText('1 training day');
  await button(page, 'Train more').click();
  await expect(page.getByTestId('progress')).toHaveText('Exercise 1 of 3');
});

test('celebrates correct moves with sound, a burst and a run', async ({ page }) => {
  await countTones(page);
  await page.goto('./');
  await button(page, 'Start training').click();
  await solve(page);
  await expect(page.getByTestId('celebration')).toBeAttached();
  await expect(page.getByTestId('combo')).toHaveCount(0);
  const first = await tones(page);
  expect(first).toBeGreaterThan(2);
  for (let i = 2; i <= 5; i++) {
    await button(page, 'Continue').click();
    await solve(page);
    await expect(page.getByTestId('combo')).toHaveText(`${i} in a row${i === 5 ? '!' : ''}`);
  }
  await expect(page.getByTestId('celebration')).toHaveClass(/big/);
  // Particles at the edge of the screen must not make the page larger.
  const size = () => page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  const normal = await size();
  await page.addStyleTag({ content: '.celebration .origin { left: 100% !important; top: 100% !important; } .celebration i { animation: none !important; transform: translate(90rem, 90rem) !important; }' });
  expect(await size()).toEqual(normal);
  // The decoration must not block the board.
  expect(await page.getByTestId('celebration').evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
});

test('points add up, survive a reload and are shown at the end', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('level')).toHaveCount(0);
  await settings(page, async () => {
    await setNumber(page, /New positions, at most/, 3);
    await setNumber(page, /Exercises, at least/, 3);
  });
  await button(page, 'Start training').click();
  await expect(page.getByTestId('level')).toContainText('Level 1 Pawn');
  for (let i = 0; i < 3; i++) {
    await solve(page);
    await expect(page.getByTestId('level')).toContainText(/\+\d+ points/);
    if (i === 2) await expect(page.getByTestId('heat')).toBeAttached();
    await button(page, 'Continue').click();
  }
  // 10 + 11 + 12, or more if an answer was lucky.
  const points = parseInt((await page.getByTestId('session-points').textContent())!);
  expect(points).toBeGreaterThanOrEqual(33);
  await expect(page.locator('.points')).toContainText(`+${points}`);
  await expect(page.getByTestId('confetti')).toBeAttached();
  await expect(page.getByTestId('today')).toContainText(`Today: ${points} points`);
  await button(page, 'Done').click();
  await page.reload();
  await expect(page.getByTestId('streaks')).toContainText(`${points} points today`);
});

test('text over the board goes away, also with reduced motion', async ({ page }) => {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto('./');
    await button(page, 'Start training').click();
    await solve(page);
    await expect(page.locator('.gain')).toHaveCSS('opacity', '0');
    await button(page, 'End session').click();
    await button(page, 'Done').click();
  }
});

test('sound and celebration can be switched off', async ({ page }) => {
  await countTones(page);
  await page.goto('./');
  await settings(page, async () => {
    await page.getByLabel('Sound', { exact: true }).selectOption('off');
    await page.getByLabel('Celebrate correct moves').uncheck();
  });
  await button(page, 'Start training').click();
  await solve(page);
  await button(page, 'Continue').click();
  await solve(page);
  await expect(page.getByTestId('celebration')).toHaveCount(0);
  for (const id of ['combo', 'level', 'heat']) await expect(page.getByTestId(id)).toHaveCount(0);
  expect(await tones(page)).toBe(0);
});

test('says something about every legal move', async ({ page }) => {
  await page.goto('./');
  await settings(page, () => page.getByLabel('After a wrong move').selectOption('unlimited'));
  await button(page, 'Start simulation').click();
  for (const san of ['f6', 'e6', 'g5', 'Na6']) {
    await page.getByLabel(/type a move/).fill(san);
    await button(page, 'Play').click();
    await expect(feedback(page)).toContainText(san);
    await expect(feedback(page)).toContainText('Stockfish');
  }
});

test('puts the repertoire move on the board while it explains it', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Variation', { exact: true }).selectOption('exchange');
  await button(page, 'Start drill').click();
  let { node, solution } = await current(page);
  while (!node.decision!.also) {
    await solve(page);
    await button(page, 'Continue').click();
    ({ node, solution } = await current(page));
  }
  const other = playMove(node.fen, node.decision!.also[0]!.move)!;
  await clickMove(page, other.from, other.to);
  await expect(feedback(page)).toContainText(`The main repertoire move is ${node.decision!.play}`);
  await expect(square(page, other.to).locator('[data-piece]')).toBeVisible();
  await expect(square(page, solution.from).locator('[data-piece]')).toHaveCount(other.from === solution.from ? 0 : 1);
  await page.getByText(`Why ${node.decision!.play}?`).click();
  await expect(page.getByText(`The board now shows ${node.decision!.play}`)).toBeVisible();
  await expect(square(page, solution.to).locator('[data-piece]')).toBeVisible();
  await expect(square(page, solution.from).locator('[data-piece]')).toHaveCount(0);
});
