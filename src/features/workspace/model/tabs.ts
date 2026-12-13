import { createContext, useContext, useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export type WorkspaceCreationKind = 'note' | 'canvas' | 'code';

const kinds = { canvas: 'canvas', blog: 'note', pdf: 'pdf' } as const;
export const labels = { canvas: '캔버스', note: '노트', pdf: 'PDF' };

export function tabKind(path: string) {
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

export function useWorkspaceTabTitle(title?: string) {
  const { pathname } = useLocation();
  const updateTab = useWorkspaceTabs()?.updateTab;
  useEffect(() => { if (title?.trim()) updateTab?.(pathname, { title: title.trim() }); }, [pathname, title, updateTab]);
}
