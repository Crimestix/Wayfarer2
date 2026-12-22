/**
 * Ort und Zeit auf einer Seite – alles abgeleitet aus Seiten und Karten:
 * - „Liegt in“: über welche Karten die Seite erreichbar ist (nur zeigen, der Baum bleibt).
 * - „Aufenthalt“ einer Person: stationär oder beweglich mit Tagesablauf.
 * - „Wartet bei“ und „Uhrzeit“ einer Seite der Geschichte; Szenen, die bei einer Seite warten.
 * - „Hier sind“: wer und was jetzt genau an diesem Ort ist.
 * Gerechnet wird in `domain/location` und `domain/presence`; geschrieben über `whereOps`.
 */
import { ArrowUpRight, Play, Plus, X } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import type { CalendarDef } from '../domain/calendar';
import { buildContainerIndex, liegtIn } from '../domain/location';
import { displayTitle } from '../domain/pages';
import { PIN_KIND_PLURALS } from '../domain/pinKind';
import { formatWindow, liveDays, parseClock, pinLabel, presentAt, toggleDay, weekdayShorts, whereIs, whereText } from '../domain/presence';
import { kindName, playStateLabel, storyIcon, storyKindOf } from '../domain/story';
import type { Page, PinRef, RoutineEntry, TimeWindow } from '../domain/types';
import { scenesWaitingFor, waitLabel, waitNote, waitOf, waitPageId } from '../domain/waits';
import { useApp, useWorkspace, type Point } from './context';
import { PageIcon } from './icons';
import { PinPicker } from './PinPicker';
import { NewChildInput, PlayMark } from './StoryMarks';
import { playScene } from './tableOps';
import { WaitPicker } from './WaitPicker';
import {
  addRoutineRow, changePresence, changePresenceMode, changeRoutineRow, changeWait, changeWindow, createSceneFor, removeRoutineRow, routinePlace,
} from './whereOps';

const below = (e: React.MouseEvent): Point => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: r.left, y: r.bottom + 4 };
};

// ---------------------------------------------------------------- Liegt in

const SHOWN_CHAINS = 3;

/** „Liegt in: Schänke › Hafenstadt › Nordreich“ – die nächste Stelle zuerst; mehrere Ketten nebeneinander. */
export function LiegtInLine({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const all = ws.all();
  const index = useMemo(() => buildContainerIndex(all), [all]);
  const chains = useMemo(() => liegtIn(index, page.id, (id) => ws.get(id)), [index, page.id, ws]);
  const [showAll, setShowAll] = useState(false);
  if (chains.length === 0) return null;
  const shown = showAll ? chains : chains.slice(0, SHOWN_CHAINS);
  return (
    <div className="liegt-in" title="Abgeleitet aus Pins und Flächen auf Karten – der Baum bleibt, wie er ist">
      <span className="also-label">Liegt in:</span>
      {shown.map((chain, i) => (
        <span key={chain.map((p) => p.id).join('/')} className="liegt-in-chain">
          {i > 0 && <span className="liegt-in-or">·</span>}
          {chain.map((p, j) => (
            <Fragment key={p.id}>
              {j > 0 && <span className="liegt-in-sep">›</span>}
              <button type="button" className="also-item" title={`${displayTitle(p)} öffnen`} onClick={() => app.openPage(p.id)}>
                {displayTitle(p)}
              </button>
            </Fragment>
          ))}
        </span>
      ))}
      {chains.length > SHOWN_CHAINS && !showAll && (
        <button type="button" className="also-item also-more" title="Alle zeigen" onClick={() => setShowAll(true)}>
          +{chains.length - SHOWN_CHAINS}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Wochentage und Uhrzeit

/** Wochentage zum An- und Abwählen (Kurznamen des Kalenders); keiner gewählt = jeden Tag. */
function DayChips({ days: stored, calendar, onChange }: { days: number[]; calendar: CalendarDef | null; onChange: (days: number[]) => void }) {
  const names = calendar?.weekdays ?? [];
  if (names.length === 0) return <span className="muted small" title="Ohne Kalender gibt es keine Wochentage – es gilt jeder Tag">jeden Tag</span>;
  // Nur Wochentage, die der Kalender (noch) hat; übrig gebliebene Nummern fallen beim nächsten Klick weg.
  const days = liveDays(stored, calendar);
  const shorts = weekdayShorts(names);
  return (
    <span className="day-chips" title="Keiner gewählt = jeden Tag">
      {names.map((name, i) => (
        <button key={i} type="button" className={`day-chip${days.includes(i) ? ' on' : ''}`} title={name} aria-pressed={days.includes(i)} onClick={() => onChange(toggleDay(days, i))}>
          {shorts[i]}
        </button>
      ))}
      {days.length === 0 && <span className="muted small day-chips-all">jeden Tag</span>}
    </span>
  );
}

/** Von – bis als Uhrzeiten; nur brauchbare Zeiten werden übernommen. */
function TimeRange({ from, to, onChange }: { from: string; to: string; onChange: (patch: Partial<TimeWindow>) => void }) {
  const field = (value: string, key: 'from' | 'to', label: string) => (
    <input
      type="time"
      className="input small time-input"
      aria-label={label}
      value={value}
      onChange={(e) => {
        if (parseClock(e.target.value) !== null) onChange({ [key]: e.target.value });
      }}
    />
  );
  return (
    <span className="time-range">
      {field(from, 'from', 'von')}
      <span className="muted">–</span>
      {field(to, 'to', 'bis')}
    </span>
  );
}

// ---------------------------------------------------------------- Aufenthalt

/** „Aufenthalt“ einer Person: stationär oder beweglich mit Tagesablauf – und wo sie jetzt ist. */
export function PresenceSection({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const all = ws.all();
  const world = ws.world;
  const presence = page.presence;
  const now = useMemo(() => whereText(whereIs(page, world, all), (id) => ws.get(id)), [page, world, all, ws]);
  if (presence === null) return null;
  const setAside = presence.mode === 'stationary' ? (presence.setAside?.length ?? 0) : 0;
  return (
    <section className="presence-top">
      <div className="presence-head">
        <span className="also-label">Aufenthalt:</span>
        <div className="btn-group">
          <button type="button" className={`btn${presence.mode === 'stationary' ? ' on' : ''}`} title="Dort, wo die Pins dieser Seite auf Karten stehen" onClick={() => changePresenceMode(app, page.id, 'stationary')}>
            Stationär
          </button>
          <button type="button" className={`btn${presence.mode === 'moving' ? ' on' : ''}`} title="Nach Tagesablauf: Wochentage, Uhrzeit, Ort" onClick={() => changePresenceMode(app, page.id, 'moving')}>
            Beweglich
          </button>
        </div>
        {now !== null && <span className="presence-now">jetzt: {now}</span>}
        {setAside > 0 && (
          <span className="muted small" title="Kommt mit „Beweglich“ wieder">
            Tagesablauf beiseitegelegt ({setAside} {setAside === 1 ? 'Zeile' : 'Zeilen'})
          </span>
        )}
        <button type="button" className="ghost-btn presence-remove" title="Aufenthalt entfernen – die Seite gilt dann nicht mehr als Person" onClick={() => changePresence(app, page.id, null)}>
          <X size={13} /> Entfernen
        </button>
      </div>
      {presence.mode === 'moving' && (
        <div className="routine">
          {presence.routine.map((e) => (
            <RoutineRow key={e.id} page={page} entry={e} calendar={world.calendar} />
          ))}
          <button type="button" className="ghost-btn routine-add" onClick={() => addRoutineRow(app, page.id)}>
            <Plus size={14} /> Zeile
          </button>
          <p className="pin-help">Die erste passende Zeile gilt; passt keine, ist die Person unterwegs. Liegt „bis“ vor „von“, geht die Zeile über Mitternacht.</p>
        </div>
      )}
    </section>
  );
}

function RoutineRow({ page, entry, calendar }: { page: Page; entry: RoutineEntry; calendar: CalendarDef | null }) {
  const app = useApp();
  const ws = useWorkspace();
  const [pickAt, setPickAt] = useState<Point | null>(null);
  const ref: PinRef | null = entry.placePinId !== '' ? { mapPageId: entry.mapPageId, mapTabId: entry.mapTabId, pinId: entry.placePinId } : null;
  const label = ref ? pinLabel(ref, (id) => ws.get(id)) : null;
  const set = (patch: Partial<Omit<RoutineEntry, 'id'>>) => changeRoutineRow(app, page.id, entry.id, patch);
  return (
    <div className="routine-row">
      <DayChips days={entry.days} calendar={calendar} onChange={(days) => set({ days })} />
      <TimeRange from={entry.from} to={entry.to} onChange={set} />
      <button type="button" className={`also-item routine-place${ref === null ? ' also-edit' : ''}`} title="Ort wählen: ein Pin auf einer Karte" onClick={(e) => setPickAt(below(e))}>
        {ref === null ? 'Ort wählen' : (label ?? 'Ort nicht mehr auf der Karte')}
      </button>
      <button type="button" className="icon-btn" title="Zeile entfernen" onClick={() => removeRoutineRow(app, page.id, entry.id)}>
        <X size={14} />
      </button>
      {pickAt && <PinPicker at={pickAt} current={ref} onPick={(r) => set(routinePlace(r))} onClose={() => setPickAt(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- Wo eine Szene wartet

const DEFAULT_WINDOW: TimeWindow = { days: [], from: '08:00', to: '18:00' };

/** Knopf mit dem Namen dessen, bei dem die Seite wartet („überall“, als Satz „wartet überall“) – ein Klick
 * öffnet die Auswahl. */
export function WaitButton({ page, className, sentence = false }: { page: Page; className: string; sentence?: boolean }) {
  const app = useApp();
  const ws = useWorkspace();
  const [pickAt, setPickAt] = useState<Point | null>(null);
  const wait = waitOf(page);
  const name = wait ? waitLabel(wait, (id) => ws.get(id)) ?? 'gibt es nicht mehr' : 'überall';
  const label = sentence ? (wait ? `wartet bei: ${name}` : 'wartet überall') : name;
  return (
    <>
      <button type="button" className={className} title="Wo wartet die Szene? Ort oder Person wählen" onClick={(e) => setPickAt(below(e))}>
        {label}
      </button>
      {pickAt && <WaitPicker at={pickAt} current={wait} onPick={(w) => changeWait(app, page.id, w)} onClose={() => setPickAt(null)} />}
    </>
  );
}

/**
 * „Wartet bei: Mühle · Uhrzeit: 14:00–16:00“ unter dem Titel einer Seite der Geschichte, darunter ein Satz, wann sie
 * sich am Spieltisch meldet. Akte und Kapitel zeigen das nur, wenn dort etwas gesetzt ist – sie sind zum Sortieren da.
 */
export function WaitRow({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const [editing, setEditing] = useState(false);
  const get = (id: string) => ws.get(id);
  const wait = waitOf(page);
  const win = page.window;
  const kind = storyKindOf(page);
  if ((kind === 'act' || kind === 'chapter') && wait === null && win === null) return null;
  const targetId = wait ? waitPageId(wait, get) : null;
  const open = () => {
    if (targetId !== null) app.openPage(targetId);
    else if (wait?.kind === 'pin') app.openPage(wait.pin.mapPageId, { tabId: wait.pin.mapTabId });
  };
  return (
    <div className="story-where">
      <span className="story-where-part">
        <span className="also-label">Wartet bei:</span>
        <WaitButton page={page} className={`also-item${wait ? '' : ' also-edit'}`} />
        {wait && waitLabel(wait, get) !== null && (
          <button type="button" className="icon-btn small" title={targetId !== null ? 'Seite öffnen' : 'Karte öffnen'} onClick={open}>
            <ArrowUpRight size={13} />
          </button>
        )}
        {wait && (
          <button type="button" className="icon-btn small" title="Entfernen – die Szene wartet dann überall" onClick={() => changeWait(app, page.id, null)}>
            <X size={13} />
          </button>
        )}
      </span>
      <span className="story-where-part">
        {win ? (
          <>
            <span className="also-label">Uhrzeit:</span>
            <button type="button" className="also-item" title="Uhrzeit ändern" onClick={() => setEditing(!editing)}>
              {formatWindow(win, ws.world.calendar)}
            </button>
            <button type="button" className="icon-btn small" title="Uhrzeit entfernen – die Szene passt dann immer" onClick={() => {
              setEditing(false);
              changeWindow(app, page.id, null);
            }}>
              <X size={13} />
            </button>
          </>
        ) : (
          <button type="button" className="also-item also-edit" title="Wochentage und Uhrzeit, zu denen die Szene passt" onClick={() => {
            changeWindow(app, page.id, DEFAULT_WINDOW);
            setEditing(true);
          }}>
            Uhrzeit festlegen
          </button>
        )}
      </span>
      {win && editing && (
        <div className="story-window-edit">
          <DayChips days={win.days} calendar={ws.world.calendar} onChange={(days) => changeWindow(app, page.id, { ...win, days })} />
          <TimeRange from={win.from} to={win.to} onChange={(patch) => changeWindow(app, page.id, { ...win, ...patch })} />
        </div>
      )}
      <p className="story-where-note">{waitNote(page, get, kindName(ws.story.kindNames, 'scene'))}</p>
    </div>
  );
}

/**
 * Szenen, die bei dieser Seite warten (Ort, Person): ansehen, am Spieltisch gleich spielen, neue anlegen. Ohne Szenen
 * erst sichtbar, wenn eine angelegt werden soll (`adding`).
 */
export function WaitingScenes({ page, adding, onAdding }: { page: Page; adding: boolean; onAdding: (adding: boolean) => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const all = ws.all();
  const scenes = useMemo(() => scenesWaitingFor(page.id, all, (id) => ws.get(id)), [page.id, all, ws]);
  const name = kindName(ws.story.kindNames, 'scene');
  if (scenes.length === 0 && !adding) return null;
  return (
    <section className="mentioned waiting-scenes">
      <div className="mentioned-title">Szenen, die hier warten</div>
      {scenes.map((s) => (
        <div key={s.id} className={`waiting-scene${s.playState ? ' is-done' : ''}`}>
          <button type="button" className="waiting-scene-open" title={playStateLabel(s.playState)} onClick={() => app.openPage(s.id)}>
            {s.playState ? <PlayMark state={s.playState} /> : <PageIcon name={storyIcon(s)} size={14} />}
            <span className="waiting-scene-title">{displayTitle(s)}</span>
            <span className="waiting-scene-note">{s.window ? formatWindow(s.window, ws.world.calendar) : s.summary.trim()}</span>
          </button>
          {app.playing && ws.table.desk.scene !== s.id && (
            <button type="button" className="icon-btn" title="Diese Szene spielen" onClick={() => playScene(ws, s.id)}>
              <Play size={14} />
            </button>
          )}
        </div>
      ))}
      {adding ? (
        <NewChildInput placeholder={`Titel – ${name}`} onCreate={(title) => createSceneFor(app, page.id, title)} onDone={() => onAdding(false)} />
      ) : (
        <button type="button" className="ghost-btn page-events-add" onClick={() => onAdding(true)}>
          <Plus size={14} /> {name} anlegen
        </button>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Hier sind

/**
 * „Hier sind“: Personen, Orte, Ereignisse und Sachen, die jetzt genau an diesem Ort sind (Regel: `domain/presence`;
 * gruppiert nach derselben Art wie die Pins, mit denselben Namen).
 */
export function HereSection({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const all = ws.all();
  const world = ws.world;
  const events = ws.events;
  const here = useMemo(() => presentAt(page.id, world, all, events), [page.id, world, all, events]);
  const groups: [string, Page[]][] = [
    [PIN_KIND_PLURALS.person, here.people],
    [PIN_KIND_PLURALS.place, here.places],
    [PIN_KIND_PLURALS.event, here.events],
    [PIN_KIND_PLURALS.thing, here.things],
  ];
  if (groups.every(([, list]) => list.length === 0)) return null;
  return (
    <section className="mentioned here-section">
      <div className="mentioned-title">Hier sind</div>
      {groups.map(([name, list]) =>
        list.length === 0 ? null : (
          <div key={name} className="story-involved-row">
            <div className="here-group">{name}</div>
            <div className="mentioned-list">
              {list.map((p) => (
                <button key={p.id} type="button" className="mentioned-item" onClick={() => app.openPage(p.id)}>
                  <PageIcon name={storyIcon(p)} size={14} /> {displayTitle(p)}
                </button>
              ))}
            </div>
          </div>
        ),
      )}
    </section>
  );
}
