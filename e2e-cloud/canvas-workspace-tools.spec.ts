import { test, expect } from '@playwright/test';
import { createCloudActor, stagingApi as api, stagingWeb as web } from './helpers/accounts';

test('workspace ink, shapes, history and view controls preserve the saved drawing', async ({ page, request }) => {
  const { token, user } = await createCloudActor(request);
  const headers = { Authorization: `Bearer ${token}` };
  const response = await request.post(api + '/api/canvas/documents', { headers, data: { title: 'Synthetic drawing tools' } });
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  try {
    await page.context().addCookies([{ name: '__Host-flownote_session', value: token, url: web, secure: true, httpOnly: true, sameSite: 'Strict' }]);
    await page.addInitScript(user => localStorage.setItem('flownote_auth_user', JSON.stringify(user)), user);
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(web + '/canvas/' + id);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const surface = page.getByTestId('canvas-input-surface');
    const count = (n: number) => expect(page.getByTestId('canvas-render-surface')).toHaveAttribute('data-visible-line-count', String(n));
    await expect(surface).toHaveAttribute('data-ready', 'true');
    const box = (await surface.boundingBox())!;
    const drag = async (x: number, y: number, dx: number, dy: number) => {
      await page.mouse.move(box.x + x, box.y + y);
      await page.mouse.down();
      await page.mouse.move(box.x + x + dx, box.y + y + dy, { steps: 8 });
      await page.mouse.up();
    };
    await button('빠른 필기 색상 민트').click();
    await page.getByLabel('펜 굵기').selectOption('4');
    await drag(120, 170, 100, 15);
    await count(1);
    await button('형광펜').click();
    await drag(130, 235, 135, 5);
    await count(2);
    await button('사각형').click();
    await drag(340, 175, 140, 90);
    await count(3);
    await button('되돌리기').click();
    await count(2);
    await button('다시 실행').click();
    await count(3);
    await button('지우개').click();
    await page.mouse.click(box.x + 410, box.y + 175);
    await count(2);
    await page.keyboard.press('Control+z');
    await count(3);
    await button('확대').click();
    await expect(page.getByTestId('canvas-viewport-status')).toContainText('110%');
    await button('화면 맞춤').click();
    await expect(page.getByTestId('canvas-viewport-status')).toContainText('100%');
    await button('점 격자 전환').click();
    await expect(page.getByTestId('canvas-background')).toHaveAttribute('data-dot-grid', 'false');
    await button('Codex').click();
    await expect(page.getByRole('dialog', { name: 'Codex' })).toContainText('PC 연결 전');
    await page.keyboard.press('Escape');
    await expect(button('Codex')).toBeFocused();
    await button('캔버스 저장').click();
    // A fractional CSS width maps to an integer backing width, then the wire format rounds to tenths.
    const corner = (x: number, y: number) => ({ x: expect.closeTo(x, 0), y: expect.closeTo(y, 0) });
    await expect.poll(async () => {
      const response = await request.get(api + '/api/canvas/load?canvasId=' + id, { headers });
      expect(response.ok()).toBe(true);
      return (await response.json()).lines;
    }).toEqual(expect.arrayContaining([
      expect.objectContaining({ color: '#008a68', strokeWidth: 4 }),
      expect.objectContaining({ color: 'rgba(0,138,104,0.42)', strokeWidth: 12 }),
      expect.objectContaining({ points: [corner(340, 175), corner(480, 175), corner(480, 265), corner(340, 265), corner(340, 175)] }),
    ]));
    await page.reload();
    await count(3);
    await expect(page.getByTestId('canvas-background')).toHaveAttribute('data-dot-grid', 'false');
  } finally {
    await page.close();
    expect((await request.delete(api + '/api/canvas/documents/' + id, { headers })).ok()).toBe(true);
    await request.post(api + '/api/users/logout', { headers });
  }
});

test('canvas title confirms a dropped save response and keeps an uncommitted retry editable', async ({ page, request }) => {
  const { token, user } = await createCloudActor(request);
  const headers = { Authorization: `Bearer ${token}` };
  const created = await request.post(api + '/api/canvas/documents', { headers, data: { title: 'Original title' } });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  try {
    await page.context().addCookies([{ name: '__Host-flownote_session', value: token, url: web, secure: true, httpOnly: true, sameSite: 'Strict' }]);
    await page.addInitScript(user => localStorage.setItem('flownote_auth_user', JSON.stringify(user)), user);
    await page.goto(web + '/canvas/' + id);
    const edit = (title: string) => page.getByRole('button', { name: '캔버스 제목 편집: ' + title, exact: true });
    const title = page.getByRole('textbox', { name: '캔버스 제목' });
    const save = page.getByRole('button', { name: '제목 저장' });
    let writes = 0;
    await page.route('**/api/canvas/documents/' + id, async route => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      writes++;
      if (writes === 1) expect((await route.fetch()).ok()).toBe(true);
      await route.abort('connectionreset');
    });
    await edit('Original title').click();
    await title.fill('Confirmed title');
    await save.click();
    await expect(edit('Confirmed title')).toBeVisible();
    await edit('Confirmed title').click();
    await title.fill('Pending title');
    await save.click();
    await expect(page.getByRole('alert').filter({ hasText: '제목을 저장하지 못했습니다.' })).toBeVisible();
    await expect(title).toHaveValue('Pending title');
    await expect(save).toBeEnabled();
    await title.press('Escape');
    await expect(edit('Confirmed title')).toBeVisible();
    expect(writes).toBe(2);
  } finally {
    await page.close();
    expect((await request.delete(api + '/api/canvas/documents/' + id, { headers })).ok()).toBe(true);
    await request.post(api + '/api/users/logout', { headers });
  }
});
