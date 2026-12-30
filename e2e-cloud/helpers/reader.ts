import { expect, type Locator, type Page } from '@playwright/test';
export async function showReaderTools(page: Page) {
 await expect(page.getByRole('button',{name:'다음 페이지',exact:true})).toBeVisible();
}
export async function openReaderSettings(page:Page){
 await page.getByRole('button',{name:'읽기 메뉴',exact:true}).click();
 await page.getByRole('menuitem',{name:'읽기 설정',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'읽기 설정',exact:true})).toBeVisible();
}
export async function setReaderRegion(page:Page,region:string){
 await openReaderSettings(page);await page.getByLabel('페이지 보기',{exact:true}).selectOption(region);
 await page.getByRole('button',{name:'읽기 계속',exact:true}).click();await showReaderTools(page);
}

export async function openWorkspaceFromReader(page: Page, activate: (button: Locator) => Promise<void> = button => button.click()) {
  const header = page.locator('.reader-floating-header');
  await expect(header.getByRole('button', { name: /^(책장|책장으로 돌아가기)$/ })).toHaveCount(0);
  await activate(header.getByRole('button', { name: '작업 공간으로', exact: true }));
  await expect(page).toHaveURL(/\/canvas$/);
  await expect(page.getByRole('heading', { name: '작업 공간', exact: true })).toBeVisible();
  await expect(page.getByRole('main', { name: '노트와 캔버스 파일 목록' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: '책 펼쳐 보기' })).toHaveCount(0);
  await expect(page.locator('.book-reader')).toHaveCount(0);
}
