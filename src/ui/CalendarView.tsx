/** Kalender: Monatsraster mit Ereignissen, gewählter Tag, „heute“ der Welt. Bearbeiten im eigenen Fenster. */
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Repeat, Settings2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MINUTES_PER_DAY,
  MOON_PHASES,
  dayIndexOf,
  formatClock,
  formatLongDate,
  formatYear,
  formatYearAfterMonth,
  fromDayIndex,
  monthGrid,
  moonEventOnDay,
  moonPhaseIndex,
  newCalendar,
  shiftMonth,
  type CalendarDef,
} from '../domain/calendar';
import { dayMarks, eventTitle, eventsOnDay, newEvent, occurrenceDayText, repeatText, type DayMark, type WorldEvent } from '../domain/events';
import { displayTitle, makeId } from '../domain/pages';
import { CalendarEditor, readWayfarer1Files } from './CalendarEditor';
import { useWorkspace } from './context';
import { EventDialog } from './EventDialog';

export function CalendarView() {
  const ws = useWorkspace();
  const { calendar } = ws.world;
  if (!calendar) return <CalendarEmpty />;
  return <CalendarMonth cal={calendar} />;
}

function CalendarEmpty() {
  const ws = useWorkspace();
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="cal-empty">
      <CalendarDays size={28} strokeWidth={1.5} />
      <h2>Noch kein Kalender</h2>
      <p className="muted">Lege den Kalender deiner Welt an: Monate, Wochentage, Schaltjahre, Zeitrechnungen und Monde. Ereignisse lassen sich eintragen, sobald es ihn gibt.</p>
      <div className="cal-empty-actions">
        <button type="button" className="btn primary" onClick={() => ws.setWorld({ ...ws.world, calendar: newCalendar(), now: 0, previousNow: null })}>
          Kalender anlegen
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          <Upload size={14} /> Aus Wayfarer 1 übernehmen …
        </button>
      </div>
      <p className="muted small">
        Aus Wayfarer 1 passt eine Sicherung (…json) oder die Datei <code>campaign.json</code> aus dem Kampagnenordner, gern zusammen mit <code>state.json</code> für den heutigen Tag.
      </p>
      {error && <p className="danger-text">{error}</p>}
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          void readWayfarer1Files(files).then((r) => {
            if (!r.calendar) setError('In dieser Datei steckt kein Kalender aus Wayfarer 1.');
            else ws.setWorld({ ...ws.world, calendar: r.calendar, now: r.now ?? 0, previousNow: null });
          });
        }}
      />
    </div>
  );
}

function CalendarMonth({ cal }: { cal: CalendarDef }) {
  const ws = useWorkspace();
  const today = dayIndexOf(ws.world.now);
  const [selected, setSelected] = useState(today);
  const [view, setView] = useState(() => {
    const d = fromDayIndex(cal, today);
    return { year: d.year, month: d.month };
  });
  const [editing, setEditing] = useState(false);
  const [eventOpen, setEventOpen] = useState<WorldEvent | null>(null);
  const month = Math.min(view.month, cal.months.length - 1);
  const grid = useMemo(() => monthGrid(cal, view.year, month), [cal, view.year, month]);
  const events = ws.events;
  const marks = useMemo(() => {
    const days = grid.weeks.flat().flatMap((c) => (c ? [c.dayIndex] : []));
    return days.length > 0 ? dayMarks(cal, events, Math.min(...days), Math.max(...days)) : new Map<number, DayMark[]>();
  }, [cal, events, grid]);
  const weeksRef = useRef<HTMLDivElement>(null);
  const lanes = useLanes(weeksRef, grid.weeks.length);
  const addOn = (dayIndex: number) => setEventOpen(newEvent(makeId(), dayIndex));

  const goTo = (dayIndex: number) => {
    const d = fromDayIndex(cal, Math.max(0, dayIndex));
    setSelected(d.dayIndex);
    setView({ year: d.year, month: d.month });
  };
  const shift = (offset: number) => setView(shiftMonth(cal, view.year, month, offset));
  const first = grid.weeks.flat().find((c) => c?.inMonth);
  const inView = (dayIndex: number) => grid.weeks.some((w) => w.some((c) => c?.dayIndex === dayIndex));

  const onKey = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cal.weekdays.length, ArrowDown: cal.weekdays.length }[e.key];
    if (step !== undefined) {
      e.preventDefault();
      const next = Math.max(0, selected + step);
      if (inView(next)) setSelected(next);
      else goTo(next);
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      shift(e.key === 'PageUp' ? -1 : 1);
    } else if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      addOn(selected);
    }
  };

  return (
    <div className="cal">
      <div className="cal-main">
        <header className="cal-head">
          <div className="cal-nav">
            <button type="button" className="icon-btn" title="Vorheriger Monat (Bild auf)" onClick={() => shift(-1)} disabled={view.year === 1 && month === 0}>
              <ChevronLeft size={17} />
            </button>
            <button type="button" className="btn" title="Zum heutigen Tag der Welt" onClick={() => goTo(today)}>
              Heute
            </button>
            <button type="button" className="icon-btn" title="Nächster Monat (Bild ab)" onClick={() => shift(1)}>
              <ChevronRight size={17} />
            </button>
          </div>
          <h1 className="cal-title">
            {cal.months[month]?.name} <span className="cal-title-year">{formatYearAfterMonth(cal, view.year)}</span>
            {cal.eras.slice(1).map((era) => (
              <span key={era.id} className="cal-title-era">
                {formatYear(cal, view.year, era)}
              </span>
            ))}
          </h1>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            <Settings2 size={14} /> Kalender bearbeiten
          </button>
        </header>
        <div className="cal-grid" style={{ '--cols': cal.weekdays.length } as React.CSSProperties} tabIndex={0} onKeyDown={onKey} role="grid" aria-label="Monat">
          <div className="cal-row cal-weekdays" role="row">
            {cal.weekdays.map((w, i) => (
              <div key={i} className="cal-weekday" role="columnheader" title={w}>
                {w}
              </div>
            ))}
          </div>
          <div ref={weeksRef} className="cal-weeks" style={{ '--rows': grid.weeks.length } as React.CSSProperties}>
            {grid.weeks.map((week, r) => (
              <div key={r} className="cal-row" role="row">
                {week.map((cell, c) =>
                  cell ? (
                    <div
                      key={c}
                      role="gridcell"
                      className={`cal-day${cell.inMonth ? '' : ' out'}${cell.dayIndex === selected ? ' selected' : ''}${cell.dayIndex === today ? ' today' : ''}`}
                      aria-selected={cell.dayIndex === selected}
                      onClick={(e) => {
                        // Der zweite Klick eines Doppelklicks wählt und blättert nicht noch einmal: nach dem ersten kann
                        // (bei einem Tag des Nachbarmonats) schon ein anderer Tag unter dem Zeiger liegen.
                        if (e.detail > 1) return;
                        if (cell.inMonth) setSelected(cell.dayIndex);
                        else goTo(cell.dayIndex);
                      }}
                      // Der erste Klick hat den gemeinten Tag gewählt – das Ereignis entsteht an ihm.
                      onDoubleClick={() => addOn(selected)}
                    >
                      <span className="cal-day-top" title={formatLongDate(cal, cell.dayIndex)}>
                        <span className="cal-day-num">{cell.day}</span>
                        {cell.dayIndex === today && <span className="cal-today-tag">Heute</span>}
                        <span className="grow" />
                        <button
                          type="button"
                          tabIndex={-1}
                          className="cal-day-add"
                          title="Ereignis an diesem Tag anlegen (auch: Doppelklick)"
                          onClick={(e) => {
                            e.stopPropagation();
                            addOn(cell.dayIndex);
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          <Plus size={13} />
                        </button>
                        <MoonMarks cal={cal} dayIndex={cell.dayIndex} />
                      </span>
                      <DayEvents marks={marks.get(cell.dayIndex)} lanes={lanes} rowStart={c === 0 || week[c - 1] === null} onOpen={setEventOpen} />
                    </div>
                  ) : (
                    <div key={c} className="cal-day blank" />
                  ),
                )}
              </div>
            ))}
          </div>
        </div>
        {!first && <p className="muted">Dieser Monat hat keine Tage.</p>}
      </div>
      <DayPanel cal={cal} day={selected} today={today} onOpen={setEventOpen} onAdd={() => addOn(selected)} />
      {editing && <CalendarEditor onClose={() => setEditing(false)} />}
      {eventOpen && <EventDialog key={eventOpen.id} event={eventOpen} onClose={() => setEventOpen(null)} />}
    </div>
  );
}

/** Wie viele Ereigniszeilen in ein Tagesfeld passen – folgt der Höhe des Rasters. */
function useLanes(ref: React.RefObject<HTMLDivElement | null>, rows: number): number {
  const [lanes, setLanes] = useState(3);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => setLanes(Math.max(1, Math.min(8, Math.floor((el.clientHeight / Math.max(1, rows) - 40) / 20))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, rows]);
  return lanes;
}

/** Ereignisse eines Tagesfelds: mehrtägige laufen als Band durch ihre Tage, was nicht passt, wird gezählt. */
function DayEvents({ marks, lanes, rowStart, onOpen }: { marks: DayMark[] | undefined; lanes: number; rowStart: boolean; onOpen: (e: WorldEvent) => void }) {
  if (!marks || marks.length === 0) return null;
  const overflow = marks.some((m) => m.lane >= lanes);
  const shown = overflow ? lanes - 1 : lanes;
  const hidden = marks.filter((m) => m.lane >= shown).length;
  const rows: (DayMark | null)[] = Array.from({ length: Math.min(shown, Math.max(...marks.map((m) => m.lane)) + 1) }, (_, lane) => marks.find((m) => m.lane === lane) ?? null);
  return (
    <span className="cal-evs">
      {rows.map((m, lane) => {
        if (!m) return <span key={lane} className="cal-ev-gap" />;
        const e = m.occurrence.event;
        const label = m.first || rowStart;
        return (
          <button
            key={lane}
            type="button"
            tabIndex={-1}
            className={`cal-ev${m.first ? ' first' : ''}${m.last ? ' last' : ''}`}
            title={eventTitle(e)}
            onClick={(ev) => {
              ev.stopPropagation();
              onOpen(e);
            }}
            onDoubleClick={(ev) => ev.stopPropagation()}
          >
            {label && (
              <>
                {m.first && e.minute !== null && <span className="cal-ev-time">{formatClock(e.minute)}</span>}
                {eventTitle(e)}
              </>
            )}
          </button>
        );
      })}
      {hidden > 0 && <span className="cal-ev-more">+{hidden} weitere</span>}
    </span>
  );
}

function MoonMarks({ cal, dayIndex }: { cal: CalendarDef; dayIndex: number }) {
  const marks = cal.moons
    .map((m) => ({ m, ev: moonEventOnDay(m, dayIndex) }))
    .filter((x): x is { m: (typeof cal.moons)[number]; ev: 'full' | 'new' } => x.ev !== null);
  if (marks.length === 0) return null;
  return (
    <span className="cal-moons">
      {marks.map(({ m, ev }) => (
        <span
          key={m.id}
          className={`cal-moon ${ev}`}
          style={{ '--moon': m.color } as React.CSSProperties}
          title={`${m.name}: ${ev === 'full' ? 'Vollmond' : 'Neumond'}`}
        />
      ))}
    </span>
  );
}

function DayPanel({ cal, day, today, onOpen, onAdd }: { cal: CalendarDef; day: number; today: number; onOpen: (e: WorldEvent) => void; onAdd: () => void }) {
  const ws = useWorkspace();
  const events = ws.events;
  const list = useMemo(() => eventsOnDay(cal, events, day), [cal, events, day]);
  const d = fromDayIndex(cal, day);
  const diff = day - today;
  const relative =
    diff === 0 ? 'Heute in der Welt' : diff === 1 ? 'Morgen' : diff === -1 ? 'Gestern' : diff > 0 ? `in ${diff} Tagen` : `vor ${-diff} Tagen`;
  const noon = day * MINUTES_PER_DAY + 12 * 60;
  return (
    <aside className="cal-day-panel">
      <div className="cal-panel-weekday">{cal.weekdays[d.weekday]}</div>
      <div className="cal-panel-date">
        {d.day}. {cal.months[d.month]?.name}
      </div>
      <div className="cal-panel-year">{formatYear(cal, d.year)}</div>
      {cal.eras.slice(1).map((era) => (
        <div key={era.id} className="cal-panel-era">
          {formatYear(cal, d.year, era)}
        </div>
      ))}
      <div className={`cal-panel-rel${diff === 0 ? ' is-today' : ''}`}>{relative}</div>
      {diff !== 0 && (
        <button
          type="button"
          className="btn"
          title="Die Welt springt auf diesen Tag; die Uhrzeit bleibt."
          onClick={() => ws.setWorld({ ...ws.world, now: day * MINUTES_PER_DAY + (ws.world.now % MINUTES_PER_DAY) })}
        >
          Zum heutigen Tag machen
        </button>
      )}
      <div className="cal-panel-events">
        <div className="cal-panel-label">Ereignisse</div>
        {list.map((o) => {
          const place = ws.get(o.event.placeId);
          const details = [occurrenceDayText(o, day), place ? displayTitle(place) : ''].filter((t) => t !== '').join(' · ');
          return (
            <button key={`${o.event.id}:${o.start}`} type="button" className="cal-panel-event" onClick={() => onOpen(o.event)}>
              <span className="cal-panel-event-title">
                {eventTitle(o.event)}
                {o.event.repeat !== 'none' && (
                  <span className="cal-panel-event-repeat" title={repeatText(cal, o.event)}>
                    <Repeat size={11} />
                  </span>
                )}
              </span>
              {details && <span className="cal-panel-event-details">{details}</span>}
            </button>
          );
        })}
        <button type="button" className="ghost-btn cal-panel-add" title="Ereignis an diesem Tag anlegen (auch: Doppelklick auf den Tag)" onClick={onAdd}>
          <Plus size={14} /> Ereignis
        </button>
      </div>
      {cal.moons.length > 0 && (
        <div className="cal-panel-moons">
          {cal.moons.map((m) => (
            <div key={m.id} className="cal-panel-moon">
              <span className="cal-moon-dot" style={{ '--moon': m.color } as React.CSSProperties} />
              <span>{m.name}</span>
              <span className="muted">{MOON_PHASES[moonPhaseIndex(m, noon)]}</span>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
