// The editor and each note's text on its way to the backend, for the page.
//
// The page (../../backend/sp/components/Notes.tsx) decides which note is shown and makes the
// typed call that saves one. This keeps the rest: the editor itself (editor.ts), handing what is
// typed to the note's save state a moment after the typing stops, and the save state of every
// note that was opened (saving.ts), which outlasts the note being on screen.
import { createEditor, type Editor } from "./editor";
import { saving, type Saving } from "./saving";

export interface Notes {
  /** Put the editor in `host`. `save` sends one note's text to the backend. */
  mount(host: HTMLElement, save: (id: number, text: string) => Promise<void>): void;
  /** Show a note: the backend's text, or what was typed here and isn't saved yet. */
  open(id: number, text: string): void;
  /** Show no note. */
  close(): void;
  /** The list brought a note's text as the backend holds it. */
  took(id: number, text: string): void;
  /** While a note is being deleted nothing of it is sent, and its text is kept. */
  hold(id: number): void;
  /** The backend refused the deletion: the note is back, with its text. */
  release(id: number): void;
  /** The note is gone: nothing more of it is saved. */
  drop(id: number): void;
  /** Try again what could not be saved. */
  retry(): void;
  /** Forget every note: the person signed out, and what follows is someone else's. */
  reset(): void;
}

export function createNotes(): Notes {
  let editor: Editor | null = null;
  let save: (id: number, text: string) => Promise<void> = () => Promise.reject(new Error("No editor"));
  const savings = new Map<number, Saving>();
  const held = new Set<number>();
  let shown: { id: number; saving: Saving } | null = null;
  let timer: number | undefined;

  const savingOf = (id: number, text: string): Saving => {
    let found = savings.get(id);
    if (!found) {
      found = saving(text, (body) => (held.has(id) ? Promise.reject(new Error("Being deleted")) : save(id, body)));
      savings.set(id, found);
    }
    return found;
  };

  /** Hand what is typed to the note's save state: a moment after the typing stops, and at once
   *  when the note or the app is left. */
  const flush = () => {
    window.clearTimeout(timer);
    if (shown && editor) shown.saving.want(editor.text());
  };

  return {
    mount(host, send) {
      save = send;
      editor = createEditor(host, () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(flush, 600);
      });
      window.addEventListener("blur", flush);
    },
    open(id, text) {
      flush();
      const note = savingOf(id, text);
      // The backend's text, unless there is unsaved text here, which is newer.
      note.took(text);
      shown = { id, saving: note };
      editor?.show(note.wanted);
      if (note.wanted === "") editor?.focus();
      // Text a save could not deliver the last time this note was open: try again.
      note.retry();
    },
    close() {
      flush();
      shown = null;
      editor?.show("");
    },
    took(id, text) {
      const note = savings.get(id);
      if (!note) return;
      if (shown?.id !== id || !editor) {
        note.took(text);
        return;
      }
      // A change made somewhere else, when nothing here is unsaved: the editor takes it, unless
      // there are keystrokes that haven't been handed over yet.
      const typed = editor.text();
      const untouched = typed === note.held;
      if (note.took(text) && untouched && typed !== text) editor.replace(text);
    },
    hold(id) {
      held.add(id);
      if (shown?.id === id) flush();
    },
    release(id) {
      held.delete(id);
    },
    drop(id) {
      savings.get(id)?.drop();
      savings.delete(id);
      if (shown?.id === id) shown = null;
    },
    retry() {
      for (const [id, note] of savings) if (!held.has(id)) note.retry();
    },
    reset() {
      window.clearTimeout(timer);
      for (const note of savings.values()) note.drop();
      savings.clear();
      held.clear();
      shown = null;
      editor?.show("");
    },
  };
}
