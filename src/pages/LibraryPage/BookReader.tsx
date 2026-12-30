import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Bookmark, ChevronLeft, ChevronRight, Minus, Plus, MoreVertical, Search, BookOpen, Columns2, File, SlidersHorizontal } from 'lucide-react';
import { bookPage, openBookPdf, readBookFile, readerPages, stepReaderPage, createWheelPager, swipePageDirection, type Book, type ReadingRegion, type BookChange, type ReaderLayout } from '@/features/library';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { WorkspaceIcon } from '@/shared/ui/featureIcons';
import ReaderDictionary from './ReaderDictionary';
import LibraryDialog from './LibraryDialog';
import ReaderPage from './ReaderPage';

const selectedText = () => Boolean(window.getSelection()?.toString().trim());
const editableTarget = (target: EventTarget | null) => target instanceof Element && !!target.closest('input,textarea,select,button,a,[contenteditable=true],[role=dialog],[role=menu]');
const fitZoom = 1;
const maxZoom = 3;
const clampZoom = (zoom: number) => Math.min(maxZoom, Math.max(fitZoom, Math.round(zoom * 100) / 100));

export default function BookReader({ book, owner, initialPage, onPageChange, onNavigateToWorkspace, savePage, bookmark, change }: {
  initialPage?: number; onPageChange: (page: number) => void;
  book: Book; owner: string; onNavigateToWorkspace: () => void; savePage: (page: number) => Promise<void>; bookmark: (page: number) => void; change: (change: BookChange) => Promise<void>;
}) {
  const preference = `flownote.reader-layout:${owner}:${book.id}`;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null), [page, setPage] = useState(initialPage ?? book.page);
  const [layout, setLayout] = useState<ReaderLayout>(() => { try { return localStorage.getItem(preference) === 'spread' ? 'spread' : 'single'; } catch { return 'single'; } });
  const [region, setRegion] = useState<ReadingRegion>('page'), [zoom, setZoom] = useState(fitZoom), [width, setWidth] = useState(0);
  const [readyPages, setReadyPages] = useState<{ key: string; pages: number[] }>({ key: '', pages: [] });
  const [renderError, setRenderError] = useState({ key: '', message: '' }), [error, setError] = useState(''), [saveError, setSaveError] = useState(''), [savedPage, setSavedPage] = useState(0);
  const [menu, setMenu] = useState(false), [details, setDetails] = useState(false), [settings, setSettings] = useState(false);
  const [dictionary, setDictionary] = useState<{ term: string; page: number } | null>(null), [selection, setSelection] = useState<{ term: string; page: number } | null>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null), menuPanel = useRef<HTMLDivElement>(null), scroll = useRef<HTMLDivElement>(null), reader = useRef<HTMLElement>(null);
  const [wheelPager] = useState(createWheelPager);
  const touch = useRef<{ x: number; y: number; at: number; max: number } | null>(null), contacts = useRef(new Set<number>());
  const pages = useMemo(() => readerPages(page, book.pages, layout), [page, book.pages, layout]);
  const cellWidth = Math.max(1, Math.floor((width - (layout === 'spread' ? 16 : 0)) / (layout === 'spread' ? 2 : 1)));
  const renderKey = `${pages.join(',')}/${layout}/${region}/${zoom}/${width}`;
  const ready = readyPages.key === renderKey && pages.every(n => readyPages.pages.includes(n));
  const hasDialog = menu || details || settings || dictionary !== null;
  const range = pages.length > 1 ? `${pages[0]}–${pages.at(-1)}` : String(pages[0]);
  const onReady = useCallback((n: number, key: string) => setReadyPages(current => current.key === key
    ? current.pages.includes(n) ? current : { key, pages: [...current.pages, n] } : { key, pages: [n] }), []);
  const onError = useCallback((key: string, message: string) => setRenderError({ key, message }), []);
  const setSpread = (next: ReaderLayout) => { setLayout(next); try { localStorage.setItem(preference, next); } catch { /* Reading continues without preference persistence. */ } };
  const goToPage = useCallback((requested: number) => {
    const next = bookPage(requested, book.pages);
    setSelection(null);
    setPage(next);
    onPageChange(next);
  }, [book.pages, onPageChange]);
  const turn = useCallback((direction: number) => {
    if (!ready || hasDialog || selectedText() || contacts.current.size) return;
    const next = stepReaderPage(page, book.pages, layout, direction);
    if (next === page) return;
    goToPage(next);
  }, [ready, hasDialog, page, book.pages, layout, goToPage]);
  useEffect(() => {
    let active = true, document: PDFDocumentProxy | undefined;
    void readBookFile(owner, book.id).then(openBookPdf).then(value => {
      document = value; if (active) setPdf(value); else void value.destroy();
    }).catch(failure => { if (active) setError(failure instanceof Error ? failure.message : 'PDF를 열지 못했습니다.'); });
    return () => { active = false; void document?.destroy().catch(() => {}); };
  }, [owner, book.id]);
  useEffect(() => {
    if (!scroll.current) return;
    const observer = new ResizeObserver(entries => setWidth(Math.max(1, Math.floor(entries[0].contentRect.width))));
    observer.observe(scroll.current); return () => observer.disconnect();
  }, []);
  useEffect(() => { scroll.current?.scrollTo({ left: 0, top: 0 }); window.getSelection()?.removeAllRanges(); }, [page, layout, region]);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    void savePage(page).then(() => { if (active) { setSaveError(''); setSavedPage(page); } })
      .catch(() => { if (active) setSaveError('읽던 위치를 저장하지 못했습니다. 기기 저장 공간을 확인해 주세요.'); });
    return () => { active = false; };
  }, [ready, page, savePage]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (!(event.target instanceof Node) || !reader.current?.contains(event.target)) return;
      if (hasDialog || editableTarget(event.target) || selectedText() || event.ctrlKey || event.metaKey || event.altKey) return;
      const direction = event.code === 'Space' || event.key === ' ' ? event.shiftKey ? -1 : 1
        : ['ArrowRight', 'PageDown'].includes(event.key) ? 1 : ['ArrowLeft', 'PageUp'].includes(event.key) ? -1 : 0;
      if (direction) { event.preventDefault(); if (!event.repeat) turn(direction); }
    };
    window.addEventListener('keydown', keyboard); return () => window.removeEventListener('keydown', keyboard);
  }, [turn, hasDialog]);
  useEffect(() => {
    const host = scroll.current; if (!host) return;
    const wheel = wheelPager;
    const handler = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        if (!hasDialog) setZoom(value => clampZoom(value - Math.sign(event.deltaY) * .1));
        wheel.reset();
        return;
      }
      if (hasDialog || selectedText() || contacts.current.size) { wheel.reset(); return; }
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      const delta = (horizontal ? event.deltaX : event.deltaY) * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? host.clientHeight : 1);
      const position = horizontal ? host.scrollLeft : host.scrollTop;
      const limit = horizontal ? host.scrollWidth - host.clientWidth : host.scrollHeight - host.clientHeight;
      const now = performance.now();
      if (wheel.isLatched(now)) { event.preventDefault(); wheel.move(delta, now, false); return; }
      if ((delta > 0 && position < limit - 2) || (delta < 0 && position > 2)) { wheel.move(delta, now, false); return; }
      event.preventDefault();
      const direction = wheel.move(delta, now);
      if (direction) turn(direction);
    };
    host.addEventListener('wheel', handler, { passive: false }); return () => host.removeEventListener('wheel', handler);
  }, [turn, hasDialog, wheelPager]);
  useEffect(() => {
    const host = scroll.current;
    if (!host) return;
    let previous = 0;
    const distance = (event: TouchEvent) => {
      const [first, second] = Array.from(event.touches);
      return first && second ? Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY) : 0;
    };
    const reset = (event: TouchEvent) => { previous = distance(event); };
    const pinch = (event: TouchEvent) => {
      const current = distance(event);
      if (event.touches.length !== 2 || !previous || !current) { previous = current; return; }
      event.preventDefault();
      if (touch.current) touch.current.max = 2;
      const ratio = current / previous;
      previous = current;
      setZoom(value => clampZoom(value * ratio));
    };
    host.addEventListener('touchstart', reset);
    host.addEventListener('touchend', reset);
    host.addEventListener('touchcancel', reset);
    host.addEventListener('touchmove', pinch, { passive: false });
    return () => {
      host.removeEventListener('touchstart', reset);
      host.removeEventListener('touchend', reset);
      host.removeEventListener('touchcancel', reset);
      host.removeEventListener('touchmove', pinch);
    };
  }, []);
  useEffect(() => {
    let clear: number | undefined;
    const selected = () => {
      if (clear !== undefined) window.clearTimeout(clear);
      const value = window.getSelection();
      const anchor = value?.anchorNode instanceof Element ? value.anchorNode : value?.anchorNode?.parentElement;
      const focus = value?.focusNode instanceof Element ? value.focusNode : value?.focusNode?.parentElement;
      const first = anchor?.closest<HTMLElement>('[data-reader-page]'), last = focus?.closest<HTMLElement>('[data-reader-page]');
      if (!ready || !value || value.isCollapsed || !anchor?.closest('.library-text-layer') || !focus?.closest('.library-text-layer') || !first || !last || !scroll.current?.contains(first) || !scroll.current.contains(last)) {
        clear = window.setTimeout(() => setSelection(null), 150); return;
      }
      const term = value.toString().trim().replace(/\s+/g, ' ');
      setSelection(term && [...term].length <= 120 ? { term, page: Number(first.dataset.readerPage) } : null);
    };
    document.addEventListener('selectionchange', selected); return () => { document.removeEventListener('selectionchange', selected); if (clear !== undefined) window.clearTimeout(clear); };
  }, [ready]);
  useEffect(() => {
    if (!menu) return;
    menuPanel.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !menuPanel.current?.contains(event.target) && !menuTrigger.current?.contains(event.target)) setMenu(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenu(false); menuTrigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [menu]);
  const pointerDown = (event: ReactPointerEvent) => {
    if (event.pointerType !== 'touch' || editableTarget(event.target)) return;
    contacts.current.add(event.pointerId);
    if (!touch.current) touch.current = { x: event.clientX, y: event.clientY, at: performance.now(), max: contacts.current.size };
    else touch.current.max = Math.max(touch.current.max, contacts.current.size);
  };
  const pointerEnd = (event: ReactPointerEvent) => {
    if (event.pointerType !== 'touch') return;
    contacts.current.delete(event.pointerId);
    const start = touch.current;
    if (contacts.current.size || !start) return;
    touch.current = null;
    if (event.type === 'pointercancel') return;
    const direction = swipePageDirection({ dx: event.clientX - start.x, dy: event.clientY - start.y, duration: performance.now() - start.at, contacts: start.max, zoom, selected: selectedText() });
    if (direction) turn(direction);
  };
  return <section ref={reader} className="book-reader reader-in-workspace" aria-label={`${book.title} 읽기`} data-layout={layout}>
    {menu && <div ref={menuPanel} className="reader-overflow-menu" role="menu" aria-label="읽기 메뉴 항목" onKeyDown={event => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button')), index = items.indexOf(document.activeElement as HTMLButtonElement);
      items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    }}>
      <button role="menuitem" onClick={() => { setSettings(true); setMenu(false); }}><SlidersHorizontal size={17} />읽기 설정</button>
      <button role="menuitem" onClick={() => { setDetails(true); setMenu(false); }}>책 제목·분야 수정</button>
      <button role="menuitem" onClick={() => { setDictionary({ term: '', page }); setMenu(false); }}><BookOpen size={17} />사전·단어장</button>
    </div>}
    <header className="reader-floating-header">
      <button type="button" onClick={onNavigateToWorkspace} aria-label="작업 공간으로" title="작업 공간으로">
        <WorkspaceIcon size={18} aria-hidden="true" /><span>작업 공간</span>
      </button>
      <h1 title={book.title}>{book.title}</h1>
      <div className="reader-layout-switch" role="group" aria-label="페이지 배치">
        <button aria-label="한 쪽 보기" aria-pressed={layout === 'single'} onClick={() => setSpread('single')}><File size={18} /><span>한 쪽</span></button>
        <button aria-label="두 쪽 보기" aria-pressed={layout === 'spread'} onClick={() => setSpread('spread')}><Columns2 size={18} /><span>두 쪽</span></button>
      </div>
      <button aria-label="현재 페이지 책갈피" aria-pressed={book.bookmarks.includes(page)} onClick={() => bookmark(page)}><Bookmark size={18} /></button>
      <button ref={menuTrigger} aria-label="읽기 메뉴" aria-expanded={menu} onClick={() => setMenu(value => !value)}><MoreVertical size={20} /></button>
    </header>
    <div className="book-page-scroll" ref={scroll} tabIndex={0} aria-label="PDF 페이지 확대 영역" data-testid="library-reader-viewport" style={{ touchAction: zoom > fitZoom ? 'pan-x pan-y' : 'pan-y' }}
      onPointerDown={pointerDown} onPointerUp={pointerEnd} onPointerCancel={pointerEnd}>
      <div className={`reader-spread reader-spread-${layout}`} style={{ width: Math.round(cellWidth * zoom) * (layout === 'spread' ? 2 : 1) + (layout === 'spread' ? 16 : 0) }} aria-busy={!ready}>
        {pdf && width > 0 && pages.map(n => <ReaderPage key={n} pdf={pdf} page={n} width={cellWidth} zoom={zoom} region={region} renderKey={renderKey} onReady={onReady} onError={onError} onNavigate={goToPage} />)}
        {layout === 'spread' && pages.length === 1 && <div className="reader-blank-sheet" aria-hidden="true" />}
      </div>
    </div>
    {(error || saveError || renderError.key === renderKey) && <p role="alert" className="reader-error">{error || saveError || renderError.message}</p>}
    {!ready && !error && <div className="reader-loading" role="status">페이지를 준비하고 있습니다…</div>}
    <footer className="reader-floating-toolbar">
      <button aria-label="이전 페이지" disabled={!ready || pages[0] <= 1} aria-disabled={!ready || pages[0] <= 1} onClick={() => turn(-1)} title="Shift+Space"><ChevronLeft size={20} /></button>
      <form onSubmit={event => { event.preventDefault(); goToPage(Number(new FormData(event.currentTarget).get('page'))); }}>
        <input aria-label="이동할 페이지" name="page" type="number" min={1} max={book.pages} defaultValue={page} key={page} required /><span>/ {book.pages}</span><button>이동</button>
      </form>
      <button aria-label="다음 페이지" disabled={!ready || pages.at(-1)! >= book.pages} aria-disabled={!ready || pages.at(-1)! >= book.pages} onClick={() => turn(1)} title="Space"><ChevronRight size={20} /></button>
      <span className="reader-toolbar-divider" />
      <button aria-label="축소" disabled={zoom <= fitZoom} onClick={() => setZoom(value => clampZoom(value - .25))}><Minus size={16} /></button>
      <button aria-label="폭 맞춤" onClick={() => setZoom(fitZoom)}>{Math.round(zoom * 100)}%</button>
      <button aria-label="확대" disabled={zoom >= maxZoom} onClick={() => setZoom(value => clampZoom(value + .25))}><Plus size={16} /></button>
      <button aria-label="읽기 설정" onClick={() => setSettings(true)}><SlidersHorizontal size={18} /></button>
    </footer>
    <div className="reader-progress-dock"><span role="status" aria-label="현재 읽기 위치">{range} / {book.pages}쪽{ready ? savedPage === page ? ' · 저장됨' : '' : ' · 불러오는 중'}</span>
      <span className="reader-progress-line" role="progressbar" aria-label="책 읽기 진행률" aria-valuemin={1} aria-valuemax={book.pages} aria-valuenow={page} style={{ '--reader-progress': `${page / book.pages * 100}%` } as React.CSSProperties} />
    </div>
    {selection && <button className="reader-selection-action" onMouseDown={event => event.preventDefault()} onClick={() => setDictionary(selection)}><Search size={16} />“{selection.term.slice(0, 24)}” 단어 보관</button>}
    {dictionary && <ReaderDictionary key={`${dictionary.page}:${dictionary.term}`} owner={owner} book={book} page={dictionary.page} initialTerm={dictionary.term} close={() => { setDictionary(null); setSelection(null); window.getSelection()?.removeAllRanges(); window.setTimeout(() => menuTrigger.current?.focus(), 0); }} />}
    {settings && <LibraryDialog title="읽기 설정" close={() => setSettings(false)}><div className="reader-settings">
      <label>페이지 배치<select aria-label="페이지 배치 설정" value={layout} onChange={event => setSpread(event.target.value as ReaderLayout)}><option value="single">한 쪽 보기</option><option value="spread">두 쪽 보기</option></select></label>
      <label>페이지 보기<select aria-label="페이지 보기" value={region} onChange={event => setRegion(event.target.value as ReadingRegion)}><option value="page">전체 페이지</option><option value="trim">여백 줄이기</option><option value="left">왼쪽 단 집중</option><option value="right">오른쪽 단 집중</option></select></label>
      <p>PDF 영역에서 왼쪽으로 밀면 이전 쪽, 오른쪽으로 밀면 다음 쪽으로 이동합니다. 두 손가락이나 Ctrl+휠로 확대할 수 있습니다.</p>
      {book.bookmarks.length > 0 && <nav className="book-page-marks" aria-label="페이지 책갈피 목록">{book.bookmarks.map(n => <button key={n} onClick={() => { goToPage(n); setSettings(false); }}>{n}쪽</button>)}</nav>}
      <button className="library-primary" onClick={() => setSettings(false)}>읽기 계속</button>
    </div></LibraryDialog>}
    {details && <LibraryDialog title="책 세부 정보 수정" close={() => setDetails(false)}><form className="library-form" onSubmit={event => {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      void change({ type: 'details', title: String(data.get('title')), subject: String(data.get('subject')) }).then(() => setDetails(false)).catch(failure => setSaveError(String(failure)));
    }}><label>책 제목<input name="title" defaultValue={book.title} maxLength={160} required /></label><label>분야 / 칸막이<input name="subject" defaultValue={book.subject} maxLength={40} required /></label><button>제목·분야 저장</button>{saveError && <p role="alert">{saveError}</p>}</form></LibraryDialog>}
  </section>;
}
