import { autocompletion, acceptCompletion } from '@codemirror/autocomplete';
import { mathCompletion } from './mathCompletion';
import { minimalSetup } from 'codemirror';
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, keymap, EditorView, highlightActiveLine, lineNumbers, placeholder } from '@codemirror/view';
import { bracketMatching, foldGutter, StreamLanguage, unfoldAll } from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import type { TextEdit, TextMatch } from './core/editorTools';

const marks = StateEffect.define<{ matches: TextMatch[]; active: number }>();
const highlights = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(marks)) {
      const { matches, active } = effect.value;
      return Decoration.set(matches.map(({ start, end }, i) =>
        Decoration.mark({ class: i === active ? 'current-match' : 'find-match' }).range(start, end)));
    }
    return tr.docChanged ? Decoration.none : value;
  },
  provide: field => EditorView.decorations.from(field),
});

const issues = StateEffect.define<{ from: number; to: number; message: string }[]>();
const diagnostics = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(issues)) {
      return Decoration.set(effect.value.filter(i => i.from >= 0 && i.to <= tr.state.doc.length && i.to > i.from)
        .map(i => Decoration.mark({ class: 'math-error', attributes: { title: i.message } }).range(i.from, i.to)), true);
    }
    return tr.docChanged ? Decoration.none : value;
  },
  provide: field => EditorView.decorations.from(field),
});

export function createSourceEditor(parent: HTMLElement, onChange: () => void, getMacros: () => string) {
  const language = new Compartment();
  const md = markdown(), tex = StreamLanguage.define(stex);
  const makeState = (doc: string, latex: boolean) => EditorState.create({
    doc, extensions: [
      autocompletion({ override: [mathCompletion(getMacros)], activateOnTypingDelay: 140 }),
      keymap.of([{ key: 'Tab', run: acceptCompletion }]), diagnostics,
      minimalSetup, lineNumbers(), foldGutter(), bracketMatching(), highlightActiveLine(),
      EditorState.allowMultipleSelections.of(true), EditorView.lineWrapping, highlights,
      language.of(latex ? tex : md), placeholder('在此粘贴 Markdown 或 LaTeX……'),
      EditorView.contentAttributes.of({ 'aria-label': '文章源码', spellcheck: 'false' }),
      EditorView.updateListener.of(update => { if (update.docChanged) onChange(); }),
    ],
  });
  const view = new EditorView({ parent, state: makeState('', false) });
  const scroll = view.scrollDOM;
  const lineAt = (n: number) => view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, Math.floor(n) + 1)));
  return {
    scroll,
    get value() { return view.state.doc.toString(); },
    get selectionStart() { return view.state.selection.main.from; },
    get selectionEnd() { return view.state.selection.main.to; },
    focus() { view.focus(); },
    load(doc: string, latex: boolean) { view.setState(makeState(doc, latex)); },
    setLanguage(latex: boolean) { view.dispatch({ effects: language.reconfigure(latex ? tex : md) }); },
    setSelectionRange(anchor: number, head: number) {
      unfoldAll(view);
      view.dispatch({ selection: { anchor, head }, scrollIntoView: true });
    },
    edit(e: TextEdit) {
      view.focus();
      view.dispatch({ changes: { from: e.start, to: e.end, insert: e.text },
        selection: { anchor: e.selectionStart, head: e.selectionEnd }, scrollIntoView: true });
    },
    diagnose(items: { from: number; to: number; message: string }[]) {
      view.dispatch({ effects: issues.of(items) });
    },
    highlight(matches: TextMatch[], active: number) {
      view.dispatch({ effects: marks.of({ matches, active }) });
    },
    jump(n: number) {
      const line = lineAt(n);
      unfoldAll(view);
      view.dispatch({ selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
      view.focus();
    },
    lineAtTop(top: number) {
      const block = view.lineBlockAtHeight(top);
      return view.state.doc.lineAt(block.from).number - 1 +
        Math.max(0, Math.min(.999, (top - block.top) / Math.max(1, block.height)));
    },
    topAtLine(n: number) {
      const block = view.lineBlockAt(lineAt(n).from);
      return block.top + (n - Math.floor(n)) * block.height;
    },
  };
}
