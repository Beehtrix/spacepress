"use client";
// The desktop app's window: signed out, one centered column; signed in, the notes in a sidebar
// and the selected one beside it.
//
// It reads and writes the notes through the functions in ../server.ts, by their typed references
// in `api`. Three things it cannot do itself come from the desktop shell, as `window.spaceNotes`
// (../../../desktop/src/): who is signed in, the menu bar and the Dock, and the editor, which is
// an npm library and so cannot be part of a client component. The shell also sends each call to
// the Space with the signed-in person's session added, so the session never reaches this page.
import { useEffect, useRef, useState } from "react";
import { useMount, useMutation } from "spacepress/react";
import { api } from "../_generated/api";
import icon from "../app/(space)/icon.svg";

/** The signed-in person, as the shell describes them. */
interface Account {
  space: string;
  name: string;
}

/** What the desktop shell gives the page (../../../desktop/src/main.ts). */
interface Desk {
  account(): Promise<Account | null>;
  signIn(): Promise<Account>;
  signOut(): Promise<void>;
  on(event: string, listener: (payload: string) => void): void;
  setBadge(count: number): void;
  setSidebarShown(shown: boolean): void;
  /** Put the editor in `host`. `save` sends one note's text to the backend. */
  mount(host: HTMLElement, save: (id: number, text: string) => Promise<void>): void;
  /** Show a note in the editor: the backend's text, or what was typed and isn't saved yet. */
  open(id: number, text: string): void;
  close(): void;
  /** The backend's own word on a note's text, from the list. */
  took(id: number, text: string): void;
  /** While a note is being deleted nothing of it is sent, and its text is kept. */
  hold(id: number): void;
  release(id: number): void;
  drop(id: number): void;
  /** Try again what could not be saved. */
  retry(): void;
  /** Forget every note's unsaved text: it belonged to a session that is over. */
  reset(): void;
}

/** A note as the list shows it. */
interface Row {
  id: number;
  title: string;
  body: string;
  pinned: boolean;
  updatedAt: string;
  /** The line under the title: when it changed, and how it goes on. */
  meta: string;
}

export function Notes() {
  // "starting" until the shell says who is signed in; "browser" when there is no shell.
  const [stage, setStage] = useState("starting");
  const [name, setName] = useState("");
  const [space, setSpace] = useState("");

  // Signed out.
  const [waiting, setWaiting] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [link, setLink] = useState("");
  const [notice, setNotice] = useState("");

  // Signed in.
  const [rows, setRows] = useState([] as Row[]);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(0);
  const [shown, setShown] = useState(0);
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(0);
  const [sidebar, setSidebar] = useState(true);
  const [deletingId, setDeletingId] = useState(0);
  const [deletingTitle, setDeletingTitle] = useState("");
  const [removing, setRemoving] = useState([] as number[]);
  // Counts what this window did since a list was asked for: an answer from before is dropped.
  const [changes, setChanges] = useState(0);
  const [asking, setAsking] = useState(false);
  const [askingFor, setAskingFor] = useState("");

  const editor = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);

  const list = useMutation(api.listNotes);
  const create = useMutation(api.createNote);
  const saveNote = useMutation(api.saveNote);
  const pinNote = useMutation(api.pinNote);
  const deleteNote = useMutation(api.deleteNote);

  const term = search.trim();
  const current = rows.find((row) => row.id === selected) ?? rows[0] ?? null;
  const currentId = current?.id ?? 0;
  const pinned = rows.filter((row) => row.pinned);
  const others = rows.filter((row) => !row.pinned);
  const pinnedCount = pinned.length;

  const desk = () => (window as unknown as { spaceNotes?: Desk }).spaceNotes ?? null;

  /** Today's notes show the time; older ones the date. */
  const when = (iso: string) => {
    const date = new Date(iso);
    return date.toDateString() === new Date().toDateString()
      ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };
  /** The first text after a note's first line. */
  const excerpt = (body: string) => {
    const lines = body.split("\n").filter((line) => line.trim() !== "");
    return lines[1]?.trim() ?? "No additional text";
  };
  const toRow = (note: { id: number; title: string; body: string; pinned: boolean; updatedAt: string }) => ({
    id: note.id,
    title: note.title,
    body: note.body,
    pinned: note.pinned,
    updatedAt: note.updatedAt,
    meta: when(note.updatedAt) + " · " + excerpt(note.body),
  });
  // Pinned notes first, then the latest edit: the order the backend lists them in.
  const sorted = (all: Row[]) =>
    [...all].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

  /** A call that failed. A 401 means the session ended on the backend. */
  const failed = async (error: unknown) => {
    if (stage !== "notes") return;
    if ((error as { status?: number }).status === 401) {
      setStage("welcome");
      setNotice("Your session ended. Sign in again.");
      try {
        await desk()?.signOut();
      } catch (refused) {
        // The Keychain kept the ended session. Signing in again replaces it. What wasn't saved
        // under it is dropped all the same: nothing of it may be sent as whoever signs in next.
        desk()?.reset();
        setNotice("Your session ended. Sign in again. (" + String(refused) + ")");
      }
      return;
    }
    setProblem((error as { message?: string }).message ?? String(error));
  };

  /** Show a note the backend just answered with, in its place in the list. */
  const show = (row: Row) => {
    setChanges(changes + 1);
    setRows(sorted([row, ...rows.filter((other) => other.id !== row.id)]));
  };

  // The list: the person's notes, as the backend finds them. Its functions are plain calls, so
  // the page asks again every few seconds and when the window comes back to the front. One
  // question at a time for a search: on a slow connection each answer would otherwise be dropped
  // for the question after it.
  const refresh = async () => {
    if (stage !== "notes") return;
    if (asking && askingFor === term) return;
    const asked = term;
    const mine = changes;
    setAsking(true);
    setAskingFor(asked);
    try {
      const found = await list.mutate(asked ? { search: asked } : {});
      if (mine === changes && asked === term) {
        // A note that is being deleted, or is gone, stays out whatever the answer says.
        setRows(found.filter((note) => !removing.includes(note.id)).map((note) => toRow(note)));
        setLoaded(true);
        setProblem("");
      }
    } catch (error) {
      await failed(error);
    }
    if (askingFor === asked) setAsking(false);
  };

  /** One note's text to the backend. The shell's editor calls it, one save at a time. */
  const save = async (id: number, text: string) => {
    if (removing.includes(id)) throw new Error("Being deleted");
    setSending(sending + 1);
    try {
      const note = await saveNote.mutate({ id, body: text });
      setSending(sending - 1);
      setProblem("");
      // A save that landed just before the note was deleted must not bring it back.
      if (!removing.includes(id)) show(toRow(note));
    } catch (error) {
      setSending(sending - 1);
      await failed(error);
      throw error;
    }
  };

  const signedIn = (account: Account) => {
    setName(account.name);
    setSpace(account.space);
    setWaiting(false);
    setNotice("");
    setLink("");
    setRows([]);
    setLoaded(false);
    setSearch("");
    setSelected(0);
    setProblem("");
    setStage("notes");
  };

  const signIn = async () => {
    const shell = desk();
    if (!shell) return;
    const mine = attempts + 1;
    setAttempts(mine);
    setWaiting(true);
    setNotice("");
    setLink("");
    try {
      const account = await shell.signIn();
      if (mine === attempts) {
        signedIn(account);
        await refresh();
      }
    } catch (error) {
      // Clicked again meanwhile: that sign-in is the one in the browser now.
      if (mine !== attempts) return;
      setWaiting(false);
      setNotice(error === "offline" ? "Can’t reach the Space. Check your connection, then try again." : String(error));
    }
  };

  const signOut = async () => {
    try {
      await desk()?.signOut();
      setStage("welcome");
    } catch (error) {
      // The Keychain kept the session: still signed in, and the toolbar says why.
      setProblem(String(error));
    }
  };

  const newNote = async () => {
    if (stage !== "notes") return;
    setSearch("");
    try {
      const note = await create.mutate({});
      show(toRow(note));
      setSelected(note.id);
    } catch (error) {
      await failed(error);
    }
  };

  // Pinning and deleting show at once and are taken back if the backend refuses them. A pin
  // changes one thing about the row that is shown: the backend's answer carries the whole note
  // as it was when the pin ran, and its text may be older than a save that landed since.
  const showPinned = (id: number, on: boolean) => {
    setChanges(changes + 1);
    setRows(sorted(rows.map((row) => (row.id === id ? { ...row, pinned: on } : row))));
  };
  const pin = async () => {
    const id = currentId;
    const on = !(current?.pinned ?? false);
    if (!id) return;
    showPinned(id, on);
    try {
      const answer = await pinNote.mutate({ id, pinned: on });
      showPinned(id, answer.pinned);
    } catch (error) {
      await failed(error);
      await refresh();
    }
  };

  const askDelete = () => {
    if (!currentId) return;
    setDeletingId(currentId);
    setDeletingTitle(current?.title || "New Note");
    confirm.current?.showModal();
  };
  const cancelDelete = () => {
    confirm.current?.close();
  };
  const remove = async () => {
    const id = deletingId;
    confirm.current?.close();
    if (!id) return;
    // While it is being deleted nothing of it is sent, and its unsaved text is kept: if the
    // backend refuses, the note comes back with it.
    desk()?.hold(id);
    setRemoving([...removing, id]);
    setChanges(changes + 1);
    setRows(rows.filter((row) => row.id !== id));
    try {
      await deleteNote.mutate({ id });
      desk()?.drop(id);
      // A list asked for while the note was still there is out of date now.
      setChanges(changes + 1);
    } catch (error) {
      setRemoving(removing.filter((other) => other !== id));
      desk()?.release(id);
      await failed(error);
      await refresh();
    }
  };

  // The sidebar collapses, as a Mac sidebar does, and stays as it was left.
  const toggleSidebar = () => {
    const next = !sidebar;
    setSidebar(next);
    window.localStorage.setItem("tauri-notes:sidebar", next ? "shown" : "hidden");
    desk()?.setSidebarShown(next);
  };

  const find = () => {
    // The search field lives in the sidebar: bring it back first.
    const wasHidden = !sidebar;
    if (wasHidden) toggleSidebar();
    window.setTimeout(() => searchField.current?.focus(), wasHidden ? 300 : 0);
  };

  const typeSearch = async (event: Event) => {
    setSearch((event.target as HTMLInputElement).value);
    // Another search: answers to the one before are out of date.
    setChanges(changes + 1);
    await refresh();
  };

  const again = async () => {
    await refresh();
    // Text a save could not deliver, while offline say, is tried again along with the list.
    // Only while signed in: nothing is sent from the signed-out screen.
    if (stage === "notes") desk()?.retry();
  };

  useMount(() => {
    const shell = desk();
    if (!shell) {
      setStage("browser");
      return;
    }
    setSidebar(window.localStorage.getItem("tauri-notes:sidebar") !== "hidden");
    const host = editor.current;
    if (host) shell.mount(host, (id, text) => save(id, text));
    // File > New Note (⌘N), Edit > Find (⌘F) and View > Hide Sidebar (⌃⌘S) in the menu bar.
    shell.on("menu", (item) => {
      if (item === "new-note") void newNote();
      if (item === "toggle-sidebar") toggleSidebar();
      if (item === "find") find();
    });
    // The address the shell opened in the browser, shown in case the browser didn't open.
    shell.on("sign-in-link", (address) => setLink(address));
    window.setInterval(() => void again(), 5000);
    window.addEventListener("focus", () => void again());
    void shell.account().then((account) => {
      if (account) {
        signedIn(account);
        void refresh();
      } else {
        setStage("welcome");
      }
    });
  });

  // The editor shows the selected note, and learns what the backend holds of it.
  useEffect(() => {
    const shell = desk();
    if (!shell || stage !== "notes") return;
    if (!currentId) {
      if (shown) {
        shell.close();
        setShown(0);
      }
      return;
    }
    const text = current?.body ?? "";
    if (shown !== currentId) {
      shell.open(currentId, text);
      setShown(currentId);
    } else {
      shell.took(currentId, text);
    }
  });

  // The Dock icon counts the pinned notes.
  useEffect(() => {
    const shell = desk();
    if (!shell) return;
    if (stage !== "notes") shell.setBadge(0);
    else if (!term) shell.setBadge(pinnedCount);
  });

  return (
    <div className="app" data-stage={stage}>
      {stage === "browser" && (
        <main className="sf-welcome">
          <img className="welcome-icon" src={icon} alt="" />
          <h1>Space Notes</h1>
          <p>This is the window of the Space Notes desktop app. Open the app to use it.</p>
        </main>
      )}
      {stage === "welcome" && (
        <main className="sf-welcome" data-sf-drag>
          <img className="welcome-icon" src={icon} alt="" />
          <h1>Space Notes</h1>
          <p>{waiting ? "Finish signing in in your browser." : "Your notes, on every Mac you sign in to."}</p>
          <button className="sf-button sf-button--primary" type="button" onClick={signIn}>
            {waiting ? "Start Over" : "Sign In with Spacefast"}
          </button>
          {waiting && link !== "" && (
            <label className="sf-caption welcome-link">
              Browser didn’t open? Copy this address into it:
              <input className="sf-field" readOnly value={link} onFocus={(event) => (event.target as HTMLInputElement).select()} />
            </label>
          )}
          {notice !== "" && (
            <p className="problem" role="alert">
              {notice}
            </p>
          )}
        </main>
      )}
      <div className={sidebar ? "sf-window" : "sf-window is-collapsed"} hidden={stage !== "notes"}>
        <div className="sidebar-slot">
          <nav className="sf-sidebar" aria-label="Notes" data-sf-drag inert={!sidebar}>
            <button
              className="sf-button sf-button--plain sidebar-toggle"
              type="button"
              title="Hide Sidebar"
              aria-label="Hide Sidebar"
              onClick={toggleSidebar}
            >
              <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
                <rect x="2.5" y="4" width="15" height="12" rx="3" />
                <path d="M8 4v12" />
              </svg>
            </button>
            <input
              ref={searchField}
              className="sf-field search"
              type="search"
              placeholder="Search"
              aria-label="Search notes"
              value={search}
              onInput={typeSearch}
            />
            <div className="note-list">
              {pinned.length > 0 && <div className="sf-nav-heading">Pinned</div>}
              {pinned.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  className="sf-nav-item note"
                  aria-current={note.id === currentId ? "true" : undefined}
                  onClick={() => setSelected(note.id)}
                >
                  <span className="note-title">{note.title || "New Note"}</span>
                  <span className="sf-caption note-meta">{note.meta}</span>
                </button>
              ))}
              {pinned.length > 0 && others.length > 0 && <div className="sf-nav-heading">Notes</div>}
              {others.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  className="sf-nav-item note"
                  aria-current={note.id === currentId ? "true" : undefined}
                  onClick={() => setSelected(note.id)}
                >
                  <span className="note-title">{note.title || "New Note"}</span>
                  <span className="sf-caption note-meta">{note.meta}</span>
                </button>
              ))}
              {rows.length === 0 && loaded && <p className="sf-caption none">{term ? "No Results" : "No Notes"}</p>}
            </div>
            <div className="sf-sidebar-footer">
              <span className="sf-grow" title={space}>
                {name}
              </span>
              <button className="sf-button sf-button--plain" type="button" onClick={signOut}>
                Sign Out
              </button>
            </div>
          </nav>
        </div>
        <main className="sf-main">
          <header className="sf-toolbar" data-sf-drag>
            {!sidebar && (
              <div className="capsule">
                <button
                  className="sf-button sf-button--plain"
                  type="button"
                  title="Show Sidebar"
                  aria-label="Show Sidebar"
                  onClick={toggleSidebar}
                >
                  <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
                    <rect x="2.5" y="4" width="15" height="12" rx="3" />
                    <path d="M8 4v12" />
                  </svg>
                </button>
              </div>
            )}
            <h1 className="sf-toolbar-title">{currentId ? current?.title || "New Note" : "Notes"}</h1>
            <span className="sf-spacer" />
            <span className={problem ? "sf-caption status is-problem" : "sf-caption status"} role="status" title={problem}>
              {problem || (sending > 0 ? "Saving…" : "")}
            </span>
            {currentId !== 0 && (
              <div className="capsule">
                <button
                  className={current?.pinned ? "sf-button sf-button--plain is-on" : "sf-button sf-button--plain"}
                  type="button"
                  title={current?.pinned ? "Unpin" : "Pin"}
                  aria-label={current?.pinned ? "Unpin" : "Pin"}
                  aria-pressed={current?.pinned ? "true" : "false"}
                  onClick={pin}
                >
                  <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M7.5 3.5h5l-.6 4.3 2.6 2.5v1.2h-9v-1.2l2.6-2.5ZM10 11.5v5" />
                  </svg>
                </button>
                <button className="sf-button sf-button--plain" type="button" title="Delete" aria-label="Delete" onClick={askDelete}>
                  <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M4 6h12M8 6V4.5h4V6M6 6l.7 9.6a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L14 6" />
                  </svg>
                </button>
              </div>
            )}
            <div className="capsule">
              <button className="sf-button sf-button--plain" type="button" title="New Note" aria-label="New Note" onClick={newNote}>
                <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M11 3.5H6A2.5 2.5 0 0 0 3.5 6v8A2.5 2.5 0 0 0 6 16.5h8a2.5 2.5 0 0 0 2.5-2.5V9" />
                  <path d="m8.5 11.5.6-2.7 6.4-6.4a1.5 1.5 0 0 1 2.1 2.1l-6.4 6.4Z" />
                </svg>
              </button>
            </div>
          </header>
          <div className="sf-content">
            {/* The shell's editor lives in this element; the page leaves what is inside it alone. */}
            <div className="editor" ref={editor} hidden={currentId === 0} />
            {currentId === 0 && (
              <div className="sf-empty">
                <strong>{term ? "No Results" : "No Notes"}</strong>
                <span>{term ? "Try another search." : "Press ⌘N to write one."}</span>
              </div>
            )}
          </div>
        </main>
      </div>
      {/* Deleting a note asks first. The question is an alert: a glass panel over the window. It is
          a real <dialog>, opened as a modal: the browser keeps focus inside it, dims and blocks the
          window behind it, and closes it on Escape. Cancel has the focus, so Return never deletes. */}
      <dialog ref={confirm} className="sf-alert" aria-labelledby="confirm-delete-title">
        <h2 id="confirm-delete-title">Delete “{deletingTitle}”?</h2>
        <p>You can’t undo this from the app.</p>
        <div className="sf-alert-actions">
          <button className="sf-button" type="button" autoFocus onClick={cancelDelete}>
            Cancel
          </button>
          <button className="sf-button sf-button--destructive" type="button" onClick={remove}>
            Delete
          </button>
        </div>
      </dialog>
    </div>
  );
}
