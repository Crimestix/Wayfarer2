/**
 * Eine Zeile der Mitschrift – dieselbe am Spieltisch und in der Chronik: Uhrzeit, Art, Text mit Verweisen,
 * Stand (Abmachung, Gerücht) und die Handgriffe zum Berichtigen. Geschrieben wird sofort.
 */
import {
  ArrowRightLeft, BookOpen, Check, Coins, Compass, Eye, Feather, Flag, Footprints, Gift, Handshake, HeartPulse, HelpCircle, Hourglass, KeyRound,
  Lightbulb, Link2, Link2Off, MapPin, MessageCircle, Moon, PawPrint, Pencil, Quote, RefreshCw, ScrollText, Search, Skull, Sparkles, Swords, Tag, ThumbsUp,
  Trash, Undo2, Users, X, type LucideIcon,
} from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatClock } from '../domain/calendar';
import { MARK_GROUPS, MARKS, markDef, statusLabel, type LogMark, type LogStatus } from '../domain/logMarks';
import { displayTitle } from '../domain/pages';
import {
  editEntry, entryPageIds, findLabel, linkEntryPage, removeEntry, restoreEntry, setEntryMark, setEntryStatus, textParts, unlinkEntryPage, type LogEntry, type LogRef,
} from '../domain/sessionLog';
import type { Page } from '../domain/types';
import { useApp, useWorkspace, type Point } from './context';
import { PageSearch } from './Home';
import { PageIcon } from './icons';
import { Dialog, Menu, type MenuEntry } from './Menu';

const MARK_ICONS: Record<LogMark, LucideIcon> = {
  meeting: Users, decision: Flag, fight: Swords, rest: Moon, downtime: Hourglass, quote: Quote,
  change: RefreshCw, fate: Skull, whereabouts: MapPin, discovery: Compass, rumor: MessageCircle, lore: BookOpen,
  promise: Handshake, attitude: ThumbsUp, bond: ArrowRightLeft,
  loot: Coins, trade: Gift, condition: HeartPulse, milestone: Footprints, wish: Sparkles, transformation: Feather, companion: PawPrint,
  clue: Search, reveal: Eye, knowledge: Lightbulb, writing: ScrollText, guess: HelpCircle,
};

export function MarkIcon({ mark, size = 13 }: { mark: LogMark; size?: number }) {
  const Icon = MARK_ICONS[mark] ?? KeyRound;
  return <Icon size={size} />;
}

/** Text einer Zeile; die Namen genannter Seiten sind Verweise (solange es die Seite gibt). */
export function LogText({ text, refs, onOpen }: { text: string; refs: readonly LogRef[]; onOpen?: (pageId: string) => void }) {
  const ws = useWorkspace();
  const parts = useMemo(() => textParts(text, refs), [text, refs]);
  return (
    <>
      {parts.map((p, i) => {
        const page = p.pageId !== null ? ws.get(p.pageId) : undefined;
        if (!page || page.deletedAt !== null || !onOpen) return <Fragment key={i}>{p.text}</Fragment>;
        return (
          <button key={i} type="button" className="tlog-ref" title={`${displayTitle(page)} öffnen`} onClick={(ev) => { ev.stopPropagation(); onOpen(page.id); }}>
            {p.text}
          </button>
        );
      })}
    </>
  );
}

/** Einträge für das Menü „Festhalten als …“ an einer Zeile. */
function markEntries(current: LogMark | null, onPick: (mark: LogMark | null) => void): MenuEntry[] {
  const out: MenuEntry[] = [{ label: 'Notiz', checked: current === null, onSelect: () => onPick(null) }];
  for (const g of MARK_GROUPS) {
    out.push({ heading: g.label });
    for (const m of MARKS.filter((x) => x.group === g.id)) out.push({ label: m.label, icon: <MarkIcon mark={m.id} size={14} />, checked: current === m.id, onSelect: () => onPick(m.id) });
  }
  return out;
}

const NEXT_STATUS: Record<LogStatus, LogStatus> = { open: 'yes', yes: 'no', no: 'open' };

export function LogLine({ entry: e, dim = false, focus = false, onRemove }: { entry: LogEntry; dim?: boolean; focus?: boolean; onRemove: (entry: LogEntry) => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState(false);
  const [menu, setMenu] = useState<{ at: Point; entries: MenuEntry[] } | null>(null);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) row.current?.scrollIntoView({ block: 'center' });
  }, [focus]);

  const alive = (id: string | null): Page | undefined => {
    const p = id ? ws.get(id) : undefined;
    return p && p.deletedAt === null ? p : undefined;
  };
  // Seiten, die die Zeile als Marke trägt: die eigene (Ziel, Ort, Ereignis) und alle, die dazu genannt wurden.
  const marks = [e.pageId, ...e.pages].map(alive).filter((p): p is Page => p !== undefined);
  const pageIds = entryPageIds(e);
  const own = e.kind === 'note';
  const status = statusLabel(e.mark, e.status);
  const menuAt = (ev: React.MouseEvent): Point => {
    const r = ev.currentTarget.getBoundingClientRect();
    return { x: r.left, y: r.bottom + 4 };
  };

  return (
    <div ref={row} className={`tlog-row kind-${e.kind}${e.undone ? ' undone' : ''}${dim ? ' dim' : ''}${focus ? ' focus' : ''}${e.status !== null ? ` status-${e.status}` : ''}`}>
      <span className="tlog-time">{formatClock(e.time)}</span>
      <span className="tlog-main">
        {e.mark !== null && (
          <span className="tlog-mark" title={markDef(e.mark).hint}>
            <MarkIcon mark={e.mark} /> {markDef(e.mark).label}
          </span>
        )}
        {editing ? (
          <EditLine initial={e.text} onDone={(text) => { if (text !== null) ws.setLog(editEntry(ws.log, e.id, text)); setEditing(false); }} />
        ) : (
          <span className="tlog-text" onDoubleClick={() => setEditing(true)} title="Doppelklick zum Bearbeiten">
            <LogText text={e.text} refs={e.refs} onOpen={(id) => app.openPage(id)} />
          </span>
        )}
        {e.status !== null && e.mark !== null && (
          <button
            type="button"
            className={`tlog-status is-${e.status}`}
            title="Stand ändern"
            onClick={(ev) =>
              setMenu({
                at: menuAt(ev),
                entries: (['open', 'yes', 'no'] as const).map((s) => ({ label: statusLabel(e.mark, s), checked: e.status === s, onSelect: () => ws.setLog(setEntryStatus(ws.log, e.id, s)) })),
              })
            }
            onKeyDown={(ev) => {
              if (ev.key === ' ' && e.status !== null) {
                ev.preventDefault();
                ws.setLog(setEntryStatus(ws.log, e.id, NEXT_STATUS[e.status]));
              }
            }}
          >
            {e.status === 'yes' ? <Check size={12} /> : e.status === 'no' ? <X size={12} /> : null} {status}
          </button>
        )}
        {e.undone && <span className="tlog-undone">zurückgenommen</span>}
        {marks.map((page) => {
          // Nennt die Zeile die Seite schon beim Namen (Reise, Ort), genügt das Symbol.
          const named = findLabel(e.text, displayTitle(page)) >= 0;
          return (
            <button key={page.id} type="button" className={`tlog-page${named ? ' bare' : ''}`} title={`${displayTitle(page)} öffnen`} onClick={() => app.openPage(page.id)}>
              <PageIcon name={page.icon} size={13} /> {!named && displayTitle(page)}
            </button>
          );
        })}
      </span>
      <span className="tlog-tools">
        <button type="button" title="Text berichtigen" onClick={() => setEditing(true)}><Pencil size={13} /></button>
        {own && (
          <button type="button" title="Als andere Art festhalten" onClick={(ev) => setMenu({ at: menuAt(ev), entries: markEntries(e.mark, (mark) => ws.setLog(setEntryMark(ws.log, e.id, mark))) })}>
            <Tag size={13} />
          </button>
        )}
        <button type="button" title="Eine Seite nennen" onClick={() => setLinking(true)}><Link2 size={13} /></button>
        {pageIds.length > 0 && (
          <button
            type="button"
            title="Verweis auf eine Seite lösen"
            onClick={(ev) => {
              const only = pageIds.length === 1 ? pageIds[0] : undefined;
              if (only !== undefined) ws.setLog(unlinkEntryPage(ws.log, e.id, only));
              else
                setMenu({
                  at: menuAt(ev),
                  entries: pageIds.map((id) => {
                    const p = ws.get(id);
                    return { label: p ? displayTitle(p) : 'Seite, die es nicht mehr gibt', icon: p ? <PageIcon name={p.icon} size={14} /> : undefined, onSelect: () => ws.setLog(unlinkEntryPage(ws.log, e.id, id)) };
                  }),
                });
            }}
          >
            <Link2Off size={13} />
          </button>
        )}
        <button type="button" title="Zeile löschen" onClick={() => onRemove(e)}><Trash size={13} /></button>
      </span>
      {menu && <Menu at={menu.at} entries={menu.entries} onClose={() => setMenu(null)} />}
      {linking && (
        <Dialog title="Welche Seite nennt die Zeile?" onClose={() => setLinking(false)} width={460}>
          <PageSearch
            autoFocus
            placeholder="Seite suchen …"
            exclude={pageIds}
            onPick={(p) => {
              ws.setLog(linkEntryPage(ws.log, e.id, { pageId: p.id, names: [displayTitle(p), ...p.aliases] }));
              setLinking(false);
            }}
          />
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setLinking(false)}>Abbrechen</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/**
 * Text ändern: Enter oder Wegklicken übernimmt, Umschalt+Enter bricht um, Esc lässt alles, wie es war. Das Feld
 * ist mehrzeilig wie das Eingabefeld – eine Zeile mit Umbruch behält ihn beim Berichtigen. Verschwindet das Feld
 * mitten im Ändern (Reiter nach hinten, Tisch umgeräumt, andere Ansicht), wird das Getippte übernommen.
 */
export function EditLine({ initial, onDone, placeholder }: { initial: string; onDone: (text: string | null) => void; placeholder?: string }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  // Das Feld ist so hoch wie sein Text.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  const done = useRef(false);
  const latest = useRef(initial);
  const finishRef = useRef(onDone);
  finishRef.current = onDone;
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
    return () => {
      // Nur wirklich Getipptes übernehmen – so bleibt das Feld auch dann offen, wenn React es zur Probe ab- und wieder anbaut.
      if (!done.current && latest.current !== initial) finishRef.current(latest.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const finish = (text: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(text);
  };
  return (
    <textarea
      ref={ref}
      className="tlog-edit"
      rows={1}
      value={value}
      placeholder={placeholder}
      onChange={(e) => {
        latest.current = e.target.value;
        setValue(e.target.value);
      }}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' && !e.shiftKey) {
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

/** Löschen mit „Zurückholen“: die eben gelöschte Zeile lässt sich an ihre Stelle zurücksetzen. */
export function useLineRemoval(): { remove: (entry: LogEntry) => void; clear: () => void; bar: React.ReactNode } {
  const ws = useWorkspace();
  const [removed, setRemoved] = useState<{ entry: LogEntry; index: number } | null>(null);
  const remove = (entry: LogEntry) => {
    const index = ws.log.entries.findIndex((x) => x.id === entry.id);
    if (index < 0) return;
    setRemoved({ entry, index });
    ws.setLog(removeEntry(ws.log, entry.id));
  };
  const bar = removed ? (
    <div className="tlog-removed">
      <span>{removed.entry.kind === 'evening' ? 'Trennzeile des Abends gelöscht – seine Zeilen gehören jetzt zum Abend davor.' : 'Zeile gelöscht.'}</span>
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
  ) : null;
  return { remove, clear: () => setRemoved(null), bar };
}
