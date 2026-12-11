/**
 * Ein Eintrag der Mitschrift – überall gleich, am Spieltisch wie in der Chronik: links das Zeichen der Art, daneben
 * Uhrzeit, Art und Ort, die Kopfzeile, der Text, der Stand (Abmachung, Gerücht) und die verknüpften Seiten. Der
 * Stift öffnet das Bearbeiten. Geschrieben wird sofort.
 */
import { keyLabel } from '../domain/keys';
import {
  ArrowRightLeft, BookOpen, CalendarDays, Check, Coins, Compass, Eye, Feather, Flag, Footprints, Gift, Handshake, HeartPulse, HelpCircle, Hourglass, KeyRound,
  Lightbulb, MapPin, MessageCircle, Moon, PawPrint, Pencil, Quote, RefreshCw, ScrollText, Search, Skull, Sparkles, Swords, ThumbsUp, Timer,
  Trash, Undo2, Users, X, type LucideIcon,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dayIndexOf, formatClock, formatLongDate, MINUTES_PER_DAY } from '../domain/calendar';
import type { FilterKey } from '../domain/chronicle';
import { entryBody, entryChipIds, entryHeadline, entryKindLabel, promiseState } from '../domain/logLine';
import { MARK_GROUPS, MARKS, isLogMark, markDef, statusLabel, type LogMark, type LogStatus } from '../domain/logMarks';
import { displayTitle } from '../domain/pages';
import {
  editEntry, entryPageIds, linkEntryPage, removeEntry, restoreEntry, setEntryDue, setEntryMark, setEntryStatus, textParts, unlinkEntryPage, type LogEntry, type LogKind,
  type LogRef,
} from '../domain/sessionLog';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { PageSearch } from './Home';
import { PageIcon } from './icons';
import { Dialog } from './Menu';
import { storyIcon } from '../domain/story';

const MARK_ICONS: Record<LogMark, LucideIcon> = {
  meeting: Users, decision: Flag, fight: Swords, rest: Moon, downtime: Hourglass, quote: Quote,
  change: RefreshCw, fate: Skull, whereabouts: MapPin, discovery: Compass, rumor: MessageCircle, lore: BookOpen,
  promise: Handshake, attitude: ThumbsUp, bond: ArrowRightLeft,
  loot: Coins, trade: Gift, condition: HeartPulse, milestone: Footprints, wish: Sparkles, transformation: Feather, companion: PawPrint,
  clue: Search, reveal: Eye, knowledge: Lightbulb, writing: ScrollText, guess: HelpCircle,
};

/** Zeichen der Zeilen, die von selbst entstehen – und der Notiz. */
const KIND_ICONS: Record<LogKind, LucideIcon> = { note: Feather, time: Hourglass, travel: Footprints, place: Footprints, clock: Timer, event: CalendarDays };

export function MarkIcon({ mark, size = 13 }: { mark: LogMark; size?: number }) {
  const Icon = MARK_ICONS[mark] ?? KeyRound;
  return <Icon size={size} />;
}

/** Zeichen einer Art im Filter der Chronik – dasselbe wie am Eintrag. */
export function FilterIcon({ filter, size = 13 }: { filter: FilterKey; size?: number }) {
  const Icon = filter === 'note' ? Feather : filter === 'move' ? Footprints : filter === 'time' ? Hourglass : filter === 'clock' ? Timer : filter === 'event' ? CalendarDays : MARK_ICONS[filter] ?? KeyRound;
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

const TRUTHS: readonly LogStatus[] = ['open', 'yes', 'no'];

export interface LogLineProps {
  entry: LogEntry;
  /** Schwach zeigen (in der Chronik: kein Treffer der Suche). */
  dim?: boolean;
  /** Hervorheben und in den Blick rollen. */
  focus?: boolean;
  /** Der Ort, der nicht eigens genannt wird – am Spieltisch der, an dem die Gruppe gerade ist. */
  hidePlaceId?: string | null;
  onRemove: (entry: LogEntry) => void;
}

export function LogLine({ entry: e, dim = false, focus = false, hidePlaceId = null, onRemove }: LogLineProps) {
  const ws = useWorkspace();
  const app = useApp();
  const [editing, setEditing] = useState(false);
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus) row.current?.scrollIntoView({ block: 'center' });
  }, [focus]);
  /** Nach dem Bearbeiten geht die Schreibmarke zurück ins Feld der Mitschrift (am Spieltisch; die Chronik hat keines). */
  const closeEdit = () => {
    const field = row.current?.closest('.tlog')?.querySelector<HTMLTextAreaElement>('.tlog-input');
    setEditing(false);
    if (field) window.setTimeout(() => field.focus(), 0);
  };

  const alive = (id: string | null): Page | undefined => {
    const p = id ? ws.get(id) : undefined;
    return p && p.deletedAt === null ? p : undefined;
  };
  const cal = ws.world.calendar;
  const Icon = e.mark !== null ? MARK_ICONS[e.mark] ?? KeyRound : KIND_ICONS[e.kind];
  const label = entryKindLabel(e);
  const headline = entryHeadline(e, (id) => alive(id) !== undefined);
  const body = entryBody(e, headline);
  const chips = entryChipIds(e, headline).map((id) => alive(id)).filter((p): p is Page => p !== undefined);
  const place = e.kind !== 'travel' && e.kind !== 'place' && e.placeId !== hidePlaceId && !entryPageIds(e).includes(e.placeId ?? '') ? alive(e.placeId) : undefined;
  const promise = e.mark === 'promise' && e.status !== null;
  const state = promise ? promiseState(e, ws.world.now, (t) => (cal ? formatLongDate(cal, dayIndexOf(t)) : `Tag ${dayIndexOf(t) + 1}`)) : null;
  const setStatus = (status: LogStatus) => ws.setLog(setEntryStatus(ws.log, e.id, status));
  const link = (p: Page) => (
    <button key={p.id} type="button" className="tlog-link" title={`${displayTitle(p)} öffnen`} onClick={() => app.openPage(p.id)}>{displayTitle(p)}</button>
  );
  const cls = ['tlog-row', `kind-${e.kind}`, e.mark !== null ? `mark-${e.mark}` : '', e.status !== null ? `status-${e.status}` : '', e.undone ? 'undone' : '', dim ? 'dim' : '', focus ? 'focus' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <article ref={row} className={cls}>
      <div className="tlog-markcol" title={label || 'Notiz'}><Icon size={13} /></div>
      <div className="tlog-body">
        <div className="tlog-meta">
          <span className="tlog-clock">{formatClock(e.time)}</span>
          {label !== '' && <span>{label}</span>}
          {e.undone && <span>zurückgenommen</span>}
          {place && link(place)}
        </div>
        {headline && (
          <div className={`tlog-headline${headline.event ? ' event' : ''}`}>
            {headline.before}
            {headline.pageIds.map((id, i) => {
              const p = alive(id);
              return p ? <Fragment key={id}>{i > 0 ? ', ' : headline.before !== '' ? ' ' : ''}{link(p)}</Fragment> : null;
            })}
            {headline.after !== '' && <span className="tlog-headline-soft"> {headline.after}</span>}
          </div>
        )}
        {body !== '' && <div className="tlog-text" onDoubleClick={() => setEditing(true)}>{body}</div>}
        {e.mark === 'rumor' && e.status !== null && (
          <div className="tlog-truth" role="group" aria-label="Stand des Gerüchts">
            {TRUTHS.map((s) => (
              <button key={s} type="button" className={`tlog-truth-btn is-${s}`} aria-pressed={e.status === s} onClick={() => e.status !== s && setStatus(s)}>{statusLabel(e.mark, s)}</button>
            ))}
          </div>
        )}
        {promise && state && (
          <div className="tlog-promise">
            {e.status !== 'no' && (
              <button
                type="button"
                className="tlog-check"
                aria-pressed={e.status === 'yes'}
                title={e.status === 'yes' ? 'Wieder öffnen' : 'Erledigt – die Abmachung wurde eingelöst'}
                aria-label={e.status === 'yes' ? 'Wieder öffnen' : 'Als erledigt abhaken'}
                onClick={() => setStatus(e.status === 'yes' ? 'open' : 'yes')}
              >
                {e.status === 'yes' && <Check size={12} />}
              </button>
            )}
            {e.status !== 'yes' && (
              <button
                type="button"
                className="tlog-check fail"
                aria-pressed={e.status === 'no'}
                title={e.status === 'no' ? 'Wieder öffnen' : 'Gescheitert – gebrochen, geplatzt oder nicht mehr einzulösen'}
                aria-label={e.status === 'no' ? 'Wieder öffnen' : 'Als gescheitert abhaken'}
                onClick={() => setStatus(e.status === 'no' ? 'open' : 'no')}
              >
                <X size={12} />
              </button>
            )}
            <span className={state.overdue ? 'tlog-overdue' : e.status === 'no' ? 'tlog-failed' : 'muted'}>{state.text}</span>
          </div>
        )}
        {chips.length > 0 && (
          <div className="tlog-refs">
            {chips.map((p) => (
              <button key={p.id} type="button" className="tlog-page" title={`${displayTitle(p)} öffnen`} onClick={() => app.openPage(p.id)}>
                <PageIcon name={storyIcon(p)} size={13} /> {displayTitle(p)}
              </button>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="icon-btn tlog-editbtn" title="Eintrag bearbeiten" aria-label="Eintrag bearbeiten" onClick={() => setEditing(true)}><Pencil size={13} /></button>
      {editing && <EntryDialog entry={e} onClose={closeEdit} onRemove={onRemove} />}
    </article>
  );
}

/** Frist in ganzen Tagen ab heute; leer = ohne Frist. */
const dueDays = (due: number | null, now: number): string => (due === null ? '' : String(dayIndexOf(due) - dayIndexOf(now)));

/**
 * Eintrag bearbeiten: Text, Art, Frist einer Abmachung und die verknüpften Seiten. Strg+Eingabe speichert.
 * Gelöscht wird mit „Zurückholen“.
 */
export function EntryDialog({ entry: e, onClose, onRemove }: { entry: LogEntry; onClose: () => void; onRemove: (entry: LogEntry) => void }) {
  const ws = useWorkspace();
  const cal = ws.world.calendar;
  const own = e.kind === 'note';
  const [text, setText] = useState(e.text);
  const [mark, setMark] = useState<LogMark | null>(e.mark);
  const [pageIds, setPageIds] = useState<string[]>(() => entryPageIds(e));
  const [days, setDays] = useState(() => dueDays(e.due, ws.world.now));
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const pages = pageIds.map((id) => ws.get(id)).filter((p): p is Page => p !== undefined && p.deletedAt === null);
  const parsedDays = days.trim() === '' ? null : Number(days);
  const daysOk = parsedDays === null || Number.isInteger(parsedDays);
  const due = parsedDays === null || !daysOk ? null : (dayIndexOf(ws.world.now) + parsedDays) * MINUTES_PER_DAY + MINUTES_PER_DAY - 1;
  const canSave = text.trim() !== '' && daysOk;
  const start = entryPageIds(e);
  const dirty = text !== e.text || mark !== e.mark || days !== dueDays(e.due, ws.world.now) || pageIds.length !== start.length || pageIds.some((id, i) => id !== start[i]);

  const save = () => {
    if (!canSave) return;
    let log = editEntry(ws.log, e.id, text);
    if (own && mark !== e.mark) log = setEntryMark(log, e.id, mark);
    const before = entryPageIds(e);
    for (const id of before) if (!pageIds.includes(id)) log = unlinkEntryPage(log, e.id, id);
    for (const id of pageIds) {
      const p = ws.get(id);
      if (p && !before.includes(id)) log = linkEntryPage(log, e.id, { pageId: p.id, names: [displayTitle(p), ...p.aliases] });
    }
    if (own && mark === 'promise' && days !== dueDays(e.due, ws.world.now)) log = setEntryDue(log, e.id, due);
    ws.setLog(log);
    onClose();
  };

  return (
    <Dialog title={`${entryKindLabel(e) || 'Notiz'} bearbeiten`} onClose={onClose} width={500} dirty={dirty}>
      <div className="tlog-form">
        <label className="tlog-form-label" htmlFor={`tlog-text-${e.id}`}>Was ist geschehen?</label>
        <textarea
          id={`tlog-text-${e.id}`}
          ref={field}
          className="input tlog-form-text"
          rows={4}
          value={text}
          onChange={(ev) => setText(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
              ev.preventDefault();
              save();
            }
          }}
        />
        <div className="tlog-form-hint">{keyLabel('Strg+Eingabe speichert.')}</div>
        {own && (
          <>
            <label className="tlog-form-label" htmlFor={`tlog-kind-${e.id}`}>Art</label>
            <select id={`tlog-kind-${e.id}`} className="input" value={mark ?? ''} onChange={(ev) => setMark(isLogMark(ev.target.value) ? ev.target.value : null)}>
              <option value="">Notiz</option>
              {MARK_GROUPS.map((g) => (
                <optgroup key={g.id} label={g.label}>
                  {MARKS.filter((m) => m.group === g.id).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </optgroup>
              ))}
            </select>
            {mark !== null && <div className="tlog-form-hint">{markDef(mark).hint}</div>}
          </>
        )}
        {own && mark === 'promise' && (
          <>
            <label className="tlog-form-label" htmlFor={`tlog-due-${e.id}`}>Frist</label>
            <div className="tlog-form-due">
              in <input id={`tlog-due-${e.id}`} className="input small" inputMode="numeric" value={days} onChange={(ev) => setDays(ev.target.value)} placeholder="–" /> Tagen
              <span className="muted">{due !== null ? (cal ? formatLongDate(cal, dayIndexOf(due)) : `Tag ${dayIndexOf(due) + 1}`) : daysOk ? 'leer = ohne Frist' : 'Bitte eine ganze Zahl'}</span>
            </div>
          </>
        )}
        <div className="tlog-form-label">Betrifft</div>
        {pages.length > 0 && (
          <div className="tlog-refs">
            {pages.map((p) => (
              <span key={p.id} className="tlog-page draft">
                <PageIcon name={storyIcon(p)} size={13} /> {displayTitle(p)}
                <button type="button" title="Verknüpfung lösen – der Text bleibt" aria-label={`Verknüpfung mit ${displayTitle(p)} lösen`} onClick={() => setPageIds(pageIds.filter((id) => id !== p.id))}><X size={12} /></button>
              </span>
            ))}
          </div>
        )}
        <PageSearch placeholder="Seite verknüpfen …" exclude={pageIds} onPick={(p) => setPageIds([...pageIds, p.id])} />
      </div>
      <div className="dialog-actions tlog-form-actions">
        <button type="button" className="btn danger" onClick={() => { onClose(); onRemove(e); }}><Trash size={14} /> Löschen</button>
        <span className="tlog-form-grow" />
        <button type="button" className="btn" onClick={onClose}>Abbrechen</button>
        <button type="button" className="btn primary" disabled={!canSave} onClick={save}>Speichern</button>
      </div>
    </Dialog>
  );
}

/** Löschen mit „Zurückholen“: der eben gelöschte Eintrag lässt sich an seine Stelle zurücksetzen. */
export function useLineRemoval(): { remove: (entry: LogEntry) => void; clear: () => void; bar: React.ReactNode } {
  const ws = useWorkspace();
  const [removed, setRemoved] = useState<{ entry: LogEntry; index: number } | null>(null);
  const remove = useCallback(
    (entry: LogEntry) => {
      const index = ws.log.entries.findIndex((x) => x.id === entry.id);
      if (index < 0) return;
      setRemoved({ entry, index });
      ws.setLog(removeEntry(ws.log, entry.id));
    },
    [ws],
  );
  const bar = removed ? (
    <div className="tlog-removed">
      <span>Eintrag gelöscht.</span>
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
