import { isInstalledApp } from "@/shared/lib/androidApp";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type DragEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, Clock3, Ellipsis, FileCode2, Upload, FilePlus2, FileText, Files, Folder, FolderPlus, Loader2, Menu, Palette, PanelsTopLeft, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { deleteNote, getNoteFolders, getNoteSummaries, noteDrafts, postNoteData, updateNoteTitle, CODE_FILE_ACCEPT, newCodeContent, readCodeFile, assertCodeNoteFits, type BlockDataProps, type NoteSummary, type NoteFolder } from '@/entities/blog';
import { listBooks } from '@/features/library';
import { WorkspaceFavorites, WorkspaceSidebarAccount, WorkspaceSidebarNavigation, useWorkspaceChrome } from '@/widgets/WorkspaceChrome';
import { useAuth } from '@/features/auth';
import { pauseNoteSave, waitForNoteSave, CodeFileDialog } from '@/features/blog';
import { getAuthUser } from '@/shared/api';
import { newWorkspaceId } from '@/shared/lib/deviceMode';
import { getSyncClientId } from '@/shared/lib/sync';
import { WorkspaceTabBar, SharedFolderTree, WorkspaceActionMenu, getSharedFolders, createSharedFolder, ensureSharedFolder, unifiedFolders, updateWorkspaceFolder, deleteWorkspaceFolder, moveWorkspaceMember, type SharedFolder, workspaceFiles, workspaceFileKey, useWorkspaceBooks, useWorkspaceRecentSearch, type WorkspaceCreationKind, type WorkspaceFile, type WorkspaceMenuAction } from '@/features/workspace';
import {
    createCanvasDocument, deleteCanvasDocument, getCanvasDocuments, getCanvasFolders,
    updateCanvasDocument, type CanvasDocumentSummary, type CanvasFolder,
} from "@/entities/canvas";
import { CANVAS_COLLAPSED_FOLDER_IDS_STORAGE_KEY } from "@/features/canvas";
import { useLocalStorageStringSet } from "@/shared/lib/useLocalStorageStringSet";
import { subscribeSyncEvents } from "@/shared/lib/sync";

import '@/shared/styles/workspace.css';
import './canvas-library.css';

type FolderForm = { parentId: string | null; name: string };
const EMPTY_FOLDER_FORM: FolderForm = { parentId: null, name: "" };
const OPTIMISTIC_CANVAS_PREFIX = "optimistic-canvas-";

const createOptimisticId = (prefix: string) => `${prefix}${crypto.randomUUID()}`;
const isOptimisticCanvas = (canvasId: string) => canvasId.startsWith(OPTIMISTIC_CANVAS_PREFIX);

const formatDate = (value?: string) => {
    if (!value) return "방금";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "방금";
    return new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(parsed);
};

function WorkspaceActionButtons({ actions }: { actions: WorkspaceMenuAction[] }) {
    return <div className="canvas-topbar-actions">
        {actions.map(action => <button key={action.label} type="button" aria-label={action.label} title={action.label}
            onClick={action.run} disabled={action.disabled}>{action.icon}</button>)}
    </div>;
}

export default function WorkspacePage() {
    const { user } = useAuth();
    return user ? <WorkspaceList key={user.id} owner={user.id} /> : null;
}
function WorkspaceList({ owner }: { owner: string }) {
    const navigate = useNavigate();
    const route = useLocation();
    const requestedCreation: unknown = route.state?.workspaceCreate;
    const handledCreation = useRef<string | null>(null);
    const noteCreating = useRef(false);
    const [codeDialog, setCodeDialog] = useState(false);
    const codeInput = useRef<HTMLInputElement>(null);
    const chrome = useWorkspaceChrome();
    const publishList = chrome?.publishList;
    const [location, setLocation] = useState('recent');
    const { files: books, loading: booksLoading, error: bookError, reload: reloadBooks } = useWorkspaceBooks(!!publishList, listBooks);
    const [recentSearch, setRecentSearch] = useWorkspaceRecentSearch();
    const [locationSearch, setLocationSearch] = useState('');
    const [search, setSearch] = location === 'recent' ? [recentSearch, setRecentSearch] : [locationSearch, setLocationSearch];
    const [compactExplorer, setCompactExplorer] = useState(() => window.matchMedia('(max-width: 850px)').matches);
    const [explorerOpen, setExplorerOpen] = useState(!compactExplorer);
    const explorerOverlay = compactExplorer && explorerOpen;
    const explorerToggle = useRef<HTMLButtonElement>(null);
    const explorerClose = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        const query = window.matchMedia('(max-width: 850px)');
        const update = () => {
            setCompactExplorer(query.matches);
            setExplorerOpen(!query.matches);
        };
        query.addEventListener('change', update);
        return () => query.removeEventListener('change', update);
    }, []);

    useEffect(() => {
        if (compactExplorer && explorerOpen) explorerClose.current?.focus();
    }, [compactExplorer, explorerOpen]);

    const closeExplorer = () => {
        setExplorerOpen(false);
        explorerToggle.current?.focus();
    };

    const [showFolderForm, setShowFolderForm] = useState(false);
    const [movingCanvasId, setMovingCanvasId] = useState<string | null>(null);
    const [documents, setDocuments] = useState<CanvasDocumentSummary[]>([]);
    const [folders, setFolders] = useState<CanvasFolder[]>([]);
    const [notes, setNotes] = useState<NoteSummary[]>([]);
    const [noteFolders, setNoteFolders] = useState<NoteFolder[]>([]);
    const [fileKind, setFileKind] = useState<'all' | 'canvas' | 'note'>('all');
    const [sort, setSort] = useState<'recent' | 'title'>('recent');
    const [sharedFolders,setSharedFolders]=useState<SharedFolder[]>([]);
    const folderCreateRequest=useRef<(FolderForm & { id: string }) | null>(null);
    const requestGeneration = useRef(0);
    const [folderForm, setFolderForm] = useState<FolderForm>(EMPTY_FOLDER_FORM);
    const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
    const [editingFolderForm, setEditingFolderForm] = useState<FolderForm>(EMPTY_FOLDER_FORM);
    const [editingCanvasId, setEditingCanvasId] = useState<string | null>(null);
    const [editingCanvasTitle, setEditingCanvasTitle] = useState("");
    const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
    const [collapsedFolderIds, setCollapsedFolderIds] = useLocalStorageStringSet(CANVAS_COLLAPSED_FOLDER_IDS_STORAGE_KEY);
    const [isLoading, setIsLoading] = useState(true);
    const [isCreating, setIsCreating] = useState(false);
    const [isCreatingFolder, setIsCreatingFolder] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const loadLibrary = useCallback(async () => {
        const generation = ++requestGeneration.current;
        setError(null);
        try {
            const currentRequest = () => getAuthUser()?.id === owner && generation === requestGeneration.current;
            const canvasRequest = getCanvasDocuments().then(result => {
                if (currentRequest()) { setDocuments(current => [...current.filter(document => isOptimisticCanvas(document.id)), ...result]); if (result.length) setIsLoading(false); }
                return result;
            });
            const results = await Promise.allSettled([canvasRequest, getCanvasFolders(), getNoteSummaries(undefined, page => {
                if (currentRequest()) { setNotes(page); if (page.length) setIsLoading(false); }
            }), getNoteFolders(),getSharedFolders()]);
            if (getAuthUser()?.id !== owner || generation !== requestGeneration.current) return;
            const [canvasResult, folderResult, noteResult, noteFolderResult,sharedResult] = results;
            if (canvasResult.status === 'fulfilled') setDocuments((current) => [
                ...current.filter((document) => isOptimisticCanvas(document.id)),
                ...canvasResult.value,
            ]);
            if (folderResult.status === 'fulfilled') setFolders(folderResult.value);
            if(sharedResult.status==='fulfilled')setSharedFolders(sharedResult.value);
            if (noteResult.status === 'fulfilled') setNotes(noteResult.value);
            if (noteFolderResult.status === 'fulfilled') setNoteFolders(noteFolderResult.value);
            if (results.some(result => result.status === 'rejected')) setError('목록 일부를 불러오지 못했습니다. 기존 목록은 유지했습니다. 다시 시도해 주세요.');
        } catch (loadError) {
            console.error("Failed to load canvas library:", loadError);
            setError("작업 공간 목록을 불러오지 못했습니다.");
        } finally {
            setIsLoading(false);
        }
    }, [owner]);

    useEffect(() => {
        const timer = window.setTimeout(() => void loadLibrary(), 0);
        return () => window.clearTimeout(timer);
    }, [loadLibrary]);
    useEffect(() => subscribeSyncEvents((event) => {
        if (event.resource === "canvas" || event.resource === "notes" || event.resource === "all") void loadLibrary();
    }), [loadLibrary]);

    const workspaceFolders = useMemo(() => unifiedFolders(owner, sharedFolders, noteFolders, folders), [owner, sharedFolders, noteFolders, folders]);
    const resourceFiles = useMemo(() => [
        ...workspaceFiles(documents.filter(item => !isOptimisticCanvas(item.id)), notes, [], [], 'all', '', 'all', 'recent', workspaceFolders)
            .map(file => ({
                id: file.id, title: file.title, kind: file.kind,
                path: (file.kind === 'note' ? '/blog/' : '/canvas/') + file.id,
                updatedAt: String(file.updated_at ?? file.created_at),
            })),
        ...books,
    ].sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)), [documents, notes, workspaceFolders, books]);
    const reloadResources = useCallback(() => {
        void loadLibrary();
        reloadBooks();
    }, [loadLibrary, reloadBooks]);
    const listResources = useMemo(() => ({
        files: resourceFiles, folders: workspaceFolders, loading: isLoading || booksLoading, error: error || bookError, reload: reloadResources,
    }), [resourceFiles, workspaceFolders, isLoading, booksLoading, error, bookError, reloadResources]);
    useEffect(() => {
        if (publishList) publishList(listResources);
    }, [publishList, listResources]);
    useEffect(() => {
        if (!publishList) return;
        return () => publishList(null);
    }, [publishList]);

    const handleCreateCanvas = async () => {
        const temporaryId = createOptimisticId(OPTIMISTIC_CANVAS_PREFIX);
        const now = new Date().toISOString();
        const optimisticDocument: CanvasDocumentSummary = {
            id: temporaryId,
            title: "새 캔버스",
            created_at: now,
            updated_at: now,
        };

        setIsCreating(true);
        setError(null);
        setDocuments((current) => [optimisticDocument, ...current]);
        try {
            const created = await createCanvasDocument("새 캔버스");
            setDocuments((current) => [
                created,
                ...current.filter((document) => document.id !== temporaryId && document.id !== created.id),
            ]);
            if (selectedFolder) {
                try { await moveWorkspaceMember(selectedFolder, 'canvas', created.id); }
                catch {
                    await loadLibrary();
                    setError('캔버스는 만들었지만 폴더에 넣지 못했습니다. 미분류에서 이동을 다시 시도하세요.');
                    return;
                }
            }
            navigate(`/canvas/${created.id}`);
        } catch (createError) {
            console.error("Failed to create canvas:", createError);
            setDocuments((current) => current.filter((document) => document.id !== temporaryId));
            setError("캔버스를 만들지 못했습니다.");
        } finally {
            setIsCreating(false);
        }
    };

    const openFolderForm = (parentId: string | null) => {
        if (compactExplorer) closeExplorer();
        folderCreateRequest.current = null;
        setEditingFolderId(null);
        setFolderForm({ ...EMPTY_FOLDER_FORM, parentId });
        setShowFolderForm(true);
    };

    const openFolderEditor = (folder: SharedFolder) => {
        if (compactExplorer) closeExplorer();
        setEditingFolderId(`shared:${folder.id}`);
        setEditingFolderForm({ name: folder.name, parentId: folder.parent_id ?? null });
        setShowFolderForm(false);
    };

    const resolveFolderParent = async (parentId: string | null) => {
        if (!parentId) return null;
        const parent = workspaceFolders.find(folder => folder.id === parentId);
        if (!parent) throw new Error('상위 폴더를 다시 선택하세요.');
        return (await ensureSharedFolder(parent)).id;
    };

    const handleCreateFolder = async () => {
        if (!folderForm.name.trim() || isCreatingFolder) return;
        setIsCreatingFolder(true);
        setError(null);
        const payload = { name: folderForm.name.trim(), parentId: folderForm.parentId };
        if (!folderCreateRequest.current || folderCreateRequest.current.name !== payload.name ||
            folderCreateRequest.current.parentId !== payload.parentId) {
            folderCreateRequest.current = { ...payload, id: newWorkspaceId() };
        }
        const id = folderCreateRequest.current.id;
        try {
            const parentId = await resolveFolderParent(payload.parentId);
            if (getAuthUser()?.id !== owner) return;
            const folder = await createSharedFolder(payload.name, '', id, parentId);
            if (getAuthUser()?.id !== owner) return;
            folderCreateRequest.current = null;
            setFolderForm(EMPTY_FOLDER_FORM);
            setShowFolderForm(false);
            revealFolderPath(parentId);
            selectLocation(`shared:${folder.id}`);
            await loadLibrary();
        } catch {
            setError('폴더를 만들지 못했습니다. 입력을 보존했으니 다시 시도하세요.');
        } finally {
            setIsCreatingFolder(false);
        }
    };

    const handleUpdateFolder = async (key: string) => {
        const folder = workspaceFolders.find(item => `shared:${item.id}` === key);
        if (!folder || !editingFolderForm.name.trim() || isCreatingFolder) return;
        setIsCreatingFolder(true);
        setError(null);
        try {
            const parentId = await resolveFolderParent(editingFolderForm.parentId);
            if (getAuthUser()?.id !== owner) return;
            await updateWorkspaceFolder(folder, editingFolderForm.name, parentId);
            setEditingFolderId(null);
            revealFolderPath(parentId);
            await loadLibrary();
        } catch {
            setError('폴더를 저장하지 못했습니다. 목록을 새로고침하고 다시 시도하세요.');
        } finally {
            setIsCreatingFolder(false);
        }
    };

    const handleDeleteFolder = async (key: string) => {
        const folder = workspaceFolders.find(item => `shared:${item.id}` === key);
        if (!folder) return;
        try {
            await deleteWorkspaceFolder(folder);
            if (location === key) selectLocation(folder.parent_id ? `shared:${folder.parent_id}` : 'unfiled');
            await loadLibrary();
        } catch {
            setError('폴더를 삭제하지 못했습니다. 자료는 유지했습니다.');
        }
    };

    const handleUpdateCanvas = async (canvasId: string) => {
        const title = editingCanvasTitle.trim();
        if (!title) return;
        try {
            const updated = await updateCanvasDocument(canvasId, title);
            setDocuments((current) => current.map((document) => (document.id === canvasId ? updated : document)));
            setEditingCanvasId(null);
        } catch (updateError) {
            console.error("Failed to update canvas:", updateError);
            setError("캔버스 이름을 수정하지 못했습니다.");
        }
    };

    const handleDeleteCanvas = async (canvasId: string) => {
        try {
            await deleteCanvasDocument(canvasId);
            setDocuments((current) => current.filter((document) => document.id !== canvasId));
            setFolders((current) => current.map((folder) => ({
                ...folder, canvasIds: folder.canvasIds.filter((id) => id !== canvasId),
            })));
            setConfirmingDeleteId(null);
        } catch (deleteError) {
            console.error("Failed to delete canvas:", deleteError);
            setError("캔버스를 삭제하지 못했습니다.");
        }
    };

    const handleDropOnUnfiled = async (event:DragEvent<HTMLElement>)=>{event.preventDefault();const id=event.dataTransfer.getData('text/plain'),kind=event.dataTransfer.getData('application/x-flownote-kind');if(id)await moveFile(kind==='note'?'note':'canvas',id,'');};

    const toggleFolder = (folderId: string) => setCollapsedFolderIds((current) => {
        const next = new Set(current);
        if (next.has(folderId)) next.delete(folderId); else next.add(folderId);
        return next;
    });

    const selectedFolder = workspaceFolders.find(folder => `shared:${folder.id}` === location);
    const foldersById = new Map(workspaceFolders.map(folder => [folder.id, folder]));
    const folderPath = (folderId: string | null) => {
        const path: SharedFolder[] = [];
        const visited = new Set<string>();
        let current = folderId ? foldersById.get(folderId) : undefined;
        while (current && !visited.has(current.id)) {
            visited.add(current.id);
            path.unshift(current);
            current = current.parent_id ? foldersById.get(current.parent_id) : undefined;
        }
        return path;
    };
    const folderLabel = (id: string) => folderPath(id).map(folder => folder.name).join(' / ');
    const revealFolderPath = (parentId: string | null) => {
        const path = folderPath(parentId);
        setCollapsedFolderIds(current => {
            const next = new Set(current);
            for (const folder of path) next.delete(`shared:${folder.id}`);
            return next;
        });
    };
    const currentForm = editingFolderId ? editingFolderForm : folderForm;
    const allowedParents = workspaceFolders.filter(folder =>
        !editingFolderId || !folderPath(folder.id).some(ancestor => `shared:${ancestor.id}` === editingFolderId));
    const visibleSubfolders = workspaceFolders.filter(folder =>
        (selectedFolder ? folder.parent_id === selectedFolder.id : location === 'all' && !folder.parent_id)
        && folder.name.toLowerCase().includes(search.trim().toLowerCase()));
    const confirmFolderDelete = (folder: SharedFolder) => {
        const message = workspaceFolders.some(child => child.parent_id === folder.id)
            ? '이 폴더를 삭제할까요? 하위 폴더는 한 단계 위로 이동하고, 이 폴더의 파일은 미분류에 남습니다.'
            : '폴더만 삭제할까요? 자료는 미분류에 남습니다.';
        if (window.confirm(message)) void handleDeleteFolder(`shared:${folder.id}`);
    };
    const locationName = selectedFolder?.name ?? ({ recent: '최근 항목', all: '모든 파일', unfiled: '미분류' }[location] ?? '사용할 수 없는 폴더');
    const visibleDocuments = workspaceFiles(documents, notes, [], [], location, search, fileKind, sort, workspaceFolders);
    const selectLocation = (next: string) => {
        setLocation(next); setRecentSearch(''); setLocationSearch(''); setFileKind('all');
        if (compactExplorer) closeExplorer();
    };
    const selectLinkedLocation = useEffectEvent((next: string) => selectLocation(next));
    const linkedLocation: unknown = route.state?.workspaceLocation;
    useEffect(() => {
        if (typeof linkedLocation !== 'string' ||
            (!['recent', 'all', 'unfiled'].includes(linkedLocation) && !linkedLocation.startsWith('shared:'))) return;
        selectLinkedLocation(linkedLocation);
        navigate({ pathname: route.pathname, search: route.search, hash: route.hash }, { replace: true, state: null });
    }, [linkedLocation, navigate, route.pathname, route.search, route.hash]);
    const handleCreateNote = async (document: Pick<BlockDataProps, 'title' | 'content'> = {
        title: '제목 없음', content: { format: 'markdown', version: 1, markdown: '' },
    }) => {
        if (isCreating || noteCreating.current) return;
        noteCreating.current = true;
        setIsCreating(true); setError(null);
        try {
            if (getAuthUser()?.id !== owner) return;
            const request = { ...document, id: newWorkspaceId(), created_at: new Date().toISOString(), revision: 1, client_id: getSyncClientId() };
            assertCodeNoteFits(request);
            const saved = await postNoteData(request);
            if (getAuthUser()?.id !== owner) return;
            let warning = '';
            if (selectedFolder) {
                try { await moveWorkspaceMember(selectedFolder, 'note', saved.id); }
                catch { warning = '노트는 만들었지만 폴더에 넣지 못했습니다. 미분류에서 이동을 다시 시도하세요.'; }
            }
            if (getAuthUser()?.id === owner) navigate(`/blog/${saved.id}`, { state: { noteCreationWarning: warning, createdNoteId: saved.id } });
        } catch {
            await loadLibrary();
            setError('파일 작업에 실패했습니다. 노트를 만들지 못했으며 기존 목록은 유지했습니다.');
        }
        finally { noteCreating.current = false; setIsCreating(false); }
    };
    const createFromTabMenu = useEffectEvent((kind: WorkspaceCreationKind) => {
        if (kind === 'code') setCodeDialog(true);
        else if (kind === 'canvas') void handleCreateCanvas();
        else void handleCreateNote();
    });
    useEffect(() => {
        if (isCreating || (requestedCreation !== 'note' && requestedCreation !== 'canvas' && requestedCreation !== 'code')) return;
        const timer = window.setTimeout(() => {
            if (handledCreation.current === route.key) return;
            handledCreation.current = route.key;
            navigate({ pathname: route.pathname, search: route.search, hash: route.hash }, { replace: true, state: null });
            createFromTabMenu(requestedCreation);
        }, 0);
        return () => window.clearTimeout(timer);
    }, [isCreating, navigate, requestedCreation, route.hash, route.key, route.pathname, route.search]);
    const importCodeFile = async (file: File) => {
        if (noteCreating.current) return;
        noteCreating.current = true;
        setIsCreating(true); setError(null);
        let document: Awaited<ReturnType<typeof readCodeFile>> | undefined;
        try { document = await readCodeFile(file); }
        catch (error) { setError(error instanceof Error ? error.message : '파일을 읽지 못했습니다.'); }
        finally { noteCreating.current = false; setIsCreating(false); }
        if (document) await handleCreateNote(document);
    };
    const beginRename = (document: WorkspaceFile) => {
        setEditingCanvasId(workspaceFileKey(document)); setEditingCanvasTitle(document.title);
    };
    const renameFile = async (document: WorkspaceFile) => {
        if (document.kind === 'canvas') return handleUpdateCanvas(document.id);
        if (!editingCanvasTitle.trim()) return;
        try {
            await waitForNoteSave(owner, document.id);
            await updateNoteTitle(document.id, editingCanvasTitle.trim(), { revision: (document.revision ?? 0) + 1, clientId: getSyncClientId() });
            setEditingCanvasId(null); await loadLibrary();
        } catch { setError('노트 이름을 수정하지 못했습니다. 기기 초안은 유지됩니다.'); }
    };
    const deleteFile = async (document: WorkspaceFile) => {
        if (document.kind === 'canvas') return handleDeleteCanvas(document.id);
        try {
            pauseNoteSave(owner, document.id); await waitForNoteSave(owner, document.id);
            await deleteNote(document.id); await noteDrafts.remove(owner, document.id);
            setConfirmingDeleteId(null); await loadLibrary();
        } catch { setError('노트를 삭제하지 못했습니다.'); }
    };
    const moveFile = async (kind: 'canvas' | 'note', id: string, destination: string) => {
        if (movingCanvasId) return;
        const source = workspaceFolders.find(folder => (kind === 'note' ? folder.note_ids : folder.canvas_ids).includes(id));
        const target = destination ? workspaceFolders.find(folder => `shared:${folder.id}` === destination) : source;
        if (!target || (destination && target.id === source?.id)) return;
        setMovingCanvasId(id);
        setError(null);
        try {
            await moveWorkspaceMember(target, kind, id, !destination);
            await loadLibrary();
        } catch {
            setError('자료를 이동하지 못했습니다. 목록을 새로고침하고 다시 시도하세요.');
        } finally { setMovingCanvasId(null); }
    };
    const filePath = (document: WorkspaceFile) => `/${document.kind === 'note' ? 'blog' : 'canvas'}/${document.id}`;
    const canvasRow = (document: WorkspaceFile) => {
        const note = document.kind === 'note';
        const key = workspaceFileKey(document);
        const name = note ? '노트' : '캔버스';
        const pending = !note && isOptimisticCanvas(document.id);
        const folder = workspaceFolders.find(folder => (note ? folder.note_ids : folder.canvas_ids).includes(document.id));
        return <div key={key} role="row" className="canvas-file-row" data-file-kind={document.kind}
            data-pending={pending ? 'true' : 'false'} tabIndex={pending ? -1 : 0} draggable={!pending}
            onDragStart={event => { event.dataTransfer.setData('text/plain', document.id); event.dataTransfer.setData('application/x-flownote-kind', document.kind); }}
            onClick={event => {
                if (pending || event.defaultPrevented || event.target instanceof Element && event.target.closest('button,input,select,.canvas-delete-confirm')) return;
                navigate(filePath(document));
            }}
            onKeyDown={event => {
                if (event.target !== event.currentTarget || pending) return;
                if (event.key === 'Enter') navigate(filePath(document));
                if (event.key === 'F2') { event.preventDefault(); beginRename(document); }
                if (event.key === 'Delete') setConfirmingDeleteId(key);
            }}>
            <div role="cell" className="canvas-file-main">
                {pending ? <Loader2 size={19} className="canvas-loading-icon" /> : note ? <FileText size={19} aria-hidden="true" /> : <Palette size={19} aria-hidden="true" />}
                {pending ? <div role="status"><strong>{document.title}</strong><small>서버에 만드는 중</small></div>
                    : editingCanvasId === key ? <div className="canvas-inline-rename">
                        <input aria-label={`${name} 이름`} value={editingCanvasTitle} onChange={event => setEditingCanvasTitle(event.target.value)}
                            onKeyDown={event => { if (event.key === 'Enter') void renameFile(document); if (event.key === 'Escape') setEditingCanvasId(null); }} autoFocus />
                        <button onClick={() => void renameFile(document)} aria-label="이름 저장"><Check size={16} /></button>
                        <button onClick={() => setEditingCanvasId(null)} aria-label="이름 수정 취소"><X size={16} /></button>
                    </div> : <button className="canvas-file-name" onClick={() => navigate(filePath(document))} title={document.title}>{document.title || '제목 없음'}</button>}<small className="workspace-file-type">{name}</small>
            </div>
            <div role="cell" className="canvas-file-date">{formatDate(document.updated_at ?? document.created_at)}</div>
            <div role="cell" className="canvas-file-kind">{name}</div>
            <div role="cell" className="canvas-file-actions">
                {!pending && <>
                    <select aria-label={`${document.title} 이동`} disabled={!!movingCanvasId}
                        value={folder ? `shared:${folder.id}` : ''}
                        onChange={event => void moveFile(document.kind, document.id, event.target.value)}>
                        <option value="">미분류</option>{workspaceFolders.map(folder => <option key={folder.id} value={`shared:${folder.id}`}>{folderLabel(folder.id)}</option>)}
                    </select>
                    <button aria-label={`${document.title} 이름 수정`} title="이름 수정" onClick={() => beginRename(document)}><Pencil size={15} /></button>
                    <button aria-label={`${document.title} 삭제`} title={`${name} 삭제`} onClick={() => setConfirmingDeleteId(key)}><Trash2 size={15} /></button>
                </>}
            </div>
            {confirmingDeleteId === key && <div className="canvas-delete-confirm" role="alert">
                <span>이 {name}를 삭제할까요?</span><button onClick={() => void deleteFile(document)}>삭제</button><button onClick={() => setConfirmingDeleteId(null)}>취소</button>
            </div>}
        </div>;
    };

    const topbarActions: WorkspaceMenuAction[] = [
        { label: '새 캔버스', icon: <Palette size={19} aria-hidden="true" />, run: () => void handleCreateCanvas(), disabled: isCreating },
        { label: '새 노트', icon: <FilePlus2 size={19} aria-hidden="true" />, run: () => void handleCreateNote(), disabled: isCreating },
        { label: '새 코드 파일', icon: <FileCode2 size={19} aria-hidden="true" />, run: () => setCodeDialog(true), disabled: isCreating },
        { label: '코드 파일 가져오기', icon: <Upload size={19} aria-hidden="true" />, run: () => codeInput.current?.click(), disabled: isCreating },
        { label: '새 폴더', icon: <FolderPlus size={18} aria-hidden="true" />, run: () => openFolderForm(selectedFolder?.id ?? null), disabled: isCreatingFolder },
    ];

    const missingFolder = location.startsWith('shared:') && !selectedFolder && !isLoading &&
        <p role="status">선택한 폴더를 찾을 수 없습니다. 원본 자료는 유지되며 미분류에서 확인할 수 있습니다.</p>;
    const explorerContents = <>
        {chrome && <WorkspaceSidebarNavigation>
            {compactExplorer && <button ref={explorerClose} type="button" aria-label="탐색기 닫기" onClick={closeExplorer}><X size={19} aria-hidden="true" /></button>}
        </WorkspaceSidebarNavigation>}
        <div className="workspace-explorer-heading"><span>탐색기</span><div className="canvas-explorer-heading-actions">{!chrome && compactExplorer && <button ref={explorerClose} type="button" aria-label="탐색기 닫기" onClick={closeExplorer}><X size={19} aria-hidden="true" /></button>}<button aria-label="목록 새로고침" onClick={reloadResources}><RefreshCw size={15} /></button></div></div>
        <nav aria-label="작업 공간 위치">
            {([['recent', '최근 항목', Clock3], ['all', '모든 파일', PanelsTopLeft], ['unfiled', '미분류', Files]] as const).map(([id, label, Icon]) =>
                <button key={id} aria-current={location === id ? 'page' : undefined} onClick={() => selectLocation(id)}><Icon size={17} /><span>{label}</span></button>)}
        </nav>
        {explorerOverlay && missingFolder}
        <div role="tree" aria-label="폴더" onKeyDown={event => {
            const target = event.target as HTMLElement;
            if (target.getAttribute('role') !== 'treeitem') return;
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]'));
            const index = items.indexOf(target);
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                event.preventDefault();items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
            }
            const id = target.dataset.folder;
            if (id && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                event.preventDefault(); setCollapsedFolderIds(current => { const next = new Set(current); if (event.key === 'ArrowLeft') next.add(id); else next.delete(id); return next; });
            }
        }}>
            <SharedFolderTree folders={workspaceFolders} notes={notes} canvases={documents} selected={location}
                collapsed={id => collapsedFolderIds.has(id)} select={selectLocation} toggle={toggleFolder}
                open={(kind, id) => navigate(`/${kind === 'note' ? 'blog' : 'canvas'}/${id}`)}
                edit={openFolderEditor} remove={confirmFolderDelete} createChild={folder => openFolderForm(folder.id)}
                move={(folder, kind, id) => void moveFile(kind, id, `shared:${folder.id}`)} busy={!!movingCanvasId} />
        </div>
        {chrome && <><WorkspaceFavorites files={resourceFiles} close={compactExplorer ? closeExplorer : undefined} /><WorkspaceSidebarAccount /></>}
    </>;

    return <section className="canvas-library workspace-surface" data-testid="canvas-explorer" data-unified="true" aria-label="노트와 캔버스 작업 공간" onKeyDown={event => {
        if (event.key !== 'Escape') return;
        if (event.target instanceof Element && event.target.closest('dialog[open]')) return;
        const menu = event.currentTarget.querySelector<HTMLDetailsElement>('details[open]');
        if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); }
        else if (compactExplorer && explorerOpen) { event.preventDefault(); closeExplorer(); }
    }}>
        <header data-app-header={!isInstalledApp || undefined} className="workspace-document-bar canvas-library-topbar" onClickCapture={event => {
            if (explorerOverlay && event.target instanceof Node && !explorerToggle.current?.contains(event.target)) setExplorerOpen(false);
        }}>
            <button ref={explorerToggle} aria-label="탐색기 토글" aria-expanded={explorerOpen} aria-controls="canvas-folder-explorer" onClick={() => { if (explorerOpen) closeExplorer(); else setExplorerOpen(true); }}><Menu size={19} aria-hidden="true" /></button>
            <h1 className="workspace-bar-title">작업 공간</h1>
            <WorkspaceActionButtons actions={topbarActions} />
            <WorkspaceActionMenu label="작업 공간 더보기" triggerClassName="canvas-topbar-overflow" icon={<Plus size={19} aria-hidden="true" />}
                actions={topbarActions} fallbackFocus={explorerToggle} />
            {chrome?.headerActions}
            <input ref={codeInput} type="file" hidden aria-label="코드 파일 선택" accept={CODE_FILE_ACCEPT} disabled={isCreating} onChange={event => {
                const file = event.currentTarget.files?.[0]; event.currentTarget.value = '';
                if (file) void importCodeFile(file);
            }} />
        </header>
        <div className="canvas-library-body">
            {explorerOverlay && <div className="canvas-explorer-shield" aria-hidden="true" onClick={closeExplorer} />}
            <aside id="canvas-folder-explorer" className={`workspace-explorer-panel canvas-explorer ${explorerOpen ? 'is-open' : ''}`}
                data-overlay={compactExplorer} aria-label="파일 탐색기">
                {explorerContents}
            </aside>
            {!explorerOverlay && <WorkspaceTabBar />}
            <main className="canvas-library-content" inert={explorerOverlay} aria-label="노트와 캔버스 파일 목록" onDragOver={event => event.preventDefault()} onDrop={event => { if (location === 'unfiled') void handleDropOnUnfiled(event); }}>
                <div className="canvas-location-toolbar">
                    <h2 title={selectedFolder ? folderLabel(selectedFolder.id) : locationName}>{locationName}</h2>
                    <label className="canvas-search"><Search size={16} /><input aria-label="노트와 캔버스 검색" placeholder="파일 검색" value={search} onChange={event => setSearch(event.target.value)} /></label>
                    <select aria-label="파일 종류" value={fileKind} onChange={event => setFileKind(event.target.value as typeof fileKind)}><option value="all">전체</option><option value="note">노트</option><option value="canvas">캔버스</option></select>
                    <select aria-label="파일 정렬" value={sort} onChange={event => setSort(event.target.value as typeof sort)}><option value="recent">수정순</option><option value="title">이름순</option></select>
                    {selectedFolder && <details className="canvas-folder-menu"><summary aria-label="현재 폴더 동작"><Ellipsis size={18} /></summary><div>
                        <button onClick={event => {
                            event.currentTarget.closest('details')?.removeAttribute('open');
                            openFolderForm(selectedFolder.id);
                        }}>하위 폴더 만들기</button>
                        <button onClick={event => {
                            event.currentTarget.closest('details')?.removeAttribute('open');
                            openFolderEditor(selectedFolder);
                        }}>폴더 이름·위치 변경</button>
                        <button onClick={event => {
                            event.currentTarget.closest('details')?.removeAttribute('open');
                            confirmFolderDelete(selectedFolder);
                        }}>폴더만 삭제 (자료 유지)</button>
                    </div></details>}
                </div>
                {(showFolderForm || editingFolderId) && <form className="canvas-folder-form" onSubmit={event => { event.preventDefault(); void (editingFolderId ? handleUpdateFolder(editingFolderId) : handleCreateFolder()); }}>
                    <strong>{editingFolderId ? '폴더 수정' : '새 폴더'}</strong>
                    <label>상위 폴더
                        <select aria-label="상위 폴더" value={currentForm.parentId ?? ''} disabled={isCreatingFolder}
                            onChange={event => (editingFolderId ? setEditingFolderForm : setFolderForm)(current => ({ ...current, parentId: event.target.value || null }))}>
                            <option value="">최상위</option>
                            {allowedParents.map(folder => <option key={folder.id} value={folder.id}>{folderLabel(folder.id)}</option>)}
                        </select>
                    </label>
                    <input aria-label="폴더 이름" placeholder="폴더 이름" autoFocus value={currentForm.name} disabled={isCreatingFolder}
                        onChange={event => (editingFolderId ? setEditingFolderForm : setFolderForm)(current => ({ ...current, name: event.target.value }))} />
                    <button type="submit" disabled={isCreatingFolder || !currentForm.name.trim()}>{editingFolderId ? '폴더 저장' : '폴더 만들기'}</button>
                    <button type="button" onClick={() => { setShowFolderForm(false); setEditingFolderId(null); }}>취소</button>
                </form>}
                {!explorerOverlay && missingFolder}
                {error && <div className="canvas-library-error" role="alert">{error}<button onClick={() => void loadLibrary()}>다시 시도</button></div>}
                {isLoading ? <div className="canvas-library-empty" role="status"><Loader2 size={22} className="canvas-loading-icon" />파일을 불러오는 중…</div> : <section data-testid={location === 'recent' ? 'canvas-recent-section' : 'canvas-folder-section'}>
                    {visibleSubfolders.length > 0 && <nav className="canvas-subfolders" aria-label={selectedFolder ? '하위 폴더' : '최상위 폴더'}>
                        {visibleSubfolders.map(folder => <button key={folder.id} type="button" onClick={() => {
                            revealFolderPath(folder.parent_id ?? null);
                            selectLocation(`shared:${folder.id}`);
                        }}><Folder size={17} aria-hidden="true" /><span>{folder.name}</span></button>)}
                    </nav>}
                    <div role="table" aria-label={`${locationName} 파일`} className="canvas-files-table">
                        <div role="row" className="canvas-files-heading"><span role="columnheader">이름</span><span role="columnheader" className="canvas-file-date">수정한 날짜</span><span role="columnheader" className="canvas-file-kind">유형</span><span role="columnheader">위치 · 동작</span></div>
                        <div role="rowgroup">{visibleDocuments.map(canvasRow)}</div>
                    </div>
                    {visibleDocuments.length === 0 && visibleSubfolders.length === 0 && <div className="canvas-library-empty"><Folder size={35} strokeWidth={1.2} /><h3>{search ? '일치하는 파일이 없습니다.' : '이 위치에 파일이 없습니다.'}</h3><p>{search ? '다른 이름으로 검색해 보세요.' : '새 노트·캔버스를 만들거나 폴더로 이동해 보세요.'}</p></div>}
                </section>}
                <footer className="canvas-library-status">{visibleDocuments.length}개 항목</footer>
            </main>
        </div>
        {codeDialog && <CodeFileDialog close={() => setCodeDialog(false)} create={(title, language) => {
            setCodeDialog(false); void handleCreateNote({ title, content: newCodeContent(language) });
        }} />}
    </section>;
}
