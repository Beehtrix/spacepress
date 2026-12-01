// Deleting a note asks first. The question is an alert: a glass panel over the window, since an
// alert belongs to the layer of controls above the content.
//
// It is a real <dialog>, opened as a modal: the browser keeps focus inside it, dims and blocks
// the window behind it, and closes it on Escape. Cancel has the focus, so Return never deletes.
import { useEffect, useRef } from "react";
import type { Note } from "./client";

export function ConfirmDelete({ note, onCancel, onDelete }: { note: Note; onCancel: () => void; onDelete: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="sf-alert" aria-labelledby="confirm-delete-title" onClose={onCancel}>
      <h2 id="confirm-delete-title">Delete “{note.title || "New Note"}”?</h2>
      <p>You can’t undo this from the app.</p>
      <div className="sf-alert-actions">
        <button className="sf-button" type="button" autoFocus onClick={onCancel}>
          Cancel
        </button>
        <button className="sf-button sf-button--destructive" type="button" onClick={onDelete}>
          Delete
        </button>
      </div>
    </dialog>
  );
}
