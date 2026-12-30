import { createContext, useContext, useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export type WorkspaceCreationKind = 'note' | 'canvas' | 'code';
export const WORKSPACE_TERMINAL_PATH = '/canvas/tools/terminal';

const kinds = { canvas: 'canvas', blog: 'note', pdf: 'pdf' } as const;
export const labels = { canvas: '캔버스', note: '노트', pdf: 'PDF', terminal: '원격 터미널' };

export function tabKind(path: string): keyof typeof labels | undefined {
  if (path === WORKSPACE_TERMINAL_PATH) return 'terminal';
  const match = /^\/(canvas\/pdf|canvas|blog)\/[^/]+$/.exec(path);
  if (!match) return undefined;
  const route = match[1] === 'canvas/pdf' ? 'pdf' : match[1] as 'canvas' | 'blog';
  return kinds[route];
}

export type WorkspaceTab = { path: string; title: string; kind: keyof typeof labels; page?: number };

export const WorkspaceTabs = createContext<{
  tabs: WorkspaceTab[];
  updateTab: (path: string, details: Partial<Pick<WorkspaceTab, 'title' | 'page'>>) => void;
  removeTab: (path: string) => void;
} | null>(null);

export const useWorkspaceTabs = () => useContext(WorkspaceTabs);

export const WorkspaceRecentSearch = createContext<[string, (search: string) => void] | null>(null);

export function useWorkspaceRecentSearch() {
  const search = useContext(WorkspaceRecentSearch);
  if (!search) throw new Error('WorkspaceRecentSearch must be used inside WorkspaceTabsProvider');
  return search;
}

export function useWorkspaceTabTitle(title?: string) {
  const { pathname } = useLocation();
  const updateTab = useWorkspaceTabs()?.updateTab;
  useEffect(() => { if (title?.trim()) updateTab?.(pathname, { title: title.trim() }); }, [pathname, title, updateTab]);
}
