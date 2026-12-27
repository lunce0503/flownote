import { Marked, marked, type Token, type TokensList } from 'marked';

// Tiptap 3.20 task-list tokenization uses a helper lexer that can redirect
// marked's shared tokenizer, leaving later inline token arrays empty.
// Repair only those unparsed inline arrays after block lexing completes.
export function createLiveMarkdownParser() {
  // Note HTML is inert text. Do not let Tiptap's DOM parser strip placeholders
  // such as <name> or treat typed tags as document structure on reload.
  const parser = new Marked({
    tokenizer: { html: () => undefined, tag: () => undefined },
  });
  const lex = parser.lexer.bind(parser);
  parser.lexer = (source: string, options?: Parameters<typeof lex>[1]): TokensList => {
    const tokens = lex(source, options);
    const repair = (items: Token[]) => {
      for (const token of items) {
        if ('tokens' in token && Array.isArray(token.tokens)) {
          if (token.tokens.length === 0 && 'text' in token && token.text && ['paragraph', 'heading', 'text'].includes(token.type)) {
            token.tokens = parser.Lexer.lexInline(token.text, parser.defaults);
          }
          repair(token.tokens);
        }
        if (token.type === 'list') for (const item of token.items) repair(item.tokens);
      }
    };
    repair(tokens);
    // Marked consumes separators after headings but emits separate space
    // tokens between ordinary paragraphs. Never rewrite fenced code contents.
    const blocks: Token[] = [];
    let breaks = 0;
    const appendGap = (count: number) => {
      for (let left = count; left > 0; left -= 2) {
        blocks.push({ type: 'noteSpacing', raw: left > 1 ? '\n\n' : '\n' });
      }
    };
    for (const token of tokens) {
      if (token.type === 'space') {
        breaks += token.raw.split('\n').length - 1;
        continue;
      }
      appendGap(breaks - (blocks.length ? 2 : 0));
      // Tiptap recognizes only backtick fences, even when Marked parsed a tilde fence.
      if (token.type === 'code' && /^ {0,3}~~~/.test(token.raw)) token.raw = token.raw.replace(/^ {0,3}~+/, '```');
      blocks.push(token);
      breaks = token.raw.match(/\n+$/)?.[0].length ?? 0;
    }
    if (breaks >= 2) appendGap(breaks);
    return Object.assign(blocks, { links: tokens.links });
  };
  // Tiptap's option is typed as the singleton although it only uses the
  // instance lexer/use/setOptions surface. Marked supports isolated instances.
  return Object.assign(parser, { getDefaults: marked.getDefaults }) as unknown as typeof marked;
}
