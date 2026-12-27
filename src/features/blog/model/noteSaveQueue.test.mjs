import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNoteSaveQueue, waitForNoteSave } from './noteSaveQueue.ts';
import { createDraftQueue } from '../../../entities/blog/model/noteDrafts.ts';
const initial = { id:'note',title:'title',content:{format:'markdown',version:1,markdown:''},created_at:'2026-10-19',revision:1 };
const setup = () => {
  const rows = new Map();
  const drafts = createDraftQueue({read:async k=>rows.get(k)??null,write:async(k,v)=>v?rows.set(k,v):rows.delete(k)});
  return {drafts};
};
const tick = () => new Promise(resolve=>setTimeout(resolve, 0));
test('ack A preserves B, rebases its recovery revision, and route teardown stops further saves', async () => {
  const {drafts} = setup(); let finish;
  const statuses=[]; const saves=[];
  const queue=createNoteSaveQueue('a',initial,async note=>{ saves.push(note); return new Promise(r=>{finish=r;}); },()=>true,s=>statuses.push(s),drafts);
  queue.capture({...initial,title:'A'}); await tick(); queue.retry(); await tick();
  queue.capture({...initial,title:'B'}); queue.pause();
  finish({...saves[0],revision:2}); await waitForNoteSave('a','note');
  assert.equal((await drafts.read('a','note')).note.title,'B');
  assert.equal((await drafts.read('a','note')).baseRevision,2);
  assert.equal(saves.length,1);
  assert.notEqual(statuses.at(-1),'서버에 저장됨');
});
test('conflict never retries over a remote revision and retains local text', async () => {
  const {drafts} = setup(); let calls=0;
  const q=createNoteSaveQueue('b',initial,async()=>{calls++;throw {response:{status:409}};},()=>true,()=>{},drafts);
  q.capture({...initial,title:'local'}); await tick();q.retry();await waitForNoteSave('b','note');q.retry();
  assert.equal(q.conflicted,true);
  assert.equal(calls,1);assert.equal((await drafts.read('b','note')).note.title,'local');q.pause();
});
test('account switch fences delayed persistence before any request', async () => {
  const {drafts}=setup();let sameOwner=true,calls=0;
  const q=createNoteSaveQueue('c',initial,async n=>{calls++;return n;},()=>sameOwner,()=>{},drafts);
  q.capture(initial);sameOwner=false;q.retry();await tick();assert.equal(calls,0);q.pause();
});
test('failed local persistence cannot be called saved or issue a network write', async () => {
  const drafts=createDraftQueue({read:async()=>null,write:async()=>{throw new Error('quota');}});
  let calls=0;const statuses=[];
  const q=createNoteSaveQueue('quota',initial,async n=>{calls++;return n;},()=>true,s=>statuses.push(s),drafts);
  q.capture(initial);await tick();q.retry();await q.settled;
  assert.equal(calls,0);assert.equal(q.hasPending,true);
  assert.ok(statuses.some(s=>s.includes('기기 보관 실패')));assert.ok(!statuses.includes('서버에 저장됨'));q.pause();
});

test('ack A cannot label a newer quota-failed draft B as stored on the device', async () => {
  const rows=new Map();
  const drafts=createDraftQueue({read:async k=>rows.get(k)??null,write:async(k,v)=>{
    if(v?.note.title==='B') throw new Error('quota');
    if(v) rows.set(k,v);else rows.delete(k);
  }});
  let finish;const statuses=[];
  const q=createNoteSaveQueue('quota-order',initial,async n=>new Promise(resolve=>{finish=()=>resolve({...n,revision:2});}),()=>true,s=>statuses.push(s),drafts);
  q.capture({...initial,title:'A'});await tick();q.retry();await tick();
  q.capture({...initial,title:'B'});await tick();q.pause();finish();await q.settled;
  assert.notEqual(statuses.at(-1),'기기에 보관됨');
  assert.match(statuses.at(-1),/실패/);
});

test('409 restores pending source if another window acknowledged the shared draft key', async () => {
  const {drafts}=setup();let calls=0;
  const q=createNoteSaveQueue('shared',initial,async()=>{
    calls++;await drafts.remove('shared',initial.id);throw {response:{status:409}};
  },()=>true,()=>{},drafts);
  q.capture({...initial,title:'local recovery'});await tick();q.retry();await q.settled;
  assert.equal(q.conflicted,true);assert.equal((await drafts.read('shared',initial.id)).note.title,'local recovery');
  q.retry();await q.settled;assert.equal(calls,1);q.pause();
});

test('transient failures retry after 500/1000/2000ms, then new input resets the budget', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const {drafts}=setup(), saves=[];
  const q=createNoteSaveQueue('retry',initial,async note=>{
    saves.push(note.title);
    if(saves.length<=4) throw {response:{status:503}};
    return note;
  },()=>true,()=>{},drafts);
  q.capture(initial);q.retry();await q.settled;
  for (const [i,delay] of [500,1000,2000].entries()) {
    t.mock.timers.tick(delay-1);assert.equal(saves.length,i+1);
    t.mock.timers.tick(1);await q.settled;assert.equal(saves.length,i+2);
  }
  t.mock.timers.tick(10000);await q.settled;assert.equal(saves.length,4);
  q.capture({...initial,title:'latest'});await drafts.read('retry',initial.id);
  t.mock.timers.tick(650);await q.settled;
  assert.equal(saves.at(-1),'latest');assert.equal(q.hasPending,false);q.pause();
});

test('leaving before debounce flushes the durable draft and reopening waits for it', async () => {
  const {drafts}=setup(), saves=[];
  const q=createNoteSaveQueue('leave',initial,async n=>{saves.push(n);return n;},()=>true,()=>{},drafts);
  q.capture({...initial,title:'leaving'});q.leave();
  await waitForNoteSave('leave',initial.id);
  assert.equal(saves[0].title,'leaving');
  assert.equal(await drafts.read('leave',initial.id),null);
});

test('leaving with an in-flight write drains the latest revision before reopening', async () => {
  const {drafts}=setup(), saves=[];
  const q=createNoteSaveQueue('drain',initial,async n=>{saves.push(n.revision);await tick();return n;},()=>true,()=>{},drafts);
  q.capture(initial);q.retry();await tick();
  q.capture({...initial,title:'newer'});q.leave();
  await waitForNoteSave('drain',initial.id);
  assert.deepEqual(saves,[2,3]);assert.equal(await drafts.read('drain',initial.id),null);
});

test('leaving never flushes a paused remote review or retries after a failed final write', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const {drafts}=setup();let calls=0;
  for (const owner of ['paused','offline']) {
    const q=createNoteSaveQueue(owner,initial,async()=>{calls++;throw {response:{status:503}};},()=>true,()=>{},drafts);
    q.capture(initial);if(owner==='paused') q.pause();q.leave();
    await q.settled;t.mock.timers.tick(10000);await q.settled;
    assert.equal(calls,owner==='paused'?0:1);assert.ok(await drafts.read(owner,initial.id));
  }
});
