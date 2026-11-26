// CodeMirror 6 editors for the script input and the optimized output.

import { basicSetup } from 'codemirror';
import { indentWithTab } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { lslHighlighting, loadLslLanguage } from './lsl-language.js';

const theme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '13px',
    backgroundColor: 'var(--surface)',
    color: 'var(--text)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--code)', lineHeight: '1.5' },
  '.cm-content': { caretColor: 'var(--text)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text)' },
  '.cm-gutters': {
    backgroundColor: 'var(--surface-2)',
    color: 'var(--muted)',
    borderRight: '1px solid var(--border)',
  },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--active-line)', color: 'var(--text)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
    { backgroundColor: 'var(--selection) !important' },
  '.cm-selectionMatch': { backgroundColor: 'var(--selection-match)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--selection-match)', outline: '1px solid var(--muted)' },
  '.cm-placeholder': { color: 'var(--muted)' },
  '.cm-panels': { backgroundColor: 'var(--surface-2)', color: 'var(--text)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border)' },
  '.cm-searchMatch': { backgroundColor: 'var(--search-match)' },
  '.cm-tooltip': { backgroundColor: 'var(--surface)', border: '1px solid var(--border)' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent-soft)', color: 'var(--text)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--muted)' },
});

const language = new Compartment();
const WASM_URL = new URL('onig.wasm', import.meta.url);

/**
 * Create an editor in `parent`.
 * @param {object} o
 * @param {string} [o.doc]
 * @param {boolean} [o.readOnly]
 * @param {string} [o.placeholder]
 * @param {(doc: string) => void} [o.onChange]
 * @param {() => void} [o.onRun]  Ctrl/Cmd+Enter handler
 */
export function createEditor(parent, o = {}) {
  const extensions = [
    Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => { o.onRun?.(); return true; } }])),
    basicSetup,
    keymap.of([indentWithTab]),
    indentUnit.of('    '),
    EditorState.tabSize.of(4),
    theme,
    lslHighlighting,
    language.of([]),
  ];
  if (o.placeholder) extensions.push(placeholder(o.placeholder));
  if (o.readOnly) extensions.push(EditorState.readOnly.of(true));
  if (o.onChange) {
    extensions.push(EditorView.updateListener.of((u) => {
      if (u.docChanged) o.onChange(u.state.doc.toString());
    }));
  }

  const view = new EditorView({ parent, doc: o.doc ?? '', extensions });

  // Highlighting arrives once the grammar + regex engine are loaded.
  loadLslLanguage(WASM_URL).then(
    (lang) => view.dispatch({ effects: language.reconfigure(lang) }),
    (err) => console.error('LSL highlighting unavailable:', err),
  );

  return {
    view,
    get value() { return view.state.doc.toString(); },
    set value(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    },
    focus() { view.focus(); },
    /** Put the cursor at a 1-based line/column and scroll to it. */
    goTo(line, col) {
      const doc = view.state.doc;
      const l = doc.line(Math.min(Math.max(line, 1), doc.lines));
      const pos = Math.min(l.from + Math.max(col - 1, 0), l.to);
      view.dispatch({
        selection: EditorSelection.cursor(pos),
        effects: EditorView.scrollIntoView(pos, { y: 'center' }),
      });
    },
  };
}
