/**
 * Ein Ereignis des Kalenders ansehen und ändern. Jede Änderung ist sofort gespeichert; ein neues Ereignis
 * entsteht mit der ersten Eingabe, gleich welcher – ein Titel ist nicht nötig. Nur ein unberührtes Fenster
 * hinterlässt nichts. Dasselbe Fenster dient dem Kalender und den Seiten.
 */
import { FilePlus2, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatClock, fromDayIndex, monthLength, primaryEra, type CalendarDef } from '../domain/calendar';
import {
  REPEAT_LABELS,
  addEvent,
  changeEvent,
  cleanEvent,
  clockToMinute,
  dayOfDate,
  eventPageDraft,
  eventTitle,
  getEvent,
  linkEventPage,
  removeEvent,
  restoreEvent,
  sameDateNextYear,
  type EventRepeat,
  type WorldEvent,
} from '../domain/events';
import { displayTitle } from '../domain/pages';
import { useApp, useWorkspace } from './context';
import { PageSearch } from './Home';
import { PageIcon } from './icons';
import { Dialog } from './Menu';
import { storyIcon } from '../domain/story';

const REPEAT_ORDER: EventRepeat[] = ['none', 'week', 'month', 'year'];

export function EventDialog({ event: initial, onClose }: { event: WorldEvent; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const cal = ws.world.calendar;
  const [draft, setDraft] = useState(initial);
  const wasNew = useRef(getEvent(ws.events, initial.id) === undefined);
  const stored = getEvent(ws.events, initial.id);
  const event = stored ?? draft;
  if (!cal) return null;

  const change = (patch: Partial<Omit<WorldEvent, 'id'>>) => {
    if (stored) return ws.setEvents(changeEvent(ws.events, event.id, patch));
    const next = cleanEvent({ ...draft, ...patch });
    setDraft(next);
    // Gespeichert wird mit der ersten Eingabe – auch Ort, Uhrzeit, Dauer oder Wiederholung allein gehen nie verloren.
    ws.setEvents(addEvent(ws.events, next));
  };

  const remove = () => {
    const index = ws.events.findIndex((e) => e.id === event.id);
    ws.setEvents(removeEvent(ws.events, event.id));
    onClose();
    app.notify({ text: `Ereignis „${eventTitle(event)}“ gelöscht.`, undo: () => ws.setEvents(restoreEvent(ws.events, event, index)) });
  };

  const openPage = (id: string) => {
    onClose();
    app.openPage(id);
  };

  /** Die eigene Seite des Ereignisses: gleicher Titel, unter dem Ort, mit dem Ereignis verbunden. */
  const createPage = () => {
    const plan = eventPageDraft(event);
    const parent = plan.parentId ? ws.tree().get(plan.parentId) : undefined;
    const page = app.createPage({ parentId: parent && !parent.isTemplate && !parent.story ? parent.id : null, section: 'world', title: plan.title, open: false });
    ws.setEvents(linkEventPage(addEvent(ws.events, event), event.id, page.id));
    app.notify({ text: `Seite „${displayTitle(page)}“ angelegt und mit dem Ereignis verbunden.` });
  };

  const samePage = event.pageId !== null && event.placeId === null ? ws.tree().get(event.pageId) : undefined;

  return (
    <Dialog title={wasNew.current ? 'Neues Ereignis' : 'Ereignis'} onClose={onClose} width={620}>
      <div className="ev-form">
        <input
          className="input ev-title"
          placeholder="Titel des Ereignisses"
          value={event.title}
          autoFocus={wasNew.current}
          onChange={(e) => change({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onClose();
          }}
        />

        <div className="ev-row">
          <span className="ev-label">Beginn</span>
          <div className="ev-fields">
            <DateFields cal={cal} day={event.day} onChange={(day) => change({ day })} />
          </div>
        </div>

        <div className="ev-row">
          <span className="ev-label">Uhrzeit</span>
          <div className="ev-fields">
            <input
              className="input small ev-time"
              type="time"
              title="Leer lassen für ein ganztägiges Ereignis"
              value={event.minute === null ? '' : formatClock(event.minute)}
              onChange={(e) => change({ minute: clockToMinute(e.target.value) })}
            />
            {event.minute === null ? (
              <span className="muted small">ganztägig</span>
            ) : (
              <button type="button" className="ghost-btn" onClick={() => change({ minute: null })}>
                ganztägig
              </button>
            )}
          </div>
        </div>

        <div className="ev-row">
          <span className="ev-label">Dauer</span>
          <div className="ev-fields">
            <NumberField value={event.days} min={1} title="Dauer in Tagen" onCommit={(days) => change({ days })} />
            <span className="muted small">{event.days === 1 ? 'Tag' : 'Tage'}</span>
          </div>
        </div>

        <div className="ev-row">
          <span className="ev-label">Wiederholung</span>
          <div className="ev-fields">
            <select className="input small ev-select" value={event.repeat} onChange={(e) => change({ repeat: REPEAT_ORDER.find((r) => r === e.target.value) ?? 'none' })}>
              {REPEAT_ORDER.map((r) => (
                <option key={r} value={r}>
                  {REPEAT_LABELS[r]}
                </option>
              ))}
            </select>
            {event.repeat !== 'none' &&
              (event.until === null ? (
                <button type="button" className="ghost-btn" title="Die Wiederholung an einem Tag enden lassen" onClick={() => change({ until: sameDateNextYear(cal, event.day) })}>
                  ohne Ende – Ende festlegen
                </button>
              ) : (
                <>
                  <span className="muted small">bis</span>
                  <DateFields cal={cal} day={event.until} onChange={(until) => change({ until })} />
                  <button type="button" className="icon-btn" title="Ohne Ende wiederholen" onClick={() => change({ until: null })}>
                    <X size={14} />
                  </button>
                </>
              ))}
          </div>
        </div>

        <div className="ev-row">
          <span className="ev-label" title="Am Spieltisch erscheint das Ereignis nur, wenn die Gruppe an diesem Ort oder darunter ist. Ohne Ort erscheint es überall.">
            Ort
          </span>
          <div className="ev-fields column">
            <PagePick pageId={event.placeId} placeholder="Ort suchen – ohne Ort gilt es überall" onPick={(placeId) => change({ placeId })} onOpen={openPage} />
            {samePage && (
              <button type="button" className="ghost-btn" onClick={() => change({ placeId: samePage.id })}>
                Findet statt in „{displayTitle(samePage)}“
              </button>
            )}
          </div>
        </div>

        <div className="ev-row">
          <span className="ev-label" title="Die eigene Seite des Ereignisses oder eine Seite, um die es geht.">
            Seite
          </span>
          <div className="ev-fields column">
            <PagePick pageId={event.pageId} placeholder="Seite suchen" onPick={(pageId) => change({ pageId })} onOpen={openPage} />
            {event.pageId === null && (
              <button type="button" className="ghost-btn" title="Legt eine Seite mit dem Titel des Ereignisses an und verbindet sie" onClick={createPage}>
                <FilePlus2 size={14} /> Seite anlegen
              </button>
            )}
          </div>
        </div>

        <textarea className="input ev-note" placeholder="Notiz" rows={3} value={event.note} onChange={(e) => change({ note: e.target.value })} />
      </div>
      <div className="dialog-actions ev-actions">
        {stored && (
          <button type="button" className="btn danger" onClick={remove}>
            <Trash2 size={14} /> Löschen
          </button>
        )}
        <span className="grow" />
        <button type="button" className="btn primary" onClick={onClose}>
          Fertig
        </button>
      </div>
    </Dialog>
  );
}

/** Tag, Monat und Jahr (in der Hauptzeitrechnung). */
function DateFields({ cal, day, onChange }: { cal: CalendarDef; day: number; onChange: (day: number) => void }) {
  const d = fromDayIndex(cal, day);
  const era = primaryEra(cal);
  const set = (p: { year?: number; month?: number; day?: number }) => onChange(dayOfDate(cal, { year: p.year ?? d.year, month: p.month ?? d.month, day: p.day ?? d.day }));
  return (
    <span className="ev-date">
      <NumberField value={d.day} min={1} max={Math.max(1, monthLength(cal, d.year, d.month))} title="Tag" onCommit={(v) => set({ day: v })} />
      <select className="input small ev-select" value={d.month} title="Monat" onChange={(e) => set({ month: Number(e.target.value) })}>
        {cal.months.map((m, i) => (
          <option key={i} value={i}>
            {m.name}
          </option>
        ))}
      </select>
      <NumberField value={d.year - era.offset} min={1 - era.offset} title="Jahr" wide onCommit={(v) => set({ year: v + era.offset })} />
      {era.label && <span className="muted small">{era.label}</span>}
    </span>
  );
}

/**
 * Zahlenfeld: gültige Zahlen gelten sofort, Halbfertiges bleibt stehen, bis das Feld verlassen wird. Solange
 * darin getippt wird, überschreibt der geltende Wert das Getippte nicht – auch nicht, wenn eine Zwischenzahl
 * anders übernommen wurde, als sie dasteht (ein Ende vor dem Beginn rückt auf den Beginn).
 */
function NumberField({ value, min, max, title, wide = false, onCommit }: { value: number; min: number; max?: number; title: string; wide?: boolean; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(value));
  }, [value]);
  return (
    <input
      className={`input small ev-number${wide ? ' wide' : ''}`}
      type="number"
      title={title}
      min={min}
      max={max}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== '' && Number.isInteger(n) && n >= min && (max === undefined || n <= max)) onCommit(n);
      }}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        setText(String(value));
      }}
    />
  );
}

/** Eine Seite wählen, zeigen und wieder lösen. */
export function PagePick({ pageId, placeholder, onPick, onOpen }: { pageId: string | null; placeholder: string; onPick: (id: string | null) => void; onOpen: (id: string) => void }) {
  const ws = useWorkspace();
  if (pageId === null) return <PageSearch placeholder={placeholder} onPick={(p) => onPick(p.id)} />;
  const page = ws.get(pageId);
  return (
    <span className="ev-page">
      {page ? (
        <button type="button" className="ev-page-link" title="Seite öffnen" onClick={() => onOpen(page.id)}>
          <PageIcon name={storyIcon(page)} size={14} /> {displayTitle(page)}
          {page.deletedAt !== null && <span className="muted small"> (im Papierkorb)</span>}
        </button>
      ) : (
        <span className="muted">Seite fehlt</span>
      )}
      <button type="button" className="icon-btn" title="Lösen – die Seite bleibt, wie sie ist" onClick={() => onPick(null)}>
        <X size={14} />
      </button>
    </span>
  );
}
