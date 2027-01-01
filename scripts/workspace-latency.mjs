// Prepare disposable staging specs. The originals and their 20s assertions stay intact.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../e2e-cloud/', import.meta.url));
const [directory, mode] = process.argv.slice(2);
if (!directory || !['observe', 'interrupt', 'canvas', 'stall', 'index'].includes(mode)) {
  throw new Error('usage: node scripts/workspace-latency.mjs <temporary e2e-cloud copy> observe|interrupt|canvas|stall|index');
}
const target = resolve(directory);
if (target.startsWith(source.slice(0,-1)) || !existsSync(join(target, 'route.ts'))) throw new Error('Use an isolated staging probe directory');
mkdirSync(join(target,'helpers'), {recursive:true});
for (const name of ['workspaceLatency','latencyFaults']) copyFileSync(join(source,'helpers',name+'.ts'),join(target,'helpers',name+'.ts'));
for (const name of ['device-only.spec.ts','ios-app.spec.ts']) {
  const spec = join(target,name);
  let body = readFileSync(spec,'utf8');
  if (body.includes('observeLatency();')) throw new Error('Use a fresh copy');
  const insert = (marker, code) => {
    if (!body.includes(marker)) throw new Error('Probe anchor changed: ' + marker);
    body = body.replace(marker, code + '\n' + marker);
  };
  const device = name.startsWith('device');
  const draw = '    await page.goto(`/canvas/${id}`);';
  const retry = '    await toggle(page, true);';
  if (device && mode==='index') insert(retry,'    await delayIndex(page);');
  if (device && mode==='interrupt') insert(retry,'    await testSyncRecovery(page, request, api, headers);');
  if (device && mode!=='index') insert("    await page.goto('/settings'); await toggle(page, false);\n    await page.goto('/blog'); await page.getByRole('button', { name: 'Device note'",'    await verifyStoredWorkspace(page, request, api, headers, user.id);');
  if (device && mode === 'interrupt') {
    insert('  } finally {\n    const notes = await', `    await page.goto('/settings');
    await toggle(page, true);
    await page.reload();
    await verifyStoredWorkspace(page, request, api, headers, user.id);
    await checkOtherOwner(api, cloudId);`);
  }
  if (!device && mode==='canvas') {
    const verifyReload = body.split('\n').find(line => line.includes('await page.reload()') && line.includes('data-visible-line-count'));
    if (!verifyReload) throw new Error('Pointer save anchor changed');
    body = body.replace(verifyReload, verifyReload+'\n    await testCanvasRecovery(page, request, api, headers, id);');
  }
  if (!device && mode==='stall') insert(draw, '    await delayFirstLoad(page);');
  const assertion = device ? "  await expect(page.getByRole('switch', { name: '앱 동기화', exact: true })).toHaveAttribute('aria-checked', String(enabled));" :
    "    await expect(surface).toHaveAttribute('data-ready', 'true');";
  const time = device ? 'enabled' : 'ready';
  insert(assertion, '    const began = performance.now();');
  const watch = device
    ? `document.querySelector('[role=switch]')?.getAttribute('aria-checked') === String(enabled)`
    : `document.querySelector('[data-testid=canvas-input-surface]')?.getAttribute('data-ready') === "true"`;
  body = body.replace(assertion, `    try {
${assertion}
      console.log("initial-${time}",Math.round(performance.now()-began));
    } catch (error) {
      console.log("initial-${time}-FAILED",Math.round(performance.now()-began));
      await page.waitForFunction(${device ? 'enabled' : '()'} => ${watch}, ${device ? 'enabled':'undefined'}, {timeout:8000})
        .then(() => console.log("late-only",Math.round(performance.now()-began)), () => console.log("not observed"));
      throw error;
    }`);
  writeFileSync(spec, 'import {observeLatency} from "./helpers/workspaceLatency"; observeLatency();\n'
    + 'import {checkOtherOwner,testSyncRecovery,verifyStoredWorkspace,testCanvasRecovery,delayFirstLoad,delayIndex} from "./helpers/latencyFaults";\n'+body);
}
