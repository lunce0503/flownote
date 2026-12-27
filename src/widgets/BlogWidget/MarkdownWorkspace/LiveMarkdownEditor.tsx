import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {TextSelection, type Transaction} from '@tiptap/pm/state';
import {closeHistory} from '@tiptap/pm/history';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { TableKit } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Image from '@tiptap/extension-image';
import { Bold, Code, Heading2, Italic, List, Sigma } from 'lucide-react';
import { safeMarkdownUrl, safeMarkdownImageUrl, readNoteImage, assertImageFits, imageMarkdown } from '@/entities/blog';
import 'katex/dist/katex.min.css';
import { createLiveMarkdownParser } from './liveMarkdownParser';
import { NoteInlineMath, NoteBlockMath } from './mathExtensions';
import { latexCompletion, type LatexCommand, type MathCompletion } from './mathInput';
import LatexSuggestions from './LatexSuggestions';
import MathComposer, { type MathDraft } from './MathComposer';
import { markdownSync } from './markdownSync';
import { NoteSpacing, serializeNote } from './noteSerialization';
import { createPortal } from 'react-dom';
import { singleLineBoundary } from './singleLineNavigation';
import { lassoCharacterRange, type NoteTextSegment, type RegisterNoteTools } from './noteMobileTools';
import NoteImageControl from './NoteImageControl';

const serialize = (editor: Editor) => serializeNote(editor.markdown!, editor.state.doc);

const editedViews = new WeakSet<EditorView>();

const SafeImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), src: { default: null,
      parseHTML: element => safeMarkdownImageUrl(element.getAttribute('src') ?? '') || null,
      renderHTML: attributes => ({ src: safeMarkdownImageUrl(String(attributes.src ?? '')) || null }) } };
  },
  renderMarkdown: node => imageMarkdown({src:String(node.attrs?.src??''),alt:String(node.attrs?.alt??''),title:node.attrs?.title??undefined}),
});

export default function LiveMarkdownEditor({ active, imageHost, value, disabled, toolsOpen, onChange, validateImage, registerTools }: {
  active: boolean; imageHost: HTMLElement | null;
  registerTools?: RegisterNoteTools;
  value: string; disabled: boolean; toolsOpen: boolean; onChange: (markdown: string) => void; validateImage?: (markdown: string, src: string) => void;
}) {
  const lastChange = useRef(value);
  const wasActive = useRef(active);
  const [composing, setComposing] = useState(false);
  const [sync] = useState(() => markdownSync(value));
  const [parser] = useState(createLiveMarkdownParser);
  const [math, setMath] = useState<MathDraft | null>(null);
  const [dismissed, setDismissed] = useState('');
  const [imageBusy,setImageBusy] = useState(false), [imageError,setImageError] = useState('');
  const imageReading = useRef(false);
  const completionRef = useRef<MathCompletion | null>(null);
  const chooseRef = useRef<(command: LatexCommand) => void>(() => {});
  const currentEditor = useRef<Editor | null>(null);
  const latest = useRef({ disabled, onChange, validateImage });
  useLayoutEffect(() => { latest.current = { disabled: disabled || !active, onChange, validateImage }; }, [active, disabled, onChange, validateImage]);
  const addImage = useCallback(async (file:File, position?:number) => {
    const editor=currentEditor.current;
    if (!editor || editor.isDestroyed || latest.current.disabled || imageReading.current) return;
    imageReading.current=true;setImageBusy(true);setImageError('');
    let bookmark=(position===undefined?editor.state.selection:TextSelection.near(editor.state.doc.resolve(position))).getBookmark();
    const map=({transaction}:{transaction:Transaction})=>{bookmark=bookmark.map(transaction.mapping);};
    editor.on('transaction',map);
    try {
      const image=await readNoteImage(file);
      if(editor.isDestroyed || currentEditor.current!==editor || latest.current.disabled || !editor.isEditable)return;
      const markdown=serialize(editor);
      assertImageFits(markdown,image.src);latest.current.validateImage?.(markdown,image.src);
      const selection=bookmark.resolve(editor.state.doc);
      editedViews.add(editor.view);
      editor.view.dispatch(closeHistory(editor.state.tr));
      editor.chain().focus().insertContentAt({from:selection.from,to:selection.to},{type:'image',attrs:image}).run();
    } catch(error) {
      if(!editor.isDestroyed && currentEditor.current===editor)setImageError(error instanceof Error?error.message:'이미지를 추가하지 못했습니다.');
    } finally {
      editor.off('transaction',map);imageReading.current=false;
      if(!editor.isDestroyed && currentEditor.current===editor)setImageBusy(false);
    }
  },[]);
  const inlineClick = useCallback((node: ProseMirrorNode, pos: number) => {
    if (!latest.current.disabled) setMath({ latex: String(node.attrs.latex), pos, kind: 'inline' });
  }, []);
  const blockClick = useCallback((node: ProseMirrorNode, pos: number) => {
    if (!latest.current.disabled) setMath({ latex: String(node.attrs.latex), pos, kind: 'block' });
  }, []);
  const compositionEnd = useCallback((view: EditorView) => {
    setComposing(false);
    // Windows IME finishes its DOM transaction after compositionend.
    setTimeout(() => {
      const editor = currentEditor.current;
      if (latest.current.disabled || !editor || editor.isDestroyed || editor.view !== view || view.composing || !view.editable) return;
      const markdown = serialize(editor);
      if (markdown !== lastChange.current) { lastChange.current = markdown; sync.emit(markdown); latest.current.onChange(markdown); }
    }, 0);
    return false;
  }, [sync]);
  const keydown = useCallback((view: EditorView, event: KeyboardEvent) => {
    if (view.composing || event.isComposing || event.keyCode === 229) return false;
    if (singleLineBoundary(view, event)) return true;
    const completion = completionRef.current;
    if (completion && event.key === 'Tab' && !event.shiftKey) { event.preventDefault(); chooseRef.current(completion.items[0]); return true; }
    if (completion && event.key === 'Escape') { event.preventDefault(); setDismissed(view.state.doc.textBetween(0, view.state.selection.from, '\n', '\ufffc')); return true; }
    if (event.key.length === 1 || ['Enter', 'Backspace', 'Delete', 'Tab'].includes(event.key) || ((event.ctrlKey || event.metaKey) && /[bzivy]/i.test(event.key))) editedViews.add(view);
    return false;
  }, []);
  const paste = useCallback((view: EditorView, event: ClipboardEvent) => {
    if (!view.editable) return false;
    const file=event.clipboardData?.files[0];
    if(file){event.preventDefault();void addImage(file);return true;}
    const text = event.clipboardData?.getData('text/plain');
    if (!text || event.clipboardData?.getData('text/html')) return false;
    if (!view.dom.closest('[data-testid="markdown-live-editor"]')) return false;
    const editor = currentEditor.current;
    if (!editor) return false;
    event.preventDefault();
    // The Markdown importer wraps even a single word in a paragraph.
    if (!/[\r\n]/.test(text) || view.state.selection.$from.parent.type.spec.code) {
      view.dispatch(view.state.tr.insertText(text.replace(/\r\n?/g, '\n')).setMeta('uiEvent', 'paste').scrollIntoView());
    } else {
      editor.commands.insertContent(text, { contentType: 'markdown' });
    }
    return true;
  }, [addImage]);
  const drop = useCallback((view:EditorView,event:DragEvent,_slice:unknown,moved:boolean)=>{
    if(moved || !view.editable)return false;
    const file=event.dataTransfer?.files[0];if(!file)return false;
    event.preventDefault();void addImage(file,view.posAtCoords({left:event.clientX,top:event.clientY})?.pos);return true;
  },[addImage]);
  const update = useCallback(({ editor }: { editor: Editor }) => {
    if (latest.current.disabled || editor.view.composing || !editedViews.has(editor.view)) return;
    const markdown = serialize(editor);
    if (markdown === lastChange.current) return;
    lastChange.current = markdown; sync.emit(markdown); latest.current.onChange(markdown);
  }, [sync]);
  // Tiptap updates its view when options/extension identities change. Keep normal
  // React typing/save/selection renders from restoring an older PM selection.
  // configure() stores the event callbacks; it never invokes their ref reads during render.
  // eslint-disable-next-line react-hooks/refs
  const [options] = useState(() => {
    const mathOptions = { katexOptions: { trust: false, throwOnError: false, strict: 'ignore' as const } };
    return {
    immediatelyRender: false,
    extensions: [StarterKit.configure({
      link: { openOnClick: false, isAllowedUri: url => !!safeMarkdownUrl(url),
        HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } },
      underline: false,
    }), NoteSpacing, Markdown.configure({ marked: parser }),
    NoteInlineMath.configure({ ...mathOptions, onClick: inlineClick }),
    NoteBlockMath.configure({ ...mathOptions, katexOptions: { ...mathOptions.katexOptions, displayMode: true }, onClick: blockClick }),
    TableKit, TaskList, TaskItem.configure({ nested: true }), SafeImage.configure({ allowBase64: true })],
    content: value, contentType: 'markdown',
    editorProps: { attributes: { role: 'textbox', 'aria-label': '노트 편집', 'aria-multiline': 'true',
      class: 'note-markdown note-live-content', spellcheck: 'false' },
      handleDOMEvents: {
        beforeinput(view) { editedViews.add(view); return false; },
        paste(view) { editedViews.add(view); return false; },
        drop(view) { editedViews.add(view); return false; },
        compositionstart(view) { setComposing(true); editedViews.add(view); return false; },
        compositionend: compositionEnd,
        keydown,
      },
      handlePaste: paste,
      handleDrop: drop,
    },
    onUpdate: update,
    } satisfies Parameters<typeof useEditor>[0];
  });
  const liveOptions = useMemo(() => ({ ...options, editable: !disabled }), [options, disabled]);
  const editor = useEditor(liveOptions);
  useLayoutEffect(() => { currentEditor.current = editor; }, [editor]);
  const edit = (action: () => void) => { if (editor) editedViews.add(editor.view); action(); };
  // Only expand the full math context when the current block ends in a command.
  const completionPrefix = (editor: Editor | null) => {
    if (!editor) return '';
    const { $from } = editor.state.selection;
    const tail = $from.parent.textBetween(Math.max(0, $from.parentOffset - 32), $from.parentOffset, '\n', '\ufffc');
    return /\\[a-zA-Z]*$/.test(tail) ? editor.state.doc.textBetween(0, $from.pos, '\n', '\ufffc') : '';
  };
  const state = useEditorState({ editor, selector: ({ editor }) => ({
    bold: editor?.isActive('bold') ?? false, italic: editor?.isActive('italic') ?? false,
    heading: editor?.isActive('heading', { level: 2 }) ?? false, bullet: editor?.isActive('bulletList') ?? false,
    code: editor?.isActive('codeBlock') ?? false,
    before: completionPrefix(editor),
    inCode: editor?.isActive('codeBlock') || editor?.isActive('code') || false,
  }) });
  const completion = composing || disabled || state?.inCode || dismissed === state?.before ? null : latexCompletion(state?.before ?? '', state?.before.length ?? 0);
  const choose = (command: LatexCommand) => {
    if (!editor || !completion) return;
    const from = editor.state.selection.from - (completion.to - completion.from);
    edit(() => { editor.chain().focus().insertContentAt({ from, to: editor.state.selection.from }, { type: 'text', text: command.insert }).setTextSelection(from + command.cursor).run(); });
  };
  useEffect(() => { completionRef.current = completion; chooseRef.current = choose; });
  useLayoutEffect(() => { if (editor && editor.isEditable !== !disabled) editor.setEditable(!disabled, false); }, [editor, disabled]);
  useEffect(() => {
    if (!editor) return;
    const returning = !wasActive.current && active;
    wasActive.current = active;
    if (!active || editor.view.composing) return;
    const changed = sync.receive(value);
    if (returning ? value !== lastChange.current : changed) {
      // Keep later typing separate from the source replacement in the undo stack.
      editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
      editor.view.dispatch(closeHistory(editor.state.tr));
      lastChange.current = value;
    }
    if (returning && !disabled) {
      editor.view.focus();
      // Hiding the editor can collapse its scroll container even with the
      // selection intact. Reveal the restored caret through nested scrollers.
      editor.view.dispatch(editor.state.tr.scrollIntoView());
    }
  }, [editor, value, sync, active, disabled]);
  useEffect(() => {
    if (!active || !editor || !registerTools) return;
    const selectedText = () => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, '\n');
    registerTools({
      placeCaret: point => {
        const position = editor.view.posAtCoords({ left: point.x, top: point.y })?.pos;
        if (position !== undefined) editor.commands.setTextSelection(position);
        editor.view.focus();
      },
      focus: () => editor.view.focus(), selectedText,
      undo: () => { if (!latest.current.disabled) { editedViews.add(editor.view); editor.commands.undo(); } },
      redo: () => { if (!latest.current.disabled) { editedViews.add(editor.view); editor.commands.redo(); } },
      selectAll: () => { editor.commands.selectAll(); return selectedText(); },
      selectLasso: points => {
        const segments: NoteTextSegment[] = [];
        editor.state.doc.descendants((node, position) => {
          if (!node.isText || !node.text?.length) return;
          const range = document.createRange();
          segments.push({ from: position, length: node.text.length, rectAt: offset => {
            const start = editor.view.domAtPos(position + offset, 1);
            const end = editor.view.domAtPos(position + offset + 1, -1);
            range.setStart(start.node, start.offset); range.setEnd(end.node, end.offset);
            return range.getBoundingClientRect();
          } });
        });
        const selected = lassoCharacterRange(points, editor.view.dom.getBoundingClientRect(), segments);
        if (!selected) return '';
        editor.commands.setTextSelection(selected);
        return selectedText();
      },
    });
    return () => registerTools(null);
  }, [editor, registerTools, active]);
  if (!editor) return <p role="status">편집기를 준비하고 있습니다…</p>;
  return <div hidden={!active} className="note-live-editor" data-testid="markdown-live-editor"
    onInputCapture={event => {
      // TaskItem dispatches its transaction on change, without a beforeinput event.
      if (!disabled && event.target instanceof HTMLInputElement && event.target.type === 'checkbox') {
        // On mobile, focus can append a trailing paragraph synchronously.
        // Finish it before TaskItem creates its change transaction.
        editor.view.dom.focus({ preventScroll: true });
        editedViews.add(editor.view);
      }
    }}>
    {toolsOpen && <div className="note-live-formatting" role="toolbar" aria-label="Markdown 서식">
      <button type="button" aria-label="굵게" title="굵게" aria-pressed={state?.bold} disabled={disabled} onClick={() => edit(() => { editor.chain().focus().toggleBold().run(); })}><Bold size={17} /></button>
      <button type="button" aria-label="기울임" title="기울임" aria-pressed={state?.italic} disabled={disabled} onClick={() => edit(() => { editor.chain().focus().toggleItalic().run(); })}><Italic size={17} /></button>
      <button type="button" aria-label="제목 2" title="제목 2" aria-pressed={state?.heading} disabled={disabled} onClick={() => edit(() => { editor.chain().focus().toggleHeading({ level: 2 }).run(); })}><Heading2 size={17} /></button>
      <button type="button" aria-label="글머리 목록" title="글머리 목록" aria-pressed={state?.bullet} disabled={disabled} onClick={() => edit(() => { editor.chain().focus().toggleBulletList().run(); })}><List size={17} /></button>
      <button type="button" aria-label="코드 블록" title="코드 블록" aria-pressed={state?.code} disabled={disabled} onClick={() => edit(() => { editor.chain().focus().toggleCodeBlock().run(); })}><Code size={17} /></button>
      <button type="button" aria-label="수식 추가" title="수식 추가" disabled={disabled} onClick={() => setMath({ latex: '', kind: 'inline' })}><Sigma size={17} /></button>
    </div>}
    {active && imageHost && createPortal(<NoteImageControl disabled={disabled} busy={imageBusy} onFile={addImage}/>, imageHost)}
    {imageBusy&&<p className="note-image-status" role="status">이미지 읽는 중…</p>}
    {imageError&&<p className="note-image-status" role="alert">{imageError}</p>}
    <EditorContent editor={editor} />
    <LatexSuggestions completion={completion} choose={choose} />
    {math && <MathComposer initial={math} close={() => setMath(null)} apply={draft => {
      edit(() => {
        const type = draft.kind === 'inline' ? 'inlineMath' : 'blockMath';
        if (draft.pos !== undefined) {
          const old = editor.state.doc.nodeAt(draft.pos);
          if (old && ['inlineMath', 'blockMath'].includes(old.type.name)) editor.chain().focus().insertContentAt({ from: draft.pos, to: draft.pos + old.nodeSize }, { type, attrs: { latex: draft.latex } }).run();
        } else if (draft.kind === 'inline') editor.chain().focus().insertInlineMath({ latex: draft.latex }).run();
        else editor.chain().focus().insertBlockMath({ latex: draft.latex }).run();
      });
      setMath(null);
    }} />}
  </div>;
}
