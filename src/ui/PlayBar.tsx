/** Kopfleiste beim Leiten (wie in Wayfarer 1): Datum, Uhrzeit, Monde, Zeit vergehen lassen, Ort der Gruppe, Session. */
import { ArrowLeftRight, ChevronDown, Hourglass, MapPin, Undo2 } from 'lucide-react';
import { useState } from 'react';
import {
  advanceTo,
  formatClock,
  formatDate,
  formatYear,
  fromTime,
  MINUTES_PER_DAY,
  nextTimeOfDay,
  undoAdvance,
} from '../domain/calendar';
import { displayTitle } from '../domain/pages';
import { getSession, resumableSessionId, runningSession } from '../domain/sessions';
import { ancestors } from '../domain/tree';
import { useApp, useWorkspace, type Point } from './context';
import { PageSearch } from './Home';
import { Dialog, Menu, type MenuEntry } from './Menu';
import { MoonGlyph } from './MoonGlyph';
import type { Workspace } from '../storage/workspace';
import { beginSession, continueSession, finishSession, passWorld } from './tableOps';

export function PlayBar() {
  const ws = useWorkspace();
  const app = useApp();
  const world = ws.world;
  const cal = world.calendar;
  const now = world.now;
  const [timeMenu, setTimeMenu] = useState<Point | null>(null);
  const [durationOpen, setDurationOpen] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [sessionMenu, setSessionMenu] = useState<Point | null>(null);

  // Session: beginnen, beenden, fortsetzen – wie der Knopf in der Kopfleiste von Wayfarer 1.
  const session = runningSession(ws.log);
  const resumable = getSession(ws.log, resumableSessionId(ws.log));
  const startSessionNow = () => {
    const started = beginSession(ws);
    if (started) app.notify({ text: `Session ${started.number} hat begonnen. Die Mitschrift beginnt neu.` });
    // Ist die Mitschrift offen, kann gleich weitergetippt werden (das Menü ist dann schon zu).
    window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('.tlog-input')?.focus(), 0);
  };
  const sessionEntries: MenuEntry[] = [
    ...(session
      ? [{
          label: `Session ${session.number} beenden`,
          onSelect: () => {
            const ended = finishSession(ws);
            if (ended) app.notify({ text: `Session ${ended.session.number} beendet.`, undo: ended.undo });
          },
        }]
      : []),
    { label: 'Neue Session beginnen', onSelect: startSessionNow },
    ...(resumable ? [{ label: `Session ${resumable.number} fortsetzen`, onSelect: () => continueSession(ws, resumable.id) }] : []),
  ];

  const pass = (minutes: number, label?: string) => passTime(ws, minutes, label);

  const placePage = world.placeId ? ws.get(world.placeId) : undefined;
  const place = placePage && placePage.deletedAt === null ? placePage : undefined;
  const parent = place ? ancestors(ws.tree(), place.id)[0] : undefined;

  const timeEntries = timePassEntries(ws, () => setDurationOpen(true));

  const date = cal ? fromTime(cal, now) : null;
  const secondEra = cal?.eras[1];

  return (
    <div className="playbar">
      <div className="play-cell">
        {cal && date ? (
          <>
            <div>
              <div className="play-date">{formatDate(cal, date)}</div>
              <div className="play-sub">
                {cal.weekdays[date.weekday] ?? ''}
                {secondEra && ` · ${formatYear(cal, date.year, secondEra)}`}
              </div>
            </div>
            <div className="play-clock">{formatClock(now)}</div>
            {cal.moons.length > 0 && (
              <div className="play-moons">
                {cal.moons.map((m) => (
                  <MoonGlyph key={m.id} moon={m} time={now} />
                ))}
              </div>
            )}
          </>
        ) : (
          <div title="Noch kein Kalender – beim Vorbereiten unter „Kalender“ anlegen">
            <div className="play-clock">{formatClock(now)}</div>
            {/* Kurz gehalten: der lange Satz nähme bei 1280 Breite dem Ort der Gruppe den Platz. */}
            <div className="play-sub">Noch kein Kalender</div>
          </div>
        )}
      </div>

      <div className="play-cell">
        <div className="btn-group">
          <button type="button" className="btn" title="10 Minuten vergehen lassen" onClick={() => pass(10)}>
            +10 Min.
          </button>
          <button type="button" className="btn" title="1 Stunde vergehen lassen" onClick={() => pass(60)}>
            +1 Std.
          </button>
          <button
            type="button"
            className="btn"
            title="Rast, bis zum Morgen, andere Dauer …"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setTimeMenu({ x: r.left, y: r.bottom + 4 });
            }}
          >
            <Hourglass size={14} /> Zeit <ChevronDown size={14} />
          </button>
          <button
            type="button"
            className="btn"
            title="Letzten Zeitsprung zurücknehmen"
            disabled={world.previousNow === null}
            onClick={() => ws.setWorld(undoAdvance(ws.world))}
          >
            <Undo2 size={15} />
          </button>
        </div>
      </div>

      <div className="play-cell play-cell-grow">
        <button
          type="button"
          className="play-place"
          title={place ? `${displayTitle(place)} öffnen` : 'Ort der Gruppe festlegen'}
          onClick={() => (place ? app.openPage(place.id) : setPlaceOpen(true))}
        >
          <MapPin size={19} />
          <span className="play-place-text">
            <span className="play-place-name">{place ? displayTitle(place) : 'Aufenthaltsort offen'}</span>
            <span className="play-sub">{place ? (parent ? displayTitle(parent) : 'Aufenthaltsort der Gruppe') : 'Ort der Gruppe festlegen'}</span>
          </span>
        </button>
        {place && (
          <button type="button" className="icon-btn" title="Ort der Gruppe wechseln" onClick={() => setPlaceOpen(true)}>
            <ArrowLeftRight size={15} />
          </button>
        )}
      </div>

      <div className="play-cell play-cell-session">
        <button
          type="button"
          className={`play-session${session ? ' running' : ''}`}
          title={session ? `Session ${session.number} läuft` : 'Keine Session läuft'}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setSessionMenu({ x: Math.max(8, r.right - 220), y: r.bottom + 4 });
          }}
        >
          {session ? `Session ${session.number}` : 'Keine Session'} <ChevronDown size={14} />
        </button>
      </div>

      {sessionMenu && <Menu at={sessionMenu} entries={sessionEntries} onClose={() => setSessionMenu(null)} />}
      {timeMenu && <Menu at={timeMenu} entries={timeEntries} onClose={() => setTimeMenu(null)} />}
      {durationOpen && <DurationDialog onPass={(minutes) => pass(minutes)} onClose={() => setDurationOpen(false)} />}
      {placeOpen && (
        <Dialog title="Aufenthaltsort der Gruppe" onClose={() => setPlaceOpen(false)} width={460}>
          <PageSearch
            autoFocus
            placeholder="Seite suchen …"
            exclude={place ? [place.id] : []}
            onPick={(p) => {
              ws.setWorld({ ...ws.world, placeId: p.id });
              setPlaceOpen(false);
            }}
          />
          <div className="dialog-actions">
            {place && (
              <button type="button" className="btn" onClick={() => { ws.setWorld({ ...ws.world, placeId: null }); setPlaceOpen(false); }}>
                Ort entfernen
              </button>
            )}
            <button type="button" className="btn primary" onClick={() => setPlaceOpen(false)}>
              Schließen
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** Die Mitschrift und die Uhren des Tisches hören auf die Welt (siehe `watchWorld`); hier wird nur der Anlass genannt. */
export function passTime(ws: Workspace, minutes: number, label?: string): void {
  passWorld(ws, advanceTo(ws.world, ws.world.now + minutes), label);
}

/**
 * Einträge „Zeit vergehen lassen“: Rasten, bis zu einer Tageszeit, ein Tag, andere Dauer – in der Kopfleiste und im
 * Rechtsklick-Menü der Karte am Spieltisch. `quick`: davor noch +10 Minuten und +1 Stunde (die Kopfleiste hat dafür Knöpfe).
 */
export function timePassEntries(ws: Workspace, openDuration: () => void, opts: { quick?: boolean } = {}): MenuEntry[] {
  const go = (to: number, label?: string) => passWorld(ws, advanceTo(ws.world, to), label);
  const pass = (minutes: number, label?: string) => passTime(ws, minutes, label);
  return [
    ...(opts.quick
      ? ([
          { label: '10 Minuten', onSelect: () => pass(10) },
          { label: '1 Stunde', onSelect: () => pass(60) },
          'separator',
        ] satisfies MenuEntry[])
      : []),
    { label: 'Kurze Rast · 1 Stunde', onSelect: () => pass(60, 'Kurze Rast') },
    { label: 'Lange Rast · 8 Stunden', onSelect: () => pass(8 * 60, 'Lange Rast') },
    'separator',
    { label: 'Bis zum Morgen · 06:00', onSelect: () => go(nextTimeOfDay(ws.world.now, 6), 'Bis zum Morgen') },
    { label: 'Bis zum Mittag · 12:00', onSelect: () => go(nextTimeOfDay(ws.world.now, 12), 'Bis zum Mittag') },
    { label: 'Bis zum Abend · 18:00', onSelect: () => go(nextTimeOfDay(ws.world.now, 18), 'Bis zum Abend') },
    { label: 'Einen ganzen Tag', onSelect: () => pass(MINUTES_PER_DAY) },
    'separator',
    { label: 'Andere Dauer …', onSelect: openDuration },
  ];
}

const UNITS: [string, number][] = [
  ['Minuten', 1],
  ['Stunden', 60],
  ['Tage', MINUTES_PER_DAY],
];

export function DurationDialog({ onPass, onClose }: { onPass: (minutes: number) => void; onClose: () => void }) {
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState(60);
  const n = Number(amount.replace(',', '.'));
  const valid = Number.isFinite(n) && n > 0;
  const submit = () => {
    if (!valid) return;
    onPass(Math.round(n * unit));
    onClose();
  };
  return (
    <Dialog title="Zeit vergehen lassen" onClose={onClose} width={380}>
      <form
        className="duration-row"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input className="input" inputMode="decimal" value={amount} autoFocus onChange={(e) => setAmount(e.target.value)} />
        <select className="input" value={unit} onChange={(e) => setUnit(Number(e.target.value))}>
          {UNITS.map(([label, m]) => (
            <option key={m} value={m}>
              {label}
            </option>
          ))}
        </select>
      </form>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button type="button" className="btn primary" disabled={!valid} onClick={submit}>
          Vergehen lassen
        </button>
      </div>
    </Dialog>
  );
}
