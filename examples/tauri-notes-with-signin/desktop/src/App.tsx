import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import icon from "../app-icon.svg";
import { connect, SpacePressError, type Note } from "./client";
import { ConfirmDelete } from "./ConfirmDelete";
import { Editor } from "./Editor";
import * as shell from "./shell";
import type { Account } from "./shell";

export function App() {
  // `undefined` while the shell is asked who is signed in; `null` when nobody is.
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    void shell.account().then(setAccount);
  }, []);

  if (account === undefined) return null;
  if (account === null) {
    return (
      <Welcome
        notice={notice}
        onSignedIn={(next) => {
          setNotice(null);
          setAccount(next);
        }}
      />
    );
  }
  return (
    <Notes
      key={`${account.name}@${account.space}`}
      account={account}
      onSignedOut={(why) => {
        setNotice(why ?? null);
        setAccount(null);
      }}
    />
  );
}

/** Signed out: one centered column, the whole window. */
function Welcome({ notice, onSignedIn }: { notice: string | null; onSignedIn: (account: Account) => void }) {
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState(notice);
  // The address the shell opened in the browser, shown in case the browser didn't open.
  const [link, setLink] = useState<string | null>(null);
  // Counts clicks on Sign In: the person's browser holds the latest one.
  const attempts = useRef(0);
  useEffect(() => shell.on<string>("sign-in-link", setLink), []);

  async function signIn() {
    const mine = ++attempts.current;
    setWaiting(true);
    setProblem(null);
    setLink(null);
    try {
      const account = await shell.signIn();
      if (mine === attempts.current) onSignedIn(account);
    } catch (error) {
      // Clicked again meanwhile: that sign-in is the one in the browser now.
      if (mine !== attempts.current) return;
      setWaiting(false);
      setProblem(error === "offline" ? "Can’t reach the Space. Check your connection, then try again." : String(error));
    }
  }

  return (
    <main className="sf-welcome" data-sf-drag>
      <img className="welcome-icon" src={icon} alt="" />
      <h1>Space Notes</h1>
      <p>{waiting ? "Finish signing in in your browser." : "Your notes, on every Mac you sign in to."}</p>
      <button className="sf-button sf-button--primary" type="button" onClick={() => void signIn()}>
        {waiting ? "Start Over" : "Sign In with Spacefast"}
      </button>
      {waiting && link && (
        <label className="sf-caption welcome-link">
          Browser didn’t open? Copy this address into it:
          <input className="sf-field" readOnly value={link} onFocus={(event) => event.target.select()} />
        </label>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </main>
  );
}

// Pinned notes first, then the latest edit: the order the backend lists them in.
const sorted = (rows: Note[]) =>
  [...rows].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

const SIDEBAR_KEY = "tauri-notes:sidebar";

/** Signed in: the list of notes in the sidebar, the selected one beside it. */
function Notes({ account, onSignedOut }: { account: Account; onSignedOut: (why?: string) => void }) {
  const api = useMemo(() => connect(account), [account]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Note["id"] | null>(null);
  const [rows, setRows] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(0);
  const searchField = useRef<HTMLInputElement>(null);
  // The note Delete was pressed on, while the alert asks whether to go ahead.
  const [deleting, setDeleting] = useState<Note | null>(null);
  // The sidebar collapses, as a Mac sidebar does, and stays as it was left.
  const [sidebar, setSidebar] = useState(() => localStorage.getItem(SIDEBAR_KEY) !== "hidden");
  function toggleSidebar() {
    setSidebar((shown) => {
      localStorage.setItem(SIDEBAR_KEY, shown ? "hidden" : "shown");
      return !shown;
    });
  }
  // The menu bar names what its item will do: Hide Sidebar, or Show Sidebar.
  useEffect(() => void shell.setSidebarShown(sidebar), [sidebar]);
  const term = search.trim();

  // Every call to the backend goes through here. A 401 means the session ended there; anything
  // else is shown in the toolbar.
  const run = useCallback(async <T,>(call: () => Promise<T>): Promise<T | undefined> => {
    try {
      const value = await call();
      setProblem(null);
      return value;
    } catch (error) {
      if (error instanceof SpacePressError && error.status === 401) {
        void shell.signOut().then(() => onSignedOut("Your session ended. Sign in again."));
      } else {
        setProblem(error instanceof Error ? error.message : String(error));
      }
      return undefined;
    }
  }, []);

  // The list: the person's notes, as the backend finds them. Its functions are plain calls, so
  // the app asks again every few seconds and when the window comes back to the front, and a note
  // written on another Mac shows up without a reload. `changes` counts what this window did
  // since: an answer that was asked for before a change is out of date, and is dropped.
  const changes = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++changes.current;
    const found = await run(() => api.listNotes(term ? { search: term } : {}));
    if (!found || mine !== changes.current) return;
    setRows(found);
    setLoaded(true);
  }, [api, run, term]);
  useEffect(() => {
    void refresh();
    const again = () => void refresh();
    const timer = window.setInterval(again, 5000);
    window.addEventListener("focus", again);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", again);
    };
  }, [refresh]);

  /** Show a note the backend just answered with, in its place in the list. */
  function show(note: Note) {
    changes.current++;
    setRows((shown) => sorted([note, ...shown.filter((row) => row.id !== note.id)]));
  }

  async function newNote() {
    setSearch("");
    const note = await run(() => api.createNote({}));
    if (!note) return;
    show(note);
    setSelected(note.id);
  }

  async function save(id: Note["id"], body: string) {
    setSaving((count) => count + 1);
    const note = await run(() => api.saveNote({ id, body }));
    setSaving((count) => count - 1);
    if (!note) throw new Error("Not saved");
    show(note);
  }

  // Pinning and deleting show at once and are taken back if the backend refuses them.
  async function pin(note: Note) {
    show({ ...note, pinned: !note.pinned });
    const pinned = await run(() => api.pinNote({ id: note.id, pinned: !note.pinned }));
    if (pinned) show(pinned);
    else void refresh();
  }
  async function remove(note: Note) {
    changes.current++;
    setRows((shown) => shown.filter((row) => row.id !== note.id));
    if (!(await run(() => api.deleteNote({ id: note.id })))) void refresh();
  }

  // File > New Note (⌘N), Edit > Find (⌘F) and View > Hide Sidebar (⌃⌘S) in the menu bar.
  const onMenu = useRef<(item: string) => void>(() => {});
  onMenu.current = (item) => {
    if (item === "new-note") void newNote();
    if (item === "toggle-sidebar") toggleSidebar();
    if (item === "find") {
      // The search field lives in the sidebar: bring it back first.
      if (!sidebar) toggleSidebar();
      window.setTimeout(() => searchField.current?.focus(), sidebar ? 0 : 300);
    }
  };
  useEffect(() => shell.on<string>("menu", (item) => onMenu.current(item)), []);

  // The Dock icon counts the pinned notes.
  const pinnedCount = rows.filter((note) => note.pinned).length;
  useEffect(() => {
    if (!term) void shell.setBadge(pinnedCount);
  }, [pinnedCount, term]);
  useEffect(() => () => void shell.setBadge(0), []);

  const current = rows.find((note) => note.id === selected) ?? rows[0] ?? null;
  const pinned = rows.filter((note) => note.pinned);
  const others = rows.filter((note) => !note.pinned);
  const item = (note: Note) => (
    <button
      key={note.id}
      type="button"
      className="sf-nav-item note"
      aria-current={note.id === current?.id ? "true" : undefined}
      onClick={() => setSelected(note.id)}
    >
      <span className="note-title">{note.title || "New Note"}</span>
      <span className="sf-caption note-meta">
        {when(note.updatedAt)} · {excerpt(note.body)}
      </span>
    </button>
  );

  return (
    <div className={`sf-window${sidebar ? "" : " is-collapsed"}`}>
      <div className="sidebar-slot">
        <nav className="sf-sidebar" aria-label="Notes" data-sf-drag inert={!sidebar}>
          <button
            className="sf-button sf-button--plain sidebar-toggle"
            type="button"
            title="Hide Sidebar"
            aria-label="Hide Sidebar"
            onClick={toggleSidebar}
          >
            <Icon name="sidebar" />
          </button>
          <input
            ref={searchField}
            className="sf-field search"
            type="search"
            placeholder="Search"
            aria-label="Search notes"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="note-list">
            {pinned.length > 0 && <div className="sf-nav-heading">Pinned</div>}
            {pinned.map(item)}
            {pinned.length > 0 && others.length > 0 && <div className="sf-nav-heading">Notes</div>}
            {others.map(item)}
            {rows.length === 0 && loaded && <p className="sf-caption none">{term ? "No Results" : "No Notes"}</p>}
          </div>
          <div className="sf-sidebar-footer">
            <span className="sf-grow" title={account.space}>
              {account.name}
            </span>
            <button
              className="sf-button sf-button--plain"
              type="button"
              onClick={() => void shell.signOut().then(() => onSignedOut())}
            >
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
                <Icon name="sidebar" />
              </button>
            </div>
          )}
          <h1 className="sf-toolbar-title">{current ? current.title || "New Note" : "Notes"}</h1>
          <span className="sf-spacer" />
          <span className={`sf-caption status${problem ? " is-problem" : ""}`} role="status" title={problem ?? undefined}>
            {problem ?? (saving > 0 ? "Saving…" : "")}
          </span>
          {current && (
            <div className="capsule">
              <button
                className={`sf-button sf-button--plain${current.pinned ? " is-on" : ""}`}
                type="button"
                title={current.pinned ? "Unpin" : "Pin"}
                aria-label={current.pinned ? "Unpin" : "Pin"}
                aria-pressed={current.pinned}
                onClick={() => void pin(current)}
              >
                <Icon name="pin" />
              </button>
              <button
                className="sf-button sf-button--plain"
                type="button"
                title="Delete"
                aria-label="Delete"
                onClick={() => setDeleting(current)}
              >
                <Icon name="trash" />
              </button>
            </div>
          )}
          <div className="capsule">
            <button
              className="sf-button sf-button--plain"
              type="button"
              title="New Note"
              aria-label="New Note"
              onClick={() => void newNote()}
            >
              <Icon name="compose" />
            </button>
          </div>
        </header>
        <div className="sf-content">
          {current ? (
            <Editor key={current.id} note={current} onSave={save} />
          ) : (
            <div className="sf-empty">
              <strong>{term ? "No Results" : "No Notes"}</strong>
              <span>{term ? "Try another search." : "Press ⌘N to write one."}</span>
            </div>
          )}
        </div>
      </main>
      {deleting && (
        <ConfirmDelete
          note={deleting}
          onCancel={() => setDeleting(null)}
          onDelete={() => {
            const note = deleting;
            setDeleting(null);
            void remove(note);
          }}
        />
      )}
    </div>
  );
}

/** The line under a note's title in the list: the first text after its first line. */
function excerpt(body: string): string {
  const lines = body.split("\n").filter((line) => line.trim() !== "");
  return lines[1]?.trim() ?? "No additional text";
}

/** Today's notes show the time; older ones the date. */
function when(iso: string): string {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const ICONS: Record<string, ReactNode> = {
  compose: (
    <>
      <path d="M11 3.5H6A2.5 2.5 0 0 0 3.5 6v8A2.5 2.5 0 0 0 6 16.5h8a2.5 2.5 0 0 0 2.5-2.5V9" />
      <path d="m8.5 11.5.6-2.7 6.4-6.4a1.5 1.5 0 0 1 2.1 2.1l-6.4 6.4Z" />
    </>
  ),
  sidebar: (
    <>
      <rect x="2.5" y="4" width="15" height="12" rx="3" />
      <path d="M8 4v12" />
    </>
  ),
  pin: <path d="M7.5 3.5h5l-.6 4.3 2.6 2.5v1.2h-9v-1.2l2.6-2.5ZM10 11.5v5" />,
  trash: <path d="M4 6h12M8 6V4.5h4V6M6 6l.7 9.6a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L14 6" />,
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}
