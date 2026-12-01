// The note's text, as Markdown that is styled where it stands.
//
// A note is plain text and stays plain text: what is typed is what is stored, marks included.
// `# Hello` is drawn as a heading, with its `#` still there (dimmed), and `**bold**` is drawn bold
// with its asterisks. Nothing is converted or hidden, so the same note reads the same in any
// other editor.
//
// CodeMirror parses the Markdown and does the editing (undo, selection, input methods); this
// file gives each kind of text its look. It is an npm library, which a SpacePress client
// component cannot import, so the shell brings it to the page (main.ts).
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { Annotation, EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, keymap, placeholder } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { tags } from "@lezer/highlight";

/** How each kind of Markdown is drawn within a line. Sizes of whole lines are set below. */
const look = HighlightStyle.define([
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through", color: "var(--sf-text-2)" },
  { tag: tags.monospace, fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace", fontSize: "0.92em" },
  { tag: [tags.link, tags.url], color: "var(--sf-accent)" },
  { tag: tags.quote, color: "var(--sf-text-2)" },
  // The marks themselves (#, **, `, >, -, [ ]): still there, a step back from the words.
  { tag: tags.processingInstruction, color: "var(--sf-text-3)" },
]);

/** A heading or a quote is a property of its whole line: its marks grow or dim with it. */
const lines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = lineClasses(view);
    }
    update(update: ViewUpdate) {
      const reparsed = syntaxTree(update.startState) !== syntaxTree(update.state);
      if (update.docChanged || update.viewportChanged || reparsed) this.decorations = lineClasses(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function lineClasses(view: EditorView): DecorationSet {
  const found = new Map<number, string>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(node) {
        const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name);
        if (heading) found.set(view.state.doc.lineAt(node.from).from, `cm-h${heading[1]}`);
        if (node.name === "FencedCode" || node.name === "CodeBlock") {
          for (let at = node.from; at <= node.to; ) {
            const line = view.state.doc.lineAt(at);
            found.set(line.from, "cm-code");
            at = line.to + 1;
          }
        }
      },
    });
  }
  const builder = new RangeSetBuilder<Decoration>();
  for (const at of [...found.keys()].sort((a, b) => a - b)) {
    builder.add(at, at, Decoration.line({ class: found.get(at) }));
  }
  return builder.finish();
}

/** The editor in the app's own type and colors: native.css's tokens, light and dark. */
const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: "var(--sf-text)", fontSize: "15px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.5", overflow: "auto" },
  // The note scrolls under the floating toolbar.
  ".cm-content": {
    padding: "calc(var(--sf-toolbar-height) + 6px) var(--sf-pad) var(--sf-pad)",
    caretColor: "var(--sf-accent)",
  },
  ".cm-line": { padding: "0" },
  ".cm-h1": { fontSize: "1.7em", fontWeight: "700", lineHeight: "1.3" },
  ".cm-h2": { fontSize: "1.4em", fontWeight: "700", lineHeight: "1.35" },
  ".cm-h3": { fontSize: "1.2em", fontWeight: "600" },
  ".cm-h4, .cm-h5, .cm-h6": { fontWeight: "600" },
  ".cm-code": { fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace", fontSize: "0.92em" },
  ".cm-placeholder": { color: "var(--sf-text-3)" },
});

/** Marks a change that came from the backend, so it isn't reported as typing. */
const fromBackend = Annotation.define<boolean>();

/** The editor, as the rest of the shell's script uses it. */
export interface Editor {
  /** What the note says now. */
  text(): string;
  /** Show another note. Undo starts over: one note's history must not reach into another's. */
  show(text: string): void;
  /** Take a change the backend brought to the note that is shown. */
  replace(text: string): void;
  focus(): void;
}

/** Put an editor in `host`. `onType` is called when the person changes the text. */
export function createEditor(host: HTMLElement, onType: () => void): Editor {
  const state = (doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        // GitHub's flavor: strikethrough, task lists and tables on top of CommonMark.
        markdown({ base: markdownLanguage }),
        syntaxHighlighting(look),
        lines,
        theme,
        EditorView.lineWrapping,
        placeholder("Write something"),
        EditorView.contentAttributes.of({ "aria-label": "Note", spellcheck: "true" }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || update.transactions.some((change) => change.annotation(fromBackend))) return;
          onType();
        }),
      ],
    });
  const view = new EditorView({ parent: host, state: state("") });
  return {
    text: () => view.state.doc.toString(),
    show: (text) => view.setState(state(text)),
    replace: (text) =>
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        annotations: fromBackend.of(true),
      }),
    focus: () => view.focus(),
  };
}
