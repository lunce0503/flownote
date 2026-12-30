import { devices, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createCloudActor as actor, stagingApi as api, stagingWeb as web } from './helpers/accounts';
import { registerLiveMarkdown } from './helpers/live-markdown';
test.use({ hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/132.0 Mobile Safari/537.36 FlownoteAndroid/1.3.0' });
registerLiveMarkdown(390, 'chromium');

test('one workspace list searches, sorts and opens both file types without fetching note bodies', async ({ page, request }) => {
  const account = await actor(request), headers = { Authorization: `Bearer ${account.token}` }, id = randomUUID();
  const created = await request.post(`${api}/api/canvas/documents`, { headers, data: { title: 'Unified matching canvas' } });
  expect(created.ok()).toBeTruthy(); const canvas = await created.json();
  expect((await request.post(`${api}/api/notes`, { headers, data: { id, title: 'Unified matching note', content: { format: 'markdown', version: 1, markdown: '# Unified note' }, revision: 1, client_id: randomUUID() } })).ok()).toBeTruthy();
  await page.context().addCookies([{ name: '__Host-flownote_session', value: account.token, url: web, secure: true, httpOnly: true, sameSite: 'Strict' }]);
  await page.addInitScript(user => localStorage.setItem('flownote_auth_user', JSON.stringify(user)), account.user);
  try {
    const bodies: string[] = []; page.on('request', r => { if (/\/api\/notes\/[0-9a-f-]+(?:\?|$)/.test(r.url())) bodies.push(r.url()); });
    await page.goto(`${web}/canvas`); const list = page.getByTestId('canvas-explorer');
    await expect(list).toHaveAttribute('data-unified', 'true');
    await expect(list.getByRole('button', { name: 'Unified matching canvas', exact: true })).toBeVisible();
    await expect(list.getByRole('button', { name: 'Unified matching note', exact: true })).toBeVisible(); expect(bodies).toHaveLength(0);
    await page.getByLabel('노트와 캔버스 검색', { exact: true }).fill('Unified matching');
    await expect(list.locator('[data-file-kind]')).toHaveCount(2);
    await page.getByLabel('파일 종류', { exact: true }).selectOption('note');
    await expect(list.locator('[data-file-kind]')).toHaveCount(1); await expect(list.locator('[data-file-kind]')).toHaveAttribute('data-file-kind', 'note');
    await page.getByLabel('파일 종류', { exact: true }).selectOption('all'); await page.getByLabel('파일 정렬', { exact: true }).selectOption('title');
    await expect(list.locator('[data-file-kind]').first()).toHaveAttribute('data-file-kind', 'canvas');
    await list.getByRole('button', { name: 'Unified matching note', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/blog/${id}$`)); await expect(page.getByTestId('markdown-live-editor')).toContainText('Unified note');
    await page.goto(`${web}/blog`); await expect(page.getByTestId('canvas-explorer')).toHaveAttribute('data-unified', 'true');
    await page.getByRole('button', { name: 'Unified matching canvas', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/canvas/${canvas.id}$`));
    const surface = page.getByTestId('canvas-input-surface'); await expect(surface).toHaveAttribute('data-ready', 'true');
    const save = page.locator('[data-testid="canvas-save-status"]:visible');
    await expect(save).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)'); await expect(save).toHaveCSS('box-shadow', 'none');
    const channels = await save.evaluate(node => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d')!; context.fillStyle = getComputedStyle(node).color; context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
    });
    expect(Math.max(...channels) - Math.min(...channels)).toBeLessThan(25);
    expect(Math.max(...channels)).toBeGreaterThan(70); expect(Math.max(...channels)).toBeLessThan(180);
    await expect(save.locator('.lucide-cloud,.lucide-cloud-upload,.lucide-circle-check')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^전체 화면/ })).toHaveCount(0);
    const box = await surface.boundingBox(); expect(box).not.toBeNull();
    await page.mouse.move(box!.x + 140, box!.y + 220); await page.mouse.down(); await page.mouse.move(box!.x + 180, box!.y + 240, { steps: 6 }); await page.mouse.up();
    await expect(save).toHaveAttribute('data-save-state', 'saved'); await expect(save.locator('.lucide-check')).toBeVisible();
  } finally {
    expect((await request.delete(`${api}/api/notes/${id}`, { headers })).ok()).toBeTruthy();
    expect((await request.delete(`${api}/api/canvas/documents/${canvas.id}`, { headers })).ok()).toBeTruthy();
  }
});

for (const width of [1440, 390]) {
  test.describe(`recent search at ${width}px`, () => {
    const { hasTouch, isMobile, userAgent } = devices[width === 390 ? 'Pixel 7' : 'Desktop Chrome'];
    test.use({ hasTouch, isMobile, userAgent, viewport: { width, height: 1000 } });

    test('restores recent search on return and resets it outside the current workspace session', async ({ context, page, request }) => {
      const account = await actor(request);
      const headers = { Authorization: `Bearer ${account.token}` };
      const query = 'search fixture';
      const notes = ['First search fixture note', 'Second search fixture note', 'Unrelated note'].map(title => ({ id: randomUUID(), title }));
      const created: string[] = [];
      const useAccount = async (next: typeof account) => {
        await context.addCookies([{ name: '__Host-flownote_session', value: next.token, url: web, secure: true, httpOnly: true, sameSite: 'Strict' }]);
        await page.evaluate(user => localStorage.setItem('flownote_auth_user', JSON.stringify(user)), next.user);
        await page.goto(`${web}/canvas`);
      };
      const list = page.getByTestId('canvas-explorer');
      const search = list.getByRole('textbox', { name: '노트와 캔버스 검색', exact: true });
      const noteButton = (title: string) => list.getByRole('button', { name: title, exact: true });
      const openNote = async ({ id, title }: typeof notes[number]) => {
        await noteButton(title).click();
        await expect(page).toHaveURL(`${web}/blog/${id}`);
        await expect(page.getByTestId('markdown-live-editor')).toContainText(title);
      };
      const expectRecentMatches = async () => {
        await expect(page).toHaveURL(`${web}/canvas`);
        await expect(list.getByRole('heading', { name: '최근 항목', exact: true })).toBeVisible();
        await expect(search).toHaveValue(query);
        await expect(noteButton(notes[0].title)).toBeVisible();
        await expect(noteButton(notes[1].title)).toBeVisible();
        await expect(noteButton(notes[2].title)).toHaveCount(0);
        await expect(list.locator('[data-file-kind]')).toHaveCount(2);
      };
      const selectLocation = async (name: string) => {
        const toggle = list.getByRole('button', { name: '탐색기 토글', exact: true });
        if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
        await list.getByRole('navigation', { name: '작업 공간 위치' }).getByRole('button', { name, exact: true }).click();
        await expect(list.getByRole('heading', { name, exact: true })).toBeVisible();
        await expect(search).toHaveValue('');
      };

      try {
        for (const { id, title } of notes) {
          const response = await request.post(`${api}/api/notes`, {
            headers,
            data: { id, title, content: { format: 'markdown', version: 1, markdown: `# ${title}` }, revision: 1, client_id: randomUUID() },
          });
          expect(response.ok()).toBeTruthy();
          created.push(id);
        }
        await page.goto(`${web}/login`);
        await useAccount(account);
        await expect(noteButton(notes[2].title)).toBeVisible();
        await search.fill(query);
        await expectRecentMatches();

        for (const note of notes.slice(0, 2)) {
          await openNote(note);
          await page.getByTestId('markdown-workspace').getByRole('button', { name: '작업 공간으로', exact: true }).click();
          await expectRecentMatches();
        }
        await openNote(notes[0]);
        await page.goBack();
        await expectRecentMatches();

        const newTab = await context.newPage();
        try {
          await newTab.goto(`${web}/canvas`);
          await expect(newTab.getByRole('textbox', { name: '노트와 캔버스 검색', exact: true })).toHaveValue('');
          await expect(newTab.getByTestId('canvas-explorer').getByRole('button', { name: notes[2].title, exact: true })).toBeVisible();
        } finally {
          await newTab.close();
        }
        await expectRecentMatches();
        await search.clear();
        await expect(noteButton(notes[2].title)).toBeVisible();

        await search.fill(query);
        await selectLocation('최근 항목');
        await expect(noteButton(notes[2].title)).toBeVisible();
        await search.fill(query);
        await selectLocation('모든 파일');
        await expect(noteButton(notes[2].title)).toBeVisible();
        await search.fill(query);
        await openNote(notes[0]);
        await page.getByTestId('markdown-workspace').getByRole('button', { name: '작업 공간으로', exact: true }).click();
        await expect(list.getByRole('heading', { name: '최근 항목', exact: true })).toBeVisible();
        await expect(search).toHaveValue('');
        await expect(noteButton(notes[2].title)).toBeVisible();

        await search.fill(query);
        await page.reload();
        await expect(search).toHaveValue('');
        await expect(noteButton(notes[2].title)).toBeVisible();
      } finally {
        const responses = await Promise.all(created.map(id => request.delete(`${api}/api/notes/${id}`, { headers })));
        for (const response of responses) expect(response.ok()).toBeTruthy();
      }

      await search.fill(query);
      await page.getByTitle(account.user.nickname, { exact: true }).click();
      await page.getByRole('menuitem', { name: '로그아웃', exact: true }).click();
      await expect(page).toHaveURL(`${web}/login`);
      await useAccount(await actor(request));
      await expect(search).toHaveValue('');
      await expect(list.getByRole('heading', { name: '이 위치에 파일이 없습니다.', exact: true })).toBeVisible();
    });
  });
}
