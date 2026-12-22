import type { CanvasTextFormat, TextBoxElement } from '../../../entities/canvas/model/types.ts';
import { readCanvasSvgDocument } from './canvasSvg.ts';

export const CANVAS_TEXT_FILE_ACCEPT = '.html,.htm,.md,.markdown,.json,.card,.svg,text/html,text/markdown,application/json,image/svg+xml';
export const MAX_CANVAS_TEXT_BYTES = 128 * 1024;
const MAX_CARD_MESSAGES = 300;

type JsonRecord = Record<string, unknown>;
type CardMessage = { role: string; text: string };
type Card = { title: string; messages: CardMessage[] };
export type CanvasTextImport = { format: CanvasTextFormat; text: string };

export const hasCanvasFileDrag = (transfer: DataTransfer) =>
  transfer.files.length > 0 || Array.from(transfer.types).includes('Files')
    || Array.from(transfer.items).some(item => item.kind === 'file');

export const getCanvasDroppedFiles = (transfer: DataTransfer): File[] =>
  transfer.files.length ? Array.from(transfer.files) : Array.from(transfer.items)
    .filter(item => item.kind === 'file')
    .map(item => item.getAsFile())
    .filter((file): file is File => file !== null);

export const isCanvasRichTextBox = (box: TextBoxElement): box is TextBoxElement & CanvasTextImport =>
  typeof box.text === 'string' && (box.format === 'html' || box.format === 'markdown' || box.format === 'svg');

const asRecord = (value: unknown): JsonRecord | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : undefined;
const asString = (value: unknown) => typeof value === 'string' ? value : '';

const contentText = (value: unknown): string => {
  if (typeof value === 'string') return value;
  const block = asRecord(value);
  const parts = Array.isArray(value) ? value : block?.parts ?? block?.content;
  if (Array.isArray(parts)) {
    return parts.map(part => {
      const item = asRecord(part);
      if (item?.type && !['text', 'input_text', 'output_text'].includes(String(item.type))) return '';
      return asString(part) || asString(item?.text) || asString(asRecord(item?.text)?.value);
    }).filter(Boolean).join('\n\n');
  }
  return asString(block?.text);
};

function cardMessage(value: unknown): CardMessage[] {
  const entry = asRecord(value);
  if (!entry) return [];
  const role = asString(entry.role) || asString(entry.sender) || asString(asRecord(entry.author)?.role);
  if (!['user', 'human', 'assistant', 'model'].includes(role)) return [];
  const text = contentText(entry.content ?? entry.text ?? entry.message).trim();
  return text ? [{ role: role === 'user' || role === 'human' ? '사용자' : 'AI', text }] : [];
}

function chatBranch(card: JsonRecord, mapping: JsonRecord): unknown[] {
  const current = asString(card.current_node);
  if (!current) return Object.values(mapping).map(node => asRecord(node)?.message)
    .sort((a, b) => Number(asRecord(a)?.create_time ?? 0) - Number(asRecord(b)?.create_time ?? 0));
  const seen = new Set<string>();
  const messages: unknown[] = [];
  let id = current;
  while (id && Object.hasOwn(mapping, id) && !seen.has(id)) {
    seen.add(id);
    const node = asRecord(mapping[id]);
    messages.push(node?.message);
    id = asString(node?.parent);
  }
  return messages.reverse();
}

function readCard(value: unknown): Card | undefined {
  const card = asRecord(value);
  if (!card) return;
  const mapping = asRecord(card.mapping);
  const list = card.messages ?? card.chat_messages;
  let messages: CardMessage[];
  if (mapping) messages = chatBranch(card, mapping).flatMap(cardMessage);
  else if (Array.isArray(list)) messages = list.flatMap(cardMessage);
  else messages = [
    ...cardMessage({ role: 'user', content: card.prompt }),
    ...cardMessage({ role: 'assistant', content: card.response ?? card.answer }),
  ];
  if (messages.length) return { title: asString(card.title ?? card.name), messages };
}

const headingText = (title: string) => title.replace(/\s+/g, ' ').trim().slice(0, 180)
  .replace(/[\\`*_{}[\]()<>#]/g, '\\$&');

export function normalizeCanvasChatCard(source: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error('JSON 대화 카드를 읽을 수 없습니다.');
  }
  const conversations = asRecord(parsed)?.conversations;
  const list = Array.isArray(parsed) ? parsed : Array.isArray(conversations) ? conversations : [parsed];
  const cardsFromList = list.flatMap(card => readCard(card) ?? []);
  const looseMessages = cardsFromList.length ? [] : list.flatMap(cardMessage);
  const cards = cardsFromList.length ? cardsFromList : looseMessages.length ? [{ title: '', messages: looseMessages }] : [];
  if (!cards.length) throw new Error('지원하는 대화 형식을 찾지 못했습니다. HTML이나 마크다운으로 내보낸 파일을 사용할 수 있습니다.');
  if (cards.reduce((count, card) => count + card.messages.length, 0) > MAX_CARD_MESSAGES) {
    throw new Error('대화가 너무 깁니다. 필요한 메시지만 담은 파일을 선택해 주세요.');
  }
  return cards.map(({ title, messages }) => [
    `# ${headingText(title) || '대화'}`,
    ...messages.map(({ role, text }) => `**${role}**\n\n${text}`),
  ].join('\n\n')).join('\n\n---\n\n');
}

export function validateCanvasRichSource(text: string) {
  if (text.length > MAX_CANVAS_TEXT_BYTES || new TextEncoder().encode(text).length > MAX_CANVAS_TEXT_BYTES) {
    throw new Error('텍스트 상자에는 128 KiB 이하의 파일을 넣을 수 있습니다.');
  }
}

export async function readCanvasTextFile(file: File): Promise<CanvasTextImport> {
  if (file.size > MAX_CANVAS_TEXT_BYTES) throw new Error('텍스트 상자에는 128 KiB 이하의 파일을 넣을 수 있습니다.');
  const suffix = file.name.toLowerCase().split('.').at(-1);
  const html = ['html', 'htm'].includes(suffix ?? '') || file.type === 'text/html';
  const markdown = ['md', 'markdown'].includes(suffix ?? '') || file.type === 'text/markdown';
  const chat = ['json', 'card'].includes(suffix ?? '') || file.type === 'application/json';
  const svg = suffix === 'svg' || file.type === 'image/svg+xml';
  if (!html && !markdown && !chat && !svg) throw new Error('HTML, Markdown, JSON 대화 카드 또는 SVG 파일을 선택해 주세요.');
  const source = await file.text();
  if (!source.trim()) throw new Error('빈 파일은 가져올 수 없습니다.');
  if (svg) {
    if (!/<(?:[\w.-]+:)?svg(?:\s|\/?>)/i.test(source) || /<!DOCTYPE|<!ENTITY/i.test(source)
        || (typeof DOMParser !== 'undefined' && !readCanvasSvgDocument(source))) {
      throw new Error('SVG 파일을 읽을 수 없습니다.');
    }
    validateCanvasRichSource(source);
    return { format: 'svg', text: source };
  }
  const text = html || markdown ? source : normalizeCanvasChatCard(source);
  validateCanvasRichSource(text);
  return { format: html ? 'html' : 'markdown', text };
}

export function applyCanvasTextImport(box: TextBoxElement, imported: CanvasTextImport): TextBoxElement {
  return {
    ...box,
    ...imported,
    width: Math.max(box.width, 380),
    height: Math.max(box.height, 250),
    status: box.status === 'new' ? 'new' : 'modified',
  };
}
