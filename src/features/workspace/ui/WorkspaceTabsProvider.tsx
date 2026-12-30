import { useCallback, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { WorkspaceRecentSearch, WorkspaceTabs, tabKind, labels, type WorkspaceTab } from '../model/tabs';

function WorkspaceRecentSearchProvider({ children }: { children: ReactNode }) {
  const search = useState('');
  return <WorkspaceRecentSearch.Provider value={search}>{children}</WorkspaceRecentSearch.Provider>;
}

export function WorkspaceTabsProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const [tabs, setTabs] = useState<WorkspaceTab[]>([]);
  const updateTab = useCallback((path: string, details: Partial<Pick<WorkspaceTab, 'title' | 'page'>>) => {
    const kind = tabKind(path);
    if (!kind) return;
    setTabs(current => {
      const tab = current.find(item => item.path === path);
      if (!tab) return [...current, { path, kind, title: labels[kind], ...details }];
      if ((details.title === undefined || tab.title === details.title) && (details.page === undefined || tab.page === details.page)) return current;
      return current.map(item => item === tab ? { ...item, ...details } : item);
    });
  }, []);
  const removeTab = useCallback((path: string) => setTabs(current => current.filter(tab => tab.path !== path)), []);
  const [previousPath, setPreviousPath] = useState<string>();
  if (previousPath !== pathname) {
    setPreviousPath(pathname);
    const kind = tabKind(pathname);
    if (kind && !tabs.some(tab => tab.path === pathname)) setTabs([...tabs, { path: pathname, kind, title: labels[kind] }]);
  }
  return <WorkspaceTabs.Provider value={{ tabs, updateTab, removeTab }}>
    <WorkspaceRecentSearchProvider>{children}</WorkspaceRecentSearchProvider>
  </WorkspaceTabs.Provider>;
}

