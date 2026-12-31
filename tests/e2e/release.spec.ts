import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { clickMove } from './board';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const file = (text: string) => ({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
const openBackup = (page: Page, text: string) => page.getByLabel('Restore from a backup').setInputFiles(file(text));

let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Also catches everything that the content security policy blocks.
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
});
test.afterEach(() => expect(errors).toEqual([]));

/** Answers the first exercise of a drill and leaves it. */
async function answerOne(page: Page) {
  await page.goto('./');
  await button(page, /^Start/).first().click();
  await page.getByRole('button', { name: /Show answer|Reveal/ }).first().click();
  await expect(page.getByTestId('feedback')).toBeVisible();
}

test('a backup moves the progress to another browser', async ({ page, browser }) => {
  await answerOne(page);
  await page.goto('./#settings');
  await page.getByLabel('Theme').selectOption('dark');
  const download = page.waitForEvent('download');
  await button(page, 'Save a backup').click();
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/^caro-kann-trainer-\d{4}-\d\d-\d\d\.json$/);
  const text = readFileSync(await saved.path(), 'utf8');
  expect((JSON.parse(text) as { attempts: unknown[] }).attempts).toHaveLength(1);
  // Opened again in the same browser, it adds nothing.
  await openBackup(page, text);
  await expect(page.getByTestId('backup')).toContainText('already in this browser');
  await expect(button(page, 'Restore')).toBeDisabled();

  const other = await (await browser.newContext()).newPage();
  await other.goto(new URL('./#settings', page.url()).href);
  await openBackup(other, text);
  await expect(other.getByTestId('backup')).toContainText('New here: 1 repertoire answer');
  await button(other, 'Restore').click();
  await expect(other.getByText('The backup was restored.')).toBeVisible();
  await expect(other.getByLabel('Theme')).toHaveValue('dark');
  await other.getByRole('link', { name: 'Progress' }).click();
  await expect(other.getByRole('term').filter({ hasText: 'Practised' })).toBeVisible();
  await other.reload();
  await expect(other.getByRole('term').filter({ hasText: 'Practised' })).toBeVisible();
  await other.context().close();
});

test('a backup during an exercise neither ends nor doubles it', async ({ page }) => {
  const save = async () => {
    const download = page.waitForEvent('download');
    await button(page, 'Save a backup').click();
    return JSON.parse(readFileSync(await (await download).path(), 'utf8')) as { attempts: { id: string }[] };
  };
  await page.goto('./');
  await button(page, /^Start/).first().click();
  await button(page, /hint/i).first().click();
  await page.getByRole('link', { name: 'Settings' }).click();
  const backup = await save();
  expect(backup.attempts).toEqual([]);
  // When storing fails, the exercise is still there.
  const other = { id: 'other', sessionId: 'x', positionId: 'adv-root', at: 5, outcome: 'unaided', hints: 0, wrongMoves: [], answer: 'Bf5', durationMs: 1, repeat: false, repertoireVersion: '1' };
  await openBackup(page, JSON.stringify({ ...backup, attempts: [other] }));
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = () => {
      IDBObjectStore.prototype.put = put;
      throw new Error('No space');
    };
  });
  await button(page, 'Restore').click();
  await expect(page.getByTestId('backup')).toContainText('could not be stored in this browser. Nothing was changed.');
  expect(errors.splice(0)).toEqual([expect.stringContaining('No space')]);
  await page.getByRole('link', { name: 'Train' }).click();
  await expect(button(page, /hint/i).first()).toBeVisible();
  // A successful restore ends it. It counts once.
  await page.getByRole('link', { name: 'Settings' }).click();
  await openBackup(page, JSON.stringify({ ...backup, attempts: [other] }));
  await button(page, 'Restore').click();
  await expect(page.getByText('The backup was restored.')).toBeVisible();
  expect((await save()).attempts).toHaveLength(2);
  await page.reload();
  expect((await save()).attempts).toHaveLength(2);
});

test('other files and newer backups change nothing', async ({ page }) => {
  await page.goto('./#settings');
  await openBackup(page, 'hello');
  await expect(page.getByTestId('backup')).toContainText('not a backup');
  await openBackup(page, '{"app":"caro-kann-trainer","format":99}');
  await expect(page.getByTestId('backup')).toContainText('newer version');
  await page.goto('./#progress');
  await expect(page.getByTestId('empty')).toBeVisible();
});

test('the board can be used without seeing it and without a mouse', async ({ page }) => {
  await page.goto('./#learn');
  await expect(page.getByTestId('position')).toHaveText(/^White: king e1, queen d1, rooks a1 h1, .*Black: king e8.* White to move\.$/);
  await expect(page.locator('[data-square] [tabindex="0"]')).toHaveCount(0);
  await page.getByLabel(/type a move/i).fill('e4');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('position')).toHaveText(/pawns .*e4.* Black to move\.$/);
  await expect(page.locator('[data-square] [tabindex="0"]')).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`every page passes the accessibility check, ${theme}`, async ({ page }) => {
    test.slow();
    const check = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
      expect.soft(violations.map((v) => `${where}: ${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.html.slice(0, 160)} ${n.any[0]?.message ?? ''}`).join(' | ')}`)).toEqual([]);
    };
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    for (const tab of ['train', 'learn', 'games', 'progress', 'settings']) {
      await page.goto(`./#${tab}`);
      await expect(page.locator('h2, [data-testid="line"]').first()).toBeVisible();
      await check(tab);
    }
    await page.goto('./#learn');
    await clickMove(page, 'e2', 'e4');
    await check('learn with a position');
    await answerOne(page);
    await check('answered exercise');
    await page.goto('./#progress');
    await check('progress with results');
  });
}
