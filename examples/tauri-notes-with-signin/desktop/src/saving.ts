// Getting a note's text to the backend, in order and without losing any of it.
//
// One of these lives for each note that was edited, outside the editor: the editor comes and goes
// as the person moves between notes, and what it could not save yet must outlast it.
//
// - One save at a time. A save sent while another is on its way could arrive first and be
//   overwritten by the older text.
// - The newest text wins. Whatever was typed while a save was on its way is saved after it,
//   in one go; the texts in between are skipped.
// - It compares with what the backend holds, not with what was last asked for. Type B, then
//   undo back to A while B is being saved: A is saved again after it.
// - A save that fails keeps the text. It is tried again on the next keystroke, and on `retry`.
//   A save can fail after the backend took it (the answer got lost), so after a failure nothing
//   is known about what the backend holds: the text is sent again even when it looks unchanged.

/** One note's text on its way to the backend. */
export interface Saving {
  /** The text the backend should hold: the latest that was typed. */
  readonly wanted: string;
  /** The text the backend is known to hold. */
  readonly held: string;
  /** True while `wanted` isn't saved yet: a save is on its way, or the last one failed. */
  readonly dirty: boolean;
  /** `text` is what the note says now. Saves it, after any save on its way. */
  want(text: string): void;
  /** Try again after a failed save. Does nothing when there is nothing to save. */
  retry(): void;
  /**
   * The backend's own word on the note's text, from the list. Taken as what it holds unless
   * there is unsaved text here, which is newer. Answers whether it was taken.
   */
  took(text: string): boolean;
  /** Stop: the note is gone. A save on its way finishes; nothing follows it. */
  drop(): void;
}

/** `save` sends one text to the backend and rejects when it didn't get there. */
export function saving(held: string, save: (text: string) => Promise<unknown>): Saving {
  let wanted = held;
  let running = false;
  let dropped = false;
  // True after a failed save: it may or may not have reached the backend.
  let unsure = false;

  async function run() {
    if (running) return;
    running = true;
    while ((wanted !== held || unsure) && !dropped) {
      const text = wanted;
      try {
        await save(text);
        held = text;
        unsure = false;
      } catch {
        // The text is kept, and the next call sends it again whatever `held` says.
        unsure = true;
        break;
      }
    }
    running = false;
  }

  return {
    get wanted() {
      return wanted;
    },
    get held() {
      return held;
    },
    get dirty() {
      return wanted !== held || unsure;
    },
    want(text) {
      wanted = text;
      void run();
    },
    retry() {
      void run();
    },
    took(text) {
      if (wanted !== held || unsure || running) return false;
      wanted = held = text;
      return true;
    },
    drop() {
      dropped = true;
    },
  };
}
