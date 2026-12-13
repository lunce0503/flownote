import { useEffect, useRef, useState } from 'react';
import { renderTextLayer, type PDFDocumentProxy, type TextLayerRenderTask } from 'pdfjs-dist';
import { readingCrop, type ReadingRegion } from '@/features/library';

type PageLink = { id: string; destination: string | unknown[]; left: number; top: number; width: number; height: number };

export default function ReaderPage({ pdf, page, width, zoom, region, renderKey, onReady, onError, onNavigate }: {
  pdf: PDFDocumentProxy; page: number; width: number; zoom: number; region: ReadingRegion; renderKey: string;
  onReady: (page: number, key: string) => void; onError: (key: string, message: string) => void; onNavigate: (page: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), layer = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState('');
  const [hasText, setHasText] = useState(true);
  const [links, setLinks] = useState<PageLink[]>([]);
  const [linkError, setLinkError] = useState('');
  useEffect(() => {
    if (!width) return;
    let active = true;
    let task: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    let textTask: TextLayerRenderTask | undefined;
    const buffer = document.createElement('canvas');
    void (async () => {
      let pdfPage: Awaited<ReturnType<PDFDocumentProxy['getPage']>> | undefined;
      try {
        pdfPage = await pdf.getPage(page);
        if (!active) return;
        const base = pdfPage.getViewport({ scale: 1 }), crop = readingCrop(base.width, base.height, region);
        const cssScale = width * zoom / crop.width;
        const scale = Math.min(cssScale * Math.min(window.devicePixelRatio || 1, 2), 4096 / Math.max(crop.width, crop.height));
        buffer.width = Math.max(1, Math.ceil(crop.width * scale)); buffer.height = Math.max(1, Math.ceil(crop.height * scale));
        const context = buffer.getContext('2d', { alpha: false });
        if (!context) throw new Error('페이지를 그릴 수 없습니다.');
        task = pdfPage.render({ canvasContext: context, viewport: pdfPage.getViewport({ scale }), transform: [1, 0, 0, 1, -crop.x * scale, -crop.y * scale] });
        await task.promise;
        const text = await pdfPage.getTextContent(), textBuffer = document.createElement('div');
        const viewport = pdfPage.getViewport({ scale: cssScale });
        textTask = renderTextLayer({ textContentSource: text, container: textBuffer, viewport, textDivs: [] });
        await textTask.promise;
        const annotations = await pdfPage.getAnnotations({ intent: 'display' }).catch(() => []);
        if (!active || !canvas.current || !layer.current) return;
        const target = canvas.current;
        target.width = buffer.width; target.height = buffer.height;
        target.style.width = `${Math.round(crop.width * cssScale)}px`; target.style.height = `${Math.round(crop.height * cssScale)}px`;
        target.getContext('2d')?.drawImage(buffer, 0, 0);
        layer.current.replaceChildren(...textBuffer.childNodes);
        Object.assign(layer.current.style, { width: `${viewport.width}px`, height: `${viewport.height}px`, left: `${-crop.x * cssScale}px`, top: `${-crop.y * cssScale}px` });
        layer.current.style.setProperty('--scale-factor', String(cssScale));
        setHasText(text.items.some(item => 'str' in item && !!item.str.trim()));
        setLinks(annotations.flatMap(({ id, subtype, dest, rect }): PageLink[] => {
          if (subtype !== 'Link' || (typeof dest !== 'string' && !Array.isArray(dest)) || !Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite)) return [];
          const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(rect);
          const left = Math.max(0, Math.min(x1, x2) - crop.x * cssScale);
          const top = Math.max(0, Math.min(y1, y2) - crop.y * cssScale);
          const width = Math.min(crop.width * cssScale, Math.max(x1, x2) - crop.x * cssScale) - left;
          const height = Math.min(crop.height * cssScale, Math.max(y1, y2) - crop.y * cssScale) - top;
          return width > 0 && height > 0 ? [{ id, destination: dest, left, top, width, height }] : [];
        }));
        setRendered(renderKey); onReady(page, renderKey);
      } catch (error) { if (active) onError(renderKey, error instanceof Error ? error.message : '페이지를 표시하지 못했습니다.'); }
      finally { pdfPage?.cleanup(); buffer.width = buffer.height = 0; }
    })();
    return () => { active = false; task?.cancel(); textTask?.cancel(); };
  }, [pdf, page, width, zoom, region, renderKey, onReady, onError]);
  const followLink = async (destination: PageLink['destination']) => {
    try {
      const target: unknown = (typeof destination === 'string' ? await pdf.getDestination(destination) : destination)?.[0];
      const index = typeof target === 'number' ? target : target && typeof target === 'object' && 'num' in target && 'gen' in target
        && typeof target.num === 'number' && typeof target.gen === 'number' ? await pdf.getPageIndex({ num: target.num, gen: target.gen }) : -1;
      if (!Number.isInteger(index) || index < 0 || index >= pdf.numPages) throw new Error('Invalid PDF destination');
      if (canvas.current) { setLinkError(''); onNavigate(index + 1); }
    } catch {
      if (canvas.current) setLinkError('이 링크가 가리키는 페이지를 열 수 없습니다.');
    }
  };
  return <div className="reader-pdf-sheet" data-reader-page={page} style={{ width: Math.round(width * zoom) }}>
    <div className="library-page-frame" style={{ visibility: rendered === renderKey ? 'visible' : 'hidden' }}>
      <canvas ref={canvas} role="img" aria-label={`${page}쪽 PDF 원본 페이지`} data-testid="library-pdf-page" data-page={rendered === renderKey ? page : undefined} />
      <div ref={layer} className="library-text-layer" data-testid="library-pdf-text" data-page={page} aria-label={`${page}쪽 선택 가능한 PDF 텍스트`} />
      <div className="library-pdf-links">{links.map(({ id, destination, left, top, width, height }, index) => (
        <button type="button" key={id} aria-label={`${page}쪽의 PDF 링크 ${index + 1}`} title="연결된 페이지로 이동"
          style={{ left, top, width, height }} onClick={() => { void followLink(destination); }} />
      ))}</div>
    </div>
    {linkError && <p role="status" className="reader-no-text">{linkError}</p>}
    {!hasText && <p className="reader-no-text">선택 가능한 텍스트가 없는 페이지입니다. 읽기 메뉴의 사전에서 직접 단어를 검색할 수 있습니다.</p>}
    <span className="reader-sheet-number" aria-hidden="true">{page}</span>
  </div>;
}
