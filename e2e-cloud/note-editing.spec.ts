import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createCloudActor, stagingApi, stagingWeb } from './helpers/accounts';
import { selectNoteView } from './helpers/markdown';
import { registerNoteEditing } from './helpers/note-editing';

registerNoteEditing(1440, 'chromium');
registerNoteEditing(390, 'chromium');

test('the outline scrolls the note while the assistant stays outside the editor and restores focus', async ({ page, request }) => {
  page.setDefaultTimeout(15000);
  const actor = await createCloudActor(request);
  const headers = { Authorization: 'Bearer ' + actor.token };
  const id = randomUUID();
  const markdown = '## 첫 단락\n\n' + '긴 본문\n\n'.repeat(60) + '## 마지막 단락\n\n끝';
  const created = await request.post(stagingApi + '/api/notes', { headers, data: {
    id, title: '자료와 목차', revision: 1, client_id: randomUUID(), content: { format: 'markdown', version: 1, markdown },
  } });
  expect(created.ok()).toBe(true);
  try {
    await page.context().addCookies([{ name: '__Host-flownote_session', value: actor.token, url: stagingWeb, secure: true, httpOnly: true, sameSite: 'Strict' }]);
    await page.addInitScript(user => localStorage.setItem('flownote_auth_user', JSON.stringify(user)), actor.user);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(stagingWeb + '/blog/' + id);
      if (width === 390) await selectNoteView(page, '미리보기');
      const viewport = page.getByTestId('note-viewport');
      const heading = viewport.getByRole('heading', { name: '마지막 단락', exact: true });
      await expect(heading).toBeVisible();
      await expect(heading).not.toBeInViewport();
      await page.getByRole('button', { name: '자료', exact: true }).click();
      await page.getByRole('tab', { name: '목차', exact: true }).click();
      await page.getByRole('button', { name: '마지막 단락', exact: true }).click();
      if (width === 390) await expect(page.getByRole('button', { name: '자료 닫기' })).toBeHidden();
      await expect(heading).toBeInViewport();
      const assistant = page.getByRole('button', { name: /이 노트에 대해 물어보세요/ });
      await expect(assistant).toBeInViewport();
      const box = (await viewport.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual((await assistant.boundingBox())!.y);
      await assistant.click();
      const dialog = page.getByRole('dialog', { name: 'Codex 도움말', exact: true });
      await expect(dialog).toContainText('PC 미연결');
      await expect(dialog.getByRole('link')).toHaveAttribute('href', '/agent');
      await page.keyboard.press('Escape');
      await expect(assistant).toBeFocused();
      await expect(heading).toBeInViewport();
    }
  } finally {
    const removed = await request.delete(stagingApi + '/api/notes/' + id, { headers });
    await request.post(stagingApi + '/api/users/logout-all', { headers });
    expect(removed.ok()).toBe(true);
  }
});
