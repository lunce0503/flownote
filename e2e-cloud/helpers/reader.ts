import { expect, type Page } from '@playwright/test';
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

export async function openWorkspaceFromReader(page: Page) {
  const header = page.locator('.reader-floating-header');
  await expect(header.getByRole('button', { name: '책장으로 돌아가기' })).toHaveCount(0);
  await header.getByRole('button', { name: '작업 공간으로', exact: true }).click();
  await expect(page).toHaveURL(/\/canvas$/);
  await expect(page.getByRole('heading', { name: '작업 공간', exact: true })).toBeVisible();
  await expect(page.locator('.book-reader')).toHaveCount(0);
}
