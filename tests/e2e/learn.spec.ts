import { expect, test, type Page } from '@playwright/test';

const square = (page: Page, name: string) => page.locator(`[data-square="${name}"]`);
async function clickMove(page: Page, from: string, to: string) {
  await square(page, from).click();
  await square(page, to).click();
}
const pieceOn = (page: Page, name: string, piece: string) => expect(square(page, name).locator(`[data-piece="${piece}"]`)).toBeVisible();

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Caro-Kann Trainer' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('shows Black at the bottom and flips on request', async ({ page }) => {
  const y = async (s: string) => (await square(page, s).boundingBox())!.y;
  expect(await y('e8')).toBeGreaterThan(await y('e1'));
  await page.getByRole('button', { name: 'Flip board' }).click();
  await expect.poll(async () => (await y('e8')) < (await y('e1'))).toBe(true);
});

test('plays repertoire moves by clicking squares', async ({ page }) => {
  await clickMove(page, 'e2', 'e4');
  await expect(page.getByTestId('turn')).toHaveText('Black to move');
  await clickMove(page, 'c7', 'c6');
  await pieceOn(page, 'c6', 'bP');
  await expect(page.getByRole('list', { name: 'Move history' })).toContainText('c6');
});

test('explains moves outside the repertoire without calling them bad', async ({ page }) => {
  await page.getByLabel('Variation').selectOption('advance');
  await expect(page.getByTestId('opening')).toContainText('Advance Variation');
  await clickMove(page, 'e7', 'e6');
  await expect(page.locator('.panel [role=status]')).toContainText('outside this repertoire');
  await pieceOn(page, 'e7', 'bP');
  await clickMove(page, 'e7', 'd5');
  await clickMove(page, 'c6', 'c5');
  await expect(page.locator('.panel [role=status]')).toContainText('accepted alternative');
});

test('navigates backward and forward with buttons and keys', async ({ page }) => {
  await page.getByLabel('Variation').selectOption('panov');
  await pieceOn(page, 'c4', 'wP');
  await page.getByRole('button', { name: 'Back' }).click();
  await pieceOn(page, 'c2', 'wP');
  await page.keyboard.press('ArrowRight');
  await pieceOn(page, 'c4', 'wP');
  await expect(page.getByTestId('why')).toContainText('Defends d5');
});

test('supports drag and drop', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse dragging is a desktop interaction');
  await square(page, 'e2').hover();
  await page.mouse.down();
  await square(page, 'e4').hover({ force: true });
  await square(page, 'e4').hover({ force: true });
  await page.mouse.up();
  await pieceOn(page, 'e4', 'wP');
  await expect(page.getByTestId('turn')).toHaveText('Black to move');
});

test('does not scroll sideways', async ({ page }) => {
  await page.getByLabel('Variation').selectOption('classical');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
