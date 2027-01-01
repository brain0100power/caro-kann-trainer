import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { Chess } from 'chess.js';
import { replayLine } from '../../src/chess/position';
import { unpack, type PackedPuzzle } from '../../src/punish/puzzles';
import { clickMove, pieceOn, square } from './board';

const puzzles = (JSON.parse(readFileSync('src/punish/puzzles.json', 'utf8')) as { puzzles: PackedPuzzle[] }).puzzles.map(unpack);
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const feedback = (page: Page) => page.getByTestId('feedback');
const line = async (page: Page) => (await page.getByTestId('line').textContent())!.replace(/\d+\./g, '');
const type = async (page: Page, san: string) => {
  await page.getByLabel(/type a move/).fill(san);
  await button(page, 'Play').click();
};
const PGN = `[Event "Live Chess"]
[White "Alpha"]
[Black "Tester"]
[Result "1-0"]
[Link "https://www.chess.com/game/live/123456"]
[Date "2026.12.20"]

1. e4 {[%clk 0:09:58]} 1... c6 2. d4 d5 3. e5 Bf5 4. Nf3 e6 5. Be2 h6 6. O-O Nd7 1-0

[Event "x"]
[White "Beta"]
[Black "tester"]
[Result "0-1"]

1. e4 e5 0-1
`;
const openFile = (page: Page) => page.getByLabel('Or open a PGN file').setInputFiles({ name: 'games.pgn', mimeType: 'text/plain', buffer: Buffer.from(PGN) });

let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors).toEqual([]));

test('shows material and balance, and steps back without changing the game', async ({ page }) => {
  await page.goto('./#learn');
  for (const [from, to] of [['e2', 'e4'], ['c7', 'c6'], ['d2', 'd4'], ['d7', 'd5'], ['e4', 'd5']] as const) await clickMove(page, from, to);
  await expect(page.getByTestId('material-white')).toHaveText('♟+1');
  await expect(page.getByTestId('material-white')).toHaveAccessibleName('White has more: pawn. Ahead by 1');
  await expect(page.getByTestId('balance')).toHaveText(/^(White \+\d\.\d|Equal|Black \+\d\.\d)$/);
  await clickMove(page, 'c6', 'd5');
  await expect(page.getByTestId('material-white')).toHaveText('');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('material-white')).toHaveText('♟+1');
  await button(page, 'Start').click();
  await pieceOn(page, 'e2', 'wP');
  await button(page, 'Latest').click();
  await expect(page.getByTestId('material-white')).toHaveText('');
});

test('looking back during an exercise does not answer it', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Variation', { exact: true }).selectOption('exchange');
  await button(page, 'Start drill').click();
  const before = await line(page);
  await button(page, 'Start').click();
  await expect(page.getByTestId('looking-back')).toBeVisible();
  await clickMove(page, 'e2', 'e4');
  await pieceOn(page, 'e2', 'wP');
  await expect(feedback(page)).toBeEmpty();
  expect(await line(page)).toBe(before);
  await page.keyboard.press('ArrowRight');
  await pieceOn(page, 'e4', 'wP');
  await button(page, 'Latest').click();
  await expect(page.getByTestId('looking-back')).toHaveCount(0);
});

test('the balance can be hidden', async ({ page }) => {
  await page.goto('./#settings');
  await page.getByLabel(/Show who is better/).uncheck();
  await page.goto('./#learn');
  await expect(page.getByTestId('material-white')).toBeAttached();
  await expect(page.getByTestId('balance')).toHaveCount(0);
});

test('punishes a mistake from the first to the last move', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('punish-level')).toContainText('rated about 1600');
  await button(page, 'Start Punish').click();
  await expect(feedback(page)).toContainText('White is about to move');
  await expect(feedback(page)).toContainText('How do you take advantage?');
  const current = await line(page);
  const puzzle = puzzles.find((p) => [...p.line, p.mistake].join(' ') === current)!;
  for (const [i, step] of puzzle.steps.entries()) {
    if (i > 0) await expect(feedback(page)).toContainText('How do you go on?');
    await type(page, step.accept[0]!);
  }
  await expect(feedback(page)).toContainText('Punished! Exactly right.');
  await expect(page.getByTestId('hit')).toHaveAttribute('data-kind', 'blow');
  await expect(page.getByTestId('solution')).toContainText(puzzle.better);
  await button(page, 'Continue').click();
  await expect(page.getByTestId('progress')).toHaveText('Punish 2 of 15');

  // The next one is shown, and goes on as a game against the computer.
  await expect(feedback(page)).toContainText('How do you take advantage?');
  await button(page, 'Show answer').click();
  await expect(feedback(page)).toContainText('Not solved.');
  await button(page, 'Play on against the computer').click();
  await expect(page.getByRole('heading', { name: 'Play on' })).toBeVisible();
  await button(page, 'End game').click();
  await expect(page.getByTestId('punish-level')).toContainText('Solved so far: 1.');
  await page.reload();
  await expect(page.getByTestId('punish-level')).toContainText('Solved so far: 1.');
  await expect(page.getByTestId('days')).toContainText('1 day trained');
});

test('a wrong move gets a second try and does not count as solved', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Variation to punish in').selectOption('advance');
  await button(page, 'Start Punish').click();
  await expect(feedback(page)).toContainText('How do you take advantage?');
  const current = await line(page);
  const shown = puzzles.find((p) => [...p.line, p.mistake].join(' ') === current)!;
  expect(shown.variation).toBe('advance');
  await button(page, 'Hint').click();
  await expect(page.getByRole('list', { name: 'Hints' }).getByRole('listitem')).toHaveCount(1);
  const { fen } = replayLine([...shown.line, shown.mistake]).at(-1)!;
  await type(page, new Chess(fen).moves().find((san) => !shown.steps[0]!.accept.includes(san) && !san.includes('#'))!);
  await expect(feedback(page)).toContainText('Try again');
  await button(page, 'Skip').click();
  await expect(feedback(page)).toContainText('Skipped');
});

test('starts a random middlegame, each time another one', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByLabel('Position')).toHaveValue('random');
  let before = '';
  for (let i = 0; i < 3; i++) {
    await button(page, 'Start middlegame').click();
    await expect(page.getByTestId('goals')).toContainText('Your plan');
    const now = await line(page);
    expect(now).not.toBe(before);
    before = now;
    await button(page, 'End game').click();
  }
});

test('plays a middlegame against the engine', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('./');
  await page.getByLabel('Strength of the computer').selectOption('1000');
  await page.getByLabel('Position').selectOption({ label: 'The lonely e5-pawn' });
  await button(page, 'Start middlegame').click();
  await expect(page.getByTestId('goals')).toContainText('Your plan');
  await expect(feedback(page)).toContainText('Your move', { timeout: 60_000 });
  const before = (await line(page)).split(' ').length;
  await type(page, 'a6');
  await expect.poll(async () => (await line(page)).split(' ').length, { timeout: 60_000 }).toBeGreaterThan(before);
  await expect(feedback(page)).toHaveText(/Your move|is a mistake/, { timeout: 60_000 });
  await button(page, 'Take back').click();
  await expect.poll(async () => (await line(page)).split(' ').length).toBe(before);
  // The game survives a look at another tab.
  await page.getByRole('link', { name: 'Learn' }).click();
  await page.getByRole('link', { name: 'Train' }).click();
  expect((await line(page)).split(' ')).toHaveLength(before);
  await button(page, 'End game').click();
  await expect(page.getByLabel('Strength of the computer')).toHaveValue('1000');
});

test('imports games from a file, once each, and trains what went wrong', async ({ page }) => {
  await page.goto('./#games');
  await openFile(page);
  await expect(page.getByTestId('import-status')).toContainText('Who are you');
  await button(page, 'Tester').click();
  await expect(page.getByTestId('import-status')).toContainText('1 new Caro-Kann game. Left out: 1 (another opening).');
  await openFile(page);
  await button(page, 'Tester').click();
  await expect(page.getByTestId('import-status')).toContainText('0 new Caro-Kann games. 1 already imported.');
  await page.reload();
  await expect(page.getByRole('heading', { name: '1 Caro-Kann game' })).toBeVisible();
  await expect(page.getByText('You left the repertoire with 5...h6')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open on chess.com' })).toHaveAttribute('href', 'https://www.chess.com/game/live/123456');

  await button(page, 'Look at the game').click();
  await pieceOn(page, 'h6', 'bP');
  await expect(page.getByTestId('deviations')).not.toContainText('Your repertoire move');
  await button(page, 'Show the repertoire move').click();
  await expect(page.getByTestId('deviations')).toContainText('Your repertoire move is c5');
  await button(page, 'Close game').click();

  await button(page, 'Practise these positions').click();
  expect(await line(page)).toBe('e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2');
  await clickMove(page, 'c6', 'c5');
  await expect(feedback(page)).toContainText('Correct');
  await page.getByRole('link', { name: 'Games' }).click();
  await expect(page.getByTestId('game-misses')).toHaveText('No open repertoire positions from your games.');

  await button(page, 'Remove all games from this browser').click();
  await button(page, 'Yes, remove 1 game').click();
  await expect(page.getByRole('heading', { name: '1 Caro-Kann game' })).toHaveCount(0);
});

test('looking at the answer in a game counts as help', async ({ page }) => {
  await page.goto('./#games');
  await openFile(page);
  await button(page, 'Tester').click();
  await button(page, 'Practise these positions').click();
  await page.getByRole('link', { name: 'Games' }).click();
  await button(page, 'Look at the game').click();
  await button(page, 'Show the repertoire move').click();
  await page.getByRole('link', { name: 'Train' }).click();
  await clickMove(page, 'c6', 'c5');
  await page.getByRole('link', { name: 'Games' }).click();
  await button(page, 'Close game').or(page.getByTestId('game-misses')).first().waitFor();
  if (await button(page, 'Close game').isVisible()) await button(page, 'Close game').click();
  await expect(page.getByTestId('game-misses')).toContainText('1 repertoire position');
});

test('a hint is on record even if the exercise is left or the page closed', async ({ page }) => {
  await page.goto('./');
  await button(page, 'Start Punish').click();
  await expect(feedback(page)).toContainText('How do you take advantage?');
  await button(page, 'Hint').click();
  const outcomes = () => page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('caro-kann-trainer');
    open.onsuccess = () => {
      const all = open.result.transaction('puzzles').objectStore('puzzles').getAll();
      all.onsuccess = () => resolve(all.result.map((r: { outcome: string }) => r.outcome));
    };
  }));
  // Saved while the exercise is still open.
  await expect.poll(outcomes).toEqual(['hinted']);
  await page.reload();
  expect(await outcomes()).toEqual(['hinted']);
});

test('explains what to do when a site does not answer', async ({ page }) => {
  await page.route(/chess\.com|lichess\.org/, (route) => (route.request().url().includes('lichess') ? route.fulfill({ status: 404, json: { error: 'Not found' }, headers: { 'access-control-allow-origin': '*' } }) : route.abort()));
  await page.goto('./#games');
  await page.getByLabel('Your user name').fill('someone');
  await button(page, 'Import games').click();
  await expect(page.getByTestId('import-status')).toContainText('chess.com did not answer this app');
  await expect(page.getByTestId('import-status')).toContainText('choose Download');
  await page.getByLabel('Site').selectOption('lichess');
  await page.getByLabel('Your user name').fill('someone');
  await button(page, 'Import games').click();
  await expect(page.getByTestId('import-status')).toContainText('Sign in with Lichess');
});

test('imports from chess.com when it answers, and finds mistakes with the engine', async ({ page }) => {
  // The engine needs its time on slow machines.
  test.setTimeout(150_000);
  await page.route(/chess\.com/, (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: route.request().url().endsWith('archives')
      ? { archives: ['https://api.chess.com/pub/player/tester/games/2026/12'] }
      : { games: [{ rules: 'chess', time_class: 'rapid', end_time: 1_797_000_000, pgn: PGN.split('\n\n[Event "x"]')[0]!.replace('6. O-O Nd7', '6. O-O Qg5 7. Bxg5 hxg5 8. c3 a6 9. b4 a5') }] },
  }));
  await page.goto('./#games');
  await page.getByLabel('Your user name').fill('Tester');
  await button(page, 'Import games').click();
  await expect(page.getByTestId('import-status')).toContainText('1 new Caro-Kann game.');
  await button(page, 'Look at the game').click();
  await button(page, 'Find my mistakes').click();
  await expect(page.getByTestId('check')).toContainText('6...Qg5 cost about', { timeout: 120_000 });
  await expect(page.getByTestId('check')).toContainText('because of 7.');
  await page.getByTestId('check').getByRole('button', { name: 'Show', exact: true }).first().click();
  await expect(square(page, 'g5').locator('[data-piece="bQ"]')).toBeVisible();
});

test('the new pages do not scroll sideways', async ({ page }) => {
  for (const tab of ['train', 'games', 'settings']) {
    await page.goto(`./#${tab}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), tab).toBe(true);
  }
});
