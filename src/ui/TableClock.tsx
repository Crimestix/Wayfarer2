/**
 * Uhr am Spieltisch: ein Zähler mit Namen und 2 bis 12 Feldern. Klick auf ein Feld füllt bis dorthin,
 * erneuter Klick auf das letzte nimmt eins zurück. Auf Wunsch füllt sie sich mit der Weltzeit von selbst.
 */
import { RotateCcw, Settings2, Trash } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MINUTES_PER_DAY } from '../domain/calendar';
import { wedgePath } from '../domain/meter';
import { changeClock, CLOCK_MAX, CLOCK_MIN, clockName, clockNextIn, getClock, isClockFull, removeClock, resetClock, type Clock } from '../domain/table';
import { formatDuration } from '../domain/travel';
import { useWorkspace } from './context';
import { Dialog } from './Menu';
import { changeTable, clickClockOnTable, tableNow } from './tableOps';

const UNITS: [string, number][] = [
  ['Minuten', 1],
  ['Stunden', 60],
  ['Tage', MINUTES_PER_DAY],
];

/** Größte Einheit, in der sich die Dauer glatt schreiben lässt. */
const unitOf = (every: number): number => (every % MINUTES_PER_DAY === 0 ? MINUTES_PER_DAY : every % 60 === 0 ? 60 : 1);

export function TableClock({ clockId }: { clockId: string }) {
  const ws = useWorkspace();
  const clock = getClock(tableNow(ws), clockId);
  const [settings, setSettings] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const isNew = clock !== undefined && clock.name === '' && clock.filled === 0;
  // Eine frisch angelegte Uhr wartet auf ihren Namen.
  useEffect(() => {
    if (isNew) nameRef.current?.focus();
    // Nur beim ersten Zeigen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!clock) return null;
  const now = ws.world.now;
  const full = isClockFull(clock);
  const next = clockNextIn(clock, now);
  const change = (patch: { name?: string; size?: number; every?: number | null }) => changeTable(ws, (t) => changeClock(t, clockId, patch, ws.world.now));
  const step = 360 / clock.size;

  return (
    <div className={`tclock tp-scroll${full ? ' full' : ''}`}>
      <div className="tclock-head">
        <input ref={nameRef} className="tclock-name" placeholder="Name der Uhr" value={clock.name} onChange={(e) => change({ name: e.target.value })} />
        <button type="button" className={`icon-btn tp-toggle${settings ? ' on' : ''}`} aria-pressed={settings} title="Felder, selbst füllen, zurücksetzen, löschen" onClick={() => setSettings(!settings)}>
          <Settings2 size={16} />
        </button>
      </div>
      <svg className="tclock-face" viewBox="0 0 100 100" role="group" aria-label={`${clockName(clock)}: ${clock.filled} von ${clock.size} Feldern`}>
        {Array.from({ length: clock.size }, (_, i) => (
          <path
            key={i}
            d={wedgePath(50, 50, 46, i * step, (i + 1) * step)}
            className={`tclock-wedge${i < clock.filled ? ' on' : ''}`}
            role="button"
            aria-label={`Feld ${i + 1}`}
            onClick={() => clickClockOnTable(ws, clockId, i + 1)}
          >
            <title>{i + 1 === clock.filled ? `Feld ${i + 1} – nochmal klicken nimmt es zurück` : `Bis Feld ${i + 1} füllen`}</title>
          </path>
        ))}
      </svg>
      <div className="tclock-state">
        <span className="tclock-count">{clock.filled} / {clock.size}</span>
        {full ? <span className="tclock-full">voll</span> : next !== null ? <span className="tclock-next">nächstes Feld in {formatDuration(next)}</span> : null}
      </div>
      {settings && (
        <div className="tclock-settings">
          <SizeField size={clock.size} onChange={(size) => change({ size })} />
          <AutoFill clock={clock} onChange={(every) => change({ every })} />
          <div className="tclock-actions">
            <button type="button" className="ghost-btn" disabled={clock.filled === 0} onClick={() => changeTable(ws, (t) => resetClock(t, clockId, ws.world.now))}>
              <RotateCcw size={13} /> Zurücksetzen
            </button>
            <button type="button" className="ghost-btn tclock-delete" onClick={() => setConfirm(true)}>
              <Trash size={13} /> Uhr löschen
            </button>
          </div>
        </div>
      )}
      {confirm && (
        <Dialog title="Uhr löschen?" onClose={() => setConfirm(false)} width={400}>
          <p className="dialog-text">„{clockName(clock)}“ verschwindet vom Tisch. Zeilen in der Mitschrift bleiben stehen.</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setConfirm(false)}>Behalten</button>
            <button type="button" className="btn danger" onClick={() => changeTable(ws, (t) => removeClock(t, clockId))}>Löschen</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/**
 * Felderzahl (2 bis 12). Getippt wird in einen eigenen Text – so sind auch Zwischenstände wie die „1“
 * von „12“ möglich; übernommen wird jede gültige Zahl sofort, beim Verlassen steht wieder die geltende da.
 */
function SizeField({ size, onChange }: { size: number; onChange: (size: number) => void }) {
  const [text, setText] = useState(String(size));
  const typed = useRef(size);
  // Ändert sich die Felderzahl von anderswo, zieht das Feld nach – nicht aber mitten im Tippen.
  useEffect(() => {
    if (typed.current !== size) {
      typed.current = size;
      setText(String(size));
    }
  }, [size]);
  const parse = (value: string): number | null => {
    const n = Number(value.trim());
    return value.trim() !== '' && Number.isInteger(n) && n >= CLOCK_MIN && n <= CLOCK_MAX ? n : null;
  };
  return (
    <label className="tclock-field">
      <span>Felder</span>
      <input
        type="number"
        className="input small tclock-num"
        min={CLOCK_MIN}
        max={CLOCK_MAX}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = parse(e.target.value);
          if (n !== null && n !== size) {
            typed.current = n;
            onChange(n);
          }
        }}
        onBlur={() => setText(String(size))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
}

/** „Füllt sich von selbst: ein Feld je N Minuten Weltzeit“. */
function AutoFill({ clock, onChange }: { clock: Clock; onChange: (every: number | null) => void }) {
  const every = clock.auto?.every ?? null;
  const [unit, setUnit] = useState(() => (every !== null ? unitOf(every) : 60));
  const [amount, setAmount] = useState(() => (every !== null ? String(every / unitOf(every)) : '1'));
  const parse = (text: string, u: number): number | null => {
    const n = Number(text.replace(',', '.'));
    return Number.isFinite(n) && n > 0 && Math.round(n * u) >= 1 ? Math.round(n * u) : null;
  };
  const apply = (text: string, u: number) => {
    const minutes = parse(text, u);
    if (minutes !== null && every !== null) onChange(minutes);
  };
  return (
    <div className="tclock-auto">
      <label className="tclock-check">
        <input type="checkbox" checked={every !== null} onChange={(e) => onChange(e.target.checked ? (parse(amount, unit) ?? 60) : null)} />
        <span>füllt sich von selbst</span>
      </label>
      {every !== null && (
        <div className="tclock-every">
          <span>ein Feld je</span>
          <input
            className="input small tclock-num"
            inputMode="decimal"
            value={amount}
            aria-label="Dauer je Feld"
            onChange={(e) => {
              setAmount(e.target.value);
              apply(e.target.value, unit);
            }}
          />
          <select
            className="input small tclock-unit"
            value={unit}
            aria-label="Einheit"
            onChange={(e) => {
              const u = Number(e.target.value);
              setUnit(u);
              apply(amount, u);
            }}
          >
            {UNITS.map(([label, m]) => (
              <option key={m} value={m}>{label}</option>
            ))}
          </select>
          <span>Weltzeit</span>
        </div>
      )}
    </div>
  );
}
