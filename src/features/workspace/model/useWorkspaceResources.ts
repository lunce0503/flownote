import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { getNoteFolders, getNoteSummaries } from '@/entities/blog';
import { getCanvasDocuments, getCanvasFolders } from '@/entities/canvas';
import { getAuthUser } from '@/shared/api';
import { isDeviceModeTransitioning, isDeviceOnly } from '@/shared/lib/deviceMode';
import { subscribeSyncEvents } from '@/shared/lib/sync';
import { getSharedFolders, type SharedFolder } from './folders';
import { useWorkspaceTabs } from './tabs';
import { unifiedFolders } from './unifiedFolders';

export type WorkspaceResource = {
  id: string;
  title: string;
  kind: 'note' | 'canvas' | 'pdf';
  path: string;
  updatedAt: string;
};

type ListBooks = (owner: string) => Promise<{ id: string; title: string; createdAt: string }[]>;

type WorkspaceLists = {
  canvases: Awaited<ReturnType<typeof getCanvasDocuments>>;
  notes: Awaited<ReturnType<typeof getNoteSummaries>>;
  canvasFolders: Awaited<ReturnType<typeof getCanvasFolders>>;
  noteFolders: Awaited<ReturnType<typeof getNoteFolders>>;
  sharedFolders: SharedFolder[];
};

const emptyLists: WorkspaceLists = { canvases: [], notes: [], canvasFolders: [], noteFolders: [], sharedFolders: [] };
const emptyFiles: WorkspaceResource[] = [];
const emptyFolders: SharedFolder[] = [];

export type WorkspaceResourcesData = {
  files: WorkspaceResource[];
  folders: SharedFolder[];
  loading: boolean;
  error: string;
  reload: () => void;
};

// The library resolves local metadata first, then announces cloud updates separately.
export function useWorkspaceBooks(enabled: boolean, listBooks: ListBooks) {
  const owner = getAuthUser()?.id;
  const account = owner ? `${owner}:${isDeviceOnly()}` : '';
  const [library, setLibrary] = useState<{ account: string; files: WorkspaceResource[]; failed: boolean }>();
  const [retry, setRetry] = useState(0);
  const reload = useCallback(() => setRetry(attempt => attempt + 1), []);

  useEffect(() => {
    if (!enabled || !owner || isDeviceModeTransitioning()) return;
    let active = true;
    let version = 0;
    let timer = 0;
    const current = (id: number) => active && version === id && getAuthUser()?.id === owner && !isDeviceModeTransitioning();
    const load = async () => {
      if (!current(version)) return;
      const id = ++version;
      try {
        const books = await listBooks(owner);
        if (!current(id)) return;
        const files = books.map<WorkspaceResource>(book => ({
          id: book.id, title: book.title, kind: 'pdf', path: `/canvas/pdf/${encodeURIComponent(book.id)}`, updatedAt: book.createdAt,
        }));
        setLibrary(previous => previous?.account === account && !previous.failed && previous.files.length === files.length &&
          previous.files.every((file, index) => file.id === files[index].id && file.title === files[index].title && file.updatedAt === files[index].updatedAt)
          ? previous : { account, files, failed: false });
      } catch {
        if (current(id)) setLibrary(previous => ({ account, files: previous?.account === account ? previous.files : emptyFiles, failed: true }));
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 120);
    };
    const stop = () => { active = false; window.clearTimeout(timer); };
    const changeMode = () => { stop(); setLibrary(undefined); };
    window.addEventListener('focus', schedule);
    window.addEventListener('flownote-library-changed', schedule);
    window.addEventListener('flownote-device-mode-changing', changeMode);
    schedule();
    return () => {
      stop();
      window.removeEventListener('focus', schedule);
      window.removeEventListener('flownote-library-changed', schedule);
      window.removeEventListener('flownote-device-mode-changing', changeMode);
    };
  }, [account, enabled, listBooks, owner, retry]);

  return {
    files: enabled && library?.account === account ? library.files : emptyFiles,
    loading: Boolean(enabled && owner && library?.account !== account),
    error: enabled && library?.account === account && library.failed ? '책장 목록을 불러오지 못했습니다.' : '',
    reload,
  };
}

export function useWorkspaceResources(enabled: boolean, listBooks: ListBooks): WorkspaceResourcesData {
  const owner = getAuthUser()?.id;
  const deviceOnly = isDeviceOnly();
  const account = owner ? `${owner}:${deviceOnly}` : '';
  const { pathname } = useLocation();
  const [workspace, setWorkspace] = useState<{ account: string; lists: WorkspaceLists; failed: boolean }>();
  const { files: pdfs, loading: booksLoading, error: bookError, reload: reloadBooks } = useWorkspaceBooks(enabled, listBooks);
  const [retry, setRetry] = useState(0);
  const reload = useCallback(() => {
    setRetry(attempt => attempt + 1);
    reloadBooks();
  }, [reloadBooks]);
  const activeTitle = useWorkspaceTabs()?.tabs.find(tab => tab.path === pathname)?.title;

  useEffect(() => {
    if (!enabled || !owner || isDeviceModeTransitioning()) return;
    let active = true;
    let request: AbortController | undefined;
    let timer = 0;
    const authorized = () => active && getAuthUser()?.id === owner && !isDeviceModeTransitioning();
    const load = async () => {
      if (!authorized()) return;
      request?.abort();
      const current = new AbortController();
      request = current;
      const [canvases, notes, canvasFolders, noteFolders, sharedFolders] = await Promise.allSettled([
        getCanvasDocuments(), getNoteSummaries(current.signal), getCanvasFolders(), getNoteFolders(), getSharedFolders(),
      ]);
      if (!authorized() || current.signal.aborted) return;
      setWorkspace(previous => {
        const prior = previous?.account === account ? previous.lists : emptyLists;
        return { account, failed: [canvases, notes, canvasFolders, noteFolders, sharedFolders].some(result => result.status === 'rejected'), lists: {
          canvases: canvases.status === 'fulfilled' ? canvases.value : prior.canvases,
          notes: notes.status === 'fulfilled' ? notes.value : prior.notes,
          canvasFolders: canvasFolders.status === 'fulfilled' ? canvasFolders.value : prior.canvasFolders,
          noteFolders: noteFolders.status === 'fulfilled' ? noteFolders.value : prior.noteFolders,
          sharedFolders: sharedFolders.status === 'fulfilled' ? sharedFolders.value : prior.sharedFolders,
        } };
      });
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 120);
    };
    const stop = () => {
      active = false;
      window.clearTimeout(timer);
      request?.abort();
    };
    const changeMode = () => { stop(); setWorkspace(undefined); };
    const unsubscribe = subscribeSyncEvents(({ resource }) => {
      if (resource === 'notes' || resource === 'canvas' || resource === 'all') schedule();
    });
    window.addEventListener('focus', schedule);
    window.addEventListener('flownote-device-mode-changing', changeMode);
    schedule();
    return () => {
      stop();
      unsubscribe();
      window.removeEventListener('focus', schedule);
      window.removeEventListener('flownote-device-mode-changing', changeMode);
    };
  }, [account, enabled, owner, pathname, retry]);

  const lists = workspace?.account === account ? workspace.lists : emptyLists;
  const folders = useMemo(() => owner && enabled
    ? [...new Map(unifiedFolders(owner, lists.sharedFolders, lists.noteFolders, lists.canvasFolders).map(folder => [folder.id, folder])).values()]
    : emptyFolders, [enabled, lists, owner]);
  const files = useMemo(() => {
    if (!enabled || !owner) return emptyFiles;
    const entries = [...pdfs,
      ...lists.notes.map<WorkspaceResource>(note => ({ id: note.id, title: note.title, kind: 'note', path: `/blog/${encodeURIComponent(note.id)}`,
        updatedAt: note.updated_at ?? String(note.created_at) })),
      ...lists.canvases.map<WorkspaceResource>(canvas => ({ id: canvas.id, title: canvas.title, kind: 'canvas', path: `/canvas/${encodeURIComponent(canvas.id)}`,
        updatedAt: canvas.updated_at ?? canvas.created_at ?? '' })),
    ];
    entries.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
      || a.title.localeCompare(b.title, 'ko') || a.path.localeCompare(b.path));
    const seen = new Set<string>();
    return entries.filter(file => {
      if (seen.has(file.path)) return false;
      seen.add(file.path);
      return true;
    }).map(file => file.path === pathname && activeTitle && activeTitle !== file.title
      ? { ...file, title: activeTitle } : file);
  }, [activeTitle, enabled, lists, owner, pathname, pdfs]);

  const loading = Boolean(enabled && owner && (workspace?.account !== account || booksLoading));
  const workspaceFailed = workspace?.account === account && workspace.failed;
  const error = !enabled ? '' : workspaceFailed && bookError ? '파일과 책장 목록을 불러오지 못했습니다.'
    : workspaceFailed ? '일부 파일 목록을 불러오지 못했습니다.' : bookError;
  return { files, folders, loading, error, reload };
}
