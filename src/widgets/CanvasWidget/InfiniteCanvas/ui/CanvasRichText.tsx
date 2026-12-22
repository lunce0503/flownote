import { createElement, memo, useMemo, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { CanvasTextFormat } from '@/entities/canvas';
import { MAX_CANVAS_TEXT_BYTES, renderCanvasSvgImage } from '@/features/canvas';

const htmlElements = new Set([
  'article', 'section', 'div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 's', 'del', 'u', 'mark', 'sub', 'sup', 'small',
  'blockquote', 'pre', 'code', 'kbd', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'hr', 'br',
  'figure', 'figcaption', 'details', 'summary',
]);
const omitElements = new Set(['script', 'style', 'template', 'head', 'title', 'iframe', 'object', 'embed', 'svg', 'math', 'noscript']);

function renderHtmlSource(source: string): ReactNode[] {
  // The template stays inert and detached. Build new React elements from an
  // allowlist, without copying URLs, event handlers, styles, or original nodes.
  const template = document.createElement('template');
  template.innerHTML = source;
  let remaining = 4_000;

  function render(node: Node, key: number, depth: number): ReactNode {
    if (remaining-- <= 0 || depth > 64) return null;
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const element = node as Element;
    const tag = element.localName;
    if (omitElements.has(tag)) return null;
    if (tag === 'img') return element.getAttribute('alt') ?? null;
    const children = Array.from(element.childNodes, (child, index) => render(child, index, depth + 1));
    if (tag === 'br' || tag === 'hr') return createElement(tag, { key });
    if (tag === 'a') return createElement('span', { key, className: 'canvas-rich-link' }, children);
    if (tag === 'details' || tag === 'summary') return createElement('div', { key }, children);
    return createElement(htmlElements.has(tag) ? tag : 'span', { key }, children);
  }

  return Array.from(template.content.childNodes, (node, index) => render(node, index, 0));
}

export const CanvasRichText = memo(function CanvasRichText({ format, source }: { format: CanvasTextFormat; source: string }) {
  const tooLarge = source.length > MAX_CANVAS_TEXT_BYTES;
  const html = useMemo(() => format === 'html' && !tooLarge ? renderHtmlSource(source) : null, [format, source, tooLarge]);
  const svg = useMemo(() => format === 'svg' && !tooLarge ? renderCanvasSvgImage(source) : null, [format, source, tooLarge]);
  if (tooLarge) return <p>텍스트 상자에 표시할 수 있는 크기를 초과했습니다.</p>;
  if (format === 'svg') {
    if (!svg) return <p>SVG 파일을 표시할 수 없습니다.</p>;
    return <img src={svg.src} alt={svg.label} draggable={false} className="block h-full w-full object-contain"
      style={{ background: svg.background }} />;
  }
  return <div className="canvas-rich-text">
    {format === 'html' ? html : <ReactMarkdown
      skipHtml
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ children }) => <span className="canvas-rich-link">{children}</span>,
        img: ({ alt }) => alt ?? null,
        input: ({ checked }) => <span aria-label={checked ? '완료' : '미완료'}>{checked ? '☑' : '☐'}</span>,
      }}
    >{source}</ReactMarkdown>}
  </div>;
});
