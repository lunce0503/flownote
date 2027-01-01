import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Ellipsis, LogOut, Moon, PanelLeft, PanelRight, Settings, Star, Sun, X } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { listBooks } from '@/features/library';
import { useTheme } from '@/features/theme';
import { WorkspaceResources, useWorkspaceResources, WorkspaceTabBar, type WorkspaceTab } from '@/features/workspace';
import { isDesktopApp, isInstalledApp } from '@/shared/lib/androidApp';
import { useLocalStorageStringSet } from '@/shared/lib/useLocalStorageStringSet';
import WorkspaceSidebar from '@/widgets/WorkspaceChrome/WorkspaceSidebar';
import { WorkspaceChromeContext, type WorkspaceResourcesData } from '@/widgets/WorkspaceChrome/context';
import { isCapabilityVisibleInNavigation } from './capabilityManifest';
import '@/shared/styles/workspace.css';
import './workspace-frame.css';

const emptyResources: WorkspaceResourcesData = {
  files: [], folders: [], loading: true, error: '', reload: () => {},
};

function useCompactPanel(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

function keepPanelFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab') return;
  const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
    'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), summary, [tabindex="0"]',
  )].filter(element => element.tabIndex >= 0 && element.getClientRects().length && !element.closest('[hidden], [inert]'));
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first && last) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last && first) {
    event.preventDefault();
    first.focus();
  }
}

function WorkspaceProfile() {
  const { user, logout } = useAuth();
  const menu = useRef<HTMLDetailsElement>(null);
  const [error, setError] = useState('');
  return <details ref={menu} className="fot-workspace-profile" onKeyDown={event => {
    if (event.key !== 'Escape' || !menu.current?.open) return;
    event.stopPropagation();
    menu.current.open = false;
    menu.current.querySelector('summary')?.focus();
  }}>
    <summary aria-label={user?.nickname || '계정'} title={user?.nickname || '계정'}><Ellipsis size={19} /></summary>
    <div role="menu" aria-label="계정">
      <Link to="/settings" role="menuitem" onClick={() => { if (menu.current) menu.current.open = false; }}><Settings size={16} />설정</Link>
      {!isInstalledApp && <Link to="/social" role="menuitem" onClick={() => { if (menu.current) menu.current.open = false; }}>소셜</Link>}
      {user?.role === 'ADMIN' && <>
        <Link to="/admin/canvas" role="menuitem">운영 진단</Link>
        <Link to="/admin/feedback" role="menuitem">피드백 관리</Link>
      </>}
      <button type="button" role="menuitem" onClick={() => {
        void logout().catch(() => setError('로그아웃하지 못했습니다. 다시 시도해 주세요.'));
      }}><LogOut size={16} />로그아웃</button>
      {error && <p role="alert">{error}</p>}
    </div>
  </details>;
}

export default function WorkspaceFrame({ children, activeTab, fullscreen, owner }: {
  children: ReactNode;
  activeTab?: WorkspaceTab;
  fullscreen: boolean;
  owner: string;
}) {
  const { pathname } = useLocation();
  const dashboard = /^\/canvas\/*$/.test(pathname);
  const standalonePdf = pathname.startsWith('/canvas/pdf/');
  const canvas = /^\/canvas\/[^/]+\/?$/.test(pathname);
  const compactLeft = useCompactPanel('(max-width: 850px)') || isDesktopApp;
  const editor = useRef<HTMLDivElement>(null);
  const [splitPdf, setSplitPdf] = useState(false);
  useEffect(() => {
    const container = editor.current;
    if (!canvas || !container) return;
    const update = () => setSplitPdf(!!container.querySelector('.canvas-pdf-reader'));
    const observer = new MutationObserver(update);
    observer.observe(container, { childList: true, subtree: true });
    update();
    return () => observer.disconnect();
  }, [canvas]);
  const compactRight = useCompactPanel('(max-width: 1120px)');
  const [desktopSidebar, setDesktopSidebar] = useState(true);
  const [mobileSidebar, setMobileSidebar] = useState(false);
  const setLeftPreference = compactLeft ? setMobileSidebar : setDesktopSidebar;
  const [rightRoute, setRightRoute] = useState<string>();
  const rightOpen = rightRoute === pathname && !fullscreen && !(standalonePdf && isInstalledApp);
  const leftOpen = !(canvas && splitPdf) && (compactLeft ? mobileSidebar && !rightOpen : desktopSidebar) && !dashboard && !standalonePdf && !fullscreen;
  const leftOverlay = compactLeft && leftOpen;
  const rightOverlay = compactRight && rightOpen;
  const leftTrigger = useRef<HTMLButtonElement>(null);
  const rightTrigger = useRef<HTMLButtonElement>(null);
  const leftClose = useRef<HTMLButtonElement>(null);
  const rightPanel = useRef<HTMLElement>(null);
  const [dashboardResources, publishList] = useState<WorkspaceResourcesData | null>(null);
  const sharedResources = useWorkspaceResources(!dashboard && (leftOpen || rightOpen), listBooks);
  const resources = dashboard ? dashboardResources ?? emptyResources : sharedResources;
  const [favorites, setFavorites] = useLocalStorageStringSet('flownote.workspace.favorites:' + owner);
  const { theme, setTheme } = useTheme();
  const ThemeIcon = theme === 'dark' ? Sun : Moon;

  const restoreFocus = useRef<HTMLButtonElement | null>(null);
  const closeLeft = () => {
    setLeftPreference(false);
    restoreFocus.current = leftTrigger.current;
  };
  const closeRight = () => {
    setRightRoute(undefined);
    restoreFocus.current = rightTrigger.current;
  };
  useEffect(() => {
    if (!leftOverlay && !rightOverlay && restoreFocus.current) {
      restoreFocus.current.focus();
      restoreFocus.current = null;
    }
  }, [leftOpen, rightOpen, leftOverlay, rightOverlay]);
  useEffect(() => {
    if (leftOverlay) leftClose.current?.focus();
  }, [leftOverlay]);
  useEffect(() => {
    if (rightOpen) rightPanel.current?.querySelector<HTMLElement>('[data-workspace-resource-close]')?.focus();
  }, [rightOpen, rightOverlay]);

  const headerActions = <>
    {!isInstalledApp && <button className="fot-chrome-button" type="button" aria-label={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
      title={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><ThemeIcon size={17} /></button>}
    {activeTab && !standalonePdf && activeTab.kind !== 'terminal' && <button className="fot-chrome-button fot-favorite-trigger" type="button" aria-label="즐겨찾기"
      aria-pressed={favorites.has(activeTab.path)} title="즐겨찾기" onClick={() => setFavorites(current => {
        const next = new Set(current);
        if (next.has(activeTab.path)) next.delete(activeTab.path);
        else next.add(activeTab.path);
        return next;
      })}><Star size={17} /></button>}
    <WorkspaceProfile />
    {!(standalonePdf && isInstalledApp) && <button className="fot-chrome-button fot-resources-trigger" ref={rightTrigger} type="button"
      aria-label="자료" aria-expanded={rightOpen} aria-controls={rightOpen ? 'fot-workspace-resources' : undefined} onClick={() => {
        if (rightOpen) closeRight();
        else { if (leftOverlay) setLeftPreference(false); setRightRoute(pathname); }
      }}><PanelRight size={17} /><span>자료</span></button>}
  </>;

  return <WorkspaceChromeContext.Provider value={{ headerActions, resourcesOpen: rightOpen, publishList, favorites, isCapabilityVisible: isCapabilityVisibleInNavigation }}>
    <div className="workspace-tabs-layout fot-workspace-frame workspace-surface" data-dashboard={dashboard} data-pdf={standalonePdf}
      data-fullscreen={fullscreen} data-left-open={leftOpen} data-left-overlay={leftOverlay} data-right-open={rightOpen} data-right-overlay={rightOverlay}>
      {leftOpen && <aside inert={rightOverlay} id="fot-workspace-navigation" className="fot-workspace-sidebar" aria-label="작업 공간 탐색"
        role={leftOverlay ? 'dialog' : undefined} aria-modal={leftOverlay || undefined}
        onKeyDown={event => {
          if (event.key === 'Escape') { event.stopPropagation(); closeLeft(); }
          else if (leftOverlay) keepPanelFocus(event);
        }}>
        {leftOverlay && <button ref={leftClose} className="fot-chrome-button fot-left-close" type="button" aria-label="탐색 닫기" onClick={closeLeft}><X size={18} /></button>}
        <WorkspaceSidebar resources={resources} close={() => { if (leftOverlay) setLeftPreference(false); }} />
      </aside>}
      <div className="fot-workspace-main" inert={leftOverlay || rightOverlay}>
        {!dashboard && !fullscreen && !(standalonePdf && isInstalledApp) && <div className="fot-workspace-header" data-app-header={!isInstalledApp || undefined}>
          {!standalonePdf && !(canvas && splitPdf) && <button ref={leftTrigger} className="fot-chrome-button fot-explorer-trigger" type="button" aria-label="작업 공간 탐색"
            aria-expanded={leftOpen} aria-controls={leftOpen ? 'fot-workspace-navigation' : undefined} onClick={() => setLeftPreference(!leftOpen)}><PanelLeft size={18} /></button>}
          <div className="fot-workspace-path">
            <Link to="/canvas">내 작업 공간</Link>
            {activeTab && <><ChevronRight size={14} aria-hidden="true" /><span title={activeTab.title}>{activeTab.title}</span></>}
          </div>
          {headerActions}
        </div>}
        {!dashboard && <WorkspaceTabBar trailing={canvas ? <div id="workspace-canvas-actions" /> : undefined} />}
        <div ref={editor} id="workspace-tab-panel" role={activeTab ? 'tabpanel' : undefined} aria-labelledby={activeTab ? `workspace-tab-${activeTab.path}` : undefined}>{children}</div>
      </div>
      {(leftOverlay || rightOverlay) && <div className="fot-workspace-shield" aria-hidden="true" onClick={rightOverlay ? closeRight : closeLeft} />}
      {rightOpen && <aside id="fot-workspace-resources" ref={rightPanel} className="fot-workspace-resources" aria-label="자료 패널"
        role={rightOverlay ? 'dialog' : undefined} aria-modal={rightOverlay || undefined} onKeyDown={event => {
          if (!event.defaultPrevented && event.key === 'Escape') { event.stopPropagation(); closeRight(); }
          else if (rightOverlay && !event.defaultPrevented) keepPanelFocus(event);
        }}>
        <WorkspaceResources resources={resources} onClose={closeRight} />
      </aside>}
    </div>
  </WorkspaceChromeContext.Provider>;
}
