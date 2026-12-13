/**
 * Mitschrift am Spieltisch – aufgebaut wie in Wayfarer 1: oben die Zeile zum Festhalten, darunter der Verlauf der
 * laufenden Session, das Neueste zuerst, nach Welttagen geordnet. Läuft keine Session, lässt sich eine beginnen;
 * festhalten kann man trotzdem. Zeilen entstehen auch von selbst (siehe `watchWorld`). Zu Beginn einer Session
 * steht oben „Letztes Mal“. Gespeichert wird sofort.
 */
import { Copy, Feather, Play, X } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { dayIndexOf, formatLongDate, MINUTES_PER_DAY } from '../domain/calendar';
import { openPromises, tableRecap, type Recap } from '../domain/chronicle';
import { eventTitle, occurrenceStart, relativeDay, upcomingEvents } from '../domain/events';
import { entryKindLabel, entryPlainLine } from '../domain/logLine';
import { displayTitle } from '../domain/pages';
import { groupByDay, hideRecap, journal, sessionLabel } from '../domain/sessions';
import { worldDayMonth } from '../domain/timeline';
import { isInside } from '../domain/tree';
import { useApp, useWorkspace } from './context';
import { LogInput } from './LogInput';
import { LogLine, useLineRemoval } from './LogLine';
import { beginSession } from './tableOps';

/** So viele Einträge zeigt die Mitschrift; ältere stehen in der Chronik. */
const SHOWN = 60;

export function TableLog({copy}:{copy?:()=>void}={}) {
  const ws = useWorkspace();
  const app = useApp();
  const log = ws.log;
  const cal = ws.world.calendar;
  const now = ws.world.now;
  const removal = useLineRemoval();
  const list = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);

  const view = useMemo(() => journal(log, SHOWN), [log]);
  const groups = useMemo(() => groupByDay(view.entries, now), [view.entries, now]);
  const recap = useMemo(() => tableRecap(log), [log]);

  // Kommt oben etwas Neues dazu, rollt der Verlauf dorthin – sonst bliebe es ungesehen.
  const newestId = view.entries[0]?.id;
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [newestId]);

  const start = () => {
    const session = beginSession(ws);
    removal.clear();
    if (session) app.notify({ text: `Session ${session.number} hat begonnen. Die Mitschrift beginnt neu.` });
    // Der Knopf verschwindet mit dem Hinweis – die Schreibmarke gehört danach ins Feld, nicht ins Leere.
    window.setTimeout(() => root.current?.querySelector<HTMLTextAreaElement>('.tlog-input')?.focus(), 0);
  };
  const older = view.total - view.entries.length;

  return (
    <div className="tlog" ref={root}>
      <div className="tlog-head">
        <span className="tlog-head-name">Mitschrift</span>
        {view.session && <span className="tlog-head-session" title={sessionLabel(view.session)}>Session {view.session.number}</span>}
        <span className="tlog-head-grow" />{copy&&<button className="icon-btn" title="Mitschrift kopieren" onClick={copy}><Copy size={14}/></button>}
        <button type="button" className="ghost-btn" title="Die ganze Chronik öffnen" onClick={() => app.openChronicle()}>Chronik</button>
      </div>
      {!view.session && (
        <div className="tlog-nosession">
          <span>Es läuft keine Session. Was du festhältst, steht trotzdem in der Chronik.</span>
          <button type="button" className="btn" onClick={start}><Play size={13} /> Session beginnen</button>
        </div>
      )}
      <LogInput onWritten={removal.clear} />
      <div className="tlog-list" ref={list}>
        {recap && <RecapBox recap={recap} />}
        {groups.length === 0 ? (
          <div className="tlog-empty">
            <Feather size={20} />
            <div className="tlog-empty-title">{view.session ? 'Die Seite ist noch leer' : 'Noch nichts festgehalten'}</div>
            <p>
              Schreib oben in einem Satz auf, was gerade geschieht. Mit „/“ am Anfang wählst du die Art – Begegnung, Abmachung, Gerücht und alle anderen.
              Vergeht Zeit, reist die Gruppe oder wird eine Uhr voll, steht das von selbst hier.
            </p>
          </div>
        ) : (
          <>
            {!view.session && <div className="tlog-recent">Zuletzt festgehalten</div>}
            {groups.map((group, i) => (
              <section key={`${group.day}:${i}`}>
                <h4 className="tlog-day">
                  <span>{group.label}</span>
                  <span className="tlog-day-date" title={cal ? formatLongDate(cal, group.day) : undefined}>{cal ? worldDayMonth(cal, group.day * MINUTES_PER_DAY) : `Tag ${group.day + 1}`}</span>
                </h4>
                {group.entries.map((e) => <LogLine key={e.id} entry={e} hidePlaceId={ws.world.placeId} onRemove={removal.remove} />)}
              </section>
            ))}
            {older > 0 && (
              <button type="button" className="tlog-more" onClick={() => app.openChronicle()}>
                {older === 1 ? '1 älterer Eintrag steht in der Chronik' : `${older} ältere Einträge stehen in der Chronik`}
              </button>
            )}
          </>
        )}
      </div>
      {removal.bar}
    </div>
  );
}

/**
 * „Letztes Mal“: die gewichtigsten Einträge der vorigen Session und was jetzt gilt – alles aus Gespeichertem
 * ausgewählt, nichts neu geschrieben. Steht da, bis in der neuen Session etwas festgehalten ist oder der
 * Spielleiter es wegklickt.
 */
function RecapBox({ recap }: { recap: Recap }) {
  const ws = useWorkspace();
  const app = useApp();
  const cal = ws.world.calendar;
  const place = ws.world.placeId !== null ? ws.get(ws.world.placeId) : undefined;
  const open = useMemo(() => openPromises(ws.log).length, [ws.log]);
  const tree = ws.tree();
  const next = useMemo(() => {
    if (!cal) return [];
    const up = upcomingEvents(cal, ws.events, ws.world.now, 7, ws.world.placeId, (p, a) => isInside(tree, p, a));
    const today = dayIndexOf(ws.world.now);
    return [...up.running.map((o) => ({ o, when: 'läuft' })), ...up.upcoming.map((o) => ({ o, when: relativeDay(dayIndexOf(occurrenceStart(o)) - today) }))].slice(0, 5);
  }, [cal, ws.events, ws.world.now, ws.world.placeId, tree]);
  const titleOf = (id: string): string | null => {
    const p = ws.get(id);
    return p && p.deletedAt === null ? displayTitle(p) : null;
  };
  const label = sessionLabel(recap.session);
  const lines = recap.lines.map((e) => ({ id: e.id, kind: entryKindLabel(e) || 'Notiz', line: entryPlainLine(e, titleOf) })).filter((l) => l.line !== '');
  const dismiss = () => {
    ws.setLog(hideRecap(ws.log));
    app.notify({ text: '„Letztes Mal“ ausgeblendet – für diese Session.', undo: () => ws.setLog(hideRecap(ws.log, true)) });
  };
  return (
    <section className="tlog-recap" aria-label="Letztes Mal">
      <header className="tlog-recap-head">
        <h3 className="tlog-recap-title">Letztes Mal – {label}</h3>
        <button type="button" className="icon-btn" title="Für diese Session ausblenden" aria-label="Für diese Session ausblenden" onClick={dismiss}><X size={14} /></button>
      </header>
      {lines.length === 0 ? (
        <p className="tlog-recap-none">Zu {label} steht nichts in der Chronik.</p>
      ) : (
        <ul className="tlog-recap-lines">
          {lines.map((l) => (
            <li key={l.id}>
              <span className="tlog-recap-kind">{l.kind}</span>
              <span className="tlog-recap-text">{l.line}</span>
            </li>
          ))}
        </ul>
      )}
      {recap.more > 0 && (
        <button type="button" className="tlog-recap-more" onClick={() => app.openChronicle()}>
          {recap.more === 1 ? 'Ein weiterer Eintrag steht in der Chronik.' : `${recap.more} weitere Einträge stehen in der Chronik.`}
        </button>
      )}
      <dl className="tlog-recap-facts">
        <dt>Jetzt</dt>
        <dd>
          {place && place.deletedAt === null ? (
            <button type="button" className="tlog-link" onClick={() => app.openPage(place.id)}>{displayTitle(place)}</button>
          ) : (
            <span className="muted">Die Gruppe ist an keinem Ort.</span>
          )}
        </dd>
        <dt>Noch offen</dt>
        <dd>{open > 0 ? (open === 1 ? '1 Abmachung' : `${open} Abmachungen`) : <span className="muted">Nichts hängt offen.</span>}</dd>
        <dt>Als Nächstes</dt>
        <dd>
          {next.length === 0 ? (
            <span className="muted">In den nächsten Tagen steht nichts an.</span>
          ) : (
            <ul className="tlog-recap-ahead">
              {next.map(({ o, when }) => (
                <li key={`${o.event.id}:${o.start}`}><span className="tlog-recap-when">{when}</span> {eventTitle(o.event)}</li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
    </section>
  );
}
