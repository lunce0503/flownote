import { Extension } from '@tiptap/core';
import type { MarkdownManager } from '@tiptap/markdown';
import type { Node } from '@tiptap/pm/model';
import { separateAdjacentInlineMath } from './mathSerialization.ts';

// A source gap remains an editable paragraph, not an HTML entity or a sentinel
// character in the user's text. Once filled, it behaves like any paragraph.
export const NoteSpacing = Extension.create({
  name: 'noteSpacing',
  addGlobalAttributes() {
    return [{ types: ['paragraph'], attributes: {
      sourceBreaks: { default: null, rendered: false, keepOnSplit: false },
    } }];
  },
  parseMarkdown(token, helpers) {
    return helpers.createNode('paragraph', { sourceBreaks: token.raw?.length }, []);
  },
});

// ProseMirror preserves identity for untouched subtrees. Cache the rendered
// top-level blocks only, so old snapshots can be collected with editor history.
const cache = new WeakMap<Node, string>();
export function serializeNote(manager: MarkdownManager, doc: Node) {
  const parts: string[] = [];
  let hasBlock = false;
  doc.forEach((block, _offset, index) => {
    if (!block.content.size && block.attrs.sourceBreaks) {
      parts.push('\n'.repeat(block.attrs.sourceBreaks));
      return;
    }
    if (hasBlock) parts.push('\n\n');
    hasBlock = true;
    let text = cache.get(block);
    if (text === undefined) {
      text = manager.renderNodeToMarkdown(separateAdjacentInlineMath(block.toJSON()), {type:'doc'}, index);
      cache.set(block, text);
    }
    parts.push(text);
  });
  return parts.length === 1 && parts[0] === '&nbsp;' ? '' : parts.join('');
}
