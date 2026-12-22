import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { WorkspaceIcon } from '@/shared/ui/featureIcons';
import { FileCode2, Upload, FilePlus2, FileText, FolderPlus, Palette } from 'lucide-react';
import { getNoteFolders,
  postNoteData, CODE_FILE_ACCEPT, newCodeContent, readCodeFile, assertCodeNoteFits } from '@/entities/blog';
import type { BlockDataProps, NoteFolder } from '@/entities/blog';
import { getAuthUser } from '@/shared/api';
import { newWorkspaceId } from '@/shared/lib/deviceMode';
import { getSyncClientId, subscribeSyncEvents } from '@/shared/lib/sync';
import {getSharedFolders, createSharedFolder, unifiedFolders, moveWorkspaceMember, type SharedFolder} from '@/features/workspace';
import {getCanvasFolders, createCanvasDocument, type CanvasFolder} from '@/entities/canvas';
import NoteEditor from './NoteEditor';
import { CodeFileDialog } from '@/features/blog';
import '@/shared/styles/workspace.css';
import './workspace.css';
import './code-editor.css';

export default function MarkdownWorkspace() {
  const owner = getAuthUser()?.id ?? '';
  return <Workspace key={owner} owner={owner} />;
}
function Workspace({ owner }: { owner: string }) {
  const [codeDialog, setCodeDialog] = useState(false);
  const [fileError, setFileError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const { noteId } = useParams<{ noteId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const creationWarning = location.state?.createdNoteId === noteId ? location.state?.noteCreationWarning : '';
  const [sharedFolders,setSharedFolders]=useState<SharedFolder[]>([]);
  const [canvasFolders, setCanvasFolders] = useState<CanvasFolder[]>([]);
  const [folderForm,setFolderForm]=useState<{name:string;category:string}|null>(null);
  const createFolderId=useRef<string|null>(null);
  const [folders, setFolders] = useState<NoteFolder[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const operationBusy = useRef(false);
  const [folderId, setFolderId] = useState('');
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    const isCurrent = () => current === generation.current && getAuthUser()?.id === owner;
    const results = await Promise.allSettled([
      getNoteFolders().then(value => { if (isCurrent()) setFolders(value); }),
      getSharedFolders().then(value => { if (isCurrent()) setSharedFolders(value); }),
      getCanvasFolders().then(value => { if (isCurrent()) setCanvasFolders(value); }),
    ]);
    if (isCurrent()) setError(results.some(result => result.status === 'rejected') ? '폴더를 일부 불러오지 못했습니다.' : '');
  }, [owner]);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void refresh(); });
    const unsubscribe = subscribeSyncEvents(event => {
      if (event.clientId === getSyncClientId() && event.action.startsWith('note-')) return;
      if (event.resource === 'canvas' || event.resource === 'notes' || event.resource === 'all') void refresh();
    });
    return () => { active = false; generation.current++; unsubscribe(); };
  }, [refresh]);
  const workspaceFolders = unifiedFolders(owner, sharedFolders, folders, canvasFolders);
  const selectedFolder = workspaceFolders.find(folder => folder.note_ids.includes(noteId ?? ''));
  const openedFolderKey = selectedFolder ? `shared:${selectedFolder.id}` : '';
  const activeFolder = folderId ? workspaceFolders.find(folder => `shared:${folder.id}` === folderId) : selectedFolder;
  const run = async (action: () => Promise<void>) => {
    if (operationBusy.current) return;
    operationBusy.current = true;
    setBusy(true); setError('');
    try { await action(); await refresh(); }
    catch { setError('파일 작업에 실패했습니다. 최신 목록을 확인하고 다시 시도하세요. 입력과 원본은 유지됩니다.'); }
    finally { operationBusy.current = false; setBusy(false); }
  };
  const createDocument = async (document: Pick<BlockDataProps, 'title' | 'content'>) => {
    if (getAuthUser()?.id !== owner) return;
    const request = { ...document, id: newWorkspaceId(), created_at: new Date().toISOString(), revision: 1, client_id: getSyncClientId() };
    assertCodeNoteFits(request);
    const saved = await postNoteData(request);
    if (getAuthUser()?.id !== owner) return;
    let warning = '';
    if (activeFolder) {
      try { await moveWorkspaceMember(activeFolder, 'note', saved.id); }
      catch { warning = '노트는 만들었지만 폴더에 넣지 못했습니다. 미분류에서 이동을 다시 시도하세요.'; }
    }
    if (getAuthUser()?.id !== owner) return;
    navigate(`/blog/${saved.id}`, { state: { noteCreationWarning: warning, createdNoteId: saved.id } });
  };
  const newNote = () => void run(() => createDocument({ title: '제목 없음', content: { format: 'markdown', version: 1, markdown: '' } }));
  const importFile = (file: File) => void run(async () => {
    setFileError('');
    let document: Awaited<ReturnType<typeof readCodeFile>>;
    try { document = await readCodeFile(file); }
    catch (error) { setFileError(error instanceof Error ? error.message : '파일을 읽지 못했습니다.'); return; }
    await createDocument(document);
  });
  const newFolder = () => {
    createFolderId.current = null;
    setFolderForm({ name: '', category: activeFolder?.category ?? '' });
  };
  const saveFolder = () => void run(async () => {
    if (!folderForm) return;
    createFolderId.current ??= newWorkspaceId();
    const folder = await createSharedFolder(folderForm.name, folderForm.category, createFolderId.current);
    setFolderId(`shared:${folder.id}`);
    createFolderId.current = null;
    setFolderForm(null);
  });
  const moveNote = async (id: string, target: string) => {
    const source = workspaceFolders.find(folder => folder.note_ids.includes(id));
    const destination = target ? workspaceFolders.find(folder => `shared:${folder.id}` === target) : source;
    if (!destination || (target && destination.id === source?.id)) return;
    await moveWorkspaceMember(destination, 'note', id, !target);
    if (id === noteId) setFolderId(target);
  };
  const newCanvas = () => void run(async () => {
    if (!activeFolder) return;
    const canvas = await createCanvasDocument('새 캔버스');
    try { await moveWorkspaceMember(activeFolder, 'canvas', canvas.id); }
    catch { setError('캔버스는 만들었지만 폴더에 넣지 못했습니다. 작업 공간의 미분류에서 다시 이동하세요.'); return; }
    navigate('/canvas/' + canvas.id);
  });
  return <section className="note-workspace workspace-surface" data-testid="markdown-workspace" aria-label="노트 작업 공간">
    <header className="workspace-document-bar note-topbar">
      <button type="button" aria-label="작업 공간으로" title="작업 공간으로" onClick={() => navigate('/canvas')}><WorkspaceIcon size={19} aria-hidden="true" /></button>
      <div className="workspace-bar-title" title={selectedFolder?.name}>
        {selectedFolder ? `노트 / ${selectedFolder.category || '카테고리 없음'} / ${selectedFolder.name}` : '노트'}
      </div>
      <button onClick={newNote} disabled={busy} aria-label="새 노트" title="새 노트"><FilePlus2 size={19} /></button>
      <button onClick={() => setCodeDialog(true)} disabled={busy} aria-label="새 코드 파일" title="새 코드 파일"><FileCode2 size={19} /></button>
      <button onClick={() => fileInput.current?.click()} disabled={busy} aria-label="코드 파일 가져오기" title="코드 파일 가져오기"><Upload size={19} /></button>
      <input ref={fileInput} type="file" hidden aria-label="코드 파일 선택" accept={CODE_FILE_ACCEPT} disabled={busy} onChange={event => {
        const file = event.currentTarget.files?.[0]; event.currentTarget.value = '';
        if (file) importFile(file);
      }} />
      {activeFolder&&<button onClick={newCanvas} disabled={busy} aria-label="새 캔버스" title="새 캔버스"><Palette size={19}/></button>}
      {noteId && <select aria-label="현재 노트 이동" disabled={busy} value={openedFolderKey} onChange={event => {
        const target = event.target.value;
        void run(() => moveNote(noteId, target));
      }}><option value="">미분류</option>{workspaceFolders.map(folder => <option key={folder.id} value={`shared:${folder.id}`}>{folder.category || '카테고리 없음'} / {folder.name}</option>)}</select>}
      <button onClick={newFolder} disabled={busy} aria-label="새 폴더" title="새 폴더"><FolderPlus size={18} /></button>
    </header>
    {folderForm&&<form className="note-folder-form" aria-label="폴더 편집" onSubmit={e=>{e.preventDefault();saveFolder();}}><label>폴더 카테고리<input aria-label="폴더 카테고리" value={folderForm.category} maxLength={120} onChange={e=>setFolderForm({...folderForm,category:e.target.value})}/></label><label>폴더 이름<input aria-label="폴더 이름" value={folderForm.name} maxLength={200} required onChange={e=>setFolderForm({...folderForm,name:e.target.value})}/></label><button disabled={busy||!folderForm.name.trim()}>폴더 만들기</button><button type="button" onClick={()=>setFolderForm(null)}>취소</button></form>}
    <div className="note-workspace-body">
      <main className="note-content" aria-label="문서">
        {fileError && <p role="alert" className="note-notice">{fileError}</p>}
        {creationWarning && <p role="alert" className="note-notice">{creationWarning}<button onClick={() => navigate(location.pathname, { replace: true, state: null })}>닫기</button></p>}
        {error && <p role="alert" className="note-notice">{error}</p>}
        {noteId ? <NoteEditor onNavigateToWorkspace={() => navigate('/canvas')} key={`${owner}:${noteId}`} owner={owner} id={noteId} /> :
          <div className="note-workspace-empty"><FileText size={32} /><h1>노트 작업 공간</h1><p>작업공간에서 문서를 열거나 새 노트를 만드세요.</p><button onClick={newNote} disabled={busy}>새 노트</button></div>}
      </main>
    </div>
    {codeDialog && <CodeFileDialog close={() => setCodeDialog(false)} create={(title, language) => {
      setCodeDialog(false);
      void run(() => createDocument({ title, content: newCodeContent(language) }));
    }} />}
  </section>;
}
