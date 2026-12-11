/**
 * Ansicht „Verlauf“ der Chronik (wie in Wayfarer 1): Filter, Zeitstrahl aller Einträge und daneben die offenen
 * Abmachungen und wer am häufigsten genannt ist. Alles aus den Zeilen der Mitschrift abgeleitet.
 */
import { keyLabel } from '../domain/keys';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, BookOpen, Check, FilterX, Handshake, History, ListFilter, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dayIndexOf, formatLongDate } from '../domain/calendar';
import { filterLabel, lineHaystack, openPromises, shownFilterKeys, type FilterKey } from '../domain/chronicle';
import { promiseState } from '../domain/logLine';
import { displayTitle } from '../domain/pages';
import type { LogStatus } from '../domain/logMarks';
import { entryPageIds, setEntryStatus, type LogEntry } from '../domain/sessionLog';
import { sessionLabel, sessionSpans } from '../domain/sessions';
import { EMPTY_FILTER, chronicleSorted, filterEntries, isFilterActive, mentionCounts, sessionMarkers, timelineRows, type ChronicleFilter } from '../domain/timeline';
import { subtree } from '../domain/tree';
import type { Page } from '../domain/types';
import { TIMELINE_PAGE, Timeline } from './ChronicleTimeline';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { EntryDialog, FilterIcon } from './LogLine';
import { storyIcon } from '../domain/story';

/** Eine Seite wählen, um den Verlauf einzugrenzen; die gewählte steht als Marke da und geht mit einem Klick wieder. */
function PagePick({ value, onChange, placeholder, title }: { value: string | null; onChange: (id: string | null) => void; placeholder: string; title?: string }) {
  const ws = useWorkspace();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const all = ws.all();
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === '') return [];
    return all
      .filter((p) => !p.isTemplate && p.deletedAt === null && (displayTitle(p).toLowerCase().includes(q) || p.aliases.some((a) => a.toLowerCase().includes(q))))
      .sort((a, b) => displayTitle(a).length - displayTitle(b).length)
      .slice(0, 8);
  }, [all, query]);
  const page = value !== null ? ws.get(value) : undefined;
  if (page) {
    return (
      <button type="button" className="chron-pick on" title="Eingrenzung aufheben" onClick={() => onChange(null)}>
        <PageIcon name={storyIcon(page)} size={13} />
        <span>{displayTitle(page)}</span>
        <X size={13} />
      </button>
    );
  }
  const pick = (p: Page) => {
    onChange(p.id);
    setQuery('');
    setOpen(false);
  };
  return (
    <div className="chron-pick" title={title}>
      <input
        className="input small"
        placeholder={placeholder}
        aria-label={placeholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (found.length === 0) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const p = found[Math.min(active, found.length - 1)];
            if (p) pick(p);
          } else if (e.key === 'Escape' && query !== '') {
            e.preventDefault();
            e.stopPropagation();
            setQuery('');
          }
        }}
      />
      {open && found.length > 0 && (
        <div className="chron-pick-list" onMouseDown={(e) => e.preventDefault()}>
          {found.map((p, i) => (
            <button key={p.id} type="button" className={i === active ? 'active' : ''} onMouseEnter={() => setActive(i)} onClick={() => pick(p)}>
              <PageIcon name={storyIcon(p)} size={14} />
              <span>{displayTitle(p)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FilterBar({ filter, onChange }: { filter: ChronicleFilter; onChange: (filter: ChronicleFilter) => void }) {
  const ws = useWorkspace();
  const log = ws.log;
  const spans = useMemo(() => sessionSpans(log).reverse(), [log]);
  const set = (change: Partial<ChronicleFilter>) => onChange({ ...filter, ...change });
  // Einige Arten stehen immer da; die übrigen, sobald es einen Eintrag dieser Art gibt.
  const shown = useMemo(() => shownFilterKeys(log.entries, filter.keys), [log.entries, filter.keys]);
  const toggle = (key: FilterKey) => set({ keys: filter.keys.includes(key) ? filter.keys.filter((k) => k !== key) : [...filter.keys, key] });
  // Strg+F springt in die Suche, wie man es von jedem Programm kennt.
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return;
      if (document.querySelector('.dialog-backdrop')) return;
      e.preventDefault();
      search.current?.focus();
      search.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="chron-filter">
      <div className="chron-filter-row">
        <label className="chron-search" title={keyLabel('Sucht in Texten und in den Namen von Orten und Beteiligten (Strg+F)')}>
          <Search size={14} aria-hidden />
          <input
            ref={search}
            value={filter.query}
            placeholder="Im Verlauf suchen …"
            aria-label="Im Verlauf suchen"
            onChange={(e) => set({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && filter.query !== '') {
                e.preventDefault();
                e.stopPropagation();
                set({ query: '' });
              }
            }}
          />
          {filter.query !== '' && <button type="button" className="icon-btn" title="Suche leeren" aria-label="Suche leeren" onClick={() => set({ query: '' })}><X size={13} /></button>}
        </label>
        <select className={`input small chron-select${filter.session !== 'all' ? ' on' : ''}`} aria-label="Session" value={filter.session} onChange={(e) => set({ session: e.target.value })}>
          <option value="all">Alle Sessions</option>
          {spans.map(({ session }) => <option key={session.id} value={session.id}>{sessionLabel(session)}</option>)}
          <option value="none">Ohne Session</option>
        </select>
        <PagePick value={filter.pageId} onChange={(pageId) => set({ pageId })} placeholder="Betrifft …" />
        <PagePick value={filter.placeId} onChange={(placeId) => set({ placeId })} placeholder="Ort …" title="Zeigt auch, was an Orten darunter geschah" />
      </div>
      <div className="chron-filter-row" role="group" aria-label="Art der Einträge">
        {shown.map((key) => (
          <button key={key} type="button" className="chron-chip" aria-pressed={filter.keys.includes(key)} onClick={() => toggle(key)}>
            <FilterIcon filter={key} size={12} />
            {filterLabel(key)}
          </button>
        ))}
        {filter.openPromisesOnly && (
          <button type="button" className="chron-chip" aria-pressed title="Vorwahl aufheben" onClick={() => set({ openPromisesOnly: false })}>
            <Check size={12} />
            Nur offene Abmachungen
            <X size={12} />
          </button>
        )}
      </div>
    </div>
  );
}

function OpenPromises({ onShow, shown, onRemove }: { onShow: () => void; /** Die Vorwahl ist im Verlauf gerade aktiv. */ shown: boolean; onRemove: (entry: LogEntry) => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const log = ws.log;
  const cal = ws.world.calendar;
  const [editing, setEditing] = useState<string | null>(null);
  const open = useMemo(() => openPromises(log), [log]);
  const editEntry = editing !== null ? log.entries.find((e) => e.id === editing) : undefined;
  // Die Abmachung verschwindet beim Abhaken aus dieser Liste – ein Fehlgriff muss sich zurücknehmen lassen.
  const settle = (entry: LogEntry, status: LogStatus) => {
    ws.setLog(setEntryStatus(ws.log, entry.id, status));
    app.notify({ text: status === 'yes' ? 'Abmachung erledigt.' : 'Abmachung gescheitert.', undo: () => ws.setLog(setEntryStatus(ws.log, entry.id, 'open')) });
  };
  const titleOf = (id: string): string | null => {
    const p = ws.get(id);
    return p && p.deletedAt === null ? displayTitle(p) : null;
  };
  return (
    <section className="chron-panel chron-promises">
      <header className="chron-panel-head">
        <span className="chron-panel-title">Offene Abmachungen</span>
        <span className="chron-panel-count">{open.length}</span>
        <span className="chron-grow" />
        {open.length > 0 && (
          <button type="button" className="icon-btn" title="Im Verlauf nur offene Abmachungen zeigen" aria-label="Im Verlauf nur offene Abmachungen zeigen" disabled={shown} onClick={onShow}><ListFilter size={14} /></button>
        )}
      </header>
      <div className="chron-panel-body">
        {open.length === 0 ? (
          <div className="chron-blank small">
            <Handshake size={18} />
            <div className="chron-blank-title">Nichts offen</div>
            <p>Versprechen, Schulden und Aufträge bleiben hier stehen, bis du sie abhakst – als erledigt oder als gescheitert. Am Spieltisch hältst du sie mit „/abmachung“ fest.</p>
          </div>
        ) : (
          open.map((entry) => {
            const state = promiseState(entry, ws.world.now, (t) => (cal ? formatLongDate(cal, dayIndexOf(t)) : `Tag ${dayIndexOf(t) + 1}`));
            const who = entryPageIds(entry).map(titleOf).filter((t): t is string => t !== null);
            return (
              <div key={entry.id} className={`chron-promise${state.overdue ? ' late' : ''}`}>
                <button type="button" className="tlog-check" aria-pressed={false} title="Als erledigt abhaken" aria-label="Als erledigt abhaken" onClick={() => settle(entry, 'yes')} />
                <button type="button" className="tlog-check fail" aria-pressed={false} title="Gescheitert – gebrochen, geplatzt oder nicht mehr einzulösen" aria-label="Als gescheitert abhaken" onClick={() => settle(entry, 'no')}><X size={12} /></button>
                <button type="button" className="chron-promise-body" title="Abmachung öffnen" onClick={() => setEditing(entry.id)}>
                  <span className="chron-promise-text">{entry.text || 'Ohne Text'}</span>
                  <span className="chron-promise-meta">
                    {who.length > 0 && <span className="chron-promise-who">{who.join(', ')}</span>}
                    <span className="chron-promise-due">{state.text}</span>
                  </span>
                </button>
              </div>
            );
          })
        )}
      </div>
      {editEntry && <EntryDialog key={editEntry.id} entry={editEntry} onClose={() => setEditing(null)} onRemove={onRemove} />}
    </section>
  );
}

/** Wer und was in der aktuellen Auswahl am häufigsten vorkommt – ein Klick grenzt darauf ein. */
function Mentions({ entries, filtered, pageId, onPick }: { entries: LogEntry[]; /** Es ist ein Filter gesetzt. */ filtered: boolean; pageId: string | null; onPick: (pageId: string | null) => void }) {
  const ws = useWorkspace();
  const all = ws.all();
  const counts = useMemo(
    () =>
      mentionCounts(entries, 40)
        .map((c) => ({ ...c, page: ws.get(c.id) }))
        .filter((c): c is { id: string; count: number; page: Page } => c.page !== undefined && c.page.deletedAt === null)
        .slice(0, 10),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, all],
  );
  if (counts.length === 0) return null;
  return (
    <section className="chron-panel chron-mentions">
      <header className="chron-panel-head">
        <span className="chron-panel-title">{filtered ? 'In dieser Auswahl genannt' : 'Häufig genannt'}</span>
      </header>
      <div className="chron-panel-body">
        {counts.map(({ id, count, page }) => {
          const active = id === pageId;
          return (
            <button key={id} type="button" className="chron-mention" aria-pressed={active} title={active ? 'Eingrenzung aufheben' : `Nur zeigen, was ${displayTitle(page)} betrifft`} onClick={() => onPick(active ? null : id)}>
              <PageIcon name={storyIcon(page)} size={14} />
              <span className="chron-mention-name">{displayTitle(page)}</span>
              {active ? <X size={13} /> : <span className="chron-mention-count">{count}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Wo man im Verlauf zuletzt stand – solange die App läuft. */
export interface VerlaufPosition {
  key: string;
  top: number;
  limit: number;
}

export const newPosition = (): VerlaufPosition => ({ key: '', top: 0, limit: TIMELINE_PAGE });

export interface VerlaufProps {
  filter: ChronicleFilter;
  onFilter: (filter: ChronicleFilter) => void;
  newestFirst: boolean;
  onNewestFirst: (value: boolean) => void;
  onBackfill: () => void;
  onOpenSession: (sessionId: string) => void;
  onRemove: (entry: LogEntry) => void;
  /** Zeile, an der der Verlauf aufgehen soll. */
  focusId: string | null;
  position: VerlaufPosition;
}

export function Verlauf({ filter, onFilter, newestFirst, onNewestFirst, onBackfill, onOpenSession, onRemove, focusId, position }: VerlaufProps) {
  const ws = useWorkspace();
  const log = ws.log;
  const all = ws.all();
  const tree = ws.tree();
  const scroll = useRef<HTMLDivElement>(null);
  // Tippen bleibt flüssig, auch wenn die Liste lang ist.
  const applied = useDeferredValue(filter);
  const sorted = useMemo(() => chronicleSorted(log), [log]);
  const haystacks = useMemo(() => {
    const titleOf = (id: string) => {
      const p = ws.get(id);
      return p ? `${displayTitle(p)} ${p.aliases.join(' ')}` : null;
    };
    return new Map(log.entries.map((e) => [e.id, lineHaystack(e, titleOf)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log.entries, all]);
  const spans = useMemo(() => sessionSpans(log), [log]);
  const placeIds = useMemo(() => (applied.placeId !== null ? new Set(subtree(tree, applied.placeId).map((p) => p.id)) : null), [tree, applied.placeId]);
  const visible = useMemo(() => filterEntries(sorted, applied, { haystackOf: (e) => haystacks.get(e.id) ?? '', placeIds }), [sorted, applied, haystacks, placeIds]);
  const active = isFilterActive(applied);
  const rows = useMemo(() => {
    const markers = applied.session !== 'all' ? [] : sessionMarkers(spans, active ? new Set(visible.map((e) => e.sessionId ?? '')) : undefined);
    return timelineRows(visible, markers, newestFirst);
  }, [visible, spans, applied.session, active, newestFirst]);

  const resetKey = JSON.stringify([applied, newestFirst]);
  const initialLimit = position.key === resetKey ? position.limit : TIMELINE_PAGE;
  useLayoutEffect(() => {
    if (scroll.current && position.key === resetKey && focusId === null) scroll.current.scrollTop = position.top;
    // Nur beim Öffnen der Ansicht.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Andere Auswahl oder Reihenfolge: wieder von oben.
  const shownKey = useRef(resetKey);
  useEffect(() => {
    if (shownKey.current === resetKey) return;
    shownKey.current = resetKey;
    Object.assign(position, { key: resetKey, top: 0, limit: TIMELINE_PAGE });
    if (scroll.current && focusId === null) scroll.current.scrollTop = 0;
  }, [resetKey, position, focusId]);
  const rememberLimit = useMemo(() => (limit: number) => { position.limit = limit; }, [position]);

  const total = sorted.length;
  const n = (v: number) => v.toLocaleString('de-DE');
  return (
    <div className="chron-verlauf">
      <div className="chron-maincol">
        {total > 0 && <FilterBar filter={filter} onChange={onFilter} />}
        <section className="chron-panel chron-fill">
          <header className="chron-panel-head">
            <span className="chron-panel-title">
              {total === 0 ? 'Verlauf' : active ? `${n(visible.length)} von ${n(total)} Einträgen` : total === 1 ? '1 Eintrag' : `${n(total)} Einträge`}
            </span>
            <span className="chron-grow" />
            {total > 0 && isFilterActive(filter) && (
              <button type="button" className="ghost-btn" onClick={() => onFilter(EMPTY_FILTER)}><FilterX size={13} /> Filter zurücksetzen</button>
            )}
            {total > 0 && (
              <button type="button" className="ghost-btn" title="Reihenfolge umkehren" onClick={() => onNewestFirst(!newestFirst)}>
                {newestFirst ? <ArrowDownWideNarrow size={13} /> : <ArrowUpNarrowWide size={13} />} {newestFirst ? 'Neueste zuerst' : 'Älteste zuerst'}
              </button>
            )}
          </header>
          <div
            className="chron-scroll"
            ref={scroll}
            onScroll={(e) => {
              position.key = resetKey;
              position.top = e.currentTarget.scrollTop;
            }}
          >
            {total === 0 ? (
              <div className="chron-blank">
                <BookOpen size={22} />
                <div className="chron-blank-title">Die Chronik ist noch leer</div>
                <p>Hier sammelt sich alles, was am Tisch geschieht: Notizen, Ortswechsel, Abmachungen und Veränderungen der Welt. Festgehalten wird beim Leiten in der Mitschrift.</p>
                <button type="button" className="btn" onClick={onBackfill}><History size={14} /> Vergangenes nachtragen</button>
              </div>
            ) : visible.length === 0 ? (
              <div className="chron-blank">
                <Search size={22} />
                <div className="chron-blank-title">Nichts gefunden</div>
                <p>Kein Eintrag passt zu dieser Auswahl.</p>
                <button type="button" className="btn" onClick={() => onFilter(EMPTY_FILTER)}><FilterX size={14} /> Filter zurücksetzen</button>
              </div>
            ) : (
              <Timeline key={resetKey} rows={rows} onRemove={onRemove} onOpenSession={onOpenSession} initialLimit={initialLimit} onLimit={rememberLimit} focusId={focusId} />
            )}
          </div>
        </section>
      </div>
      <aside className="chron-sidecol">
        <OpenPromises onRemove={onRemove} shown={filter.openPromisesOnly} onShow={() => onFilter({ ...EMPTY_FILTER, openPromisesOnly: true })} />
        <Mentions entries={visible} filtered={active} pageId={filter.pageId} onPick={(pageId) => onFilter({ ...filter, pageId })} />
      </aside>
    </div>
  );
}
