import { request as playwrightRequest } from '@playwright/test';
import { createCloudActor } from './accounts';
import {expect, type Page, type APIRequestContext} from '@playwright/test';

export async function testCanvasRecovery(page: Page, request: APIRequestContext, api: string, headers: Record<string, string>, id: string) {
  const surface = page.getByTestId('canvas-input-surface');
  const remote = async (target: string) => {
    const response = await request.get(api + '/api/canvas/load?canvasId=' + target, {headers});
    expect(response.ok()).toBeTruthy();
    return (await response.json()).lines;
  };
  const original = await remote(id);
  expect(original).toHaveLength(1);
  const url = '**/web-api/socket.io**';
  await slowPrimary(page, id, false);
  await slowPrimary(page, id, true);
  // A real delayed read from A must never overwrite a different route B.
  const second = await request.post(api + '/api/canvas/documents', {headers, data:{title:'Synthetic second pen'}});
  expect(second.ok()).toBeTruthy();
  const secondId = (await second.json()).id;
  try {
    let unblock!: () => void;
    const gate = new Promise<void>(resolve => { unblock = resolve; });
    let seen = false;
    let channel = '';
    let ack = '';
    await page.route(url, async route => {
      const req = route.request();
      const sid = new URL(req.url()).searchParams.get('sid');
      const match = req.postData()?.match(/42(\d+)\["canvas:load"/);
      if (match && !ack) {
        channel = sid || '';
        ack = '43' + match[1] + '[';
      }
      if (sid && req.method() === 'GET' && !seen) {
        const response = await route.fetch().catch(() => undefined);
        if (!response) return route.abort().catch(() => {});
        if (ack && sid === channel && (await response.text()).includes(ack)) {
          seen = true;
          await gate;
        }
        await route.fulfill({response}).catch(() => {});
      } else await route.fallback();
    });
    try {
      await page.reload();
      await expect.poll(() => seen).toBe(true);
      await page.evaluate(path => {
        history.pushState(null, '', path);
        dispatchEvent(new PopStateEvent('popstate'));
      }, '/canvas/' + secondId);
      await expect(page).toHaveURL(new RegExp('/canvas/' + secondId + '$'));
      await expect(page.getByRole('tab',{name:'Synthetic second pen',exact:true})).toHaveAttribute('aria-selected','true');
    } finally {
      unblock();
      await page.unroute(url);
    }
    await expect(surface).toHaveAttribute('data-ready', 'true');
    await expect(page.getByTestId('canvas-render-surface')).toHaveAttribute('data-visible-line-count', '0');
    expect(await remote(secondId)).toHaveLength(0);
    await page.route(url, route => route.abort('internetdisconnected'));
    await page.goto('/canvas/' + id);
    await expect(page.getByTestId('canvas-save-status')).toContainText('불러오기 실패');
    await expect(surface).toHaveAttribute('data-ready', 'false');
    expect(await remote(id)).toEqual(original);
    expect(await remote(secondId)).toHaveLength(0);
    await page.unroute(url);
    await page.reload();
    await expect(surface).toHaveAttribute('data-ready', 'true');
    await expect(page.getByTestId('canvas-render-surface')).toHaveAttribute('data-visible-line-count', '1');
    const box = (await surface.boundingBox())!;
    await page.mouse.move(box.x + 330, box.y + 390);
    await page.mouse.down();
    await page.mouse.move(box.x + 455, box.y + 442, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => (await remote(id)).length).toBe(2);
    await page.reload();
    await expect(page.getByTestId('canvas-render-surface')).toHaveAttribute('data-visible-line-count', '2');
    const saved = await remote(id);
    expect(saved).toHaveLength(2);
    expect(saved.find((line: {id:string}) => line.id === original[0].id)).toEqual(original[0]);
    expect(await remote(secondId)).toHaveLength(0);
  } finally {
    expect((await request.delete(api + '/api/canvas/documents/' + secondId, {headers})).ok()).toBeTruthy();
    expect((await request.get(api + '/api/canvas/load?canvasId=' + secondId, {headers})).ok()).toBeFalsy();
  }
}

export async function testSyncRecovery(page: Page, request: APIRequestContext, api: string, headers: Record<string, string>) {
  const control = page.getByRole('switch', { name: '앱 동기화', exact: true });
  const toggle = async () => {
    page.once('dialog', dialog => dialog.accept());
    await control.click();
  };
  const writes: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let slow = false;
  const noteFolder = '**/web-api/api/note-folders';
  const canvasFolder = '**/web-api/api/canvas/folders';
  await page.route(noteFolder, async route => {
    slow = true;
    await gate;
    await route.fallback();
  });
  await page.route(canvasFolder, route => route.fulfill({status:503, json:{detail:'Interrupted synthetic listing'}}));
  const watch = (req: import('@playwright/test').Request) => {
    if (req.method() !== 'GET' && req.url().includes('/web-api/api/')) writes.push(req.method());
  };
  page.on('request', watch);
  try {
    await toggle();
    await expect.poll(() => slow).toBe(true);
    await expect(control).toBeDisabled();
    const other = await page.context().newPage();
    try {
      await other.goto('/settings');
      const second = other.getByRole('switch', { name: '앱 동기화', exact: true });
      await expect(second).toHaveAttribute('aria-checked','false');
      if (await other.evaluate(() => !!navigator.locks)) {
        other.once('dialog', dialog => dialog.accept());
        await second.click();
        await expect(other.getByRole('alert')).toContainText('다른 탭');
      }
      await other.goto('/planner');
      await other.getByPlaceholder('오늘의 할일').fill('중복 전송 금지');
      await other.getByPlaceholder('오늘의 할일').press('Enter');
      await expect(other.getByText("저장 실패", {exact:true}).first()).toBeVisible();
    } finally { await other.close(); }
    await expect(control).toBeDisabled();
    expect(writes).toEqual([]);
  } finally {
    release();
    await page.unroute(noteFolder);
    await page.unroute(canvasFolder);
    page.off('request', watch);
  }
  await expect(page.getByRole('alert')).toContainText('503');
  await expect(control).toBeEnabled();
  await expect(control).toHaveAttribute('aria-checked','false');
  expect(writes).toEqual([]);
  let committed = false;
  const path = '**/web-api/api/notes';
  await page.route(path, async route => {
    if (committed || route.request().method() !== 'POST') return route.fallback();
    const response = await route.fetch({maxRetries:0});
    expect(response.ok()).toBe(true);
    committed = true;
    await route.abort('connectionreset');
  });
  try {
    await toggle();
    await expect(page.getByRole('alert')).toBeVisible();
    expect(committed).toBe(true);
    await expect(control).toHaveAttribute('aria-checked','false');
  } finally { await page.unroute(path); }
  const notes = await request.get(api + '/api/notes',{headers});
  expect(notes.ok()).toBeTruthy();
  expect((await notes.json()).length).toBeGreaterThan(0);
  await page.reload();
  await expect(control).toHaveAttribute('aria-checked','false');
}

export async function verifyStoredWorkspace(page: Page, request: APIRequestContext, api: string,
  headers: Record<string,string>, owner: string) {
  const snapshot = await page.evaluate(owner => new Promise<{
    sync: { status: string; pending?: unknown; base: { notes: {id:string}[] } };
    notes: {id:string; content:{markdown:string}}[]; tasks: {id:string; task_name:string; due_date:string}[];
    diaries: {entry_date:string; todos:{label:string}[]}[];
    canvasContents: {id:string; lines:unknown[];images:{url:string;assetId:string}[]}[];
  }>((resolve,reject) => {
    const open = indexedDB.open('flownote-device-workspaces',1);
    open.onsuccess = () => {
      const db = open.result;
      const row = db.transaction('workspaces').objectStore('workspaces').get(owner);
      row.onsuccess = () => { resolve(row.result); db.close(); };
      row.onerror = () => { db.close(); reject(new Error('snapshot read failed')); };
    };
    open.onerror = () => reject(new Error('storage unavailable'));
  }),owner);
  expect(snapshot.sync.status).toBe('idle');
  expect(snapshot.sync.pending).toBeUndefined();
  const get = async (path: string) => {
    const response = await request.get(api+'/api/'+path,{headers});
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  const notes = await get('notes');
  expect(notes).toHaveLength(2);
  for (const note of snapshot.notes) {
    expect(notes.some((remote: typeof note) => remote.id===note.id && remote.content.markdown===note.content.markdown)).toBe(true);
    expect(snapshot.sync.base.notes.some(remote => remote.id===note.id)).toBe(true);
  }
  const [canvas] = snapshot.canvasContents;
  expect(snapshot.canvasContents).toHaveLength(1);
  const elements = await get('canvas/elements?canvasId='+canvas.id);
  expect(elements.lines).toHaveLength(1);
  expect(elements.images).toHaveLength(1);
  const asset = await request.get(api+'/api/canvas/assets/'+elements.images[0].assetId,{headers});
  expect(asset.ok()).toBeTruthy();
  expect((await asset.body()).equals(Buffer.from(canvas.images[0].url.split(',')[1],'base64'))).toBe(true);
  const [task] = await get('tasks');
  const [diary] = snapshot.diaries;
  const entry = await get('diary?date='+diary.entry_date);
  expect(entry.todos).toHaveLength(1);
  expect(entry.todos[0].label).toBe('기기 할 일');
  expect(task.task_name).toBe(entry.todos[0].label);
  expect(task.due_date.slice(0,10)).toBe(diary.entry_date);
  expect(snapshot.tasks.map(item=>item.id)).toEqual([task.id]);
  expect(snapshot.diaries[0].todos).toEqual(entry.todos);
}

export async function delayFirstLoad(page: Page) {
  let delayed = false;
  await page.route('**/web-api/socket.io**', async route => {
    const req = route.request();
    if (!delayed && req.method()==='POST' && req.postData()?.includes('"canvas:load"')) {
      delayed = true;
      await new Promise(resolve => setTimeout(resolve, 21900));
    }
    await route.fallback();
  });
}

// Stall the first load, and in the second case fail only the extra session.
// The primary has already connected when the load is sent.
async function slowPrimary(page: Page, id: string, rejectBackup: boolean) {
  const url = '**/web-api/socket.io**';
  const surface = page.getByTestId('canvas-input-surface');
  let unblock!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  let sent = 0;
  let blocked = false;
  await page.route(url, async route => {
    const req = route.request();
    if (req.method()==='POST' && req.postData()?.includes('"canvas:load"') && ++sent===1) await gate;
    if (rejectBackup && sent && req.method()==='GET' && !new URL(req.url()).searchParams.has('sid')) {
      blocked = true;
      return route.abort('connectionrefused');
    }
    await route.fallback();
  });
  try {
    await page.goto('/canvas/' + id);
    await expect.poll(() => sent).toBe(1);
    await expect(surface).toHaveAttribute('data-ready', 'false');
    if (rejectBackup) {
      await expect.poll(() => blocked).toBe(true);
      await expect(surface).toHaveAttribute('data-ready','false');
      unblock();
    }
    await expect(surface).toHaveAttribute('data-ready','true');
    await expect(page.getByTestId('canvas-render-surface')).toHaveAttribute('data-visible-line-count','1');
    expect(sent).toBe(rejectBackup ? 1 : 2);
  } finally {
    unblock();
    await page.unroute(url);
  }
}

// Synthetic slow final index. Only in this page; no mock data and no delayed writes.
export async function delayIndex(page: Page) {
  let final = false;
  page.on('requestfinished', req => {
    if (req.method()==='PUT' && new URL(req.url()).pathname.includes('/api/diary/')) final = true;
  });
  await page.route('**/web-api/api/diary/dates', async route => {
    if (!final) return route.fallback();
    const response = await route.fetch({maxRetries:0});
    expect(response.status()).toBe(200);
    console.log('holding-final-dates',5000);
    await new Promise(resolve => setTimeout(resolve,5000));
    await route.fulfill({response});
  });
}

export async function checkOtherOwner(api: string, originalId: string) {
  const other = await playwrightRequest.newContext();
  try {
    const actor = await createCloudActor(other);
    const headers = { Authorization: 'Bearer ' + actor.token };
    for (const collection of ['notes', 'tasks', 'canvas/documents']) {
      const response = await other.get(api + '/api/' + collection, { headers });
      expect(response.ok()).toBe(true);
      expect(await response.json()).toEqual([]);
    }
    const note = await other.get(api + '/api/notes/' + originalId, { headers });
    expect([403, 404]).toContain(note.status());
  } finally {
    await other.dispose();
  }
}
