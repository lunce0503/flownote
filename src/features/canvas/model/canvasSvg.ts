const SVG_NS = 'http://www.w3.org/2000/svg';
const tags = new Set([
  'g', 'defs', 'marker', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'title', 'desc', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'stop',
]);
const attributes = new Set([
  'id', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'fr', 'width', 'height',
  'dx', 'dy', 'd', 'points', 'rotate', 'transform', 'viewBox', 'preserveAspectRatio', 'opacity',
  'fill-opacity', 'fill-rule', 'stroke-opacity', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'clip-rule', 'vector-effect',
  'font-family', 'font-weight', 'font-style', 'font-size', 'dominant-baseline', 'alignment-baseline',
  'text-anchor', 'textLength', 'lengthAdjust', 'letter-spacing', 'word-spacing', 'direction',
  'markerWidth', 'markerHeight', 'refX', 'refY', 'orient', 'markerUnits', 'gradientUnits',
  'gradientTransform', 'spreadMethod', 'offset', 'stop-opacity', 'clipPathUnits', 'maskUnits', 'maskContentUnits',
]);
const paints = new Set(['fill', 'stroke', 'color', 'stop-color']);
const fragmentAttributes = new Set(['clip-path', 'mask', 'marker-start', 'marker-mid', 'marker-end']);
const localPaint = /^url\(#[\w.:-]+\)$/i;
const colorValue = /^(?:#[0-9a-f]{3,8}|[a-z-]+|(?:rgba?|hsla?)\([\d.%\s,+/-]+\))$/i;
const MAX_NODES = 3_000;

export function readCanvasSvgDocument(source: string): Element | null {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) return null;
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.namespaceURI !== SVG_NS || root.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) return null;
  return root;
}

function copyAttributes(from: Element, to: Element) {
  for (const { name, value } of Array.from(from.attributes)) {
    const text = value.trim();
    if (attributes.has(name)
      || (paints.has(name) && (colorValue.test(text) || localPaint.test(text)))
      || (fragmentAttributes.has(name) && (text === 'none' || localPaint.test(text)))) {
      to.setAttribute(name, value);
    }
  }
  // Some exports set their theme color only through an inline style. Read
  // that literal color without applying or copying any of the stylesheet.
  for (const declaration of (from.getAttribute('style') ?? '').split(';')) {
    const [name, value] = declaration.split(':');
    if (name.trim().toLowerCase() === 'color' && value && colorValue.test(value.trim())) {
      to.setAttribute('color', value.trim());
    }
  }
}

function usesLightForeground(color: string): boolean {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return false;
  context.fillStyle = '#000000';
  context.fillStyle = color;
  const hex = /^#([0-9a-f]{6})$/i.exec(context.fillStyle)?.[1];
  if (!hex) return false;
  const [red, green, blue] = [0, 2, 4].map(index => Number.parseInt(hex.slice(index, index + 2), 16));
  return red * 0.2126 + green * 0.7152 + blue * 0.0722 > 175;
}

function setImageViewport(root: Element) {
  const viewBox = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const validViewBox = viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0;
  const dimension = (name: string) => {
    const value = root.getAttribute(name) ?? '';
    return /^(?:\d+(?:\.\d+)?|\.\d+)(?:px)?$/.test(value) ? Number.parseFloat(value) : 0;
  };
  const width = validViewBox ? viewBox[2] : dimension('width') || 300;
  const height = validViewBox ? viewBox[3] : dimension('height') || 150;
  if (!validViewBox) root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const scale = Math.min(1, 1200 / Math.max(width, height));
  root.setAttribute('width', String(Math.max(1, width * scale)));
  root.setAttribute('height', String(Math.max(1, height * scale)));
}

export function renderCanvasSvgImage(source: string): { src: string; background: string; label: string } | null {
  const original = readCanvasSvgDocument(source);
  if (!original) return null;

  // Build a fresh SVG from graphic primitives. The resulting data URL is
  // rendered as an image and never inserted as inline markup.
  const clean = document.implementation.createDocument(SVG_NS, 'svg');
  const root = clean.documentElement;
  copyAttributes(original, root);
  setImageViewport(root);
  let remaining = MAX_NODES;
  function copyChildren(from: Element, to: Element, depth: number) {
    if (depth > 64) return;
    for (const child of from.childNodes) {
      if (remaining-- <= 0) return;
      if (child.nodeType === Node.TEXT_NODE) {
        to.append(clean.createTextNode(child.textContent ?? ''));
      } else if (child instanceof Element && child.namespaceURI === SVG_NS && tags.has(child.localName)) {
        const element = clean.createElementNS(SVG_NS, child.localName);
        copyAttributes(child, element);
        copyChildren(child, element, depth + 1);
        to.append(element);
      }
    }
  }
  copyChildren(original, root, 0);

  const title = Array.from(root.children).find(element => element.localName === 'title')?.textContent?.trim();
  return {
    src: `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`,
    background: usesLightForeground(root.getAttribute('color') ?? root.getAttribute('fill') ?? '') ? '#202523' : '#fff',
    label: title || 'SVG 다이어그램',
  };
}
