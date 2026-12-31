import { expect, type Page } from '@playwright/test';

export const square = (page: Page, name: string) => page.locator(`[data-square="${name}"]`);

export async function clickMove(page: Page, from: string, to: string) {
  await square(page, from).click();
  await square(page, to).click();
}

export const pieceOn = (page: Page, name: string, piece: string) =>
  expect(square(page, name).locator(`[data-piece="${piece}"]`)).toBeVisible();
