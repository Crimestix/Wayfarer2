/**
 * Chronik (beim Vorbereiten): die Mitschrift, Abend für Abend nachgelesen. Es sind dieselben Zeilen wie am
 * Spieltisch – hier wird nichts eigens gepflegt. Zeilen lassen sich berichtigen wie am Tisch, ein Abend bekommt
 * einen Titel. Suche und Arten heben hervor, statt wegzufiltern; „Nur Treffer“ blendet den Rest auf Wunsch aus.
 */
import { ChevronRight, Handshake, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { dayIndexOf, formatClock, formatLongDate, type CalendarDef } from '../domain/calendar';
import {
  eveningInfos, eveningLines, eveningName, eveningOfEntry, filterActive, filterCounts, filterLabel, lineHaystack, lineMatches, openPromises, realDateText, searchWords,
  type EveningInfo, type FilterKey, type LogFilter,
} from '../domain/chronicle';
import { displayTitle } from '../domain/pages';
import { setEveningTitle, type LogEntry } from '../domain/sessionLog';
import { useApp, useWorkspace } from './context';
import { LogLine, LogText, useLineRemoval } from './LogLine';

/** So viele Zeilen eines Abends stehen auf einmal da; mehr kommen auf Knopfdruck – so bleibt auch ein sehr langer Abend flüssig. */
const PAGE = 300;

function worldRange(cal: CalendarDef | null, v: EveningInfo): string {
  if (v.start === null || v.end === null) return '';
  const day = (t: number) => (cal ? formatLongDate(cal, dayIndexOf(t)) : `Tag ${dayIndexOf(t) + 1}`);
  const a = dayIndexOf(v.start);
  const b = dayIndexOf(v.end);
  if (a !== b) return `${day(v.start)} bis ${day(v.end)}`;
  return v.start === v.end ? `${day(v.start)}, ${formatClock(v.start)}` : `${day(v.start)}, ${formatClock(v.start)}–${formatClock(v.end)}`;
}

export function ChronicleView() {
  const ws = useWorkspace();
  const app = useApp();
  const log = ws.log;
  const cal = ws.world.calendar;
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [keys, setKeys] = useState<ReadonlySet<FilterKey>>(() => new Set());
  const [onlyHits, setOnlyHits] = useState(false);
  const [openOpen, setOpenOpen] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const removal = useLineRemoval();
  const search = useRef<HTMLInputElement>(null);

  const infos = useMemo(() => eveningInfos(log), [log]);
  const newestFirst = useMemo(() => [...infos].reverse(), [infos]);
  const all = ws.all();
  const haystacks = useMemo(() => {
    const titleOf = (id: string) => {
      const p = ws.get(id);
      return p ? `${displayTitle(p)} ${p.aliases.join(' ')}` : null;
    };
    return log.entries.map((e) => lineHaystack(e, titleOf));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log, all]);
  const filter = useMemo<LogFilter>(() => ({ words: searchWords(query), keys }), [query, keys]);
  const active = filterActive(filter);
  const hits = useMemo(() => {
    const set = new Set<string>();
    if (active) log.entries.forEach((e, i) => { if (lineMatches(e, haystacks[i] ?? '', filter)) set.add(e.id); });
    return set;
  }, [log, haystacks, filter, active]);
  const hitsPer = useMemo(() => {
    const map = new Map<string, number>();
    if (active) for (const v of infos) {
      let n = 0;
      for (let i = v.from; i < v.to; i++) if (hits.has((log.entries[i] as LogEntry).id)) n++;
      map.set(v.id, n);
    }
    return map;
  }, [infos, hits, log, active]);
  const counts = useMemo(() => filterCounts(log.entries), [log]);
  const promises = useMemo(() => openPromises(log), [log]);

  const goTo = (entryId: string) => {
    const v = eveningOfEntry(infos, log, entryId);
    if (!v) return;
    const index = log.entries.findIndex((e) => e.id === entryId);
    setSelected(v.id);
    setOnlyHits(false);
    setLimit(Math.max(PAGE, index - v.from + 50));
    setFocusId(entryId);
  };
  // Von einer Seite aus: gleich an der Zeile aufgehen.
  const request = app.chronicleRequest;
  const seen = useRef(0);
  useEffect(() => {
    if (request && request.n !== seen.current) {
      seen.current = request.n;
      goTo(request.entryId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  // Strg+F setzt die Schreibmarke in die Suche.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const evening = infos.find((v) => v.id === selected) ?? infos[infos.length - 1];
  const select = (id: string) => {
    setSelected(id);
    setLimit(PAGE);
    setFocusId(null);
  };
  const toggleKey = (key: FilterKey) => {
    const next = new Set(keys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setKeys(next);
  };

  if (infos.length === 0 || !evening) {
    return (
      <div className="chron chron-empty">
        <h1>Chronik</h1>
        <p>Noch ist nichts mitgeschrieben. Die Mitschrift entsteht beim Leiten am Spieltisch – hier liest du sie später Abend für Abend nach.</p>
      </div>
    );
  }

  const lines = eveningLines(log, evening);
  const visible = active && onlyHits ? lines.filter((e) => hits.has(e.id)) : lines;
  const shown = visible.slice(0, limit);
  const totalHits = hits.size;
  const eveningsHit = [...hitsPer.values()].filter((n) => n > 0).length;
  let lastDay: number | null = null;

  return (
    <div className="chron">
      <aside className="chron-side">
        <div className="chron-search">
          <Search size={14} />
          <input
            ref={search}
            placeholder="In der Mitschrift suchen"
            aria-label="In der Mitschrift suchen"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query !== '') {
                e.preventDefault();
                setQuery('');
              }
            }}
          />
          {query !== '' && <button type="button" className="icon-btn" title="Suche leeren" onClick={() => setQuery('')}><X size={13} /></button>}
        </div>
        <div className="chron-chips">
          {counts.map(({ key, count }) => (
            <button key={key} type="button" className={`chron-chip${keys.has(key) ? ' on' : ''}`} aria-pressed={keys.has(key)} onClick={() => toggleKey(key)}>
              {filterLabel(key)} <span>{count}</span>
            </button>
          ))}
        </div>
        {active && (
          <div className="chron-found">
            <span>{totalHits === 0 ? 'Kein Treffer' : `${totalHits} Treffer in ${eveningsHit === 1 ? '1 Abend' : `${eveningsHit} Abenden`}`}</span>
            <label><input type="checkbox" checked={onlyHits} onChange={(e) => setOnlyHits(e.target.checked)} /> Nur Treffer</label>
            <button type="button" className="ghost-btn" onClick={() => { setQuery(''); setKeys(new Set()); }}>Zurücksetzen</button>
          </div>
        )}
        {promises.length > 0 && (
          <div className="chron-open">
            <button type="button" className="chron-open-head" aria-expanded={openOpen} onClick={() => setOpenOpen(!openOpen)}>
              <ChevronRight size={13} className={openOpen ? 'open' : ''} /> <Handshake size={13} /> {promises.length === 1 ? '1 offene Abmachung' : `${promises.length} offene Abmachungen`}
            </button>
            {openOpen && promises.map((e) => (
              <button key={e.id} type="button" className="chron-open-item" title="Zur Zeile springen" onClick={() => goTo(e.id)}>{e.text}</button>
            ))}
          </div>
        )}
        <div className="chron-evenings">
          {newestFirst.map((v) => {
            const n = hitsPer.get(v.id) ?? 0;
            const count = v.to - v.from;
            return (
              <button key={v.id} type="button" className={`chron-evening${v.id === evening.id ? ' active' : ''}${active && n === 0 ? ' quiet' : ''}`} aria-current={v.id === evening.id} onClick={() => select(v.id)}>
                <span className="chron-evening-name">{eveningName(v)}</span>
                <span className="chron-evening-meta">
                  {[realDateText(v.realAt), count === 1 ? '1 Zeile' : `${count} Zeilen`, active && n > 0 ? `${n} Treffer` : ''].filter((t) => t !== '').join(' · ')}
                </span>
              </button>
            );
          })}
        </div>
      </aside>
      <section className="chron-main" key={evening.id}>
        <header className="chron-head">
          <div className="chron-eyebrow">{evening.number === 0 ? 'Vor dem ersten Abend' : `Abend ${evening.number}`}</div>
          {evening.head !== null ? (
            <EveningTitle key={evening.id} id={evening.id} title={evening.title} />
          ) : (
            <p className="chron-note">Diese Zeilen entstanden, bevor zum ersten Mal „Neuer Abend“ gesetzt wurde.</p>
          )}
          <div className="chron-facts">
            {[
              evening.realAt !== null ? `Gespielt am ${realDateText(evening.realAt)}` : '',
              worldRange(cal, evening),
              lines.length === 1 ? '1 Zeile' : `${lines.length} Zeilen`,
              evening.own > 0 ? `${evening.own} selbst geschrieben` : '',
            ].filter((t) => t !== '').join(' · ')}
          </div>
        </header>
        <div className="chron-lines">
          {lines.length === 0 && <p className="tp-hint">An diesem Abend wurde nichts mitgeschrieben.</p>}
          {lines.length > 0 && visible.length === 0 && <p className="tp-hint">An diesem Abend trifft die Suche nichts. Ohne „Nur Treffer“ stehen alle Zeilen da.</p>}
          {shown.map((e) => {
            const day = dayIndexOf(e.time);
            const newDay = day !== lastDay;
            lastDay = day;
            return (
              <div key={e.id} className="tlog-item">
                {newDay && <div className="tlog-day">{cal ? formatLongDate(cal, day) : `Tag ${day + 1}`}</div>}
                <LogLine entry={e} dim={active && !hits.has(e.id)} focus={focusId === e.id} onRemove={removal.remove} />
              </div>
            );
          })}
          {visible.length > shown.length && (
            <button type="button" className="btn chron-more" onClick={() => setLimit(limit + PAGE)}>
              Weitere Zeilen zeigen ({visible.length - shown.length})
            </button>
          )}
        </div>
        {removal.bar}
      </section>
    </div>
  );
}

/** Titel eines Abends: direkt beschreibbar, gespeichert wird bei jedem Tastendruck. */
function EveningTitle({ id, title }: { id: string; title: string }) {
  const ws = useWorkspace();
  const [value, setValue] = useState(title);
  return (
    <input
      className="chron-title"
      placeholder="Titel des Abends"
      aria-label="Titel des Abends"
      value={value}
      onChange={(e) => {
        setValue(e.target.value);
        ws.setLog(setEveningTitle(ws.log, id, e.target.value));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      onBlur={() => setValue((v) => v.trim().replace(/\s+/g, ' '))}
    />
  );
}

/** „In der Mitschrift“ unter einer Seite: Zeilen, die sie nennen – ein Klick führt in die Chronik an die Zeile. */
export function PageLog({ pageId, lines }: { pageId: string; lines: LogEntry[] }) {
  const ws = useWorkspace();
  const app = useApp();
  const [all, setAll] = useState(false);
  const infos = useMemo(() => eveningInfos(ws.log), [ws.log]);
  if (lines.length === 0) return null;
  const shown = all ? lines.slice(0, 200) : lines.slice(0, 5);
  return (
    <section className="mentioned page-log" data-page={pageId}>
      <div className="mentioned-title">In der Mitschrift</div>
      <div className="page-log-list">
        {shown.map((e) => {
          const v = eveningOfEntry(infos, ws.log, e.id);
          return (
            <button key={e.id} type="button" className="page-log-item" title="In der Chronik an dieser Zeile öffnen" onClick={() => app.openChronicle(e.id)}>
              <span className="page-log-when">{v ? (v.number === 0 ? 'Vor dem ersten Abend' : `Abend ${v.number}`) : ''}</span>
              <span className="page-log-text"><LogText text={e.text} refs={[]} /></span>
            </button>
          );
        })}
      </div>
      {lines.length > 5 && !all && (
        <button type="button" className="ghost-btn page-events-add" onClick={() => setAll(true)}>Alle {lines.length} Zeilen zeigen</button>
      )}
    </section>
  );
}
