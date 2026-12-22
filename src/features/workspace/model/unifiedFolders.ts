import { v5 } from 'uuid';
import { addNoteToFolder, deleteNoteFolder, removeNoteFromFolder, updateNoteFolder, type NoteFolder } from '@/entities/blog';
import { addCanvasToFolder, deleteCanvasFolder, removeCanvasFromFolder, updateCanvasFolder, type CanvasFolder } from '@/entities/canvas';
import { isDeviceOnly } from '@/shared/lib/deviceMode';
import { deleteSharedFolder, materializeSharedFolder, moveSharedMember, promoteSharedFolder, updateSharedFolder, type SharedFolder } from './folders';

export type WorkspaceFolder = SharedFolder & { legacy?: { kind: 'note' | 'canvas'; id: string } };

export function unifiedFolders(owner: string, shared: SharedFolder[], notes: NoteFolder[], canvases: CanvasFolder[]): WorkspaceFolder[] {
  const prefix = isDeviceOnly() ? 'device-' : '';
  const legacy = (folder: NoteFolder | CanvasFolder, kind: 'note' | 'canvas'): WorkspaceFolder => ({
    id: prefix + v5(`${owner}/flownote/workspace/${kind}/${folder.id}`, v5.URL),
    name: folder.name,
    category: folder.category,
    note_ids: 'noteIds' in folder ? folder.noteIds : [],
    canvas_ids: 'canvasIds' in folder ? folder.canvasIds : [],
    revision: 0,
    legacy: { kind, id: folder.id },
  });
  return [...shared, ...notes.map(folder => legacy(folder, 'note')), ...canvases.map(folder => legacy(folder, 'canvas'))]
    .sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id));
}

export function ensureSharedFolder(folder: WorkspaceFolder) {
  return folder.legacy ? materializeSharedFolder(folder.id, folder.legacy) : Promise.resolve(folder);
}

export async function updateWorkspaceFolder(folder: WorkspaceFolder, name: string, parentId: string | null) {
  if (!folder.legacy || parentId) return updateSharedFolder(await ensureSharedFolder(folder), name, folder.category, parentId);
  const update = folder.legacy.kind === 'note' ? updateNoteFolder : updateCanvasFolder;
  return update(folder.legacy.id, { name, category: folder.category });
}

export function deleteWorkspaceFolder(folder: WorkspaceFolder) {
  if (!folder.legacy) return deleteSharedFolder(folder);
  const remove = folder.legacy.kind === 'note' ? deleteNoteFolder : deleteCanvasFolder;
  return remove(folder.legacy.id);
}

export async function moveWorkspaceMember(folder: WorkspaceFolder, kind: 'note' | 'canvas', id: string, remove = false) {
  if (!folder.legacy) return moveSharedMember(folder, kind, id, remove);
  if (folder.legacy.kind !== kind) {
    if (remove) throw new Error('이 폴더에 자료가 없습니다.');
    return promoteSharedFolder(folder.id, folder.legacy, kind, id);
  }
  if (kind === 'note') return (remove ? removeNoteFromFolder : addNoteToFolder)(folder.legacy.id, id);
  return (remove ? removeCanvasFromFolder : addCanvasToFolder)(folder.legacy.id, id);
}
