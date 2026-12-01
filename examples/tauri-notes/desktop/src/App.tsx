import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import icon from "../app-icon.svg";
import { connect, useMutation, useQuery, type Note } from "./client";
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
      key={`${account.user}@${account.rest}`}
      account={account}
      onSignedOut={(why) => {
        setNotice(why ?? null);
        setAccount(null);
      }}
    />
  );
}

const SITE_KEY = "tauri-notes:site";

/** Signed out: one centered column, the whole window. */
function Welcome({ notice, onSignedIn }: { notice: string | null; onSignedIn: (account: Account) => void }) {
  const [site, setSite] = useState(() => localStorage.getItem(SITE_KEY) ?? "localhost:8896");
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState(notice);
  // The address the shell opened in the browser, shown in case the browser didn't open.
  const [link, setLink] = useState<string | null>(null);
  // Counts clicks on Sign In: the person's browser holds the latest one.
  const attempts = useRef(0);
  useEffect(() => shell.on<string>("sign-in-link", setLink), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const mine = ++attempts.current;
    localStorage.setItem(SITE_KEY, site);
    setWaiting(true);
    setProblem(null);
    setLink(null);
    try {
      const account = await shell.signIn(site);
      if (mine === attempts.current) onSignedIn(account);
    } catch (error) {
      // Clicked again meanwhile: that sign-in is the one in the browser now.
      if (mine !== attempts.current) return;
      setWaiting(false);
      setProblem(String(error));
    }
  }

  return (
    <main className="sf-welcome" data-sf-drag>
      <img className="welcome-icon" src={icon} alt="" />
      <h1>Tauri Notes</h1>
      <p>
        {waiting
          ? "Finish in your browser: tick “Allow writes”, then approve the connection."
          : "Notes kept on your own WordPress site."}
      </p>
      <form className="welcome-form" onSubmit={submit}>
        <input
          className="sf-field"
          aria-label="Site address"
          placeholder="your-site.com"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={site}
          onChange={(event) => setSite(event.target.value)}
        />
        <button className="sf-button sf-button--primary" type="submit">
          {waiting ? "Start Over" : "Sign In"}
        </button>
      </form>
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

// Pinned notes first, then the latest edit.
const ORDER = { pinned: "desc", updatedAt: "desc" } as const;
const sorted = (rows: Note[]) =>
  [...rows].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

const SIDEBAR_KEY = "tauri-notes:sidebar";

/** Signed in: the list of notes in the sidebar, the selected one beside it. */
function Notes({ account, onSignedOut }: { account: Account; onSignedOut: (why?: string) => void }) {
  const client = useMemo(() => connect(account), [account]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Note["id"] | null>(null);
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

  // One live read. The client asks the site again when the rows may have changed, so a note
  // edited in SpacePress Admin or on another Mac shows up here without a reload. The search is a
  // typed filter the site runs; the access rule in backend/sp/schema.ts still limits it to the person's
  // own notes.
  const term = search.trim();
  const list = client.notes.list({
    where: term ? { body: { ilike: `%${term}%` } } : undefined,
    orderBy: ORDER,
    limit: 100,
  });
  const live = useQuery(list);
  // Keep the last rows on screen while the answer to a new search is on its way.
  const [rows, setRows] = useState<Note[]>([]);
  useEffect(() => {
    if (live.data) setRows(live.data);
  }, [live.data]);

  // The site refused the credential: the application password was revoked there.
  const refused = live.error?.status === 401;
  useEffect(() => {
    if (refused) void shell.signOut().then(() => onSignedOut("This Mac was signed out on the site. Sign in again."));
  }, [refused]);

  const create = useMutation(() => client.notes.create({ body: "" }));
  const save = useMutation((id: Note["id"], body: string) => client.notes.update(id, { body }));
  // Pinning and deleting show at once and are taken back if the site refuses them.
  const pin = useMutation((note: Note) => client.notes.update(note.id, { pinned: !note.pinned }), {
    optimistic: (apply, note) =>
      apply(list, (shown) => sorted(shown.map((row) => (row.id === note.id ? { ...row, pinned: !note.pinned } : row)))),
  });
  const remove = useMutation((note: Note) => client.notes.delete(note.id), {
    optimistic: (apply, note) => apply(list, (shown) => shown.filter((row) => row.id !== note.id)),
  });

  async function newNote() {
    setSearch("");
    const note = await create.mutate();
    setRows((shown) => sorted([note, ...shown.filter((row) => row.id !== note.id)]));
    setSelected(note.id);
  }

  // File > New Note (⌘N), Edit > Find (⌘F) and View > Hide Sidebar (⌃⌘S) in the menu bar.
  const onMenu = useRef<(item: string) => void>(() => {});
  onMenu.current = (item) => {
    if (item === "new-note") void newNote().catch(() => {});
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
  const problem = save.error ?? create.error ?? pin.error ?? remove.error ?? (refused ? undefined : live.error);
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
            {rows.length === 0 && !live.loading && <p className="sf-caption none">{term ? "No Results" : "No Notes"}</p>}
          </div>
          <div className="sf-sidebar-footer">
            <span className="sf-grow" title={`${account.user} on ${account.site}`}>
              {account.name}
            </span>
            <button
              className="sf-button sf-button--plain"
              type="button"
              title="Open SpacePress Admin"
              aria-label="Open SpacePress Admin"
              onClick={() => void shell.openAdmin()}
            >
              <Icon name="external" />
            </button>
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
          <span className={`sf-caption status${problem ? " is-problem" : ""}`} role="status" title={problem?.message}>
            {problem ? problem.message : save.pending ? "Saving…" : ""}
          </span>
          {current && (
            <div className="capsule">
              <button
                className={`sf-button sf-button--plain${current.pinned ? " is-on" : ""}`}
                type="button"
                title={current.pinned ? "Unpin" : "Pin"}
                aria-label={current.pinned ? "Unpin" : "Pin"}
                aria-pressed={current.pinned}
                onClick={() => void pin.mutate(current).catch(() => {})}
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
              disabled={create.pending}
              onClick={() => void newNote().catch(() => {})}
            >
              <Icon name="compose" />
            </button>
          </div>
        </header>
        <div className="sf-content">
          {current ? (
            <Editor key={current.id} note={current} onSave={save.mutate} />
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
            void remove.mutate(note).catch(() => {});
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
  external: (
    <>
      <path d="M11.5 4H16v4.5M16 4l-6.5 6.5" />
      <path d="M8 5.5H6A1.5 1.5 0 0 0 4.5 7v7A1.5 1.5 0 0 0 6 15.5h7a1.5 1.5 0 0 0 1.5-1.5v-2" />
    </>
  ),
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}
