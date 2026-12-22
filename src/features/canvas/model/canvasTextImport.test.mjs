import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanvasTextImport, MAX_CANVAS_TEXT_BYTES, normalizeCanvasChatCard, readCanvasTextFile } from './canvasTextImport.ts';

test('file import preserves HTML and Markdown source', async () => {
  const html = '<h1>제목</h1><table><tr><td>한글</td></tr></table>';
  assert.deepEqual(await readCanvasTextFile(new File([html], 'export.htm')), { format: 'html', text: html });
  const markdown = '    code starts indented\n\n# 다음 제목\n';
  assert.deepEqual(await readCanvasTextFile(new File([markdown], 'memo.md')), { format: 'markdown', text: markdown });
});

test('ChatGPT graph cards follow the current branch and keep user and assistant text in order', () => {
  const msg = (role, text) => ({ author: { role }, content: { parts: [text] } });
  const card = {
    title: 'A [card]',
    current_node: 'answer',
    mapping: {
      initial: { message: msg('system', 'system instructions') },
      question: { parent: 'initial', message: msg('user', '질문') },
      alternate: { parent: 'question', message: msg('assistant', '다른 응답') },
      answer: { parent: 'question', message: msg('assistant', '실제 **답변**') },
    },
  };
  const text = normalizeCanvasChatCard(JSON.stringify(card));
  assert.match(text, /^# A \\\[card\\\]/);
  assert.match(text, /사용자\*\*\n\n질문[\s\S]*AI\*\*\n\n실제 \*\*답변\*\*/);
  assert.doesNotMatch(text, /다른 응답|system instructions/);
});

test('generic JSON cards accept message blocks, prompt and response cards, and reject unrelated JSON', async () => {
  const exported = await readCanvasTextFile(new File([JSON.stringify({ messages: [
    { role: 'user', content: [{ type: 'text', text: '문장' }, { type: 'image_url', url: 'https://example.invalid/a' }] },
    { sender: 'assistant', text: '대답' },
  ] })], 'session.card'));
  assert.match(exported.text, /문장[\s\S]*대답/);
  assert.doesNotMatch(exported.text, /example.invalid/);
  assert.match(normalizeCanvasChatCard('{"prompt":"질문","response":"답변"}'), /답변/);
  assert.throws(() => normalizeCanvasChatCard('{"number":1}'), /지원하는 대화 형식/);
  await assert.rejects(readCanvasTextFile(new File([' '], 'empty.md')), /빈 파일/);
  await assert.rejects(readCanvasTextFile(new File(['sample'], 'image.svg')), /SVG 파일을 읽을 수 없습니다/);
  await assert.rejects(readCanvasTextFile(new File(['x'.repeat(MAX_CANVAS_TEXT_BYTES + 1)], 'large.md')), /128 KiB/);
});

test('SVG diagram exports can be kept as rich text box content', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 285"><text x="20" y="20">한글 라벨</text></svg>';
  assert.deepEqual(await readCanvasTextFile(new File([svg], 'download.svg', { type: 'image/svg+xml' })), { format: 'svg', text: svg });
  await assert.rejects(readCanvasTextFile(new File(['<!DOCTYPE svg>' + svg], 'external.svg')), /SVG 파일을 읽을 수 없습니다/);
});

test('replacing a text box with a document keeps its identity, coordinates, and save status', () => {
  const box = { id: 'box', text: 'old', x: 15, y: 9, width: 420, height: 200, color: '#17212b', zIndex: 4, status: 'unchanged' };
  assert.deepEqual(applyCanvasTextImport(box, { format: 'markdown', text: '# New' }),
    { ...box, text: '# New', format: 'markdown', width: 420, height: 250, status: 'modified' });
  assert.equal(applyCanvasTextImport({ ...box, status: 'new' }, { format: 'html', text: '<p>New</p>' }).status, 'new');
});

test('file drags can expose only a file item until the drop', async () => {
  const { hasCanvasFileDrag, getCanvasDroppedFiles } = await import('./canvasTextImport.ts');
  const file = new File(['# Drop'], 'drop.md');
  const transfer = { types: [], files: [], items: [{ kind: 'file', getAsFile: () => file }] };
  assert.equal(hasCanvasFileDrag(transfer), true);
  assert.deepEqual(getCanvasDroppedFiles(transfer), [file]);
  assert.equal(hasCanvasFileDrag({ ...transfer, types: ['text/plain'], items: [] }), false);
});
