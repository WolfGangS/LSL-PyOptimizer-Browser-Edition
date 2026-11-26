// LSL syntax highlighting for CodeMirror 6, driven by the official
// Second Life TextMate grammar (secondlife/lsl-definitions).
//
// vscode-textmate (with the Oniguruma regex engine compiled to WASM) does
// the tokenizing, exactly as in VS Code. CodeMirror's StreamLanguage feeds it
// one line at a time and carries the TextMate rule stack between lines, so
// highlighting stays incremental.

import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { Tag, tags as t } from '@lezer/highlight';
import { INITIAL, Registry, parseRawGrammar } from 'vscode-textmate';
import { OnigScanner, OnigString, loadWASM } from 'vscode-oniguruma';
// Downloaded by scripts/build.mjs and bundled in; see the esbuild alias there.
import grammarText from 'lsl-grammar';

// Tags that have no standard Lezer equivalent.
const lslTags = {
  event: Tag.define(),
  deprecated: Tag.define(),
};

// TextMate scope prefix -> CodeMirror token name, most specific first.
// Token names are resolved by StreamLanguage: "a.b.c" means tags.c(tags.b(tags.a)).
const SCOPE_RULES = [
  ['invalid.deprecated', 'deprecated'],
  ['invalid', 'invalid'],
  ['comment', 'comment'],
  ['punctuation.definition.comment', 'comment'],
  ['punctuation.whitespace.comment', 'comment'],
  ['constant.character.escape', 'escape'],
  ['string', 'string'],
  ['punctuation.definition.string', 'string'],
  ['constant.numeric', 'number'],
  ['constant.language.boolean', 'bool'],
  ['constant.language.events', 'event'],
  ['constant.other.reference.label', 'labelName'],
  ['support.function', 'variableName.function.standard'],
  ['support.constant', 'variableName.constant.standard'],
  ['entity.name.function', 'variableName.function.definition'],
  ['keyword.control', 'controlKeyword'],
  ['keyword.operator', 'operator'],
  ['storage.type', 'typeName'],
  ['variable', 'variableName'],
  ['punctuation.section', 'bracket'],
];

function styleFor(scopes) {
  // Innermost scope wins.
  for (let i = scopes.length - 1; i >= 0; i--) {
    const s = scopes[i];
    for (const [prefix, style] of SCOPE_RULES) {
      if (s === prefix || s.startsWith(prefix + '.')) return style;
    }
  }
  return null;
}

let languagePromise = null;

/** Load Oniguruma + the grammar once and return a CodeMirror language. */
export function loadLslLanguage(wasmUrl) {
  languagePromise ??= (async () => {
    const wasm = await fetch(wasmUrl);
    if (!wasm.ok) throw new Error(`Failed to load ${wasmUrl}: ${wasm.status}`);
    await loadWASM(await wasm.arrayBuffer());

    const registry = new Registry({
      onigLib: Promise.resolve({
        createOnigScanner: (patterns) => new OnigScanner(patterns),
        createOnigString: (s) => new OnigString(s),
      }),
      loadGrammar: async (scopeName) =>
        scopeName === 'source.lsl' ? parseRawGrammar(grammarText, 'lsl.tmLanguage.json') : null,
    });
    const grammar = await registry.loadGrammar('source.lsl');
    if (!grammar) throw new Error('LSL grammar failed to load');

    return StreamLanguage.define({
      name: 'lsl',
      tokenTable: lslTags,
      startState: () => ({ stack: INITIAL, tokens: null, line: null, i: 0 }),
      // The rule stack and token arrays are immutable, so a shallow copy is safe.
      copyState: (s) => ({ ...s }),
      token(stream, state) {
        if (stream.sol() || state.line !== stream.string) {
          const r = grammar.tokenizeLine(stream.string, state.stack, 500);
          state.stack = r.ruleStack;
          state.tokens = r.tokens;
          state.line = stream.string;
          state.i = 0;
        }
        const { tokens } = state;
        while (state.i < tokens.length - 1 && tokens[state.i].endIndex <= stream.pos) state.i++;
        const tok = tokens[state.i];
        const end = Math.min(tok ? tok.endIndex : stream.string.length, stream.string.length);
        if (end > stream.pos) stream.pos = end;
        else stream.skipToEnd();
        return tok ? styleFor(tok.scopes) : null;
      },
      blankLine(state) {
        state.stack = grammar.tokenizeLine('', state.stack).ruleStack;
        state.line = null;
      },
      languageData: {
        commentTokens: { line: '//', block: { open: '/*', close: '*/' } },
        closeBrackets: { brackets: ['(', '[', '{', '"'] },
        indentOnInput: /^\s*[}\]]$/,
      },
    });
  })();
  return languagePromise;
}

// Colors come from CSS variables in style.css, so light/dark mode just works.
export const lslHighlighting = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.comment, color: 'var(--hl-comment)', fontStyle: 'italic' },
    { tag: t.string, color: 'var(--hl-string)' },
    { tag: t.escape, color: 'var(--hl-escape)' },
    { tag: [t.number, t.bool], color: 'var(--hl-number)' },
    { tag: t.controlKeyword, color: 'var(--hl-keyword)', fontWeight: '600' },
    { tag: t.typeName, color: 'var(--hl-type)' },
    { tag: t.operator, color: 'var(--hl-operator)' },
    { tag: t.standard(t.function(t.variableName)), color: 'var(--hl-builtin)' },
    { tag: t.standard(t.constant(t.variableName)), color: 'var(--hl-constant)' },
    { tag: t.definition(t.function(t.variableName)), color: 'var(--hl-function)', fontWeight: '600' },
    { tag: lslTags.event, color: 'var(--hl-event)' },
    { tag: t.labelName, color: 'var(--hl-label)' },
    { tag: lslTags.deprecated, color: 'var(--hl-deprecated)', textDecoration: 'line-through' },
    { tag: t.invalid, color: 'var(--hl-invalid)', textDecoration: 'underline wavy' },
  ]),
);
