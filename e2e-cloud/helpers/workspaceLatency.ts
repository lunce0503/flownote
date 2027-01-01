import { test, type Request } from '@playwright/test';
import { performance } from 'node:perf_hooks';

// Install before navigation in an isolated copy of the two original specs.
// Never write URLs, user identifiers, headers, payloads or socket session IDs.
export function observeLatency() {
  test.beforeEach(async ({ page }) => {
    const start = performance.now();
    const stamp = (phase: string, detail = {}) =>
      console.log(JSON.stringify({ utc: new Date().toISOString(), ms: Math.round(performance.now() - start), phase, ...detail }));
    stamp('start');
    await page.exposeFunction('recordWorkspaceMark', (name: string, at: number) => {
      if (/^workspace:[a-zA-Z:]+$/.test(name)) stamp(name, { pageMs: Math.round(at) });
    });
    await page.addInitScript(() => {
      const send = (window as unknown as { recordWorkspaceMark: (name: string, at: number) => Promise<void> }).recordWorkspaceMark;
      new PerformanceObserver(list => {
        for (const mark of list.getEntries()) if (mark.name.startsWith('workspace:')) void send(mark.name, mark.startTime);
      }).observe({ type: 'mark', buffered: true });
      let last = '';
      new MutationObserver(() => {
        const button = document.querySelector('[role=switch][aria-label="앱 동기화"]');
        const surface = document.querySelector('[data-testid=canvas-input-surface]');
        const status = button ? 'switch:' + button.getAttribute('aria-checked') + ':' + button.hasAttribute('disabled')
          : surface ? 'surface:' + surface.getAttribute('data-ready') : '';
        if (status && status !== last) void send('workspace:' + status, performance.now());
        last = status;
      }).observe(document, { childList: true, attributes: true, subtree: true, attributeFilter: ['aria-checked', 'disabled', 'data-ready'] });
      document.addEventListener('click', event => {
        if (event.target instanceof Element && event.target.closest('[role=switch]')) void send('workspace:switch:click', performance.now());
      }, true);
    });
    const sessions = new Map<string, number>();
    const pending = new Map<string, string>();
    const requests = new Map<Request, { n: number; kind: string; channel?: number }>();
    let counter = 0;
    function frames(text: string, channel?: number) {
      for (const frame of text.split('\x1e')) {
        const load = frame.match(/^42(\d+)\["(canvas:load|canvas:save|canvas:join)"/);
        const ack = frame.match(/^43(\d+)\[/);
        if (load) {
          pending.set(channel + ':' + load[1], load[2]);
          stamp(load[2], { channel, seq: Number(load[1]) });
        } else if (ack) {
          const key = channel + ':' + ack[1];
          stamp('ack', { channel, seq: Number(ack[1]), event: pending.get(key) ?? 'other' });
          pending.delete(key);
        } else if (frame.startsWith('40')) stamp('socket:connect', { channel });
      }
    }
    page.on('request', req => {
      const url = new URL(req.url());
      const path = url.pathname.replace(/^\/web-api/, '');
      const sid = url.searchParams.get('sid');
      const polling = path === '/socket.io';
      if (!polling && !path.startsWith('/api/') && !req.isNavigationRequest()) return;
      if (sid && !sessions.has(sid)) sessions.set(sid, sessions.size + 1);
      const channel = sid ? sessions.get(sid) : undefined;
      const kind = req.isNavigationRequest() ? 'navigation' : polling ? (sid ? 'poll' : 'handshake')
        : path.split('/').map(part => /^[a-f0-9-]{12,}$/i.test(part) || /\d/.test(part) ? ':id' : part).join('/');
      const info = { n: ++counter, kind, channel };
      requests.set(req, info);
      stamp('begin', { ...info, method: req.method() });
      if (polling && req.method() === 'POST') frames(req.postData() || '', channel);
    });
    page.on('response', response => {
      const info = requests.get(response.request());
      if (info) stamp('headers', { ...info, status: response.status() });
    });
    page.on('requestfailed', req => {
      const info = requests.get(req);
      if (info) stamp('failed', info);
      requests.delete(req);
    });
    page.on('requestfinished', async req => {
      const info = requests.get(req);
      if (!info) return;
      requests.delete(req);
      const t = req.timing();
      stamp('end', { ...info, wait: t.requestStart, firstByte: t.responseStart, end: t.responseEnd });
      if (info.kind === 'poll' && req.method() === 'GET') {
        const response = await req.response();
        if (response) await response.text().then(body => frames(body, info.channel)).catch(() => {});
      }
    });
  });
}
