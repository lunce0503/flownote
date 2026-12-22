import { Check, Eye, Paperclip, Pencil } from 'lucide-react';
import { useRef, useState, type CSSProperties } from 'react';
import {
  CANVAS_TEXT_FILE_ACCEPT,
  getCanvasDroppedFiles,
  hasCanvasFileDrag,
  readCanvasTextFile,
  validateCanvasRichSource,
  type CanvasTextImport,
} from '@/features/canvas';
import type { CanvasTextFormat } from '@/entities/canvas';
import { CanvasRichText } from './CanvasRichText';

interface CanvasTextBoxEditorProps {
  format?: CanvasTextFormat;
  value: string;
  position: CSSProperties;
  fontSize: number;
  onChange: (value: string) => void;
  onImport: (content: CanvasTextImport) => void;
  onBlur: () => void;
  onCommit: () => void;
  onCancel: () => void;
}

export function CanvasTextBoxEditor({ format, value, position, fontSize, onChange, onImport, onBlur, onCommit, onCancel }: CanvasTextBoxEditorProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importingRef = useRef(false);
  const [showSource, setShowSource] = useState(!format);
  const [isImporting, setImporting] = useState(false);
  const [error, setError] = useState('');

  const importFile = async (file?: File) => {
    const root = rootRef.current;
    if (!file || !root || importingRef.current) return;
    importingRef.current = true;
    setImporting(true);
    setError('');
    try {
      const content = await readCanvasTextFile(file);
      if (root.isConnected) onImport(content);
    } catch (cause) {
      if (root.isConnected) setError(cause instanceof Error ? cause.message : '파일을 가져오지 못했습니다.');
    } finally {
      importingRef.current = false;
      if (root.isConnected) setImporting(false);
    }
  };

  return <div
    ref={rootRef}
    data-canvas-touch-allow="true"
    data-testid="canvas-text-box-editor"
    className="absolute z-30 flex min-h-0 flex-col rounded-md border-2 border-blue-500 bg-white text-stone-900 shadow-lg"
    style={position}
    onBlur={event => {
      if (importingRef.current || (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) return;
      if (event.target instanceof HTMLInputElement && event.target.type === 'file' && !event.relatedTarget) return;
      onBlur();
    }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
      if (event.key === 'Enter' && !event.shiftKey && event.target instanceof HTMLTextAreaElement && !format) {
        event.preventDefault();
        onCommit();
      }
    }}
    onDragOver={event => {
      if (!hasCanvasFileDrag(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }}
    onDrop={event => {
      if (!hasCanvasFileDrag(event.dataTransfer)) return;
      event.preventDefault();
      event.stopPropagation();
      const files = getCanvasDroppedFiles(event.dataTransfer);
      if (files.length !== 1) {
        setError('텍스트 상자 하나에는 파일 한 개를 넣을 수 있습니다.');
        return;
      }
      void importFile(files[0]);
    }}
    onPaste={event => {
      const files = Array.from(event.clipboardData.files).filter(file => !file.type.startsWith('image/')
        || file.type === 'image/svg+xml' || /\.svg$/i.test(file.name));
      if (!files.length) return;
      event.preventDefault();
      event.stopPropagation();
      if (files.length > 1) {
        setError('텍스트 상자 하나에는 파일 한 개를 넣을 수 있습니다.');
        return;
      }
      void importFile(files[0]);
    }}
  >
    <div className="flex shrink-0 items-center justify-end gap-1 border-b border-stone-200 px-1">
      <button type="button" className="grid size-9 place-items-center rounded hover:bg-stone-100"
        aria-label="텍스트 상자에 파일 추가" disabled={isImporting} onClick={() => fileInputRef.current?.click()}>
        <Paperclip size={16} aria-hidden="true" />
      </button>
      <input ref={fileInputRef} type="file" hidden accept={CANVAS_TEXT_FILE_ACCEPT}
        disabled={isImporting} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void importFile(file);
        }} />
      {format && <button type="button" className="grid size-9 place-items-center rounded hover:bg-stone-100"
        aria-label={showSource ? '파일 내용 미리보기' : '파일 원본 편집'} onClick={() => setShowSource(current => !current)}>
        {showSource ? <Eye size={16} aria-hidden="true" /> : <Pencil size={16} aria-hidden="true" />}
      </button>}
      <button type="button" className="grid size-9 place-items-center rounded hover:bg-stone-100"
        aria-label="텍스트 상자 편집 완료" disabled={isImporting} onClick={onCommit}><Check size={17} aria-hidden="true" /></button>
    </div>
    {error && <p role="alert" className="max-h-16 overflow-auto px-2 py-1 text-xs text-red-700">{error}</p>}
    {format && !showSource
      ? <div tabIndex={0} aria-label="파일 미리보기" className="min-h-0 flex-1 touch-pan-y select-text overflow-auto overscroll-contain px-3 py-2">
          <CanvasRichText source={value} format={format} />
        </div>
      : <textarea
        className="min-h-0 w-full flex-1 resize-none overflow-auto overscroll-contain rounded-b p-2 font-bold leading-[1.4] outline-none"
        aria-label={format ? '파일 원본' : '텍스트 입력'}
        value={value}
        placeholder="텍스트 입력"
        onChange={event => {
          const text = event.currentTarget.value;
          try {
            if (format) validateCanvasRichSource(text);
            setError('');
            onChange(text);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : '텍스트가 너무 깁니다.');
          }
        }}
        style={{ overflowWrap: 'anywhere', fontSize }}
        autoFocus
      />}
  </div>;
}
