import { BookOpen, ChevronDown, ChevronRight, Files, FileText, Folder, FolderOpen, List, PenTool, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { SharedFolder } from '../model/folders';
import type { WorkspaceResource, WorkspaceResourcesData } from '../model/useWorkspaceResources';
import './WorkspaceResources.css';

const resourceIcons = { note: FileText, canvas: PenTool, pdf: BookOpen };
const resourceNames = { note: '노트', canvas: '캔버스', pdf: 'PDF' };
const titleOf = (file: WorkspaceResource) => file.title.trim() || '제목 없음';

type ResourceBranch = {
  id: string;
  name: string;
  branches: ResourceBranch[];
  files: WorkspaceResource[];
  active: boolean;
};

function append<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function getTree(folders: SharedFolder[], files: WorkspaceResource[], pathname: string, filtered: boolean) {
  const folderIds = new Set(folders.map(folder => folder.id));
  const childrenByParent = new Map<string | null, SharedFolder[]>();
  const folderByFile = new Map<string, string[]>();
  const filesByFolder = new Map<string, WorkspaceResource[]>();
  for (const folder of folders) {
    const parent = folder.parent_id && folderIds.has(folder.parent_id) ? folder.parent_id : null;
    append(childrenByParent, parent, folder);
    const keys = [...folder.note_ids.map(id => `note:${id}`), ...folder.canvas_ids.map(id => `canvas:${id}`)];
    for (const key of keys) append(folderByFile, key, folder.id);
  }
  const unfiled: WorkspaceResource[] = [];
  const pdfs: WorkspaceResource[] = [];
  for (const file of files) {
    if (file.kind === 'pdf') { pdfs.push(file); continue; }
    const memberships = folderByFile.get(`${file.kind}:${file.id}`);
    if (!memberships) { unfiled.push(file); continue; }
    for (const id of memberships) append(filesByFolder, id, file);
  }

  const remaining = new Set(folderIds);
  const buildBranch = (folder: SharedFolder): ResourceBranch[] => {
    if (!remaining.delete(folder.id)) return [];
    const branches = (childrenByParent.get(folder.id) ?? []).flatMap(buildBranch);
    const items = filesByFolder.get(folder.id) ?? [];
    if (filtered && !items.length && !branches.length) return [];
    return [{ id: folder.id, name: folder.name, branches, files: items,
      active: items.some(file => file.path === pathname) || branches.some(branch => branch.active) }];
  };
  const branches = (childrenByParent.get(null) ?? []).flatMap(buildBranch);
  // Keep documents accessible even if an older hierarchy contains a loop.
  for (const folder of folders) if (remaining.has(folder.id)) branches.push(...buildBranch(folder));
  if (pdfs.length) branches.push({ id: 'library', name: '책장', branches: [], files: pdfs, active: pdfs.some(file => file.path === pathname) });
  return { branches, unfiled };
}

function ResourceLink({ file, selected, onClose }: { file: WorkspaceResource; selected: boolean; onClose: () => void }) {
  const Icon = resourceIcons[file.kind];
  return <li><Link className="workspace-resource-file" to={file.path} aria-current={selected ? 'page' : undefined}
    title={`${titleOf(file)} · ${resourceNames[file.kind]}`} data-kind={file.kind} onClick={event => {
      if (event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) onClose();
    }}>
    <Icon size={16} aria-hidden="true" /><span>{titleOf(file)}</span>
  </Link></li>;
}

function ResourceFolder({ branch, filtered, expanded, toggle, pathname, onClose }: {
  branch: ResourceBranch;
  filtered: boolean;
  expanded: Record<string, boolean>;
  toggle: (id: string, open: boolean) => void;
  pathname: string;
  onClose: () => void;
}) {
  const contentsId = useId();
  const open = expanded[branch.id] ?? (filtered || branch.active);
  const Chevron = open ? ChevronDown : ChevronRight;
  const Icon = branch.id === 'library' ? BookOpen : open ? FolderOpen : Folder;
  return <li>
    <button type="button" className="workspace-resource-folder" aria-expanded={open} aria-controls={contentsId} title={branch.name}
      onClick={() => toggle(branch.id, !open)}>
      <Chevron size={13} aria-hidden="true" /><Icon size={16} aria-hidden="true" /><span>{branch.name}</span>
    </button>
    <ul className="workspace-resource-children" id={contentsId} hidden={!open}>
      {open && <>
        {branch.branches.map(child => <ResourceFolder key={child.id} branch={child} filtered={filtered} expanded={expanded} toggle={toggle}
          pathname={pathname} onClose={onClose} />)}
        {branch.files.map(file => <ResourceLink key={file.path} file={file} selected={file.path === pathname} onClose={onClose} />)}
        {!branch.branches.length && !branch.files.length && <li className="workspace-resource-empty">빈 폴더</li>}
      </>}
    </ul>
  </li>;
}

function WorkspaceResourceFiles({ resources, pathname, onClose }: {
  resources: WorkspaceResourcesData;
  pathname: string;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | WorkspaceResource['kind']>('all');
  const [sort, setSort] = useState<'recent' | 'title'>('recent');
  const [showFilters, setShowFilters] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const filtersId = useId();
  const search = query.trim().toLocaleLowerCase();
  const filtered = Boolean(search || kind !== 'all');
  const tree = useMemo(() => {
    const matches = resources.files.filter(file => (kind === 'all' || kind === file.kind) && titleOf(file).toLocaleLowerCase().includes(search));
    if (sort === 'title') matches.sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'ko') || a.path.localeCompare(b.path));
    return getTree(resources.folders, matches, pathname, filtered);
  }, [filtered, kind, pathname, resources.files, resources.folders, search, sort]);
  const hasResults = Boolean(tree.branches.length || tree.unfiled.length);
  return <>
    <div className="workspace-resource-search-row">
      <label className="workspace-resource-search"><Search size={16} aria-hidden="true" />
        <input type="search" aria-label="자료 파일 검색" placeholder="파일 검색" value={query} onChange={event => {
          setQuery(event.target.value);
          setExpanded({});
        }} />
      </label>
      <button type="button" className="workspace-resource-filters" aria-label="자료 종류 및 정렬 설정" aria-expanded={showFilters} aria-controls={filtersId}
        title="종류 및 정렬" data-filtered={kind !== 'all' || sort !== 'recent'} onClick={() => setShowFilters(open => !open)}>
        <SlidersHorizontal size={16} aria-hidden="true" />
      </button>
    </div>
    <div className="workspace-resource-options" id={filtersId} hidden={!showFilters}>
      <select aria-label="자료 파일 종류" value={kind} onChange={event => { setKind(event.target.value as typeof kind); setExpanded({}); }}>
        <option value="all">모든 종류</option><option value="note">노트</option><option value="canvas">캔버스</option><option value="pdf">PDF</option>
      </select>
      <select aria-label="자료 파일 정렬" value={sort} onChange={event => setSort(event.target.value as typeof sort)}>
        <option value="recent">수정순</option><option value="title">이름순</option>
      </select>
    </div>
    {resources.loading && <p className="workspace-resource-empty" role="status">파일 목록을 불러오는 중…</p>}
    {resources.error && <div className="workspace-resource-error" role="alert">
      <p>{resources.error}</p><button type="button" onClick={resources.reload}>다시 시도</button>
    </div>}
    {hasResults ? <ul className="workspace-resource-tree">
      {tree.branches.map(branch => <ResourceFolder key={branch.id} branch={branch} filtered={filtered} expanded={expanded}
        toggle={(id, open) => setExpanded(previous => ({ ...previous, [id]: open }))} pathname={pathname} onClose={onClose} />)}
      {tree.unfiled.map(file => <ResourceLink key={file.path} file={file} selected={file.path === pathname} onClose={onClose} />)}
    </ul> : !resources.loading && !resources.error && <p className="workspace-resource-empty" role="status">
      {filtered ? '검색 결과가 없습니다.' : '표시할 파일이 없습니다.'}
    </p>}
  </>;
}

type Heading = { element: HTMLElement; title: string; level: number };

function WorkspaceOutline({ pathname, onClose }: { pathname: string; onClose: () => void }) {
  const [headings, setHeadings] = useState<Heading[]>([]);
  useEffect(() => {
    if (!/^\/blog\/[^/]+\/?$/.test(pathname)) return;
    const workspace = document.getElementById('workspace-tab-panel');
    if (!workspace) return;
    let frame = 0;
    const read = () => {
      const note = workspace.querySelector<HTMLElement>('[data-note-id]');
      const title = note?.querySelector<HTMLInputElement>('[data-note-title]');
      const outline: Heading[] = title ? [{ element: title, title: title.value.trim() || '제목 없음', level: 0 }] : [];
      note?.querySelectorAll<HTMLElement>('.note-markdown :is(h1,h2,h3,h4,h5,h6)').forEach(element => {
        const text = element.textContent?.trim();
        if (text && !element.closest('[hidden]')) outline.push({ element, title: text, level: Number(element.tagName[1]) });
      });
      setHeadings(previous => previous.length === outline.length && previous.every((heading, index) => heading.element === outline[index].element
        && heading.title === outline[index].title && heading.level === outline[index].level) ? previous : outline);
    };
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(read);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(workspace, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'value'] });
    workspace.addEventListener('input', schedule);
    schedule();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      workspace.removeEventListener('input', schedule);
    };
  }, [pathname]);
  if (!headings.length) return <p className="workspace-resource-empty">문서 목차가 없습니다.</p>;
  const firstLevel = Math.min(...headings.filter(item => item.level > 0).map(item => item.level));
  return <ol className="workspace-resource-outline">
    {headings.map(({ element, title, level }, index) => <li key={index}>
      <button type="button" title={title} data-document-title={level === 0} className="workspace-resource-heading"
        style={{ '--resource-heading-indent': level === 0 ? 0 : Math.min(4, level - firstLevel + 1) } as CSSProperties} onClick={() => {
          if (window.matchMedia('(max-width: 1120px)').matches) onClose();
          element.scrollIntoView({ block: 'start', inline: 'nearest' });
        }}><span>{title}</span></button>
    </li>)}
  </ol>;
}

export default function WorkspaceResources({ resources, onClose }: { resources: WorkspaceResourcesData; onClose: () => void }) {
  const { pathname } = useLocation();
  const [view, setView] = useState<'files' | 'outline'>('files');
  const id = useId();
  const views = [{ name: 'files', label: '파일', Icon: Files }, { name: 'outline', label: '목차', Icon: List }] as const;

  return <div className="workspace-resource-panel">
    <div className="workspace-resource-header">
      <div role="tablist" aria-label="자료 보기" onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 'files' : event.key === 'End' ? 'outline' : view === 'files' ? 'outline' : 'files';
        setView(next);
        document.getElementById(`${id}-${next}`)?.focus();
      }}>
        {views.map(({ name, label, Icon }) => <button key={name} type="button" role="tab" id={`${id}-${name}`} aria-controls={`${id}-${name}-panel`}
          aria-selected={view === name} tabIndex={view === name ? 0 : -1} onClick={() => setView(name)}>
          <Icon size={16} aria-hidden="true" />{label}
        </button>)}
      </div>
      <button type="button" title="자료 닫기" aria-label="자료 닫기" data-workspace-resource-close onClick={onClose}>
        <X size={17} aria-hidden="true" />
      </button>
    </div>
    <div className="workspace-resource-content" role="tabpanel" id={`${id}-files-panel`} aria-labelledby={`${id}-files`} hidden={view !== 'files'}>
      <WorkspaceResourceFiles resources={resources} pathname={pathname} onClose={onClose} />
    </div>
    <div className="workspace-resource-content" role="tabpanel" id={`${id}-outline-panel`} aria-labelledby={`${id}-outline`} hidden={view !== 'outline'}>
      {view === 'outline' && <WorkspaceOutline key={pathname} pathname={pathname} onClose={onClose} />}
    </div>
  </div>;
}
