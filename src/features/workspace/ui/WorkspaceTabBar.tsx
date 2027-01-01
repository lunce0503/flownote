import { BookOpen, FileCode2, FileText, Palette, Plus, Terminal, X } from 'lucide-react';
import { memo, useEffect, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useWorkspaceTabs, WORKSPACE_TERMINAL_PATH, type WorkspaceCreationKind } from '../model/tabs';
import WorkspaceActionMenu from './WorkspaceActionMenu';
import './workspace-tabs.css';

const icons = { canvas: Palette, note: FileText, pdf: BookOpen, terminal: Terminal };
const creationTypes = [
  { kind: 'note', label: '새 노트', Icon: FileText },
  { kind: 'canvas', label: '새 캔버스', Icon: Palette },
  { kind: 'code', label: '새 코드 파일', Icon: FileCode2 },
] as const;

const WorkspaceTabBar = memo(function WorkspaceTabBar({ trailing }: { trailing?: ReactNode }) {
  const workspace = useWorkspaceTabs();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const activeButton = useRef<HTMLButtonElement>(null);
  const tabList = useRef<HTMLDivElement>(null);
  const focusNextTab = useRef(false);
  const active = workspace?.tabs.find(tab => tab.path === pathname);
  useEffect(() => {
    activeButton.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focusNextTab.current) {
      (activeButton.current ?? tabList.current)?.focus({ preventScroll: true });
      focusNextTab.current = false;
    }
  }, [pathname]);
  if (!workspace) return null;
  const { tabs, removeTab } = workspace;
  const select = (path: string) => { if (path !== pathname) navigate(path); };
  const create = (kind: WorkspaceCreationKind) => {
    const inExplorer = pathname === '/canvas' || pathname === '/blog';
    navigate(inExplorer ? pathname : '/canvas', { replace: inExplorer, state: { workspaceCreate: kind } });
  };
  const close = (path: string) => {
    if (path === pathname) {
      const index = tabs.findIndex(tab => tab.path === path);
      focusNextTab.current = true;
      navigate((tabs[index + 1] ?? tabs[index - 1])?.path ?? '/canvas', { replace: true });
    }
    removeTab(path);
  };

  return <div className="workspace-tab-bar workspace-surface">
    <div ref={tabList} className="workspace-tab-scroll" role="tablist" tabIndex={-1} aria-label="작업 공간 탭" onKeyDown={event => {
      const index = tabs.findIndex(tab => tab.path === pathname);
      if (!tabs.length || (event.target as HTMLElement).getAttribute('role') !== 'tab') return;
      const targets = { ArrowLeft: (index - 1 + tabs.length) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 };
      if (event.key === 'Delete' && active) { event.preventDefault(); close(active.path); return; }
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      const target = tabs[targets[event.key as keyof typeof targets]];
      if (target && target.path !== pathname) { focusNextTab.current = true; select(target.path); }
    }}>
      {tabs.map(tab => {
        const Icon = icons[tab.kind];
        const selected = tab.path === pathname;
        return <div key={tab.path} role="presentation" className="workspace-tab" data-active={selected} data-kind={tab.kind}>
          <button ref={selected ? activeButton : undefined} type="button" id={`workspace-tab-${tab.path}`} role="tab"
            aria-controls={selected ? 'workspace-tab-panel' : undefined} aria-selected={selected} tabIndex={selected || (!active && tab === tabs[0]) ? 0 : -1}
            onClick={() => select(tab.path)} onAuxClick={event => { if (event.button === 1) close(tab.path); }} title={tab.title}>
            <Icon size={16} aria-hidden="true" /><span>{tab.title}</span>
          </button>
          <button className="workspace-tab-close" type="button" aria-label={`${tab.title} 탭 닫기`} tabIndex={selected ? 0 : -1} onClick={() => close(tab.path)}><X size={15} /></button>
        </div>;
      })}
    </div>
    <WorkspaceActionMenu label="탭 추가" triggerClassName="workspace-tab-action" icon={<Plus size={18} aria-hidden="true" />}
      actions={[
        ...creationTypes.map(({ kind, label, Icon }) => ({ label, icon: <Icon size={16} aria-hidden="true" />, run: () => create(kind) })),
        { label: '책장에서 PDF 열기', icon: <BookOpen size={16} aria-hidden="true" />, run: () => select('/library') },
        { label: '원격 터미널', icon: <Terminal size={16} aria-hidden="true" />, run: () => select(WORKSPACE_TERMINAL_PATH) },
      ]} />
    {trailing && <div className="workspace-tab-trailing">{trailing}</div>}
  </div>;
});

export default WorkspaceTabBar;
