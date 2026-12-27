import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { createLiveMarkdownParser } from './liveMarkdownParser.ts';

test('task lists preserve later headings, bold and Korean across Markdown reload', () => {
  for (let iteration = 0; iteration < 2; iteration++) {
    const manager = new MarkdownManager({ marked: createLiveMarkdownParser(), extensions: [StarterKit, TaskList, TaskItem] });
    const parsed = manager.parse('- [x] Existing task\n\n&nbsp;\n\n## Instant heading\n\n**Rendered immediately**\n\n한글 최종 입력');
    const serialized = JSON.stringify(parsed);
    for (const value of ['taskItem', 'Instant heading', 'Rendered immediately', '한글 최종 입력']) assert.ok(serialized.includes(value), value);
    assert.equal(parsed.content[0].content[0].attrs.checked, true);
  }
});

test('literal placeholders stay text in inline, block and checklist Markdown', () => {
  const manager = new MarkdownManager({ marked: createLiveMarkdownParser(), extensions: [StarterKit, TaskList, TaskItem] });
  for (const source of ['예시 <name> 확인', '<name>', '- [ ] <name> 확인', '예시 <test>본문</test>']) {
    const tokens = createLiveMarkdownParser().lexer(source);
    assert.doesNotMatch(JSON.stringify(tokens), /"type":"html"/);
    const saved = manager.serialize(manager.parse(source));
    assert.equal(saved,source);
  }
});

test('editing a neighboring paragraph preserves Markdown spacing, even around headings and code', async () => {
  const { NoteSpacing, serializeNote } = await import('./noteSerialization.ts');
  const { getSchema } = await import('@tiptap/core');
  const extensions = [StarterKit, TaskList, TaskItem, NoteSpacing];
  const schema = getSchema(extensions);
  const manager = new MarkdownManager({ marked: createLiveMarkdownParser(), extensions });
  for (const source of ['첫 문단\n\n\n\n끝', '첫 문단\n\n\n끝', '## 제목\n\n\n\n\n끝', '\n\n첫 줄\n\n다음\n\n', '~~~js\na\n\n\nb\n~~~\n\n\n끝']) {
    const doc = schema.nodeFromJSON(manager.parse(source));
    const expected = source.replaceAll('~~~', '```');
    assert.equal(serializeNote(manager, doc), expected);
    assert.equal(serializeNote(manager, schema.nodeFromJSON(manager.parse(expected))), expected);
  }
});

test('unchanged paragraphs are reused without changing list, task or formatting syntax', async () => {
  const { NoteSpacing, serializeNote } = await import('./noteSerialization.ts');
  const { getSchema } = await import('@tiptap/core');
  const extensions = [StarterKit, TaskList, TaskItem, NoteSpacing];
  const manager = new MarkdownManager({ marked: createLiveMarkdownParser(), extensions });
  const schema = getSchema(extensions);
  const doc = schema.nodeFromJSON(manager.parse('## 제목\n\n- [ ] 할 일\n\n**내용**\n\n마지막'));
  assert.equal(serializeNote(manager, doc), manager.serialize(doc.toJSON()));
  const last = schema.nodes.paragraph.create({},schema.text('수정'));
  const edited = doc.copy(doc.content.replaceChild(doc.childCount - 1, last));
  const render = manager.renderNodeToMarkdown.bind(manager);
  let calls = 0;
  manager.renderNodeToMarkdown = (...args) => { calls++; return render(...args); };
  assert.equal(serializeNote(manager, edited).endsWith('수정'),true);
  assert.equal(calls,1);
});
