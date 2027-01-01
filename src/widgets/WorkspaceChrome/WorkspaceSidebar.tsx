import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Clock3, FileText, Files, Folder, Palette, Settings, Sparkles } from 'lucide-react';
import { LibraryIcon, PlannerIcon } from '@/shared/ui/featureIcons';
import { useAuth } from '@/features/auth';
import { useWorkspaceChrome, type WorkspaceResourceFile, type WorkspaceResourcesData } from './context';

export function WorkspaceSidebarNavigation({ children, close, showRecent = false }: { children?: ReactNode; close?: () => void; showRecent?: boolean }) {
  const { isCapabilityVisible } = useWorkspaceChrome()!;
  return <>
    <div className="fot-sidebar-brand">
      <Link to="/" aria-label="FOT 홈" onClick={close}>
        <svg viewBox="0 0 28 28" width="25" height="25" fill="none" aria-hidden="true">
          <path fill="#75d6ab" d="M2 6a4 4 0 0 1 4-4h20l-5 6H8v5l-6 7z" />
          <path fill="#4da97e" d="M2 23l10-12h9l-5 6h-3l-7 9H2z" />
        </svg>
        FOT
      </Link>
      {children}
    </div>
    <nav className="fot-sidebar-navigation" aria-label="작업 공간 기능">
      {showRecent && <Link to="/canvas" state={{ workspaceLocation: 'recent' }} onClick={close}><Clock3 size={17} />최근 항목</Link>}
      {isCapabilityVisible('library') && <Link to="/library" onClick={close}><LibraryIcon size={17} />책장</Link>}
      {isCapabilityVisible('planner') && <Link to="/planner" onClick={close}><PlannerIcon size={17} />플래너</Link>}
      {isCapabilityVisible('agent') && <Link to="/agent" onClick={close}><Sparkles size={17} />AI 에이전트</Link>}
    </nav>
  </>;
}

export function WorkspaceSidebarAccount() {
  const { user } = useAuth();
  return <Link className="fot-sidebar-account" to="/settings">
    <span className="fot-avatar" aria-hidden="true">{user?.nickname?.trim().charAt(0) || 'F'}</span>
    <span>{user?.nickname || '설정'}</span>
    <Settings size={17} aria-hidden="true" />
  </Link>;
}

function FileLinks({ files, close }: { files: WorkspaceResourceFile[]; close?: () => void }) {
  const { pathname } = useLocation();
  return files.map(file => {
    const Icon = file.kind === 'pdf' ? LibraryIcon : file.kind === 'canvas' ? Palette : FileText;
    return <Link className="fot-sidebar-file" key={file.path} to={file.path} data-kind={file.kind}
      aria-current={pathname === file.path ? 'page' : undefined} onClick={close}>
      <Icon size={16} aria-hidden="true" /><span>{file.title}</span>
    </Link>;
  });
}

export function WorkspaceFavorites({ files, close }: { files: WorkspaceResourceFile[]; close?: () => void }) {
  const { favorites } = useWorkspaceChrome()!;
  const saved = files.filter(file => favorites.has(file.path));
  return <section className="fot-sidebar-section" aria-label="즐겨찾기">
    <h2>즐겨찾기</h2>
    {saved.length > 0 ? <FileLinks files={saved} close={close} /> : <p>즐겨찾기한 파일이 없습니다.</p>}
  </section>;
}

export default function WorkspaceSidebar({ resources, close }: { resources: WorkspaceResourcesData; close: () => void }) {
  const { pathname } = useLocation();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const { files, folders, loading, error, reload } = resources;
  const folderIds = new Set(folders.map(folder => folder.id));

  const renderFolders = (parent: string | null, ancestors: ReadonlySet<string>): ReactNode => folders
    .filter(folder => {
      const folderParent = folder.parent_id && folderIds.has(folder.parent_id) ? folder.parent_id : null;
      return folderParent === parent && !ancestors.has(folder.id);
    })
    .map(folder => {
      const members = files.filter(file => file.kind === 'note' ? folder.note_ids.includes(file.id)
        : file.kind === 'canvas' && folder.canvas_ids.includes(file.id));
      const open = expanded[folder.id] ?? members.some(file => file.path === pathname);
      return <div className="fot-sidebar-folder" key={folder.id}>
        <button type="button" aria-expanded={open} onClick={() => setExpanded(current => ({ ...current, [folder.id]: !open }))}>
          <Folder size={17} aria-hidden="true" /><span>{folder.name}</span><ChevronRight size={14} aria-hidden="true" />
        </button>
        {open && <div className="fot-sidebar-folder-items">
          {renderFolders(folder.id, new Set([...ancestors, folder.id]))}
          <FileLinks files={members} close={close} />
          {!members.length && !folders.some(child => child.parent_id === folder.id) && <p>빈 폴더</p>}
        </div>}
      </div>;
    });

  return <>
    <WorkspaceSidebarNavigation close={close} showRecent />
    <section className="fot-sidebar-section" aria-label="작업 공간 자료">
      <h2>작업 공간</h2>
      <Link className="fot-sidebar-file" to="/canvas" state={{ workspaceLocation: 'all' }} onClick={close}><Files size={17} />모든 파일</Link>
      <Link className="fot-sidebar-file" to="/canvas" state={{ workspaceLocation: 'unfiled' }} onClick={close}><Folder size={17} />미분류</Link>
      {loading && <p role="status">자료를 불러오는 중…</p>}
      {error && <p role="alert">{error} <button type="button" onClick={reload}>다시 시도</button></p>}
      {renderFolders(null, new Set())}
      <FileLinks files={files.slice(0, 6)} close={close} />
    </section>
    <WorkspaceFavorites files={files} close={close} />
    <WorkspaceSidebarAccount />
  </>;
}
