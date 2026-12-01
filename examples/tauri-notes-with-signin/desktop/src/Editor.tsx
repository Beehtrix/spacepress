// The note's text, as Markdown that is styled where it stands.
//
// A note is plain text and stays plain text: what is typed is what is stored, marks included.
// `# Hello` is drawn as a heading, with its `#` still there (dimmed), and `**bold**` is drawn bold
// with its asterisks. Nothing is converted or hidden, so the same note reads the same in any
// other editor.
//
// CodeMirror parses the Markdown and does the editing (undo, selection, input methods); this
// file gives each kind of text its look and keeps the note saved.
import { useEffect, useRef } from "react";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { Annotation, EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, keymap, placeholder } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { Note } from "./client";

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

/** Marks a change that came from the site, so it isn't saved straight back. */
const fromSite = Annotation.define<boolean>();

/**
 * One note. It is saved a moment after the typing stops, and the backend names the note from
 * its first line.
 */
export function Editor({ note, onSave }: { note: Note; onSave: (id: Note["id"], body: string) => Promise<unknown> }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // What the backend is known to hold; the editor's own text is what is typed.
  const stored = useRef(note.body);
  const timer = useRef<number | undefined>(undefined);
  const save = useRef(onSave);
  save.current = onSave;

  useEffect(() => {
    const flush = () => {
      window.clearTimeout(timer.current);
      const body = editor.state.doc.toString();
      if (body === stored.current) return;
      void save.current(note.id, body).then(
        () => {
          if (editor.state.doc.toString() === body) stored.current = body;
        },
        () => {},
      );
    };
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: note.body,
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
            if (!update.docChanged || update.transactions.some((change) => change.annotation(fromSite))) return;
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(flush, 600);
          }),
        ],
      }),
    });
    view.current = editor;
    if (note.body === "") editor.focus();

    // Leaving the note, or the app: save what is pending.
    window.addEventListener("blur", flush);
    return () => {
      window.removeEventListener("blur", flush);
      flush();
      editor.destroy();
      view.current = null;
    };
  }, []);

  // The list brought a change made somewhere else: take it, unless there are keystrokes here
  // that haven't been saved yet.
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const typed = editor.state.doc.toString();
    if (typed === stored.current && typed !== note.body) {
      editor.dispatch({ changes: { from: 0, to: typed.length, insert: note.body }, annotations: fromSite.of(true) });
    }
    if (editor.state.doc.toString() === note.body) stored.current = note.body;
  }, [note.body]);

  return <div className="editor" ref={host} />;
}
