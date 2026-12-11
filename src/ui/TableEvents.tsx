/**
 * „Anstehende Ereignisse“ am Spieltisch: was am Ort der Gruppe gerade läuft und in den nächsten Tagen beginnt.
 * Es sind dieselben Einträge wie im Kalender – hier wird nichts eigens gepflegt. Die Fläche folgt der Weltzeit
 * und dem Ort der Gruppe; wie weit die Vorschau reicht, stellt man an ihr selbst ein.
 */
import { MapPin, Pencil, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { dayIndexOf, formatLongDate, type CalendarDef } from '../domain/calendar';
import { AGENDA_ROWS, agenda, eventTitle, limitAgenda, newEvent, repeatText, type AgendaItem, type WorldEvent } from '../domain/events';
import { displayTitle, makeId } from '../domain/pages';
import { setUpcoming, UPCOMING_MAX_DAYS } from '../domain/table';
import { isInside } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { EventDialog } from './EventDialog';
import { PageIcon } from './icons';
import { changeTable, tableNow } from './tableOps';
import { storyIcon } from '../domain/story';

export function TableEvents() {
  const ws = useWorkspace();
  const cal = ws.world.calendar;
  const [open, setOpen] = useState<WorldEvent | null>(null);
  if (!cal) {
    return (
      <div className="tev tp-scroll">
        <p className="tp-hint">Noch gibt es keinen Kalender. Lege ihn beim Vorbereiten unter „Kalender“ an – dann stehen hier die Ereignisse der Welt.</p>
      </div>
    );
  }
  return (
    <>
      <Agenda cal={cal} onOpen={setOpen} />
      {open && <EventDialog key={open.id} event={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Agenda({ cal, onOpen }: { cal: CalendarDef; onOpen: (e: WorldEvent) => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const view = tableNow(ws).upcoming;
  const events = ws.events;
  const now = ws.world.now;
  const placeId = ws.world.placeId;
  const tree = ws.tree();
  const full = useMemo(
    () => agenda(cal, events, now, view.days, placeId, (place, ancestor) => isInside(tree, place, ancestor), view.elsewhere),
    [cal, events, now, view.days, view.elsewhere, placeId, tree],
  );
  // Gezeichnet werden höchstens AGENDA_ROWS Zeilen; der Rest kommt auf Wunsch (gilt, solange die Fläche offen ist).
  const [showAll, setShowAll] = useState(false);
  const { agenda: data, left } = useMemo(() => (showAll ? { agenda: full, left: 0 } : limitAgenda(full, AGENDA_ROWS)), [full, showAll]);
  const alive = (id: string | null): Page | undefined => {
    const p = id ? ws.get(id) : undefined;
    return p && p.deletedAt === null ? p : undefined;
  };
  const place = alive(placeId);
  const empty = data.running.length === 0 && data.days.length === 0;
  const reach = view.days === 0 ? 'Heute' : view.days === 1 ? 'Bis morgen' : `In den nächsten ${view.days} Tagen`;

  const row = (item: AgendaItem) => {
    const e = item.occurrence.event;
    const page = alive(e.pageId);
    const where = e.placeId !== null && e.placeId !== placeId ? alive(e.placeId) : undefined;
    // Der Ort ist eingetragen, seine Seite gibt es aber nicht mehr (endgültig gelöscht).
    const lost = e.placeId !== null && ws.get(e.placeId) === undefined;
    const details = [item.detail, where ? `in ${displayTitle(where)}` : lost ? 'Ort fehlt' : '', repeatText(cal, e)].filter((t) => t !== '').join(' · ');
    return (
      <div key={`${e.id}:${item.occurrence.start}`} className={`tev-row${item.here ? '' : ' elsewhere'}`}>
        <span className="tev-clock">{item.clock}</span>
        <button
          type="button"
          className="tev-main"
          title={page ? `${displayTitle(page)} auf den Tisch legen` : e.note.trim() || 'Ereignis ansehen und ändern'}
          onClick={() => (page ? app.openPage(page.id) : onOpen(e))}
        >
          <span className={`tev-title${page ? ' linked' : ''}`}>
            {page && <PageIcon name={storyIcon(page)} size={13} />} {eventTitle(e)}
          </span>
          {details !== '' && <span className="tev-details">{details}</span>}
        </button>
        <span className="tev-tools">
          <button type="button" title="Ereignis ansehen und ändern" aria-label={`${eventTitle(e)} ändern`} onClick={() => onOpen(e)}>
            <Pencil size={13} />
          </button>
        </span>
      </div>
    );
  };

  return (
    <div className="tev">
      <div className="tev-head">
        <span className="tev-place" title="Ort der Gruppe – er wird in der Kopfleiste gesetzt">
          <MapPin size={13} /> {place ? displayTitle(place) : 'Gruppe ohne Ort'}
        </span>
        <DaysField days={view.days} onChange={(days) => changeTable(ws, (t) => setUpcoming(t, { days }))} />
        <label className="tev-check" title="Auch zeigen, was an anderen Orten läuft und ansteht – mit dem Ort dabei">
          <input type="checkbox" checked={view.elsewhere} onChange={(ev) => changeTable(ws, (t) => setUpcoming(t, { elsewhere: ev.target.checked }))} />
          <span>auch andere Orte</span>
        </label>
        <button type="button" className="icon-btn tev-add" title="Neues Ereignis im Kalender" onClick={() => onOpen(newEvent(makeId(), dayIndexOf(now)))}>
          <Plus size={16} />
        </button>
      </div>
      <div className="tev-list">
        {data.running.length > 0 && (
          <section className="tev-group">
            <div className="tev-day running">Läuft gerade</div>
            {data.running.map(row)}
          </section>
        )}
        {data.days.map((d) => (
          <section key={d.day} className="tev-group">
            <div className="tev-day">
              <span className="tev-rel">{d.label}</span> · {formatLongDate(cal, d.day)}
            </div>
            {d.items.map(row)}
          </section>
        ))}
        {left > 0 && (
          <p className="tev-more">
            {left === 1 ? 'Eine weitere Zeile' : `${left} weitere Zeilen`} in dieser Vorschau.{' '}
            <button type="button" className="tev-link" onClick={() => setShowAll(true)}>
              Alle zeigen
            </button>
          </p>
        )}
        {empty && (
          <p className="tp-hint">
            {events.length === 0
              ? 'Noch keine Ereignisse. Mit dem Plus entsteht eines – es steht dann auch im Kalender.'
              : `${reach} steht ${view.elsewhere ? '' : 'hier '}nichts an.`}
          </p>
        )}
        {placeId === null && !view.elsewhere && events.length > 0 && <p className="tev-note">Die Gruppe hat keinen Ort. Zu sehen sind nur Ereignisse ohne Ort.</p>}
        {data.hidden > 0 && (
          <p className="tev-note">
            {data.hidden === 1 ? 'Ein weiteres Ereignis an einem anderen Ort.' : `${data.hidden} weitere Ereignisse an anderen Orten.`}{' '}
            <button type="button" className="tev-link" onClick={() => changeTable(ws, (t) => setUpcoming(t, { elsewhere: true }))}>
              Zeigen
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Vorschau in Tagen. Getippt wird in einen eigenen Text, damit auch Zwischenstände möglich sind; jede gültige
 * Zahl gilt sofort, beim Verlassen steht wieder die geltende da.
 */
function DaysField({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  const [text, setText] = useState(String(days));
  const typed = useRef(days);
  useEffect(() => {
    if (typed.current !== days) {
      typed.current = days;
      setText(String(days));
    }
  }, [days]);
  const parse = (value: string): number | null => {
    const n = Number(value.trim());
    return value.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= UPCOMING_MAX_DAYS ? n : null;
  };
  return (
    <label className="tev-days" title="Wie viele Tage voraus die Fläche zeigt (0 = nur heute)">
      <span>Vorschau</span>
      <input
        type="number"
        className="input small tev-num"
        min={0}
        max={UPCOMING_MAX_DAYS}
        value={text}
        aria-label="Vorschau in Tagen"
        onChange={(e) => {
          setText(e.target.value);
          const n = parse(e.target.value);
          if (n !== null && n !== days) {
            typed.current = n;
            onChange(n);
          }
        }}
        onBlur={() => setText(String(days))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <span>{days === 1 ? 'Tag' : 'Tage'}</span>
    </label>
  );
}
