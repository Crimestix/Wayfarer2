/** Kalender: Monatsraster, gewählter Tag, „heute“ der Welt. Bearbeiten im eigenen Fenster. */
import { CalendarDays, ChevronLeft, ChevronRight, Settings2, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  MINUTES_PER_DAY,
  MOON_PHASES,
  dayIndexOf,
  formatLongDate,
  formatYear,
  fromDayIndex,
  monthGrid,
  moonEventOnDay,
  moonPhaseIndex,
  newCalendar,
  shiftMonth,
  type CalendarDef,
} from '../domain/calendar';
import { CalendarEditor, readWayfarer1Files } from './CalendarEditor';
import { useWorkspace } from './context';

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
      <p className="muted">Lege den Kalender deiner Welt an: Monate, Wochentage, Schaltjahre, Zeitrechnungen und Monde.</p>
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
  const month = Math.min(view.month, cal.months.length - 1);
  const grid = useMemo(() => monthGrid(cal, view.year, month), [cal, view.year, month]);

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
            {cal.months[month]?.name} <span className="cal-title-year">{formatYear(cal, view.year)}</span>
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
          <div className="cal-weeks" style={{ '--rows': grid.weeks.length } as React.CSSProperties}>
            {grid.weeks.map((week, r) => (
              <div key={r} className="cal-row" role="row">
                {week.map((cell, c) =>
                  cell ? (
                    <button
                      key={c}
                      type="button"
                      role="gridcell"
                      tabIndex={-1}
                      className={`cal-day${cell.inMonth ? '' : ' out'}${cell.dayIndex === selected ? ' selected' : ''}${cell.dayIndex === today ? ' today' : ''}`}
                      aria-selected={cell.dayIndex === selected}
                      title={formatLongDate(cal, cell.dayIndex)}
                      onClick={() => (cell.inMonth ? setSelected(cell.dayIndex) : goTo(cell.dayIndex))}
                    >
                      <span className="cal-day-num">{cell.day}</span>
                      {cell.dayIndex === today && <span className="cal-today-tag">Heute</span>}
                      <MoonMarks cal={cal} dayIndex={cell.dayIndex} />
                    </button>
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
      <DayPanel cal={cal} day={selected} today={today} />
      {editing && <CalendarEditor onClose={() => setEditing(false)} />}
    </div>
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

function DayPanel({ cal, day, today }: { cal: CalendarDef; day: number; today: number }) {
  const ws = useWorkspace();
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
