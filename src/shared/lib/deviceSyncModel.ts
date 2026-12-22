import {
  createWorkspaceSnapshot,
  workspaceSnapshot,
  type DeviceConflict,
  type DeviceSyncOperation,
  type DeviceSyncPlan,
  type DeviceWorkspace,
  type Item,
  type WorkspaceSnapshot,
} from './deviceWorkspace.ts';

const collections = [
  'notes', 'noteFolders', 'workspaceFolders', 'canvases', 'canvasFolders', 'canvasContents', 'tasks', 'schedules', 'diaries',
] as const satisfies readonly (keyof WorkspaceSnapshot)[];
const operationOrder = [
  'notes', 'canvases', 'canvasContents', 'tasks', 'schedules', 'diaries', 'noteFolders', 'canvasFolders', 'workspaceFolders',
] as const satisfies readonly (keyof WorkspaceSnapshot)[];
const metadataKeys = new Set(['created_at', 'updated_at', 'create_at', 'update_at', 'revision', 'client_id', 'lastMutation']);

const itemKey = (collection: keyof WorkspaceSnapshot, item: Item) => (
  collection === 'diaries' && typeof item.entry_date === 'string' ? item.entry_date : item.id
);
const isObject = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);
const stable = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stable);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).filter(key => !metadataKeys.has(key)).sort().map(key => [key, stable(value[key])]));
};
const same = (left: unknown, right: unknown) => JSON.stringify(stable(left)) === JSON.stringify(stable(right));

const stringEditScore = (base: string, changed: string) => {
  if (base === changed) return 0;
  let prefix = 0;
  while (prefix < base.length && prefix < changed.length && base[prefix] === changed[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < base.length - prefix && suffix < changed.length - prefix
    && base[base.length - 1 - suffix] === changed[changed.length - 1 - suffix]) suffix += 1;
  const changedSpan = changed.slice(prefix, changed.length - suffix);
  const baseSpan = base.slice(prefix, base.length - suffix);
  const changedTokens = changedSpan.trim() ? changedSpan.trim().split(/\s+/u).length : 0;
  const baseTokens = baseSpan.trim() ? baseSpan.trim().split(/\s+/u).length : 0;
  return 1 + Math.max(changedTokens, baseTokens) + Math.ceil(Math.abs(changedSpan.length - baseSpan.length) / 16);
};

const weight = (value: unknown): number => {
  if (value == null) return 1;
  if (typeof value === 'string') return 1 + Math.ceil(value.trim().length / 24);
  if (Array.isArray(value)) return 1 + value.reduce((sum, entry) => sum + weight(entry), 0);
  if (isObject(value)) return 1 + Object.entries(value).filter(([key]) => !metadataKeys.has(key)).reduce((sum, [, entry]) => sum + weight(entry), 0);
  return 1;
};

export const meaningfulEditScore = (base: unknown, changed: unknown): number => {
  if (same(base, changed)) return 0;
  if (changed == null || base == null) return weight(base ?? changed);
  if (typeof base === 'string' && typeof changed === 'string') return stringEditScore(base, changed);
  if (Array.isArray(base) && Array.isArray(changed)) {
    const length = Math.max(base.length, changed.length);
    let score = Math.abs(base.length - changed.length);
    for (let index = 0; index < length; index += 1) score += meaningfulEditScore(base[index], changed[index]);
    return Math.max(1, score);
  }
  if (isObject(base) && isObject(changed)) {
    const keys = new Set([...Object.keys(base), ...Object.keys(changed)]);
    let score = 0;
    for (const key of keys) if (!metadataKeys.has(key)) score += meaningfulEditScore(base[key], changed[key]);
    return Math.max(1, score);
  }
  return 1;
};

const latestSide = (local: Item | null, remote: Item | null): 'local' | 'remote' => {
  const localTime = Date.parse(String(local?.updated_at ?? local?.update_at ?? '')) || 0;
  const remoteTime = Date.parse(String(remote?.updated_at ?? remote?.update_at ?? '')) || 0;
  return remoteTime > localTime ? 'remote' : 'local';
};

const mergeIdArray = (base: unknown, local: unknown, remote: unknown, winner: 'local' | 'remote') => {
  if (![base, local, remote].every(value => Array.isArray(value) && value.every(entry => typeof entry === 'string'))) {
    return winner === 'local' ? structuredClone(local) : structuredClone(remote);
  }
  const baseSet = new Set(base as string[]), localSet = new Set(local as string[]), remoteSet = new Set(remote as string[]);
  const all = [...new Set([...(remote as string[]), ...(local as string[]), ...(base as string[])])];
  return all.filter(id => {
    const inBase = baseSet.has(id), inLocal = localSet.has(id), inRemote = remoteSet.has(id);
    if (inLocal === inRemote) return inLocal;
    if (inLocal === inBase) return inRemote;
    if (inRemote === inBase) return inLocal;
    return winner === 'local' ? inLocal : inRemote;
  });
};

const mergeElementArray = (base: unknown, local: unknown, remote: unknown, winner: 'local' | 'remote') => {
  if (![base, local, remote].every(value => Array.isArray(value) && value.every(entry => isObject(entry) && typeof entry.id === 'string'))) {
    return winner === 'local' ? structuredClone(local) : structuredClone(remote);
  }
  const byId = (value: unknown) => new Map((value as Item[]).map(item => [item.id, item]));
  const baseMap = byId(base), localMap = byId(local), remoteMap = byId(remote);
  const ids = [...new Set([...(remote as Item[]).map(item => item.id), ...(local as Item[]).map(item => item.id), ...(base as Item[]).map(item => item.id)])];
  return ids.flatMap(id => {
    const b = baseMap.get(id) ?? null, l = localMap.get(id) ?? null, r = remoteMap.get(id) ?? null;
    if (same(l, r)) return l ? [structuredClone(l)] : [];
    if (same(l, b)) return r ? [structuredClone(r)] : [];
    if (same(r, b)) return l ? [structuredClone(l)] : [];
    const selected = winner === 'local' ? l : r;
    return selected ? [structuredClone(selected)] : [];
  });
};

const elementArrayHasConflict = (base: unknown, local: unknown, remote: unknown) => {
  if (![base, local, remote].every(value => Array.isArray(value) && value.every(entry => isObject(entry) && typeof entry.id === 'string'))) return true;
  const byId = (value: unknown) => new Map((value as Item[]).map(item => [item.id, item]));
  const b = byId(base), l = byId(local), r = byId(remote);
  for (const id of new Set([...b.keys(), ...l.keys(), ...r.keys()])) {
    const bv = b.get(id) ?? null, lv = l.get(id) ?? null, rv = r.get(id) ?? null;
    if (!same(lv, bv) && !same(rv, bv) && !same(lv, rv)) return true;
  }
  return false;
};

const mergeItem = (
  collection: keyof WorkspaceSnapshot,
  base: Item,
  local: Item,
  remote: Item,
  winner: 'local' | 'remote',
) => {
  const result: Record<string, unknown> = {};
  let conflicted = false;
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  for (const key of keys) {
    const b = base[key], l = local[key], r = remote[key];
    if (same(l, r)) result[key] = structuredClone(l);
    else if (same(l, b)) result[key] = structuredClone(r);
    else if (same(r, b)) result[key] = structuredClone(l);
    else if (metadataKeys.has(key)) result[key] = structuredClone(winner === 'local' ? l : r);
    else if ((key === 'note_ids' || key === 'noteIds' || key === 'canvas_ids' || key === 'canvasIds')) {
      result[key] = mergeIdArray(b, l, r, winner);
    } else if (collection === 'canvasContents' && ['lines', 'images', 'textBoxes'].includes(key)) {
      result[key] = mergeElementArray(b, l, r, winner);
      conflicted ||= elementArrayHasConflict(b, l, r);
    } else if ((collection === 'tasks' && key === 'time_logs') || (collection === 'diaries' && key === 'todos')) {
      result[key] = mergeElementArray(b, l, r, winner);
      conflicted ||= elementArrayHasConflict(b, l, r);
    } else {
      result[key] = structuredClone(winner === 'local' ? l : r);
      conflicted = true;
    }
  }
  return { item: result as Item, conflicted };
};

// Membership is one location across the shared and legacy namespaces. A pair of
// independent folder merges cannot represent two concurrent moves of one file.
function reconcileSharedLocations(base:WorkspaceSnapshot,local:WorkspaceSnapshot,remote:WorkspaceSnapshot,desired:WorkspaceSnapshot,conflicts:DeviceConflict[],syncId:string,createdAt:string){
  for(const [field,legacy,material]of [['note_ids','noteFolders','notes'],['canvas_ids','canvasFolders','canvases']]as const){
    const groups=(s:WorkspaceSnapshot)=>[...s.workspaceFolders.map(f=>({key:'workspaceFolders:'+f.id,folder:f})),...s[legacy].map(f=>({key:legacy+':'+f.id,folder:f}))];
    const location=(s:WorkspaceSnapshot,id:string)=>groups(s).find(g=>(g.folder[field]as string[]??[]).includes(id));
    const ids=new Set([...base.workspaceFolders,...local.workspaceFolders,...remote.workspaceFolders].flatMap(f=>f[field]as string[]??[]));
    for(const id of ids){
      const b=location(base,id),l=location(local,id),r=location(remote,id);let target:ReturnType<typeof location>;
      const localScore=meaningfulEditScore(b?.folder??null,l?.folder??null),remoteScore=meaningfulEditScore(b?.folder??null,r?.folder??null);
      if(l?.key===r?.key)target=l;
      else if(l?.key===b?.key)target=r;
      else if(r?.key===b?.key)target=l;
      else{
        const winner=localScore===remoteScore?latestSide(l?.folder??null,r?.folder??null):localScore>remoteScore?'local':'remote';target=winner==='local'?l:r;
        conflicts.push({id:`${syncId}:location:${material}:${id}`,syncId,collection:'workspaceFolders',itemId:id,winner,base:b?.folder??null,local:l?.folder??null,remote:r?.folder??null,loser:winner==='local'?r?.folder??null:l?.folder??null,localScore,remoteScore,createdAt});
      }
      if(!desired[material].some(v=>v.id===id))target=undefined;
      for(const group of groups(desired)){
        const current=group.folder[field]as string[]??[];
        group.folder[field]=group.key===target?.key?[...new Set([...current,id])]:current.filter(v=>v!==id);
      }
    }
  }
}

export function reconcileWorkspace(
  base: WorkspaceSnapshot,
  local: WorkspaceSnapshot,
  remote: WorkspaceSnapshot,
  syncId: string,
  createdAt = new Date().toISOString(),
): { workspace: WorkspaceSnapshot; conflicts: DeviceConflict[] } {
  const workspace = createWorkspaceSnapshot();
  const conflicts: DeviceConflict[] = [];
  for (const collection of collections) {
    const map = (items: Item[]) => new Map(items.map(item => [itemKey(collection, item), item]));
    const baseMap = map(base[collection]), localMap = map(local[collection]), remoteMap = map(remote[collection]);
    const ids = [...new Set([...remoteMap.keys(), ...localMap.keys(), ...baseMap.keys()])];
    const resolved: Item[] = [];
    for (const id of ids) {
      const b = baseMap.get(id) ?? null, l = localMap.get(id) ?? null, r = remoteMap.get(id) ?? null;
      if (same(l, r)) { if (l) resolved.push(structuredClone(l)); continue; }
      if (same(l, b)) { if (r) resolved.push(structuredClone(r)); continue; }
      if (same(r, b)) { if (l) resolved.push(structuredClone(l)); continue; }
      const localScore = meaningfulEditScore(b, l);
      const remoteScore = meaningfulEditScore(b, r);
      const winner = localScore === remoteScore ? latestSide(l, r) : localScore > remoteScore ? 'local' : 'remote';
      const merged = l && r && b ? mergeItem(collection, b, l, r, winner) : null;
      const selected = merged?.item ?? (winner === 'local' ? l : r);
      if (selected) resolved.push(structuredClone(selected));
      if (!merged || merged.conflicted) conflicts.push({
        id: `${syncId}:${collection}:${id}`,
        syncId,
        collection,
        itemId: id,
        winner,
        base: b ? structuredClone(b) : null,
        local: l ? structuredClone(l) : null,
        remote: r ? structuredClone(r) : null,
        loser: winner === 'local' ? (r ? structuredClone(r) : null) : (l ? structuredClone(l) : null),
        localScore,
        remoteScore,
        createdAt,
      });
    }
    workspace[collection] = resolved as never;
  }
  reconcileSharedLocations(base,local,remote,workspace,conflicts,syncId,createdAt);
  return { workspace, conflicts };
}

const appendUnique = (target: Item[], candidates: Item[], collection: keyof WorkspaceSnapshot, previousBase: WorkspaceSnapshot) => {
  const ids = new Set(target.map(item => itemKey(collection, item)));
  const baseIds = new Set(previousBase[collection].map(item => itemKey(collection, item)));
  for (const item of candidates) {
    const id = itemKey(collection, item);
    if (ids.has(id)) continue;
    if (item.id.startsWith('device-') || !baseIds.has(id)) {
      target.push(structuredClone(item));
      ids.add(id);
    }
  }
};

export function prepareOfflineWorkspace(state: DeviceWorkspace, cloudValue: WorkspaceSnapshot | DeviceWorkspace, preparedAt = new Date().toISOString()) {
  if (state.sync.status === 'syncing') throw new Error('이전 동기화를 마친 뒤 다시 시도해주세요.');
  const cloud = workspaceSnapshot(cloudValue);
  const previous = workspaceSnapshot(state);
  const next = structuredClone(cloud);
  for (const collection of collections) appendUnique(next[collection], previous[collection], collection, state.sync.base);
  for (const collection of collections) state[collection] = next[collection] as never;
  state.sync = {
    ...state.sync,
    status: 'offline',
    base: structuredClone(cloud),
    preparedAt,
    lastError: undefined,
    pending: undefined,
  };
}

const relationKeys = new Set(['note_ids', 'noteIds', 'canvas_ids', 'canvasIds', 'parent_id']);
const remapValue = (value: unknown, idMap: Record<string, string>): unknown => {
  if (typeof value === 'string') return idMap[value] ?? value;
  if (Array.isArray(value)) return value.map(entry => remapValue(entry, idMap));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    key,
    key === 'id' || relationKeys.has(key) ? remapValue(entry, idMap) : structuredClone(entry),
  ]));
};

const remapSnapshot = (source: WorkspaceSnapshot, idMap: Record<string, string>): WorkspaceSnapshot => {
  const result = createWorkspaceSnapshot();
  for (const collection of collections) result[collection] = source[collection].map(item => remapValue(item, idMap) as Item) as never;
  return result;
};

function folderDepths(folders: Item[]) {
  const byId = new Map(folders.map(folder => [folder.id, folder]));
  const depths = new Map<string, number>();
  for (const folder of folders) {
    const path = new Set<string>();
    let current: Item | undefined = folder;
    while (current && !depths.has(current.id)) {
      if (path.has(current.id)) throw new Error('폴더 이동이 충돌했습니다. 하위 폴더의 위치를 확인한 뒤 다시 동기화하세요.');
      path.add(current.id);
      const parentId: unknown = current.parent_id;
      current = typeof parentId === 'string' ? byId.get(parentId) : undefined;
      if (typeof parentId === 'string' && !current) throw new Error('상위 폴더가 변경됐습니다. 폴더 위치를 확인한 뒤 다시 동기화하세요.');
    }
    let depth = current ? depths.get(current.id)! + 1 : 0;
    for (const id of [...path].reverse()) depths.set(id, depth++);
  }
  return depths;
}

export function buildDeviceSyncPlan(
  state: DeviceWorkspace,
  remoteValue: WorkspaceSnapshot | DeviceWorkspace,
  syncId = crypto.randomUUID(),
  idFactory: () => string = () => crypto.randomUUID(),
  createdAt = new Date().toISOString(),
): DeviceSyncPlan {
  const local = workspaceSnapshot(state);
  const remote = workspaceSnapshot(remoteValue);
  const idMap = { ...(state.sync.pending?.idMap ?? {}) };
  for (const collection of collections) {
    for (const item of local[collection]) {
      if (item.id.startsWith('device-') && !idMap[item.id]) idMap[item.id] = idFactory();
    }
  }
  const remappedLocal = remapSnapshot(local, idMap);
  const effectiveBase = workspaceSnapshot(state.sync.base);
  // Successful steps of an earlier attempt are now common history. Comparing
  // new edits against the pre-upload base would score the same work twice and
  // could discard a smaller follow-up edit after a partial network failure.
  state.sync.pending?.operations.forEach((operation, index) => {
    const remoteItem = remote[operation.collection].find(item => itemKey(operation.collection, item) === operation.itemId);
    const applied = index < state.sync.pending!.cursor
      || (operation.action === 'upsert' && same(remoteItem, operation.value));
    if (!applied) return;
    const remaining = effectiveBase[operation.collection].filter(item => itemKey(operation.collection, item) !== operation.itemId);
    if (operation.action === 'upsert' && operation.value) remaining.push(structuredClone(operation.value) as never);
    effectiveBase[operation.collection] = remaining as never;
  });
  const { workspace: desired, conflicts } = reconcileWorkspace(effectiveBase, remappedLocal, remote, syncId, createdAt);
  const operations: DeviceSyncOperation[] = [];
  const legacyFolderDeletes: DeviceSyncOperation[] = [];
  const sharedFolderOperations: DeviceSyncOperation[] = [];
  for (const collection of operationOrder) {
    const writes = collection === 'workspaceFolders' ? sharedFolderOperations : operations;
    const desiredMap = new Map(desired[collection].map(item => [itemKey(collection, item), item]));
    const remoteMap = new Map(remote[collection].map(item => [itemKey(collection, item), item]));
    for (const id of [...new Set([...remoteMap.keys(), ...desiredMap.keys()])]) {
      const target = desiredMap.get(id), current = remoteMap.get(id);
      if (!target && current) {
        // Complete any shared-folder assignment before removing the original folder.
        const queue = collection === 'noteFolders' || collection === 'canvasFolders' ? legacyFolderDeletes : writes;
        queue.push({ id: `${syncId}:${collection}:${id}:delete`, collection, action: 'delete', itemId: id, remote: structuredClone(current) });
      } else if (target && (!current || !same(target, current))) {
        writes.push({ id: `${syncId}:${collection}:${id}:upsert`, collection, action: 'upsert', itemId: id, value: structuredClone(target), remote: current ? structuredClone(current) : undefined });
      }
    }
  }
  const desiredDepths = folderDepths(desired.workspaceFolders);
  const remoteDepths = folderDepths(remote.workspaceFolders);
  const upserts = sharedFolderOperations.filter(operation => operation.action === 'upsert');
  const deletes = sharedFolderOperations.filter(operation => operation.action === 'delete');
  upserts.sort((a, b) => desiredDepths.get(a.itemId)! - desiredDepths.get(b.itemId)!);
  deletes.sort((a, b) => remoteDepths.get(b.itemId)! - remoteDepths.get(a.itemId)!);
  return { id: syncId, createdAt, cursor: 0, idMap, desired, operations: [...operations, ...upserts, ...deletes, ...legacyFolderDeletes], conflicts };
}
