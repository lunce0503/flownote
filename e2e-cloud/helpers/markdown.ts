import { expect, type Page } from '@playwright/test';

export async function openNoteView(page: Page) {
  const menu = page.getByRole('dialog', { name: '보기 설정', exact: true });
  if (!await menu.isVisible()) await page.getByRole('button', { name: '보기 설정', exact: true }).click();
  return menu;
}

export async function selectNoteView(page: Page, name: string) {
  const menu = await openNoteView(page);
  await menu.getByRole('button', { name, exact: true }).click();
}

// Raw Markdown assertions still verify exact data; live rendering has separate user-input coverage.
export async function markdownSource(page: Page) {
  await page.waitForFunction(() => document.querySelector('.note-document')?.getAttribute('data-note-id') === location.pathname.split('/').at(-1));
  if (!await page.locator('.note-editors-source').count()) await selectNoteView(page, '원문');
  return page.getByLabel('Markdown 본문');
}

export async function noteSettings(page: Page) {
  const menu = page.getByRole('dialog', { name: '노트 세부 설정', exact: true });
  if (!await menu.isVisible()) await page.getByRole('button', { name: '노트 세부 설정', exact: true }).click();
}

export async function checkRotatedNoteAssistant(page: Page) {
  const original = page.viewportSize()!;
  const trigger = page.locator('button.note-assistant-trigger');
  const navigation = page.getByRole('navigation', { name: '앱 기능' });
  for (const [width, height] of [[390, 844], [844, 390], [820, 1100], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect(navigation).toBeVisible();
    await expect.poll(async () => {
      const button = await trigger.boundingBox();
      const bar = await navigation.boundingBox();
      return !!button && !!bar && button.y + button.height <= bar.y;
    }).toBe(true);
    await trigger.tap();
    const help = page.getByRole('dialog', { name: 'Codex 도움말', exact: true });
    await expect(help).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
  }
  await page.setViewportSize(original);
}
