import { WorkspaceIcon } from '@/shared/ui/featureIcons';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { convertLegacy, assertImageFits, assertNoteImageSaveFits, isMarkdown, noteDrafts, recoveryState, getNote, postNoteData, isCodeContent, noteFileName, assertCodeNoteFits } from '@/entities/blog';
import type { BlockDataProps, NoteDraft } from '@/entities/blog';
import { useDocumentTitle } from '@/shared/lib/useDocumentTitle';
import { useWorkspaceTabTitle, WorkspaceActionMenu, type WorkspaceMenuAction } from '@/features/workspace';
import { getAuthUser } from '@/shared/api';
import { isDeviceOnly } from '@/shared/lib/deviceMode';
import { getSyncClientId, subscribeSyncEvents } from '@/shared/lib/sync';
import { createNoteSaveQueue, waitForNoteSave } from '@/features/blog';
import { Type, Code, Columns2, Download, Eye, MoreVertical, Pencil, RefreshCw, SlidersHorizontal, Check, LoaderCircle, CircleAlert, CloudOff } from 'lucide-react';
import MarkdownSource from './MarkdownSource';
import NoteInteraction from './NoteInteraction';
import type { NoteTextTools, RegisterNoteTools } from './noteMobileTools';

import { downloadNote, downloadCodeNote } from './downloadNote';

const Preview = lazy(() => import('./MarkdownPreview'));
const LiveEditor = lazy(() => import('./LiveMarkdownEditor'));
const CodeEditor = lazy(() => import('./CodeEditor'));

export default function NoteEditor({ owner, id, onNavigateToWorkspace }: { onNavigateToWorkspace: () => void; owner: string; id: string; }) {
  const [loaded, setLoaded] = useState<{ note: BlockDataProps; draft: NoteDraft | null; draftError: boolean } | null>(null);
  const [error, setError] = useState('');
  const [failedDraft, setFailedDraft] = useState<NoteDraft | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      await waitForNoteSave(owner, id);
      const note = await getNote(id, abort.signal);
      let draftError = false;
      const draft = await noteDrafts.read(owner, id).catch(() => { draftError = true; return null; });
      if (!abort.signal.aborted && getAuthUser()?.id === owner) setLoaded({ note, draft, draftError });
    })().catch(async () => {
      const local = await noteDrafts.read(owner, id).catch(() => null);
      if (!abort.signal.aborted && getAuthUser()?.id === owner) {
        setFailedDraft(local);
        setError('본문을 불러오지 못했습니다. 입력 가능한 빈 문서로 대체하지 않았습니다.');
      }
    });
    return () => abort.abort();
  }, [owner, id, reload]);
  if (error) return <div role="alert" className="note-notice">{error}
    <button onClick={() => { setError(''); setFailedDraft(null); setReload(v => v + 1); }}>다시 불러오기</button>
    {failedDraft && <>
      <p>서버본 확인 전에도 기기 초안을 내보낼 수 있습니다.</p>
      <button onClick={() => downloadNote(`${failedDraft.note.title}-draft.json`, JSON.stringify(failedDraft.note, null, 2), 'application/json')}>기기 초안 JSON 내보내기</button>
      {isMarkdown(failedDraft.note.content) && <button onClick={() => {
        if (isMarkdown(failedDraft.note.content)) downloadNote(`${failedDraft.note.title}-draft.md`, failedDraft.note.content.markdown);
      }}>기기 초안 .md 내보내기</button>}
      {isCodeContent(failedDraft.note.content) && <button onClick={() => {
        if (isCodeContent(failedDraft.note.content)) downloadCodeNote(noteFileName(failedDraft.note), failedDraft.note.content);
      }}>기기 초안 파일 내보내기</button>}
    </>}
  </div>;
  if (!loaded) return <p role="status">선택한 노트를 불러오는 중…</p>;
  return <Editor key={`${owner}:${id}:${reload}`} owner={owner} initial={loaded.note} draft={loaded.draft} draftError={loaded.draftError} onNavigateToWorkspace={onNavigateToWorkspace}
    reload={() => { setLoaded(null); setReload(v => v + 1); }} />;
}

function Editor({ owner, initial, draft, draftError, reload, onNavigateToWorkspace }: {
  onNavigateToWorkspace: () => void; owner: string; initial: BlockDataProps; draft: NoteDraft | null; draftError: boolean; reload: () => void;
}) {
  const state = draft ? recoveryState(draft, initial) : 'matched';
  const [note, setNote] = useState(initial);
  const editorTools = useRef<NoteTextTools | null>(null);
  const registerTools = useCallback<RegisterNoteTools>(tools => { editorTools.current = tools; }, []);
  useDocumentTitle("노트", note.title);
  useWorkspaceTabTitle(note.title);
  const noteRef = useRef(initial);
  const [recovery, setRecovery] = useState(state !== 'matched' ? draft : null);
  const [status, setStatus] = useState(draftError ? '기기 초안 저장소를 사용할 수 없습니다 — 내보내기 필요' : state === 'matched' ? isDeviceOnly() ? '기기에 저장됨 · 동기화 꺼짐' : '서버에 저장됨' : '복구 확인 필요');
  const [mode, setMode] = useState<'edit' | 'source' | 'preview' | 'split'>('edit');
  const [imageHost, setImageHost] = useState<HTMLSpanElement | null>(null);
  const [sourceOpened, setSourceOpened] = useState(false);
  const sourceActive = mode === 'source' || mode === 'split';
  const [toolsOpen, setToolsOpen] = useState(false);
  const [original, setOriginal] = useState(false);
  const [conversionError,setConversionError]=useState('');
  const [remoteChanged, setRemoteChanged] = useState(false);
  const [queue] = useState(() => createNoteSaveQueue(owner, initial, snapshot => postNoteData({ ...snapshot, client_id: getSyncClientId() }), () => getAuthUser()?.id === owner, setStatus));
  const needsReview = remoteChanged || queue.conflicted;
  useEffect(() => {
    noteDrafts.activate(owner);
    queue.resume();
    if (draft && state === 'matched') void noteDrafts.ack(owner, initial.id, draft.sequence).catch(() => setStatus('기기 초안 정리 실패'));
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!queue.hasPending) return;
      event.preventDefault(); event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    const abort = new AbortController();
    let checking = false, checkAgain = false, reviewed = false, retryAfterCheck = false;
    const reviewRemote = async () => {
      reviewed = true; queue.pause(); setRemoteChanged(true); setStatus('원격 변경 확인 필요');
      if (!queue.hasPending) return;
      try {
        queue.capture(noteRef.current);
        await noteDrafts.read(owner, initial.id);
      } catch { setStatus('기기 초안 보관 실패 — 파일 내보내기를 확인하세요'); }
    };
    const checkRemote = async () => {
      if (checking) { checkAgain = true; return; }
      checking = true;
      try {
        do {
          checkAgain = false;
          await queue.settled;
          const server = await getNote(initial.id, abort.signal);
          await queue.settled;
          if (abort.signal.aborted || getAuthUser()?.id !== owner) return;
          if ((server.revision ?? 0) > queue.revision) {
            await reviewRemote();
          } else if (retryAfterCheck && queue.hasPending && !queue.conflicted) queue.retry();
          retryAfterCheck = false;
        } while (checkAgain && !reviewed);
      } catch (error) {
        if (!abort.signal.aborted && getAuthUser()?.id === owner && (error as { response?: { status?: number } }).response?.status === 404) {
          await reviewRemote();
        }
      } finally { checking = false; }
    };
    const unsubscribe = subscribeSyncEvents(event => {
      if (reviewed || event.clientId === getSyncClientId()) return;
      const reconnect = event.resource === 'all' && event.action === 'reconnected';
      const changed = event.resource === 'notes' && ['note-saved', 'note-title-updated', 'note-deleted'].includes(event.action)
        && (!event.noteId || event.noteId === initial.id);
      if (reconnect) retryAfterCheck = true;
      if (reconnect || changed) void checkRemote();
    });
    return () => { abort.abort(); window.removeEventListener('beforeunload', beforeUnload); unsubscribe(); queue.leave(); };
  }, [owner, initial.id, queue, draft, state]);
  const change = (next: BlockDataProps) => {
    try { assertCodeNoteFits(next); } catch (error) { setStatus(error instanceof Error ? error.message : '코드 파일의 크기를 확인해주세요.'); return; }
    noteRef.current = next; setNote(next);
    try { queue.capture(next); } catch { setStatus('기기 보관 실패 — 파일 내보내기를 사용하세요'); }
  };
  const code = isCodeContent(note.content) ? note.content : null;
  const markdown = isMarkdown(note.content) ? note.content : null;
  const root = useRef<HTMLDivElement>(null);
  const codeNote = code !== null;
  useLayoutEffect(() => {
    if (!codeNote) return;
    const element = root.current!;
    const resize = () => {
      if (!window.matchMedia('(max-width: 700px)').matches) { element.style.removeProperty('height'); return; }
      const visual = window.visualViewport;
      const top = Math.max(0, element.getBoundingClientRect().top - (visual?.offsetTop ?? 0));
      element.style.height = `${Math.max(120, (visual?.height ?? innerHeight) - top)}px`;
    };
    resize(); window.addEventListener('resize', resize); window.visualViewport?.addEventListener('resize', resize);
    return () => { window.removeEventListener('resize', resize); window.visualViewport?.removeEventListener('resize', resize); };
  }, [codeNote]);
  const legacy = Array.isArray(note.content) ? note.content : markdown?.legacy_original;
  const converted = Array.isArray(note.content) ? convertLegacy(note.content) : null;
  const validateImage=(value:string,src:string)=>assertImageFits(value,src,noteRef.current);
  const settingsActions: WorkspaceMenuAction[] = [];
  if (code) settingsActions.push({ label: '파일 내보내기', icon: <Download size={16} aria-hidden="true" />, run: () => downloadCodeNote(noteFileName(note), code) });
  if (markdown) settingsActions.push({ label: '.md 내보내기', icon: <Download size={16} aria-hidden="true" />, run: () => downloadNote(`${note.title.replace(/\.md$/i, '') || 'note'}.md`, markdown.markdown) });
  if (markdown || code) settingsActions.push(
    { label: '저장 다시 시도', icon: <RefreshCw size={16} aria-hidden="true" />, disabled: !!recovery || needsReview, run: () => queue.retry() },
    { label: '서버본·초안 확인', icon: <RefreshCw size={16} aria-hidden="true" />, run: () => {
      if (!queue.hasPending || window.confirm('미저장 입력이 있습니다. 저장 실패가 있다면 먼저 파일로 내보내세요. 서버본과 기기 초안을 다시 확인할까요?')) reload();
    } },
  );
  if (legacy) settingsActions.push(
    { label: '원본 보기', icon: <Eye size={16} aria-hidden="true" />, pressed: original, run: () => setOriginal(value => !value) },
    { label: '원본 JSON 내보내기', icon: <Download size={16} aria-hidden="true" />, run: () => downloadNote(`${note.title}-original.json`, JSON.stringify(legacy, null, 2), 'application/json') },
  );
  const viewActions = [
    { label: '실시간 편집', icon: <Pencil size={16} aria-hidden="true" />, pressed: mode === 'edit', run: () => setMode('edit') },
    { label: '원문', icon: <Code size={16} aria-hidden="true" />, pressed: mode === 'source', run: () => { setSourceOpened(true); setMode('source'); } },
    { label: '나란히', icon: <Columns2 size={16} aria-hidden="true" />, pressed: mode === 'split', run: () => { setSourceOpened(true); setMode('split'); } },
    { label: '미리보기', icon: <Eye size={16} aria-hidden="true" />, pressed: mode === 'preview', run: () => { setMode('preview'); setToolsOpen(false); } },
  ];
  if (mode === 'edit') viewActions.push({ label: '편집 도구', icon: <SlidersHorizontal size={16} aria-hidden="true" />, pressed: toolsOpen, run: () => setToolsOpen(value => !value) });
  const offline = status.endsWith('동기화 꺼짐');
  const pendingSave = /^(저장 중|변경됨|기기에 보관됨)$/.test(status);
  const saveWarning = !offline && !pendingSave && status !== '서버에 저장됨';
  const saveLabel = offline ? '기기 저장' : saveWarning ? '확인 필요' : pendingSave ? '저장 중' : '저장됨';
  const SaveIcon = saveWarning ? CircleAlert : pendingSave ? LoaderCircle : offline ? CloudOff : Check;
  return <div ref={root} className={`note-document${code ? ' note-document-code' : ''}`} data-note-id={initial.id}>
    {(recovery || needsReview) && <div className="note-notice" role="alert">
      {recovery ? '기기에 저장된 입력이 있습니다. 서버본과 초안을 확인한 뒤 선택하세요.' : '다른 창의 변경을 확인해야 합니다. 자동 저장을 멈췄습니다.'}
      {recovery && <>
        <button onClick={() => {
          if (state === 'conflict' && !window.confirm('서버본과 다릅니다. 초안을 최신 서버본 위에 저장할까요?')) return;
          change({ ...recovery.note, revision: initial.revision }); setRecovery(null);
        }}>초안 복구</button>
        <button onClick={() => downloadNote(`${recovery.note.title}-draft.json`, JSON.stringify(recovery.note, null, 2), 'application/json')}>초안 내보내기</button>
        <button onClick={() => {
          if (!window.confirm('기기 초안을 버리고 서버본을 사용할까요?')) return;
          void noteDrafts.ack(owner, initial.id, recovery.sequence).then(() => setRecovery(null)).catch(() => setStatus('초안 정리 실패'));
        }}>서버본 사용</button>
      </>}
      {needsReview && <button onClick={() => {
        if (window.confirm('기기 초안 또는 내보내기를 확인한 뒤 최신 서버본을 불러올까요?')) reload();
      }}>서버본 확인</button>}
    </div>}
    <div className="note-document-heading">
      {code && <button className="note-code-workspace-shortcut" type="button" aria-label="작업 공간으로" title="작업 공간으로" onClick={onNavigateToWorkspace}><WorkspaceIcon size={19} aria-hidden="true" /></button>}
      <input aria-label="노트 제목" value={note.title} disabled={!!recovery || needsReview} autoFocus={initial.title === '제목 없음'} onFocus={event => { if (event.target.value === '제목 없음') event.target.select(); }}
        onChange={e => change({ ...noteRef.current, title: e.target.value })}
        onCompositionEnd={e => change({ ...noteRef.current, title: e.currentTarget.value })} />
      <span className="note-save-status" data-warning={saveWarning} title={status}>
        <SaveIcon size={16} aria-hidden="true" /><span aria-hidden="true">{saveLabel}</span><span className="sr-only" role="status" data-testid="note-save-status">{status}</span>
      </span>
      {markdown && <WorkspaceActionMenu label="보기 설정" triggerClassName="note-heading-action" icon={<SlidersHorizontal size={17} aria-hidden="true" />} actions={viewActions} />}
      <WorkspaceActionMenu label="노트 세부 설정" triggerClassName="note-heading-action" icon={<MoreVertical size={18} aria-hidden="true" />}
        description={status} actions={settingsActions} />
    </div>
    {saveWarning && !recovery && !needsReview && <div className="note-save-warning" role="alert">
      <span>{status}</span>
      {queue.hasPending && status.startsWith('저장 실패') && <button type="button" onClick={() => queue.retry()}>다시 저장</button>}
    </div>}
    <NoteInteraction code={!!code} writing={!!markdown && mode !== 'preview'}
      actions={markdown && mode !== 'preview' && <>
        {mode === 'edit' && <button type="button" aria-label="서식" title="서식" aria-pressed={toolsOpen}
          onMouseDown={event => event.preventDefault()} onClick={() => setToolsOpen(open => !open)}><Type size={18}/>서식</button>}
        <span ref={setImageHost} className="note-image-slot"/>
      </>} disabled={!!recovery || needsReview} editorTools={editorTools}
      onEdit={() => { if (markdown && mode === 'preview') setMode('edit'); }}>
    {code && <Suspense fallback={<p role="status">코드 편집기 준비 중…</p>}>
      <CodeEditor registerTools={registerTools} content={code} disabled={!!recovery || needsReview}
        validateContent={content => assertCodeNoteFits({ ...noteRef.current, content })}
        onChange={content => change({ ...noteRef.current, content })} onSave={() => queue.retry()} />
    </Suspense>}
    {original && <pre className="note-original" data-testid="legacy-original">{JSON.stringify(legacy, null, 2)}</pre>}
    {converted && <div className="note-notice">
      <p>기존 문서입니다. 열기만 해서는 변경되지 않습니다. 전환 후에도 모든 블록은 원본 JSON으로 보관됩니다.</p>
      {converted.warnings.length > 0 && <p>원본에서 확인할 내용: {converted.warnings.join(', ')}</p>}
      <button disabled={!!recovery || needsReview} onClick={() => {
        if (!window.confirm('원본을 보관하고 Markdown으로 전환할까요? 일부 서식·그리기는 원본 보기에서 확인할 수 있습니다.')) return;
        try {const next={...noteRef.current,content:converted.content};assertNoteImageSaveFits(next);setConversionError('');change(next);}catch(error){setConversionError(error instanceof Error?error.message:'원본 보관 크기를 확인해주세요.');}
      }}>원본 보관 후 Markdown으로 전환</button>
      {conversionError&&<p role="alert">{conversionError}</p>}
      <button onClick={() => setMode('preview')}>변환 미리보기</button>
      {mode === 'preview' && <Suspense fallback={<p>미리보기 준비 중…</p>}><Preview source={converted.content.markdown} /></Suspense>}
    </div>}
    {markdown && <div className={`note-editors note-editors-${mode}`}>
      <Suspense fallback={<p role="status">편집기 준비 중…</p>}><LiveEditor active={mode === 'edit'} imageHost={imageHost} registerTools={registerTools} value={markdown.markdown} disabled={!!recovery || needsReview} toolsOpen={toolsOpen} validateImage={validateImage}
        onChange={value => change({ ...noteRef.current, content: { ...markdown, markdown: value } })} /></Suspense>
      {sourceOpened && <MarkdownSource active={sourceActive} imageHost={imageHost} registerTools={registerTools} value={markdown.markdown} disabled={!!recovery || needsReview} validateImage={validateImage} onChange={value => change({ ...noteRef.current, content: { ...markdown, markdown: value } })} />}
      {(mode === 'preview' || mode === 'split') && <Suspense fallback={<p role="status">미리보기 준비 중…</p>}><Preview source={markdown.markdown} /></Suspense>}
    </div>}
    </NoteInteraction>
  </div>;
}
