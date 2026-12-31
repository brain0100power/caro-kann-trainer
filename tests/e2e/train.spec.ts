import { expect, test, type Page } from '@playwright/test';
import { playMove } from '../../src/chess/position';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { clickMove, square } from './board';

const graph = buildGraph(repertoireSpec);
const byLine = new Map([...graph.decisionsById.values()].map((n) => [n.line.join(' '), n]));

async function current(page: Page) {
  const text = (await page.getByTestId('line').textContent())!;
  const node = byLine.get(text.replace(/\d+\./g, ''))!;
  return { node, solution: playMove(node.fen, node.decision!.play)! };
}
const feedback = (page: Page) => page.getByTestId('feedback');
const tile = (page: Page, label: string) => page.locator('.tiles > div').filter({ has: page.getByText(label, { exact: true }) });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function setNumber(page: Page, label: RegExp, value: number) {
  await page.getByLabel(label).fill(String(value));
  await page.getByLabel(label).press('Enter');
}
async function start(page: Page) {
  await page.getByRole('link', { name: 'Train' }).click();
  await button(page, 'Start training').click();
}
/** Shows the answer, which always counts as failed. */
async function fail(page: Page) {
  await button(page, 'Show answer').click();
  await button(page, 'Continue').click();
}
async function solve(page: Page) {
  const { solution } = await current(page);
  await clickMove(page, solution.from, solution.to);
  await expect(feedback(page)).toContainText('Correct');
}
/** A legal move that is not accepted: a rook-pawn push, or the king's knight to h6. */
async function playWrong(page: Page) {
  const { node } = await current(page);
  const d = node.decision!;
  const listed = [d.play, ...(d.also ?? []).map((a) => a.move)];
  const wrong = ['a5', 'a6', 'Nh6'].map((san) => (listed.includes(san) ? null : playMove(node.fen, san))).find((m) => m)!;
  await page.getByLabel(/type a move/).fill(wrong.san);
  await button(page, 'Play').click();
  return wrong;
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('recalls a position by playing the correct move', async ({ page }) => {
  await expect(page.getByTestId('practised')).toContainText('not practised any');
  await start(page);
  const { solution } = await current(page);
  await expect(page.getByTestId('why')).toHaveCount(0);
  await expect(feedback(page)).toBeEmpty();
  await clickMove(page, solution.from, solution.to);
  await expect(feedback(page)).toContainText('Correct.');
  await expect(square(page, solution.from).locator('[data-piece]')).toHaveCount(0);
});

test('a wrong move allows a retry but stays on record', async ({ page }) => {
  await start(page);
  const wrong = await playWrong(page);
  await expect(feedback(page)).toContainText(new RegExp(`${wrong.san} is (not the repertoire move|a mistake)`));
  await expect(feedback(page)).toContainText('Try again');
  await solve(page);
  await expect(feedback(page)).toContainText('not on the first try');
});

test('hints are progressive and prevent an unaided result', async ({ page }) => {
  await start(page);
  const { solution } = await current(page);
  const hints = page.getByRole('list', { name: 'Hints' });
  await button(page, 'Hint').click();
  await expect(hints.getByRole('listitem')).toHaveCount(1);
  await button(page, 'Hint').click();
  await button(page, 'Hint').click();
  await expect(hints).toContainText(`It stands on ${solution.from}`);
  await expect(button(page, 'Hint')).toBeDisabled();
  await solve(page);
  await expect(feedback(page)).toContainText('Correct with help');
});

test('completes a session, repeats misses without counting them, and survives a reload', async ({ page }) => {
  await page.getByRole('link', { name: 'Settings' }).click();
  await setNumber(page, /New positions, at most/, 5);
  await setNumber(page, /Exercises, at least/, 0);
  await start(page);
  const missed = (await current(page)).node;
  await fail(page);
  for (let i = 0; i < 4; i++) {
    await solve(page);
    await button(page, 'Continue').click();
  }
  await expect(page.getByText('Repeat', { exact: true })).toBeVisible();
  expect((await current(page)).node.key).toBe(missed.key);
  await solve(page);
  await button(page, 'Continue').click();
  await expect(page.getByTestId('result')).toHaveText('4 of 5 answered unaided.');

  await page.reload();
  await expect(page.getByTestId('practised')).toContainText('5 of');
  await expect(page.getByTestId('plan')).toContainText('Nothing is due today. The next review is due on');
});

test('schedules a missed position for the next day and tracks progress', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 10, 18));
  await page.reload();
  await page.getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByTestId('empty')).toBeVisible();
  await page.getByRole('link', { name: 'Settings' }).click();
  await setNumber(page, /New positions, at most/, 2);
  await setNumber(page, /Exercises, at least/, 0);
  await setNumber(page, /Weight of simulated games/, 0);
  await page.getByLabel('Repeat missed positions').uncheck();
  await start(page);
  const missed = (await current(page)).node;
  await fail(page);
  await solve(page);
  await button(page, 'Continue').click();
  await button(page, 'Done').click();
  await expect(page.getByTestId('plan')).toContainText('due on 11 Jan');

  await page.clock.setFixedTime(new Date(2027, 0, 11, 18));
  await page.reload();
  await page.getByRole('link', { name: 'Settings' }).click();
  await setNumber(page, /New positions, at most/, 0);
  await page.getByRole('link', { name: 'Train' }).click();
  await expect(page.getByTestId('plan')).toHaveText('1 due review. About 1 minute.');
  await start(page);
  expect((await current(page)).node.key).toBe(missed.key);
  await solve(page);
  await button(page, 'Continue').click();

  await page.getByRole('link', { name: 'Progress' }).click();
  await expect(tile(page, 'Recalled unaided')).toContainText('100% (1 of 1)');
  await expect(tile(page, 'First move correct')).toContainText('67% (2 of 3)');
  await expect(tile(page, 'Practised')).toContainText('2 of');
  await page.getByText('Show as a table').click();
  await expect(page.getByRole('row', { name: '10 Jan 2 1' })).toBeVisible();
});

test('a miss counts even if the page is reloaded or the session ended before the retry', async ({ page }) => {
  await start(page);
  await playWrong(page);
  await expect(feedback(page)).toContainText('Try again');
  await page.reload();
  await expect(page.getByTestId('practised')).toContainText('1 of');
  await expect(page.getByLabel('Mistakes to practise')).toContainText('All open (1)');
  await start(page);
  await button(page, 'Hint').click();
  await button(page, 'End session').click();
  await expect(page.getByTestId('result')).toHaveText('0 of 1 answered unaided.');
  await button(page, 'Done').click();
  await expect(page.getByLabel('Mistakes to practise')).toContainText('All open (2)');
});

test('opening Learn mode during an exercise counts as help', async ({ page }) => {
  await start(page);
  await page.getByRole('link', { name: 'Learn' }).click();
  await page.getByRole('link', { name: 'Train' }).click();
  await expect(page.getByText('You opened Learn mode during this exercise')).toBeVisible();
  await solve(page);
  await expect(feedback(page)).toContainText('Correct with help');
});

test('practises mistakes only after there are some', async ({ page }) => {
  await expect(page.getByTestId('mistakes')).toContainText('No open mistakes');
  await start(page);
  const missed = (await current(page)).node;
  await fail(page);
  await button(page, 'End session').click();
  await expect(page.getByTestId('dropped')).toContainText('14 planned positions were left out');
  await button(page, 'Done').click();
  await expect(page.getByLabel('Mistakes to practise')).toHaveValue('all');
  await page.getByLabel('Mistakes to practise').selectOption('recent');
  await button(page, 'Practise mistakes').click();
  expect((await current(page)).node.key).toBe(missed.key);
  await expect(page.getByTestId('progress')).toHaveText('Exercise 1 of 1');
});

test('drills a variation chosen in the progress table', async ({ page }) => {
  await start(page);
  await solve(page);
  await page.getByRole('link', { name: 'Progress' }).click();
  await button(page, 'Train Panov Attack').click();
  expect((await current(page)).node.variation).toBe('panov');
  await expect(page.getByTestId('progress')).toHaveText('Exercise 1 of 12');
});

test('the length and the weights shape the daily training', async ({ page }) => {
  await page.getByRole('link', { name: 'Settings' }).click();
  await setNumber(page, /New positions, at most/, 30);
  await setNumber(page, /Exercises, at least/, 0);
  await setNumber(page, /Minutes/, 5);
  await page.getByRole('link', { name: 'Train' }).click();
  await expect(page.getByTestId('plan')).toContainText('7 new positions');
  await page.getByRole('link', { name: 'Settings' }).click();
  await setNumber(page, /Weight of new positions/, 0);
  await page.getByRole('link', { name: 'Train' }).click();
  await expect(page.getByTestId('plan')).toContainText('Nothing is due today');
});

test('opens a missed position in Learn mode', async ({ page }) => {
  await page.getByRole('link', { name: 'Settings' }).click();
  await setNumber(page, /New positions, at most/, 1);
  await setNumber(page, /Exercises, at least/, 0);
  await page.getByLabel('Repeat missed positions').uncheck();
  await start(page);
  const { node } = await current(page);
  await fail(page);
  await page.locator('.study button').first().click();
  await expect(page.getByTestId('why')).toHaveText(node.decision!.why);
});

test('settings change the training and are kept', async ({ page }) => {
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('After a wrong move').selectOption('none');
  await page.getByLabel('Hints').selectOption('0');
  await page.getByLabel('Side at the bottom').selectOption('white');
  await page.getByLabel('Theme').selectOption('dark');
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.colorScheme)).toBe('dark');
  await start(page);
  await expect(button(page, 'Hint')).toHaveCount(0);
  expect((await square(page, 'e8').boundingBox())!.y).toBeLessThan((await square(page, 'e1').boundingBox())!.y);
  await playWrong(page);
  await expect(feedback(page)).toContainText('The repertoire move is');
  await page.getByRole('link', { name: 'Settings' }).click();
  await button(page, 'Reset to defaults').click();
  await expect(page.getByLabel('Theme')).toHaveValue('system');
});

test('an illegal typed move is not an answer', async ({ page }) => {
  await start(page);
  await page.getByLabel(/type a move/).fill('Qh1');
  await page.getByLabel(/type a move/).press('Enter');
  await expect(page.getByText('That is not a legal move here')).toBeVisible();
  await solve(page);
  await expect(feedback(page)).toContainText('Correct.');
});

test('works without storage and says so', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('denied', 'SecurityError');
    };
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('does not allow storage');
  await start(page);
  await solve(page);
});
