import { WorkspaceIcon } from '@/shared/ui/featureIcons';
import React from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, CalendarDays } from 'lucide-react';
import type { WorkspaceDrawingTool } from '@/features/canvas';
import type { CanvasLoadTrigger, CanvasSaveState } from '@/features/canvas';
import { BringToFront, Check, ChevronDown, ClipboardPaste, Copy, Download, Eraser, Hand, Highlighter, ImagePlus, Lasso, Loader2, MoreVertical, Palette, PenLine, Pencil, RefreshCw, RotateCcw, RotateCw, SendToBack, Square, Settings, Trash2, TriangleAlert, Type, Upload, X, ZoomIn, ZoomOut } from 'lucide-react';

interface ToolbarProps {
  canvasTitle: string;
  onNavigateToWorkspace: () => void;
  onRenameCanvas: (title: string) => Promise<void>;
  tool: WorkspaceDrawingTool;
  setTool: (tool: WorkspaceDrawingTool) => void;
  handleAssetUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  isImportingAssets: boolean;
  assetImportMessage: string;
  handleSave: () => Promise<void>;
  onRecoverConflict: () => Promise<void>;
  handleLoad: (trigger?: CanvasLoadTrigger) => Promise<void>;
  cancelCanvasLoad: () => void;
  retryPendingSaves: () => Promise<void>;
  cancelPendingSaves: () => void;
  saveState: CanvasSaveState;
  handleUndo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  handleRedo: () => void;
  strokeWidth: number;
  onStrokeWidthChange: (width: number) => void;
  lassoSelectionCount: number;
  hasCopiedLassoSelection: boolean;
  onCopyLassoSelection: () => void;
  onPasteLassoSelection: () => void;
  onDeleteLassoSelection: () => void;
  onScaleLassoSelection: (factor: number) => void;
  onChangeLassoSelectionColor: (color: string) => void;
  onBringLassoSelectionToFront: () => void;
  onSendLassoSelectionToBack: () => void;
  onClearLassoSelection: () => void;
  penColor: string;
  onPenColorChange: (color: string) => void;
  isCanvasSettingsVisible: boolean;
  onToggleCanvasSettingsVisible: () => void;
  onOpenPlannerSuggestions: () => void;
  isPdfReaderVisible: boolean;
  onTogglePdfReader: (trigger: HTMLButtonElement) => void;
}

const PEN_COLORS = [
  { label: '검정', value: '#000000' },
  { label: '민트', value: '#008a68' },
  { label: '빨강', value: '#DC2626' },
  { label: '파랑', value: '#2563EB' },
  { label: '초록', value: '#16A34A' },
  { label: '노랑', value: '#D97706' },
  { label: '보라', value: '#7C3AED' },
];

// 장식용 Palette(16)는 스와치와 정렬을 맞추기 위해 작게 유지한다.
const TOOLBAR_ICON_SIZE = 17;
const QUICK_COLORS = [PEN_COLORS[0], PEN_COLORS[1], PEN_COLORS[6], PEN_COLORS[2], PEN_COLORS[5]];

const floatingToolbarClass = 'canvas-tool-surface workspace-tool-surface pointer-events-auto';
const iconButtonClass = 'canvas-icon-button workspace-tool-button';
const libraryButtonClass = `${iconButtonClass} workspace-tool-surface shadow-sm`;

const TOUCH_TAP_MAX_MOVEMENT = 10;
const TOUCH_CLICK_SUPPRESSION_MS = 700;

type TouchActivation = (action: () => void) => {
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: React.PointerEvent<HTMLElement>) => void;
  onClick: (event: React.MouseEvent<HTMLElement>) => void;
};

const useTouchActivation = (): TouchActivation => {
  const touchStartsRef = React.useRef(new Map<number, { x: number; y: number }>());
  // No touch has occurred on mount: allow mouse/keyboard actions immediately.
  const lastTouchActivationAtRef = React.useRef(Number.NEGATIVE_INFINITY);

  return React.useCallback((action: () => void) => ({
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
      event.stopPropagation();
      touchStartsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
      const start = touchStartsRef.current.get(event.pointerId);
      touchStartsRef.current.delete(event.pointerId);
      event.stopPropagation();
      if (!start) return;

      const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
      if (moved > TOUCH_TAP_MAX_MOVEMENT) return;

      event.preventDefault();
      lastTouchActivationAtRef.current = performance.now();
      action();
    },
    onPointerCancel: (event: React.PointerEvent<HTMLElement>) => {
      touchStartsRef.current.delete(event.pointerId);
    },
    onClick: (event: React.MouseEvent<HTMLElement>) => {
      if (performance.now() - lastTouchActivationAtRef.current < TOUCH_CLICK_SUPPRESSION_MS) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      action();
    },
  }), []);
};

interface ColorSwatchButtonProps {
  color: { label: string; value: string };
  selected?: boolean;
  onSelect: () => void;
  touchActivation: TouchActivation;
  labelPrefix: string;
}

const ColorSwatchButton: React.FC<ColorSwatchButtonProps> = ({ color, selected, onSelect, touchActivation, labelPrefix }) => (
  <button
    type="button"
    {...touchActivation(onSelect)}
    className="canvas-icon-button canvas-color-button"
    aria-label={`${labelPrefix} ${color.label}`}
    aria-pressed={selected}
  >
    <span
      className="canvas-color-sample"
      style={{ backgroundColor: color.value === '#000000' ? 'var(--workspace-ink)' : color.value }}
    />
  </button>
);

interface PenColorPaletteProps {
  penColor: string;
  onPenColorChange: (color: string) => void;
  touchActivation: TouchActivation;
}

const PenColorPalette: React.FC<PenColorPaletteProps> = ({ penColor, onPenColorChange, touchActivation }) => {
  const isPenColorInPalette = PEN_COLORS.some((color) => color.value.toLowerCase() === penColor.toLowerCase());
  return (
    <div
      id="canvas-pen-color-palette"
      data-pen-palette="true"
      className={`${floatingToolbarClass} canvas-toolbar-scroll canvas-pen-palette`}
      role="dialog"
      aria-label="펜 색상 선택"
    >
      <Palette size={16} className="ml-2 mr-1 shrink-0 text-stone-500" aria-hidden="true" />
      {!isPenColorInPalette && (
        <span className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center" aria-label="현재 펜 색상">
          <span className="h-8 w-8 rounded-full shadow-sm ring-2 ring-stone-950 ring-offset-2" style={{ backgroundColor: penColor }} />
        </span>
      )}
      {PEN_COLORS.map((color) => (
        <ColorSwatchButton
          key={color.value}
          color={color}
          selected={penColor.toLowerCase() === color.value.toLowerCase()}
          onSelect={() => onPenColorChange(color.value)}
          touchActivation={touchActivation}
          labelPrefix="펜 색상"
        />
      ))}
    </div>
  );
};

interface CanvasTitleEditorProps {
  canvasTitle: string;
  onRenameCanvas: (title: string) => Promise<void>;
  className: string;
}

const CanvasTitleEditor: React.FC<CanvasTitleEditorProps> = ({ canvasTitle, onRenameCanvas, className }) => {
  const [isEditing, setIsEditing] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState(canvasTitle);
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const cancelEditing = () => {
    setDraftTitle(canvasTitle);
    setError(null);
    setIsEditing(false);
  };

  const saveTitle = async () => {
    const nextTitle = draftTitle.trim();
    if (!nextTitle || isSaving) return;
    if (nextTitle === canvasTitle) {
      setIsEditing(false);
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      await onRenameCanvas(nextTitle);
      setIsEditing(false);
    } catch {
      setError('제목을 저장하지 못했습니다.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isEditing) {
    return (
      <button
        type="button"
        className={`${className} gap-2 text-left`}
        onClick={() => { setDraftTitle(canvasTitle); setError(null); setIsEditing(true); }}
        aria-label={`캔버스 제목 편집: ${canvasTitle}`}
      >
        <span className="min-w-0 flex-1 truncate">{canvasTitle}</span>
        <Pencil size={14} className="shrink-0 text-stone-500" aria-hidden="true" />
      </button>
    );
  }

  return (
    <form
      className={`${className} gap-1 px-2`}
      onSubmit={(event) => { event.preventDefault(); void saveTitle(); }}
    >
      <input
        className="canvas-title-input"
        value={draftTitle}
        disabled={isSaving}
        onChange={(event) => { setDraftTitle(event.target.value); setError(null); }}
        onKeyDown={(event) => { if (event.key === 'Escape') cancelEditing(); }}
        aria-label="캔버스 제목"
        maxLength={120}
        autoFocus
      />
      <button type="submit" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-stone-100 disabled:opacity-40" disabled={!draftTitle.trim() || isSaving} aria-label="제목 저장">
        {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
      </button>
      <button type="button" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-stone-100" onClick={cancelEditing} disabled={isSaving} aria-label="제목 편집 취소">
        <X size={15} />
      </button>
      {error && <span className="canvas-title-error" role="alert">{error}</span>}
    </form>
  );
};

export const Toolbar: React.FC<ToolbarProps> = ({
  canvasTitle,
  onNavigateToWorkspace,
  onRenameCanvas,
  tool,
  setTool,
  handleAssetUpload,
  isImportingAssets,
  assetImportMessage,
  handleSave,
  onRecoverConflict,
  handleLoad,
  cancelCanvasLoad,
  retryPendingSaves,
  cancelPendingSaves,
  saveState,
  handleUndo,
  canUndo,
  canRedo,
  handleRedo,
  strokeWidth,
  onStrokeWidthChange,
  lassoSelectionCount,
  hasCopiedLassoSelection,
  onCopyLassoSelection,
  onPasteLassoSelection,
  onDeleteLassoSelection,
  onScaleLassoSelection,
  onChangeLassoSelectionColor,
  onBringLassoSelectionToFront,
  onSendLassoSelectionToBack,
  onClearLassoSelection,
  penColor,
  onPenColorChange,
  isCanvasSettingsVisible,
  onToggleCanvasSettingsVisible,
  onOpenPlannerSuggestions,
  isPdfReaderVisible,
  onTogglePdfReader,
}) => {
  const [isFileMenuOpen, setIsFileMenuOpen] = React.useState(false);
  const [isMobileToolMenuOpen, setIsMobileToolMenuOpen] = React.useState(false);
  const [isPenPaletteOpen, setIsPenPaletteOpen] = React.useState(false);
  const [actionsHost, setActionsHost] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    const host = document.getElementById('workspace-canvas-actions');
    if (host) queueMicrotask(() => setActionsHost(host));
  }, []);
  const fileMenuButtonRef = React.useRef<HTMLButtonElement>(null);
  const fileMenuRef = React.useRef<HTMLDivElement>(null);
  const mobileToolMenuButtonRef = React.useRef<HTMLButtonElement>(null);
  const mobileToolMenuRef = React.useRef<HTMLDivElement>(null);
  const touchActivation = useTouchActivation();
  const toolButtons: Array<{ tool: WorkspaceDrawingTool; label: string; icon: React.ReactNode }> = [
    { tool: 'pen', label: '펜', icon: <PenLine size={TOOLBAR_ICON_SIZE} /> },
    { tool: 'highlighter', label: '형광펜', icon: <Highlighter size={TOOLBAR_ICON_SIZE} /> },
    { tool: 'rectangle', label: '사각형', icon: <Square size={TOOLBAR_ICON_SIZE} /> },
    { tool: 'eraser', label: '지우개', icon: <Eraser size={TOOLBAR_ICON_SIZE} /> },
    { tool: 'lasso', label: '올가미', icon: <Lasso size={TOOLBAR_ICON_SIZE} /> },
    { tool: 'handle', label: '이동', icon: <Hand size={TOOLBAR_ICON_SIZE} /> },
    { tool: 'text', label: '텍스트', icon: <Type size={TOOLBAR_ICON_SIZE} /> },
  ];
  const activeTool = toolButtons.find((item) => item.tool === tool) ?? toolButtons[0];
  const shouldShowLassoActions = lassoSelectionCount > 0 || (tool === 'lasso' && hasCopiedLassoSelection);
  const isSaveBusy = saveState.status === 'loading' || saveState.status === 'saving' || saveState.status === 'retrying';
  const canCancelRetry = saveState.status !== 'conflict' && (saveState.status === 'retrying' || saveState.pendingRetries > 0);
  const saveStatusIcon = (() => {
    if (isSaveBusy) return <Loader2 size={TOOLBAR_ICON_SIZE} className="animate-spin" aria-hidden="true" />;
    if (saveState.status === 'failed' || saveState.status === 'conflict') return <TriangleAlert size={TOOLBAR_ICON_SIZE} aria-hidden="true" />;
    if (saveState.status === 'saved') return <Check size={TOOLBAR_ICON_SIZE} aria-hidden="true" />;
    return <Loader2 size={TOOLBAR_ICON_SIZE} className={saveState.status === 'pending' ? 'animate-spin' : undefined} aria-hidden="true" />;
  })();
  const saveStatusLabel = saveState.pendingRetries > 0
    ? `${saveState.message} ${saveState.pendingRetries}`
    : saveState.message;

  const activateTool = (nextTool: WorkspaceDrawingTool) => {
    setIsMobileToolMenuOpen(false);
    if (nextTool === 'pen') {
      setTool('pen');
      setIsPenPaletteOpen((open) => tool === 'pen' ? !open : true);
      return;
    }
    setIsPenPaletteOpen(false);
    setTool(nextTool);
  };

  const selectPenColor = (color: string) => {
    onPenColorChange(color);
    setIsPenPaletteOpen(false);
  };

  const toggleMobileToolMenu = () => {
    setIsFileMenuOpen(false);
    setIsPenPaletteOpen(false);
    setIsMobileToolMenuOpen((open) => !open);
  };

  const handleMobileImageUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    setIsMobileToolMenuOpen(false);
    void handleAssetUpload(event);
  };

  React.useEffect(() => {
    if (!isPenPaletteOpen) return;
    const closePalette = (event: Event) => {
      if (event.type === 'keydown') {
        if ((event as KeyboardEvent).key === 'Escape') {
          event.preventDefault();
          setIsPenPaletteOpen(false);
          document.querySelector<HTMLButtonElement>('[data-pen-trigger]')?.focus();
        }
        return;
      }
      const target = event.target;
      if (target instanceof Element && (target.closest('[data-pen-palette]') || target.closest('[data-pen-trigger]'))) return;
      setIsPenPaletteOpen(false);
    };
    document.addEventListener('keydown', closePalette);
    document.addEventListener('pointerdown', closePalette);
    return () => {
      document.removeEventListener('keydown', closePalette);
      document.removeEventListener('pointerdown', closePalette);
    };
  }, [isPenPaletteOpen]);

  React.useEffect(() => {
    if (!isMobileToolMenuOpen) return;
    const closeMenu = (restoreFocus: boolean) => {
      setIsMobileToolMenuOpen(false);
      if (restoreFocus) window.requestAnimationFrame(() => mobileToolMenuButtonRef.current?.focus());
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!mobileToolMenuRef.current?.contains(target) && !mobileToolMenuButtonRef.current?.contains(target)) {
        closeMenu(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isMobileToolMenuOpen]);

  React.useEffect(() => {
    if (!isFileMenuOpen) return;
    window.requestAnimationFrame(() => fileMenuRef.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus());
    const closeMenu = (restoreFocus: boolean) => {
      setIsFileMenuOpen(false);
      if (restoreFocus) window.requestAnimationFrame(() => fileMenuButtonRef.current?.focus());
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!fileMenuRef.current?.contains(target) && !fileMenuButtonRef.current?.contains(target)) {
        closeMenu(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isFileMenuOpen]);

  const handleFileMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[role='menuitem']:not(:disabled)"));
    if (items.length === 0) return;
    event.preventDefault();
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    const offset = event.key === 'ArrowDown' ? 1 : -1;
    items[(currentIndex + offset + items.length) % items.length].focus();
  };

  const mobileMenuItemClass = 'canvas-file-menu-item';
  const fileActions = (
    <div data-canvas-touch-allow="true" className="canvas-document-actions">
        <button
          type="button"
          {...touchActivation(onNavigateToWorkspace)}
          data-testid="canvas-library-button"
          className={libraryButtonClass}
          aria-label="작업 공간으로"
        >
          <WorkspaceIcon size={TOOLBAR_ICON_SIZE} />
        </button>
        <CanvasTitleEditor canvasTitle={canvasTitle} onRenameCanvas={onRenameCanvas} className="canvas-title-editor workspace-tool-button" />
        <div
          data-testid="canvas-save-status"
          data-save-state={saveState.status}
          className="canvas-save-status"
          role="status"
          aria-label={saveStatusLabel}
          aria-live="polite"
        >
          {saveStatusIcon}
          <span className="sr-only">{saveStatusLabel}</span>
        </div>
        <button type="button"
          onClick={event => onTogglePdfReader(event.currentTarget)}
          className="canvas-pdf-trigger canvas-icon-button workspace-tool-button"
          aria-label="PDF 책 읽기" aria-expanded={isPdfReaderVisible}
          title={isPdfReaderVisible ? 'PDF 닫기' : 'PDF 함께 보기'}
        ><BookOpen size={TOOLBAR_ICON_SIZE} /><span>{isPdfReaderVisible ? 'PDF 닫기' : 'PDF 함께 보기'}</span></button>
        <div className="canvas-desktop-file-controls">
          {saveState.status === 'failed' && <button type="button" className={iconButtonClass} {...touchActivation(() => { void retryPendingSaves(); })} aria-label="저장 재시도"><RefreshCw size={TOOLBAR_ICON_SIZE} /></button>}
          {saveState.status === 'conflict' && <button type="button" className={iconButtonClass} {...touchActivation(() => { void onRecoverConflict(); })} aria-label="초안을 새 캔버스로 복구"><Copy size={TOOLBAR_ICON_SIZE} /></button>}
          {canCancelRetry && <button type="button" className={iconButtonClass} {...touchActivation(cancelPendingSaves)} aria-label="저장 재시도 취소"><X size={TOOLBAR_ICON_SIZE} /></button>}
          <button type="button" className={iconButtonClass} {...touchActivation(() => { void handleSave(); })} aria-label="캔버스 저장" title="캔버스 저장"><Download size={TOOLBAR_ICON_SIZE} /></button>
          <button type="button" className={iconButtonClass} {...touchActivation(() => { void handleLoad(); })} disabled={saveState.status === 'loading'} aria-label="캔버스 불러오기" title="캔버스 불러오기"><Upload size={TOOLBAR_ICON_SIZE} /></button>
          {saveState.status === 'loading' && <button type="button" className={iconButtonClass} {...touchActivation(cancelCanvasLoad)} aria-label="캔버스 불러오기 취소"><X size={TOOLBAR_ICON_SIZE} /></button>}
          <button type="button" className={iconButtonClass} {...touchActivation(onOpenPlannerSuggestions)} aria-label="플래너 제안" title="플래너 제안"><CalendarDays size={TOOLBAR_ICON_SIZE} /></button>
          <button type="button" className={iconButtonClass} {...touchActivation(onToggleCanvasSettingsVisible)} aria-label="캔버스 설정" title="캔버스 설정" aria-pressed={isCanvasSettingsVisible}><Settings size={TOOLBAR_ICON_SIZE} /></button>
        </div>
        <button
          ref={fileMenuButtonRef}
          type="button"
          {...touchActivation(() => setIsFileMenuOpen((open) => !open))}
          className={iconButtonClass}
          aria-label="파일 동작"
          aria-haspopup="menu"
          aria-expanded={isFileMenuOpen}
        >
          <MoreVertical size={TOOLBAR_ICON_SIZE} />
        </button>

        {isFileMenuOpen && (
          <div ref={fileMenuRef} className="canvas-file-menu" role="menu" onKeyDown={handleFileMenuKeyDown}>
            <button type="button" role="menuitem" className={mobileMenuItemClass} onClick={() => { setIsFileMenuOpen(false); if (fileMenuButtonRef.current) onTogglePdfReader(fileMenuButtonRef.current); }} aria-label="PDF 책 읽기"><BookOpen size={18} /> {isPdfReaderVisible ? "PDF 닫기" : "PDF 함께 보기"}</button>
            <button type="button" role="menuitem" className={mobileMenuItemClass} {...touchActivation(() => { setIsFileMenuOpen(false); onOpenPlannerSuggestions(); })}><CalendarDays size={18} /> 플래너 제안</button>
            {saveState.status === 'conflict' && (
              <button type="button" role="menuitem" className={mobileMenuItemClass} {...touchActivation(() => { setIsFileMenuOpen(false); void onRecoverConflict(); })}>
                <Copy size={18} /> 초안을 새 캔버스로 복구
              </button>
            )}
            {saveState.status === 'failed' && (
              <button type="button" role="menuitem" className={mobileMenuItemClass} {...touchActivation(() => { setIsFileMenuOpen(false); void retryPendingSaves(); })}>
                <RefreshCw size={18} /> 저장 재시도
              </button>
            )}
            {canCancelRetry && (
              <button type="button" role="menuitem" className={mobileMenuItemClass} {...touchActivation(() => { setIsFileMenuOpen(false); cancelPendingSaves(); })}>
                <X size={18} /> 저장 재시도 취소
              </button>
            )}
            <button type="button" role="menuitem" className={mobileMenuItemClass} {...touchActivation(() => { setIsFileMenuOpen(false); void handleSave(); })}>
              <Download size={18} /> 캔버스 저장
            </button>
            <button type="button" role="menuitem" className={mobileMenuItemClass} disabled={saveState.status === 'loading'} {...touchActivation(() => { setIsFileMenuOpen(false); void handleLoad(); })}>
              <Upload size={18} /> 캔버스 불러오기
            </button>
            {saveState.status === 'loading' && (
              <button type="button" role="menuitem" className={mobileMenuItemClass} {...touchActivation(() => { setIsFileMenuOpen(false); cancelCanvasLoad(); })}>
                <X size={18} /> 불러오기 취소
              </button>
            )}
            <button type="button" role="menuitem" className={mobileMenuItemClass} {...touchActivation(() => { setIsFileMenuOpen(false); onToggleCanvasSettingsVisible(); })}>
              <Settings size={18} /> 캔버스 설정
            </button>
          </div>
        )}
    </div>
  );
  const toolButton = (item: typeof activeTool, compact: boolean) => (
    <button key={item.tool} type="button" {...touchActivation(() => activateTool(item.tool))}
      className={`${iconButtonClass} ${compact ? 'canvas-compact-tool' : ''}`}
      data-tool-option={item.tool} aria-label={item.label} title={item.label} aria-pressed={tool === item.tool}
      {...(item.tool === 'pen' ? { 'data-pen-trigger': 'true', 'aria-controls': 'canvas-pen-color-palette', 'aria-expanded': isPenPaletteOpen, 'aria-haspopup': 'dialog' as const } : {})}
    >
      {item.icon}
    </button>
  );
  const assetInput = (
    <label className={iconButtonClass} aria-label="이미지 또는 PDF 추가" title="이미지 또는 PDF 추가">
      {isImportingAssets ? <Loader2 size={TOOLBAR_ICON_SIZE} className="animate-spin" /> : <ImagePlus size={TOOLBAR_ICON_SIZE} />}
      <input className="sr-only" type="file" aria-label={assetImportMessage} accept="image/*,application/pdf" multiple onChange={handleMobileImageUpload} disabled={isImportingAssets} />
    </label>
  );

  return (
    <div data-canvas-touch-allow="true" className="canvas-toolbar" data-fallback={!actionsHost}>
      {actionsHost ? createPortal(fileActions, actionsHost) : fileActions}
      <div className={`${floatingToolbarClass} canvas-toolbar-scroll canvas-drawing-tools`} aria-label="그리기 도구">
        <span data-testid="canvas-current-tool" aria-label={`현재 도구: ${activeTool.label}`} role="status" className="sr-only">{activeTool.label}</span>
        {!isMobileToolMenuOpen && toolButtons.map(item => toolButton(item, true))}
        <span className="canvas-tool-divider" aria-hidden="true" />
        <div className="canvas-quick-colors" role="group" aria-label="빠른 필기 색상">
          {QUICK_COLORS.map(color => (
            <ColorSwatchButton key={color.value} color={color} selected={penColor.toLowerCase() === color.value.toLowerCase()} onSelect={() => selectPenColor(color.value)} touchActivation={touchActivation} labelPrefix="빠른 필기 색상" />
          ))}
        </div>
        <label className="canvas-stroke-width" title="펜 굵기">
          <span aria-hidden="true" style={{ height: strokeWidth }} />
          <ChevronDown size={13} aria-hidden="true" />
          <select value={strokeWidth} onChange={event => onStrokeWidthChange(Number(event.target.value))} aria-label="펜 굵기">
            <option value={2}>가는 선 · 2</option>
            <option value={4}>중간 선 · 4</option>
            <option value={7}>굵은 선 · 7</option>
          </select>
        </label>
        <span className="canvas-tool-divider" aria-hidden="true" />
        <button type="button" {...touchActivation(handleUndo)} data-testid="canvas-undo-button" disabled={!canUndo} className={iconButtonClass} aria-label="되돌리기" title="되돌리기"><RotateCcw size={TOOLBAR_ICON_SIZE} /></button>
        <button type="button" {...touchActivation(handleRedo)} disabled={!canRedo} className={iconButtonClass} aria-label="다시 실행" title="다시 실행"><RotateCw size={TOOLBAR_ICON_SIZE} /></button>
        <span className="canvas-desktop-asset">{!isMobileToolMenuOpen && assetInput}</span>
        <button ref={mobileToolMenuButtonRef} data-testid="canvas-tool-menu-toggle" type="button" {...touchActivation(toggleMobileToolMenu)}
          className={`${iconButtonClass} canvas-compact-tool-toggle`} aria-label={isMobileToolMenuOpen ? '도구 접기' : '도구 펼치기'} aria-controls="canvas-mobile-tool-menu" aria-expanded={isMobileToolMenuOpen} title="더 많은 그리기 도구"
        ><ChevronDown size={TOOLBAR_ICON_SIZE} aria-hidden="true" /></button>
      </div>
      {isMobileToolMenuOpen && (
        <div ref={mobileToolMenuRef} id="canvas-mobile-tool-menu" className={`${floatingToolbarClass} canvas-toolbar-scroll canvas-mobile-tool-menu`} role="group" aria-label="도구 선택">
          {toolButtons.map(item => toolButton(item, false))}
          {assetInput}
        </div>
      )}
      {isPenPaletteOpen && (
        <PenColorPalette penColor={penColor} onPenColorChange={selectPenColor} touchActivation={touchActivation} />
      )}

      {/* 라쏘 액션 바는 툴바 행을 추가하는 대신 캔버스 위에 떠 있는 오버레이로 표시한다(라이브러리·설정 패널과 같은 z-40 층). */}
      {shouldShowLassoActions && (
        <div
          data-canvas-touch-allow="true"
          className={`${floatingToolbarClass} canvas-toolbar-scroll canvas-lasso-tools`}
          aria-label="선택 영역"
        >
          {lassoSelectionCount > 0 && <span className="px-2 text-xs font-semibold">선택 {lassoSelectionCount}</span>}
          {lassoSelectionCount > 0 && (
            <>
              <button
                type="button"
                {...touchActivation(onCopyLassoSelection)}
                className={iconButtonClass}
                aria-label="선택 영역 복사하기"
              >
                <Copy size={TOOLBAR_ICON_SIZE} />
              </button>
              <button
                type="button"
                {...touchActivation(() => onScaleLassoSelection(0.88))}
                className={iconButtonClass}
                aria-label="선택 영역 축소"
              >
                <ZoomOut size={TOOLBAR_ICON_SIZE} />
              </button>
              <button
                type="button"
                {...touchActivation(() => onScaleLassoSelection(1.12))}
                className={iconButtonClass}
                aria-label="선택 영역 확대"
              >
                <ZoomIn size={TOOLBAR_ICON_SIZE} />
              </button>
              <button
                type="button"
                {...touchActivation(onBringLassoSelectionToFront)}
                className={iconButtonClass}
                aria-label="맨 앞으로 가져오기"
              >
                <BringToFront size={TOOLBAR_ICON_SIZE} />
              </button>
              <button
                type="button"
                {...touchActivation(onSendLassoSelectionToBack)}
                className={iconButtonClass}
                aria-label="맨 뒤로 보내기"
              >
                <SendToBack size={TOOLBAR_ICON_SIZE} />
              </button>
              <div className="flex min-h-12 items-center gap-1 rounded-lg px-2" role="group" aria-label="선택한 선, 이미지, 텍스트 색상 변경">
                <Palette size={16} className="text-stone-600" />
                {PEN_COLORS.map((color) => (
                  <ColorSwatchButton
                    key={`selection-${color.value}`}
                    color={color}
                    onSelect={() => onChangeLassoSelectionColor(color.value)}
                    touchActivation={touchActivation}
                    labelPrefix="선택 색상"
                  />
                ))}
              </div>
              <button
                type="button"
                {...touchActivation(onDeleteLassoSelection)}
                className={`${iconButtonClass} bg-red-600 text-white hover:bg-red-700`}
                aria-label="선택 영역 삭제"
              >
                <Trash2 size={TOOLBAR_ICON_SIZE} />
              </button>
              <button
                type="button"
                {...touchActivation(onClearLassoSelection)}
                className={iconButtonClass}
                aria-label="선택 해제"
              >
                <X size={TOOLBAR_ICON_SIZE} />
              </button>
            </>
          )}
          {hasCopiedLassoSelection && (
            <button
              type="button"
              {...touchActivation(onPasteLassoSelection)}
              className={iconButtonClass}
              aria-label="복사한 선택 영역 붙여넣기"
            >
              <ClipboardPaste size={TOOLBAR_ICON_SIZE} />
            </button>
          )}
        </div>
      )}
      {!canUndo && <span className="sr-only">되돌릴 작업이 없습니다.</span>}
    </div>
  );
};
