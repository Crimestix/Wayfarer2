/** Kalender bearbeiten: Monate, Wochentage, Schaltjahre, Zeitrechnungen, heutiger Tag, Monde. */
import { ArrowDown, ArrowUp, Plus, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  MINUTES_PER_DAY,
  MOON_PHASES,
  dayIndexOf,
  dayIndexOfDate,
  eraOffsetFor,
  fromDayIndex,
  fromTime,
  keepDate,
  monthLength,
  moonAnchorForPhase,
  moonPhaseIndex,
  primaryEra,
  readWayfarer1,
  withWeekdayOn,
  type CalendarDef,
  type MoonDef,
} from '../domain/calendar';
import { keepEventDates } from '../domain/events';
import { makeId } from '../domain/pages';
import { useWorkspace } from './context';
import { Dialog } from './Menu';

/** Liest eine oder mehrere Dateien aus Wayfarer 1 (Sicherung, campaign.json, state.json). */
export async function readWayfarer1Files(files: File[]): Promise<{ calendar: CalendarDef | null; now: number | null }> {
  let calendar: CalendarDef | null = null;
  let now: number | null = null;
  for (const f of files) {
    try {
      const r = readWayfarer1(JSON.parse(await f.text()));
      calendar = r.calendar ?? calendar;
      now = r.now ?? now;
    } catch {
      // Keine lesbare Datei: übergehen.
    }
  }
  return { calendar, now };
}

const move = <T,>(list: T[], i: number, by: number): T[] => {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
};

const num = (v: string, min: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, n) : min;
};

export function CalendarEditor({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const original = ws.world.calendar;
  const [cal, setCal] = useState<CalendarDef>(() => original ?? { name: '', months: [], weekdays: [], leapRule: 'none', weekdayAnchor: { day: 0, weekday: 0 }, eras: [], moons: [] });
  const [now, setNow] = useState(ws.world.now);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const today = dayIndexOf(now);
  const todayDate = fromTime(cal, now);
  /** Mondphasen gelten wie in der Ansicht für die Tagesmitte. */
  const noon = today * MINUTES_PER_DAY + 12 * 60;

  /** Änderung am Aufbau: „heute“ bleibt dasselbe Datum, Wochentag und Mondphasen von heute bleiben gleich. */
  const reshape = (next: CalendarDef) => {
    if (next.months.length === 0 || next.weekdays.length === 0) return setCal(next);
    const nextNow = keepDate(cal, next, now);
    const delta = nextNow - now;
    const weekday = fromDayIndex(cal, today).weekday;
    const fixed = withWeekdayOn(
      { ...next, moons: next.moons.map((m) => ({ ...m, anchor: m.anchor + delta })) },
      dayIndexOf(nextNow),
      Math.min(weekday, next.weekdays.length - 1),
    );
    setCal(fixed);
    setNow(nextNow);
  };

  const setToday = (p: { year?: number; month?: number; day?: number }) => {
    const year = Math.max(1, p.year ?? todayDate.year);
    const month = Math.min(p.month ?? todayDate.month, cal.months.length - 1);
    const day = Math.min(Math.max(1, p.day ?? todayDate.day), Math.max(1, monthLength(cal, year, month)));
    setNow(dayIndexOfDate(cal, { year, month, day }) * MINUTES_PER_DAY + (now % MINUTES_PER_DAY));
  };

  const problem =
    cal.months.length === 0
      ? 'Der Kalender braucht mindestens einen Monat.'
      : cal.weekdays.length === 0
        ? 'Der Kalender braucht mindestens einen Wochentag.'
        : null;

  const save = () => {
    if (problem) return;
    const calendar = {
      ...cal,
      name: cal.name.trim() || 'Kalender',
      months: cal.months.map((m, i) => ({ ...m, name: m.name.trim() || `Monat ${i + 1}` })),
      weekdays: cal.weekdays.map((w, i) => w.trim() || `Tag ${i + 1}`),
    };
    // Ereignisse behalten ihr Datum (Jahr, Monat, Tag), auch wenn Monate länger oder kürzer werden.
    if (original) ws.setEvents(keepEventDates(ws.events, original, calendar));
    ws.setWorld({ ...ws.world, previousNow: null, calendar, now });
    onClose();
  };

  const era0 = primaryEra(cal);
  const setMoon = (i: number, m: MoonDef) => setCal({ ...cal, moons: cal.moons.map((x, j) => (j === i ? m : x)) });

  return (
    <Dialog title="Kalender bearbeiten" onClose={onClose} width={760}>
      <div className="cal-edit">
        <label className="cal-edit-field">
          <span>Name</span>
          <input className="input" value={cal.name} onChange={(e) => setCal({ ...cal, name: e.target.value })} />
        </label>

        <section>
          <h3>Monate</h3>
          <div className="cal-edit-list">
            <div className="cal-edit-row head months">
              <span>Name</span>
              <span>Tage</span>
              <span title="Zusätzliche Tage in Schaltjahren">+ Schalttage</span>
              <span />
            </div>
            {cal.months.map((m, i) => (
              <div key={i} className="cal-edit-row months">
                <input className="input small" value={m.name} onChange={(e) => setCal({ ...cal, months: cal.months.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                <input className="input small" type="number" min={1} value={m.days} onChange={(e) => reshape({ ...cal, months: cal.months.map((x, j) => (j === i ? { ...x, days: num(e.target.value, 1) } : x)) })} />
                <input className="input small" type="number" min={0} value={m.leapDays} onChange={(e) => reshape({ ...cal, months: cal.months.map((x, j) => (j === i ? { ...x, leapDays: num(e.target.value, 0) } : x)) })} />
                <RowTools onUp={() => reshape({ ...cal, months: move(cal.months, i, -1) })} onDown={() => reshape({ ...cal, months: move(cal.months, i, 1) })} onRemove={cal.months.length > 1 ? () => reshape({ ...cal, months: cal.months.filter((_, j) => j !== i) }) : undefined} />
              </div>
            ))}
          </div>
          <button type="button" className="btn" onClick={() => reshape({ ...cal, months: [...cal.months, { name: `Monat ${cal.months.length + 1}`, days: 30, leapDays: 0 }] })}>
            <Plus size={14} /> Monat
          </button>
          <label className="cal-edit-field inline">
            <span>Schaltjahre</span>
            <select className="input small" value={cal.leapRule} onChange={(e) => reshape({ ...cal, leapRule: e.target.value === 'gregorian' ? 'gregorian' : 'none' })}>
              <option value="none">Keine</option>
              <option value="gregorian">Alle 4 Jahre, nicht bei vollen Hundert, doch bei vollen Vierhundert</option>
            </select>
          </label>
        </section>

        <section>
          <h3>Wochentage</h3>
          <div className="cal-edit-list">
            {cal.weekdays.map((w, i) => (
              <div key={i} className="cal-edit-row weekdays">
                <input className="input small" value={w} onChange={(e) => setCal({ ...cal, weekdays: cal.weekdays.map((x, j) => (j === i ? e.target.value : x)) })} />
                <RowTools
                  onUp={() => setCal({ ...cal, weekdays: move(cal.weekdays, i, -1) })}
                  onDown={() => setCal({ ...cal, weekdays: move(cal.weekdays, i, 1) })}
                  onRemove={cal.weekdays.length > 1 ? () => setCal(withWeekdayOn({ ...cal, weekdays: cal.weekdays.filter((_, j) => j !== i) }, today, Math.min(todayDate.weekday, cal.weekdays.length - 2))) : undefined}
                />
              </div>
            ))}
          </div>
          <button type="button" className="btn" onClick={() => setCal({ ...cal, weekdays: [...cal.weekdays, `Tag ${cal.weekdays.length + 1}`] })}>
            <Plus size={14} /> Wochentag
          </button>
        </section>

        <section>
          <h3>Heute in der Welt</h3>
          <div className="cal-edit-today">
            <input className="input small" type="number" min={1} title="Tag" value={todayDate.day} onChange={(e) => setToday({ day: num(e.target.value, 1) })} />
            <select className="input small" value={todayDate.month} onChange={(e) => setToday({ month: Number(e.target.value) })}>
              {cal.months.map((m, i) => (
                <option key={i} value={i}>
                  {m.name}
                </option>
              ))}
            </select>
            <input
              className="input small"
              type="number"
              title="Jahr"
              value={todayDate.year - era0.offset}
              onChange={(e) => setToday({ year: Math.round(Number(e.target.value)) + era0.offset })}
            />
            <span className="muted">{era0.label}</span>
            <span className="grow" />
            <span className="muted">ist ein</span>
            <select className="input small" value={todayDate.weekday} onChange={(e) => setCal(withWeekdayOn(cal, today, Number(e.target.value)))}>
              {cal.weekdays.map((w, i) => (
                <option key={i} value={i}>
                  {w}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section>
          <h3>Zeitrechnungen</h3>
          <p className="muted small">Die erste ist die Hauptanzeige. Trage ein, welches Jahr heute in jeder Zeitrechnung ist.</p>
          <div className="cal-edit-list">
            {cal.eras.map((era, i) => (
              <div key={era.id} className="cal-edit-row eras">
                <input className="input small" placeholder="Kürzel" value={era.label} onChange={(e) => setCal({ ...cal, eras: cal.eras.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                <input
                  className="input small"
                  type="number"
                  title="Jahr heute"
                  value={todayDate.year - era.offset}
                  onChange={(e) => setCal({ ...cal, eras: cal.eras.map((x, j) => (j === i ? { ...x, offset: eraOffsetFor(todayDate.year, Math.round(Number(e.target.value))) } : x)) })}
                />
                <RowTools onUp={() => setCal({ ...cal, eras: move(cal.eras, i, -1) })} onDown={() => setCal({ ...cal, eras: move(cal.eras, i, 1) })} onRemove={() => setCal({ ...cal, eras: cal.eras.filter((_, j) => j !== i) })} />
              </div>
            ))}
          </div>
          <button type="button" className="btn" onClick={() => setCal({ ...cal, eras: [...cal.eras, { id: makeId(), label: '', offset: 0 }] })}>
            <Plus size={14} /> Zeitrechnung
          </button>
        </section>

        <section>
          <h3>Monde</h3>
          <div className="cal-edit-list">
            {cal.moons.length > 0 && (
              <div className="cal-edit-row head moons">
                <span />
                <span>Name</span>
                <span>Umlauf in Tagen</span>
                <span>Phase heute</span>
                <span />
              </div>
            )}
            {cal.moons.map((m, i) => (
              <div key={m.id} className="cal-edit-row moons">
                <input className="cal-color" type="color" value={m.color} title="Farbe" onChange={(e) => setMoon(i, { ...m, color: e.target.value })} />
                <input className="input small" value={m.name} onChange={(e) => setMoon(i, { ...m, name: e.target.value })} />
                <input
                  className="input small"
                  type="number"
                  min={1}
                  step={0.01}
                  value={Math.round((m.period / MINUTES_PER_DAY) * 100) / 100}
                  onChange={(e) => {
                    const days = Number(e.target.value);
                    if (!(days > 0)) return;
                    const phase = moonPhaseIndex(m, noon);
                    const next = { ...m, period: Math.round(days * MINUTES_PER_DAY) };
                    setMoon(i, { ...next, anchor: moonAnchorForPhase(next, noon, phase) });
                  }}
                />
                <select className="input small" value={moonPhaseIndex(m, noon)} onChange={(e) => setMoon(i, { ...m, anchor: moonAnchorForPhase(m, noon, Number(e.target.value)) })}>
                  {MOON_PHASES.map((p, k) => (
                    <option key={p} value={k}>
                      {p}
                    </option>
                  ))}
                </select>
                <RowTools onRemove={() => setCal({ ...cal, moons: cal.moons.filter((_, j) => j !== i) })} />
              </div>
            ))}
          </div>
          <button
            type="button"
            className="btn"
            onClick={() => setCal({ ...cal, moons: [...cal.moons, { id: makeId(), name: `Mond ${cal.moons.length + 1}`, period: 28 * MINUTES_PER_DAY, anchor: now, color: '#d8d2c4' }] })}
          >
            <Plus size={14} /> Mond
          </button>
        </section>
      </div>
      <div className="dialog-actions cal-edit-actions">
        <button type="button" className="btn" onClick={() => fileRef.current?.click()} title="Ersetzt diesen Kalender durch den aus Wayfarer 1 (erst mit „Übernehmen“ gespeichert)">
          <Upload size={14} /> Aus Wayfarer 1 …
        </button>
        {note && <span className="muted small">{note}</span>}
        {problem && <span className="danger-text">{problem}</span>}
        <span className="grow" />
        <button type="button" className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button type="button" className="btn primary" disabled={problem !== null} onClick={save}>
          Übernehmen
        </button>
      </div>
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
            if (r.calendar) setCal(r.calendar);
            if (r.now !== null) setNow(r.now);
            setNote(r.calendar ? 'Kalender aus Wayfarer 1 geladen – prüfen und übernehmen.' : r.now !== null ? 'Heutiger Tag aus Wayfarer 1 geladen.' : 'In dieser Datei steckt kein Kalender aus Wayfarer 1.');
          });
        }}
      />
    </Dialog>
  );
}

function RowTools({ onUp, onDown, onRemove }: { onUp?: () => void; onDown?: () => void; onRemove?: () => void }) {
  return (
    <span className="cal-row-tools">
      {onUp && (
        <button type="button" className="icon-btn" title="Nach oben" onClick={onUp}>
          <ArrowUp size={13} />
        </button>
      )}
      {onDown && (
        <button type="button" className="icon-btn" title="Nach unten" onClick={onDown}>
          <ArrowDown size={13} />
        </button>
      )}
      <button type="button" className="icon-btn" title="Entfernen" onClick={onRemove} disabled={!onRemove}>
        <X size={13} />
      </button>
    </span>
  );
}
