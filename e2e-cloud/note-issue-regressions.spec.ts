import { selectNoteView } from './helpers/markdown';
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createCloudActor, stagingApi as api, stagingWeb as web } from './helpers/accounts';
import { noteTouchDriver } from './helpers/note-mobile-tools';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 900 }, userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/124.0.0.0 Mobile Safari/537.36 FlownoteAndroid/1.3.2' });

test('mobile code uses compact header and stable full-width text zoom, selection and settings', async ({ page, request }) => {
  const actor = await createCloudActor(request), id = randomUUID(), headers = { Authorization: 'Bearer '+actor.token };
  const text = 'alpha bravo charlie\n'+Array.from({length:60},(_,i)=>`line${i}`).join('\n');
  expect((await request.post(api+'/api/notes',{headers,data:{id,title:'synthetic-long-filename.ts',content:{format:'code',version:1,text,language:'typescript',encoding:'utf-8'},revision:1,client_id:randomUUID()}})).ok()).toBe(true);
  try {
    await page.context().addCookies([{name:'__Host-flownote_session',value:actor.token,url:web,secure:true,httpOnly:true,sameSite:'Strict'}]);
    await page.addInitScript(user=>localStorage.setItem('flownote_auth_user',JSON.stringify(user)),actor.user);
    await page.goto(web+'/blog/'+id); const editor=page.getByRole('textbox',{name:'코드 편집기',exact:true});await expect(editor).toBeVisible();
    await expect(page.getByRole('navigation',{name:'앱 기능',exact:true})).toBeHidden();
    expect((await page.locator('.note-document-heading').boundingBox())!.height).toBeLessThanOrEqual(60);
    const workspaceShortcut = page.getByRole('button', { name: '작업 공간으로', exact: true });
    await expect(workspaceShortcut).toBeVisible();
    const width=(await page.locator('.cm-editor').boundingBox())!.width;
    for(const action of ['노트 축소','노트 확대율 초기화','노트 확대']) {
      await page.getByRole('button',{name:action,exact:true}).click();
      await expect.poll(async()=>Math.abs((await page.locator('.cm-editor').boundingBox())!.width-width)).toBeLessThan(2);
    }
    await page.getByLabel('코드 편집 도구 더보기',{exact:true}).click();await page.getByLabel('들여쓰기 너비',{exact:true}).selectOption('8');await page.getByLabel('코드 편집 도구 더보기',{exact:true}).click();
    await page.getByRole('button',{name:'노트 확대율 초기화',exact:true}).click();
    const touch=await noteTouchDriver(page,'chromium');
    const scroller=(await page.locator('.cm-scroller').boundingBox())!,center={x:scroller.x+scroller.width/2,y:scroller.y+60};
    for(const [start,end,scale] of [[30,60,'2'],[80,20,'0.5']] as const){
      await touch('touchStart',[{x:center.x-start,y:center.y,id:1},{x:center.x+start,y:center.y,id:2}]);
      await touch('touchMove',[{x:center.x-end,y:center.y,id:1},{x:center.x+end,y:center.y,id:2}]);await touch('touchEnd',[]);
      await expect(page.getByTestId('note-viewport')).toHaveAttribute('data-zoom',scale);
      expect(Math.abs((await page.locator('.cm-editor').boundingBox())!.width-width)).toBeLessThan(2);
    }
    await page.getByRole('button',{name:'노트 확대율 초기화',exact:true}).click();
    for(let pass=0;pass<3;pass++) {
      await page.getByRole('button',{name:'노트 올가미',exact:true}).click();await page.getByRole('button',{name:'노트 편집',exact:true}).click();
      const box=(await page.locator('.cm-scroller').boundingBox())!,point={x:box.x+50,y:box.y+20,id:1};
      await touch('touchStart',[point]);await touch('touchEnd',[]);await expect(editor).toBeFocused();
    }
    const stored=await(await request.get(api+'/api/notes/'+id,{headers})).json();expect(stored.content.text).toBe(text);expect(stored.revision).toBe(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await workspaceShortcut.click();
    await expect(page).toHaveURL(/\/canvas$/);
    await expect(page.getByRole('navigation',{name:'앱 기능',exact:true})).toBeVisible();
  } finally { await request.delete(api+'/api/notes/'+id,{headers});await request.post(api+'/api/users/logout-all',{headers}); }
});

test('reconnect revalidates revision without false review and resumes pending saves', async ({page,request})=>{
  test.setTimeout(120000);
  const actor=await createCloudActor(request),id=randomUUID(),headers={Authorization:'Bearer '+actor.token};
  expect((await request.post(api+'/api/notes',{headers,data:{id,title:'Reconnect.ts',content:{format:'code',version:1,text:'before',language:'typescript'},revision:1,client_id:randomUUID()}})).ok()).toBe(true);
  try {
    await page.context().addCookies([{name:'__Host-flownote_session',value:actor.token,url:web,secure:true,httpOnly:true,sameSite:'Strict'}]);
    await page.addInitScript(user=>localStorage.setItem('flownote_auth_user',JSON.stringify(user)),actor.user);
    await page.goto(web+'/blog/'+id);const editor=page.getByRole('textbox',{name:'코드 편집기',exact:true});await expect(editor).toBeVisible();
    await page.waitForResponse(response=>response.url().includes('socket.io')&&response.status()===200);
    await page.context().setOffline(true);await editor.press('ControlOrMeta+a');await page.keyboard.insertText('offline local change');
    await expect(page.getByTestId('note-save-status')).toContainText('저장 실패');
    await page.context().setOffline(false);
    await expect.poll(async()=>(await(await request.get(api+'/api/notes/'+id,{headers})).json()).content.text,{timeout:30000}).toBe('offline local change');
    await expect(page.getByRole('alert').filter({hasText:'다른 창의 변경'})).toHaveCount(0);
    await page.reload();await expect(editor).toHaveText('offline local change');
    const other=await page.context().newPage();await other.goto(web+'/blog/'+id);
    const remoteEditor=other.getByRole('textbox',{name:'코드 편집기',exact:true});await expect(remoteEditor).toBeVisible();
    await page.route('**/api/notes',async route=>{if(route.request().method()==='POST')await route.abort();else await route.continue();});
    await editor.press('ControlOrMeta+a');await page.keyboard.insertText('preserve this local draft');await expect(page.getByTestId('note-save-status')).toContainText('저장 실패');
    await other.bringToFront();await remoteEditor.click();await remoteEditor.press('ControlOrMeta+a');await other.keyboard.insertText('real remote change');
    await expect.poll(async()=>(await(await request.get(api+'/api/notes/'+id,{headers})).json()).content.text).toBe('real remote change');
    await expect(page.getByRole('alert').filter({hasText:'다른 창의 변경'})).toBeVisible({timeout:30000});
    await expect(editor).toHaveText('preserve this local draft');await other.close();
    const saved=await(await request.get(api+'/api/notes/'+id,{headers})).json();expect(saved.content.text).toBe('real remote change');
    await page.getByRole('button',{name:'노트 세부 설정',exact:true}).click();const download=page.waitForEvent('download');await page.getByRole('button',{name:'파일 내보내기',exact:true}).click();expect((await download).suggestedFilename()).toBe('Reconnect.ts');
    page.once('dialog',dialog=>dialog.accept());
    await page.reload();await expect(page.getByRole('button',{name:'초안 내보내기',exact:true})).toBeVisible();
    const recovered=page.waitForEvent('download');await page.getByRole('button',{name:'초안 내보내기',exact:true}).click();
    const stream=await(await recovered).createReadStream();let body='';for await(const chunk of stream!) body+=chunk.toString();
    expect(JSON.parse(body).content.text).toBe('preserve this local draft');
  } finally { await page.context().setOffline(false);await request.delete(api+'/api/notes/'+id,{headers});await request.post(api+'/api/users/logout-all',{headers}); }
});

test('first checkbox click, literal text, transient retry and fast exit persist on the server', async ({page,request}) => {
  const actor = await createCloudActor(request), id = randomUUID();
  const headers = { Authorization: 'Bearer ' + actor.token };
  const path = '/blog/' + id;
  const read = async () => (await (await request.get(api + '/api/notes/' + id, {headers})).json()).content.markdown;
  const markdown = '예시 <name> 확인\n\n- [ ] 할 일';
  expect((await request.post(api + '/api/notes', {headers, data: {id, title: 'Save integrity', content: {format:'markdown', version:1, markdown}, revision:1, client_id:randomUUID()}})).ok()).toBe(true);
  try {
    await page.context().addCookies([{name:'__Host-flownote_session',value:actor.token,url:web,secure:true,httpOnly:true,sameSite:'Strict'}]);
    await page.addInitScript(user=>localStorage.setItem('flownote_auth_user',JSON.stringify(user)),actor.user);
    await page.goto(web + path);
    const editor = page.getByRole('textbox',{name:'노트 편집',exact:true});
    const checkbox = editor.getByRole('checkbox');
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await checkbox.check();
    await expect(checkbox.locator('xpath=ancestor::li[1]')).toHaveAttribute('data-checked','true');
    await expect.poll(read).toContain('- [x] 할 일');
    await expect(page.getByTestId('note-save-status')).toHaveText('서버에 저장됨');
    await page.reload();
    await expect(checkbox).toBeChecked();
    await expect(editor).toContainText('예시 <name> 확인');
    await selectNoteView(page, '미리보기');
    await expect(page.getByTestId('markdown-preview')).toContainText('예시 <name> 확인');
    await expect(page.getByTestId('markdown-preview').locator('name')).toHaveCount(0);
    await selectNoteView(page, '실시간 편집');
    let attempts = 0;
    await page.route('**/web-api/api/notes', route => {
      if (route.request().method() === 'POST' && ++attempts === 1) return route.fulfill({status:503,json:{}});
      return route.continue();
    });
    await editor.press('Control+Home');
    await page.keyboard.insertText('재시도 ');
    await expect.poll(read).toContain('재시도 예시 <name> 확인');
    expect(attempts).toBe(2);
    await expect(page.getByTestId('note-save-status')).toHaveText('서버에 저장됨');
    await editor.press('Control+Home');
    await page.keyboard.insertText('이동 ');
    await page.getByRole('button',{name:'작업 공간으로',exact:true}).click();
    await expect(page).toHaveURL(/\/canvas$/);
    await expect.poll(read).toContain('이동 재시도 예시 <name> 확인');
    await page.goto(web + path);
    await expect(editor).toContainText('이동 재시도 예시 <name> 확인');
    await expect(checkbox).toBeChecked();
    expect(errors).toEqual([]);
  } finally {
    await request.delete(api + '/api/notes/' + id, {headers});
    await request.post(api + '/api/users/logout-all', {headers});
  }
});
