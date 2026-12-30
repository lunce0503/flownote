import {test,expect,type APIRequestContext} from '@playwright/test';
import {randomUUID,createHash} from 'node:crypto';
import {readerPdf} from '../../../flownote-desktop/scripts/reader-web-smoke.mjs';
import {openWorkspaceFromReader,showReaderTools} from './reader';
const api='https://flownote-api-staging.up.railway.app',web='https://flownote-react-staging.vercel.app';
async function upload(request:APIRequestContext,token:string){const pdf=readerPdf(),id=randomUUID(),headers={Authorization:'Bearer '+token},book={id,title:'Synthetic full-window PDF',subject:'수학',pages:3,page:2,bookmarks:[2],favorite:false,cover:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',filename:'viewport.pdf',bytes:pdf.length,createdAt:new Date().toISOString()};const r=await request.post(api+'/api/library/uploads',{headers,data:{book}});expect(r.ok()).toBe(true);const session=await r.json();expect((await request.put(api+`/api/library/uploads/${session.id}/chunks/0`,{headers:{...headers,'Content-Type':'application/octet-stream','X-Chunk-Sha256':createHash('sha256').update(pdf).digest('hex')},data:pdf})).ok()).toBe(true);expect((await request.post(api+`/api/library/uploads/${session.id}/complete`,{headers})).ok()).toBe(true);return book;}
export function registerReaderViewport(spec:{width:number;height:number;engine:'chromium'|'webkit';app:boolean}) {test.describe(`reader in workspace ${spec.width} ${spec.engine}`,()=>{
 test.use({viewport:{width:spec.width,height:spec.height},...(spec.width===390?{hasTouch:true}:{}),...(spec.app?{userAgent:spec.engine==='webkit'?'Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 FlownoteIOS/1.3.0':'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/134.0.0.0 Mobile Safari/537.36 FlownoteAndroid/1.3.1'}:{})});
 test('fits the workspace pane and preserves PDF ratio and position through resize',async({page,request})=>{
  const email=`viewport-${randomUUID()}@example.com`,password=randomUUID();expect((await request.post(api+'/api/users',{data:{email,password,username:'vp-'+randomUUID().slice(0,8),nickname:'Synthetic viewport'}})).ok()).toBe(true);const r=await request.post(api+'/api/users/login',{data:{email,password}});expect(r.ok()).toBe(true);const {user,token}=await r.json(),book=await upload(request,token),headers={Authorization:'Bearer '+token};
  await page.context().addCookies([{name:'__Host-flownote_session',value:token,url:web,httpOnly:true,secure:true,sameSite:'Strict'}]);await page.addInitScript(user=>{localStorage.setItem('flownote_auth_user',JSON.stringify(user));Object.assign(window,{fullscreenRequests:0});Element.prototype.requestFullscreen=()=>{Object.assign(window,{fullscreenRequests:(window as Window&{fullscreenRequests:number}).fullscreenRequests+1});return Promise.reject(Error('Fullscreen unavailable'));};},user);
  const metrics=()=>page.evaluate(()=>{const r=document.querySelector('.book-reader')!.getBoundingClientRect(),p=document.querySelector('[data-testid="library-pdf-page"]')!.getBoundingClientRect(),view=document.querySelector<HTMLElement>('[data-testid="library-reader-viewport"]')!,style=getComputedStyle(view);return{x:r.x,y:r.y,width:r.width,height:r.height,viewportWidth:innerWidth,viewportHeight:innerHeight,pdfWidth:p.width,pdfHeight:p.height,contentWidth:view.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),scrollbarWidth:view.offsetWidth-view.clientWidth,clientWidth:view.clientWidth,scrollWidth:view.scrollWidth,outerHeight:document.documentElement.scrollHeight,outerWidth:document.documentElement.scrollWidth,requests:(window as Window&{fullscreenRequests:number}).fullscreenRequests};});
  try{
   await page.goto(web+'/library');await page.getByRole('button',{name:book.title+' 표지 보기'}).click();await page.getByRole('button',{name:'2쪽부터 이어 읽기',exact:true}).click();await expect(page.getByTestId('library-pdf-page')).toHaveAttribute('data-page','2');
   const m=await metrics();expect(m.x).toBeLessThanOrEqual(2);expect(m.y).toBeGreaterThan(0);expect(m.width).toBeGreaterThanOrEqual(m.viewportWidth-2);expect(m.y + m.height).toBeLessThanOrEqual(m.viewportHeight+2);expect(Math.abs(m.pdfWidth-m.contentWidth)).toBeLessThanOrEqual(1);expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth);expect(m.pdfHeight/m.pdfWidth).toBeCloseTo(792/612,2);expect(m.outerHeight).toBeLessThanOrEqual(m.viewportHeight+2);expect(m.outerWidth).toBeLessThanOrEqual(m.viewportWidth);expect(m.requests).toBe(0);
   await expect(page.getByRole('tab',{name:book.title})).toBeVisible();if(spec.app)await expect(page.locator('.android-navigation')).toBeVisible();else await expect(page.locator('[data-app-header]')).toBeVisible();
   await showReaderTools(page);const after=await metrics();expect(after.pdfWidth).toBe(m.pdfWidth);expect(after.pdfHeight).toBe(m.pdfHeight);
   if (spec.width === 390) await test.step('taps the workspace button in portrait and resumes the PDF tab', async () => {
     expect(m).toMatchObject({ viewportWidth: 390, viewportHeight: 844 });
     const pdfPage = page.getByTestId('library-pdf-page');
     await page.getByRole('button', { name: '다음 페이지', exact: true }).click();
     await expect(pdfPage).toHaveAttribute('data-page', '3');
     await openWorkspaceFromReader(page, async button => {
       await expect(button.getByText('작업 공간', { exact: true })).toBeHidden();
       await expect(button.locator('svg.lucide-folder-open')).toBeVisible();
       const target = await button.evaluate(element => {
         const rect = element.getBoundingClientRect();
         const adjacent = Array.from(element.closest('header')!.querySelectorAll('button'));
         const overlaps = adjacent.filter(neighbor => {
           if (neighbor === element) return false;
           const other = neighbor.getBoundingClientRect();
           return rect.left < other.right && rect.right > other.left && rect.top < other.bottom && rect.bottom > other.top;
         }).map(neighbor => neighbor.getAttribute('aria-label'));
         return { width: rect.width, height: rect.height, overlaps };
       });
       expect(target.width).toBeGreaterThanOrEqual(44);
       expect(target.height).toBeGreaterThanOrEqual(44);
       expect(target.overlaps).toEqual([]);
       await button.tap();
     });
     const tab = page.getByRole('tab', { name: book.title, exact: true });
     await expect(tab).toHaveCount(1);
     await expect(tab).toHaveAttribute('aria-selected', 'false');
     await tab.tap();
     await expect(tab).toHaveAttribute('aria-selected', 'true');
     await expect(pdfPage).toHaveAttribute('data-page', '3');
     await page.getByRole('button', { name: '이전 페이지', exact: true }).click();
     await expect(pdfPage).toHaveAttribute('data-page', '2');
   });
   await page.getByRole('button',{name:'두 쪽 보기',exact:true}).click();await expect.poll(()=>page.getByTestId('library-pdf-page').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-page')))).toEqual(['1','2']);await expect(page.getByTestId('library-pdf-text').first()).toBeVisible();
   await page.setViewportSize({width:spec.height,height:spec.width});await expect.poll(async()=>{const view=await metrics();return view.y+view.height<=view.viewportHeight+2;}).toBe(true);await expect.poll(()=>page.getByTestId('library-pdf-page').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-page')))).toEqual(['1','2']);expect((await metrics()).requests).toBe(0);await page.screenshot({path:test.info().outputPath(`full-window-${spec.width}.png`),fullPage:true});
   await openWorkspaceFromReader(page);if(spec.app)await expect(page.locator('.android-navigation')).toBeVisible();else await expect(page.locator('[data-app-header]')).toBeVisible();
  }finally{const r=await request.get(api+`/api/library/books/${book.id}`,{headers});expect(r.ok()).toBe(true);expect((await request.delete(api+`/api/library/books/${book.id}?revision=${(await r.json()).revision}`,{headers})).ok()).toBe(true);}
 });
});
}
