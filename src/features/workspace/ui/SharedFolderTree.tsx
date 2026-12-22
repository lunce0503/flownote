import { ChevronDown, ChevronRight, FileText, Folder, MoreVertical, Palette } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import './shared-folders.css';
import type { WorkspaceFolder } from '../model/unifiedFolders';

export default function SharedFolderTree<Note extends { id: string; title: string }>({
  folders, notes, canvases, selected, collapsed, select, toggle, open, edit, remove, createChild, move, renderNote, busy = false,
}: {
  folders: WorkspaceFolder[];
  notes: Note[];
  canvases: { id: string; title: string }[];
  selected?: string;
  collapsed: (id: string) => boolean;
  select: (id: string) => void;
  toggle: (id: string) => void;
  open: (kind: 'note' | 'canvas', id: string) => void;
  edit: (folder: WorkspaceFolder) => void;
  remove: (folder: WorkspaceFolder) => void;
  createChild: (folder: WorkspaceFolder) => void;
  move?: (folder: WorkspaceFolder, kind: 'note' | 'canvas', id: string) => void;
  busy?: boolean;
  renderNote?: (note: Note, folder: WorkspaceFolder) => ReactNode;
}) {
  const folderIds = new Set(folders.map(folder => folder.id));
  const childrenByParent = new Map<string | null, WorkspaceFolder[]>();
  for (const folder of folders) {
    const parent = folder.parent_id && folderIds.has(folder.parent_id) ? folder.parent_id : null;
    const siblings = childrenByParent.get(parent) ?? [];
    siblings.push(folder);
    childrenByParent.set(parent, siblings);
  }

  function renderFolder(folder: WorkspaceFolder, level: number): ReactNode {
    const key = `shared:${folder.id}`;
    const children = childrenByParent.get(folder.id) ?? [];
    const isCollapsed = collapsed(key);
    const itemCount = folder.note_ids.length + folder.canvas_ids.length + children.length;
    const closeMenu = (target: HTMLButtonElement) => target.closest('details')?.removeAttribute('open');

    return <div key={key}>
      <div className="shared-folder-row" style={{ paddingInlineStart: Math.min(level - 1, 5) * 10 }}
        onDragOver={event => { if (move) event.preventDefault(); }}
        onDrop={event => {
          if (!move) return;
          event.preventDefault();
          const kind = event.dataTransfer.getData('application/x-flownote-kind');
          const id = event.dataTransfer.getData('text/plain');
          if (id && (kind === 'note' || kind === 'canvas')) move(folder, kind, id);
        }}>
        <button role="treeitem" aria-level={level} data-folder={key} aria-selected={selected === key}
          aria-expanded={!isCollapsed} className="canvas-tree-folder note-tree-label" onClick={() => {
            select(key);
            if (selected === key || isCollapsed) toggle(key);
          }}>
          {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          <Folder size={17} /><span title={folder.name}>{folder.name}</span><small>{itemCount}</small>
        </button>
        <details className="shared-folder-menu">
          <summary aria-label={`${folder.name} 폴더 동작`}><MoreVertical size={17} /></summary>
          <div>
            <button disabled={busy} onClick={event => { closeMenu(event.currentTarget); createChild(folder); }}>하위 폴더 만들기</button>
            <button disabled={busy} onClick={event => { closeMenu(event.currentTarget); edit(folder); }}>폴더 이름·위치 변경</button>
            <button disabled={busy} onClick={event => { closeMenu(event.currentTarget); remove(folder); }}>폴더만 삭제 (자료 유지)</button>
          </div>
        </details>
      </div>
      {!isCollapsed && <div role="group" aria-label={`${folder.name} 내용`}>
        {children.map(child => renderFolder(child, level + 1))}
        <div style={{ paddingInlineStart: 18 + Math.min(level, 5) * 10 }}>
          {notes.filter(note => folder.note_ids.includes(note.id)).map(note =>
            renderNote ? <Fragment key={note.id}>{renderNote(note, folder)}</Fragment> :
              <button key={'note:' + note.id} role="treeitem" aria-level={level + 1} data-parent={key} onClick={() => open('note', note.id)}>
                <FileText size={14} /><span>{note.title}</span>
              </button>)}
          {canvases.filter(canvas => folder.canvas_ids.includes(canvas.id)).map(canvas =>
            <button key={'canvas:' + canvas.id} role="treeitem" aria-level={level + 1} data-parent={key} onClick={() => open('canvas', canvas.id)}>
              <Palette size={14} /><span>{canvas.title}</span>
            </button>)}
          {itemCount === 0 && <p className="canvas-tree-empty">빈 폴더</p>}
        </div>
      </div>}
    </div>;
  }

  return <div className="shared-folder-tree">{childrenByParent.get(null)?.map(folder => renderFolder(folder, 1))}</div>;
}
