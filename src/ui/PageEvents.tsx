/** „Ereignisse“ unter einer Seite: was dort stattfindet oder auf sie verweist – dieselben Einträge wie im Kalender. */
import { CalendarDays, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { dayIndexOf } from '../domain/calendar';
import { eventTitle, eventWhen, eventsOfPage, occurrenceText, repeatText, type WorldEvent } from '../domain/events';
import { displayTitle } from '../domain/pages';
import type { Page } from '../domain/types';
import { useWorkspace } from './context';

export function PageEvents({ page, onOpen, onAdd }: { page: Page; onOpen: (e: WorldEvent) => void; onAdd: () => void }) {
  const ws = useWorkspace();
  const cal = ws.world.calendar;
  const events = ws.events;
  const list = useMemo(() => eventsOfPage(events, page.id), [events, page.id]);
  if (!cal || list.length === 0) return null;
  const today = dayIndexOf(ws.world.now);
  return (
    <section className="mentioned page-events">
      <div className="mentioned-title">Ereignisse</div>
      <div className="page-events-list">
        {list.map((e) => {
          const when = eventWhen(cal, e, today);
          const place = e.placeId === page.id ? undefined : ws.get(e.placeId);
          const details = [occurrenceText(cal, when.occurrence), repeatText(cal, e), when.past ? 'vorbei' : '', e.placeId === page.id ? 'findet hier statt' : place ? displayTitle(place) : '']
            .filter((t) => t !== '')
            .join(' · ');
          return (
            <button key={e.id} type="button" className={`page-event${when.past ? ' past' : ''}`} title="Ereignis ansehen und ändern" onClick={() => onOpen(e)}>
              <CalendarDays size={14} />
              <span className="page-event-title">{eventTitle(e)}</span>
              <span className="page-event-details">{details}</span>
            </button>
          );
        })}
      </div>
      <button type="button" className="ghost-btn page-events-add" onClick={onAdd}>
        <Plus size={14} /> Ereignis hinzufügen
      </button>
    </section>
  );
}
