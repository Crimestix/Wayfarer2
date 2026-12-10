/**
 * Mitschrift am Spieltisch: die fortlaufende Liste des Abends mit Weltzeit je Zeile. Zeilen entstehen
 * von selbst (siehe `watchWorld`), dazu tippt der Spielleiter eigene. Gespeichert wird sofort.
 */
import { Link2, Link2Off, Pencil, Trash, Undo2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dayIndexOf, formatClock, formatLongDate } from '../domain/calendar';
import { displayTitle } from '../domain/pages';
import { addNote, editEntry, newEvening, removeEntry, restoreEntry, setEntryPage, type LogEntry } from '../domain/sessionLog';
import type { Page } from '../domain/types';
import type { Workspace } from '../storage/workspace';
import { useApp, useWorkspace } from './context';
import { PageSearch } from './Home';
import { PageIcon } from './icons';
import { Dialog } from './Menu';
import { logStamp } from './tableOps';

/**
 * Die angefangene, noch nicht abgeschickte Zeile je Kampagne. Sie liegt außerhalb der Fläche, damit sie
 * stehen bleibt, wenn die Mitschrift als Reiter nach hinten rückt oder der Tisch umgeräumt wird.
 */
const drafts = new WeakMap<Workspace, { text: string; pageId: string | null }>();

export function TableLog() {
  const ws = useWorkspace();
  const app = useApp();
  const entries = ws.log.entries;
  const cal = ws.world.calendar;
  const [draft, setDraftState] = useState(() => drafts.get(ws)?.text ?? '');
  const [draftPage, setDraftPageState] = useState<string | null>(() => drafts.get(ws)?.pageId ?? null);
  const setDraft = (text: string) => {
    drafts.set(ws, { text, pageId: drafts.get(ws)?.pageId ?? null });
    setDraftState(text);
  };
  const setDraftPage = (pageId: string | null) => {
    drafts.set(ws, { text: drafts.get(ws)?.text ?? '', pageId });
    setDraftPageState(pageId);
  };
  const [editing, setEditing] = useState<string | null>(null);
  /** Für welche Zeile gerade eine Seite gesucht wird; 'draft' = die neue Zeile. */
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const [removed, setRemoved] = useState<{ entry: LogEntry; index: number } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const count = useRef(-1);

  // Neue Zeilen stehen unten – dorthin rollt die Liste, sobald eine dazukommt (und beim Öffnen).
  useLayoutEffect(() => {
    const el = list.current;
    if (el && entries.length > count.current) el.scrollTop = el.scrollHeight;
    count.current = entries.length;
  }, [entries.length]);

  const alive = (id: string | null): Page | undefined => {
    const p = id ? ws.get(id) : undefined;
    return p && p.deletedAt === null ? p : undefined;
  };

  const submit = () => {
    if (draft.trim() === '') return;
    ws.setLog(addNote(ws.log, logStamp(ws), draft, draftPage));
    setDraft('');
    setDraftPage(null);
    setRemoved(null);
  };

  const remove = (entry: LogEntry) => {
    const index = ws.log.entries.findIndex((e) => e.id === entry.id);
    if (index < 0) return;
    setRemoved({ entry, index });
    ws.setLog(removeEntry(ws.log, entry.id));
  };

  const draftLink = alive(draftPage);
  let lastDay: number | null = null;

  return (
    <div className="tlog">
      <div className="tlog-list" ref={list}>
        {entries.length === 0 && (
          <p className="tp-hint">
            Noch nichts mitgeschrieben. Zeilen entstehen von selbst, wenn am Tisch Zeit vergeht, die Gruppe reist oder eine Uhr voll wird – eigene tippst du unten.
          </p>
        )}
        {entries.map((e) => {
          if (e.kind === 'evening') {
            lastDay = null;
            return (
              <div key={e.id} className="tlog-evening">
                {editing === e.id ? (
                  <EditLine entry={e} onDone={(text) => { if (text !== null) ws.setLog(editEntry(ws.log, e.id, text)); setEditing(null); }} />
                ) : (
                  <span className="tlog-evening-text" onDoubleClick={() => setEditing(e.id)}>{e.text}</span>
                )}
                <span className="tlog-tools">
                  <button type="button" title="Bearbeiten" onClick={() => setEditing(e.id)}><Pencil size={13} /></button>
                  <button type="button" title="Trennzeile löschen" onClick={() => remove(e)}><Trash size={13} /></button>
                </span>
              </div>
            );
          }
          const day = dayIndexOf(e.time);
          const newDay = day !== lastDay;
          lastDay = day;
          const page = alive(e.pageId);
          return (
            <div key={e.id} className="tlog-item">
              {newDay && <div className="tlog-day">{cal ? formatLongDate(cal, day) : `Tag ${day + 1}`}</div>}
              <div className={`tlog-row kind-${e.kind}${e.undone ? ' undone' : ''}`}>
                <span className="tlog-time">{formatClock(e.time)}</span>
                <span className="tlog-main">
                  {editing === e.id ? (
                    <EditLine entry={e} onDone={(text) => { if (text !== null) ws.setLog(editEntry(ws.log, e.id, text)); setEditing(null); }} />
                  ) : (
                    <span className="tlog-text" onDoubleClick={() => setEditing(e.id)} title="Doppelklick zum Bearbeiten">{e.text}</span>
                  )}
                  {e.undone && <span className="tlog-undone">zurückgenommen</span>}
                  {page && (
                    // Nennt die Zeile die Seite schon beim Namen (Reise, Ort), genügt das Symbol.
                    <button
                      type="button"
                      className={`tlog-page${e.text.includes(displayTitle(page)) ? ' bare' : ''}`}
                      title={`${displayTitle(page)} auf den Tisch legen`}
                      onClick={() => app.openPage(page.id)}
                    >
                      <PageIcon name={page.icon} size={13} /> {!e.text.includes(displayTitle(page)) && displayTitle(page)}
                    </button>
                  )}
                </span>
                <span className="tlog-tools">
                  <button type="button" title="Bearbeiten" onClick={() => setEditing(e.id)}><Pencil size={13} /></button>
                  {e.pageId !== null ? (
                    <button type="button" title="Verweis auf die Seite lösen" onClick={() => ws.setLog(setEntryPage(ws.log, e.id, null))}><Link2Off size={13} /></button>
                  ) : (
                    <button type="button" title="Eine Seite nennen" onClick={() => setLinkFor(e.id)}><Link2 size={13} /></button>
                  )}
                  <button type="button" title="Zeile löschen" onClick={() => remove(e)}><Trash size={13} /></button>
                </span>
              </div>
            </div>
          );
        })}
      </div>
      {removed && (
        <div className="tlog-removed">
          <span>Zeile gelöscht.</span>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              ws.setLog(restoreEntry(ws.log, removed.entry, removed.index));
              setRemoved(null);
            }}
          >
            <Undo2 size={13} /> Zurückholen
          </button>
          <button type="button" className="icon-btn" title="Ausblenden" onClick={() => setRemoved(null)}><X size={14} /></button>
        </div>
      )}
      <form
        className="tlog-entry"
        onSubmit={(ev) => {
          ev.preventDefault();
          submit();
        }}
      >
        <span className="tlog-time" title="Weltzeit der neuen Zeile">{formatClock(ws.world.now)}</span>
        {draftLink && (
          <span className="tlog-page draft">
            <PageIcon name={draftLink.icon} size={13} /> {displayTitle(draftLink)}
            <button type="button" title="Seite doch nicht nennen" onClick={() => setDraftPage(null)}><X size={12} /></button>
          </span>
        )}
        <input className="tlog-input" placeholder="Notiz schreiben, Enter" value={draft} onChange={(ev) => setDraft(ev.target.value)} />
        {!draftLink && (
          <button type="button" className="icon-btn" title="Eine Seite zur Notiz nennen" onClick={() => setLinkFor('draft')}><Link2 size={15} /></button>
        )}
        <button
          type="button"
          className="ghost-btn"
          title="Trennzeile mit dem heutigen Datum setzen"
          onClick={() => {
            ws.setLog(newEvening(ws.log, logStamp(ws)));
            setRemoved(null);
          }}
        >
          Neuer Abend
        </button>
      </form>
      {linkFor !== null && (
        <Dialog title="Welche Seite nennt die Zeile?" onClose={() => setLinkFor(null)} width={460}>
          <PageSearch
            autoFocus
            placeholder="Seite suchen …"
            onPick={(p) => {
              if (linkFor === 'draft') setDraftPage(p.id);
              else ws.setLog(setEntryPage(ws.log, linkFor, p.id));
              setLinkFor(null);
            }}
          />
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setLinkFor(null)}>Abbrechen</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/**
 * Text einer Zeile ändern: Enter oder Wegklicken übernimmt, Esc lässt alles, wie es war. Verschwindet die
 * Mitschrift mitten im Ändern (Reiter nach hinten, Tisch umgeräumt), wird das Getippte übernommen.
 */
function EditLine({ entry, onDone }: { entry: LogEntry; onDone: (text: string | null) => void }) {
  const ws = useWorkspace();
  const [value, setValue] = useState(entry.text);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const latest = useRef(entry.text);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
    return () => {
      if (!done.current) ws.setLog(editEntry(ws.log, entry.id, latest.current));
    };
  }, [ws, entry.id]);
  const finish = (text: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(text);
  };
  return (
    <input
      ref={ref}
      className="tlog-edit"
      value={value}
      onChange={(e) => {
        latest.current = e.target.value;
        setValue(e.target.value);
      }}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(null);
        }
      }}
    />
  );
}
