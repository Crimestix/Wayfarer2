/**
 * Mitschrift am Spieltisch: die fortlaufende Liste des Abends mit Weltzeit je Zeile. Zeilen entstehen
 * von selbst (siehe `watchWorld`), dazu tippt der Spielleiter eigene – mit Art („/“) und Verweisen („@“).
 * Zu Beginn eines Abends steht oben der Rückblick auf den letzten. Gespeichert wird sofort.
 */
import { History, Pencil, Trash, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dayIndexOf, formatLongDate } from '../domain/calendar';
import { eveningInfos, eveningIsStale, eveningName, lookBack, openPromises, realDateText, tableWindow, type EveningInfo, type LookBack } from '../domain/chronicle';
import { eventTitle, occurrenceStart, relativeDay, upcomingEvents } from '../domain/events';
import { markLabel } from '../domain/logMarks';
import { displayTitle } from '../domain/pages';
import { newEvening, setEveningTitle, type LogEntry } from '../domain/sessionLog';
import { isInside } from '../domain/tree';
import type { Workspace } from '../storage/workspace';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { LogInput } from './LogInput';
import { EditLine, LogLine, LogText, useLineRemoval } from './LogLine';
import { logStamp } from './tableOps';

/** Rückblick von Hand auf- oder zugeklappt, je Kampagne und Abend – gilt, solange das Programm läuft. */
const recapChoice = new WeakMap<Workspace, { eveningId: string; open: boolean }>();

const OLDER_STEP = 200;

export function TableLog() {
  const ws = useWorkspace();
  const log = ws.log;
  const entries = log.entries;
  const cal = ws.world.calendar;
  const [older, setOlder] = useState(0);
  const [titleFor, setTitleFor] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const removal = useLineRemoval();
  const list = useRef<HTMLDivElement>(null);
  const count = useRef(-1);

  const infos = useMemo(() => eveningInfos(log), [log]);
  const byHead = useMemo(() => new Map(infos.map((v) => [v.id, v])), [infos]);
  const current = infos[infos.length - 1];
  const back = useMemo(() => lookBack(log, 5, infos), [log, infos]);
  const from = tableWindow(log, 200, older);
  const shown = useMemo(() => entries.slice(from), [entries, from]);

  // Neue Zeilen stehen unten – dorthin rollt die Liste, sobald eine dazukommt (und beim Öffnen).
  useLayoutEffect(() => {
    const el = list.current;
    if (el && entries.length > count.current) el.scrollTop = el.scrollHeight;
    count.current = entries.length;
  }, [entries.length]);

  const choice = recapChoice.get(ws);
  const recapOpen = back !== null && current !== undefined && (choice && choice.eveningId === current.id ? choice.open : back.due);
  const setRecap = (open: boolean) => {
    if (!current) return;
    recapChoice.set(ws, { eveningId: current.id, open });
    setTick((n) => n + 1);
  };
  const startEvening = () => {
    ws.setLog(newEvening(ws.log, logStamp(ws)));
    removal.clear();
  };
  const stale = eveningIsStale(log, Date.now());
  const last = entries[entries.length - 1];
  let lastDay: number | null = null;

  return (
    <div className="tlog">
      <div className="tlog-head">
        <span className="tlog-head-name">{current ? eveningName(current) : 'Mitschrift'}</span>
        {back !== null && (
          <button type="button" className={`ghost-btn${recapOpen ? ' on' : ''}`} title="Was am letzten Abend geschah" aria-pressed={recapOpen} onClick={() => setRecap(!recapOpen)}>
            <History size={13} /> Letztes Mal
          </button>
        )}
        <button type="button" className="ghost-btn" title="Trennzeile mit dem heutigen Datum setzen – ab hier zählt ein neuer Abend" onClick={startEvening}>
          Neuer Abend
        </button>
      </div>
      {recapOpen && back !== null && <LookBackBox back={back} onClose={() => setRecap(false)} />}
      <div className="tlog-list" ref={list}>
        {entries.length === 0 && (
          <p className="tp-hint">
            Noch nichts mitgeschrieben. Zeilen entstehen von selbst, wenn am Tisch Zeit vergeht, die Gruppe reist oder eine Uhr voll wird – eigene tippst du unten:
            Enter schreibt, „/“ am Anfang wählt die Art (Begegnung, Abmachung, Gerücht …), „@“ nennt eine Seite.
          </p>
        )}
        {from > 0 && (
          <div className="tlog-older">
            <span title="Alle Abende stehen beim Vorbereiten in der Chronik.">{from === 1 ? '1 frühere Zeile' : `${from} frühere Zeilen`}</span>
            <button type="button" className="ghost-btn" title="Alle Abende stehen beim Vorbereiten in der Chronik." onClick={() => setOlder(older + OLDER_STEP)}>zeigen</button>
          </div>
        )}
        {shown.map((e) => {
          if (e.kind === 'evening') {
            lastDay = null;
            const info = byHead.get(e.id);
            return (
              <div key={e.id} className="tlog-evening">
                {titleFor === e.id ? (
                  <EditLine
                    initial={info?.title ?? ''}
                    placeholder="Titel des Abends"
                    onDone={(text) => {
                      if (text !== null) ws.setLog(setEveningTitle(ws.log, e.id, text));
                      setTitleFor(null);
                    }}
                  />
                ) : (
                  <span className="tlog-evening-text" onDoubleClick={() => setTitleFor(e.id)} title="Doppelklick gibt dem Abend einen Titel">
                    {info ? eveningName(info) : e.text}
                    {info && info.realAt !== null && <span className="tlog-evening-date">{realDateText(info.realAt)}</span>}
                  </span>
                )}
                <span className="tlog-tools">
                  <button type="button" title="Titel des Abends" onClick={() => setTitleFor(e.id)}><Pencil size={13} /></button>
                  <button type="button" title="Trennzeile löschen" onClick={() => removal.remove(e)}><Trash size={13} /></button>
                </span>
              </div>
            );
          }
          const day = dayIndexOf(e.time);
          const newDay = day !== lastDay;
          lastDay = day;
          return (
            <div key={e.id} className="tlog-item">
              {newDay && <div className="tlog-day">{cal ? formatLongDate(cal, day) : `Tag ${day + 1}`}</div>}
              <LogLine entry={e} onRemove={removal.remove} />
            </div>
          );
        })}
        {stale && last && (
          <div className="tlog-older">
            <span>Die letzte Zeile ist vom {realDateText(last.at)}.</span>
            <button type="button" className="ghost-btn" onClick={startEvening}>Neuen Abend beginnen</button>
          </div>
        )}
      </div>
      {removal.bar}
      <LogInput onWritten={removal.clear} />
    </div>
  );
}

/**
 * „Letztes Mal“: die gewichtigsten Zeilen des vorigen Abends und was jetzt gilt – alles aus Gespeichertem
 * ausgewählt, nichts neu geschrieben.
 */
function LookBackBox({ back, onClose }: { back: LookBack; onClose: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const cal = ws.world.calendar;
  const place = ws.world.placeId !== null ? ws.get(ws.world.placeId) : undefined;
  const open = useMemo(() => openPromises(ws.log), [ws.log]);
  const tree = ws.tree();
  const next = useMemo(() => {
    if (!cal) return [];
    const up = upcomingEvents(cal, ws.events, ws.world.now, 7, ws.world.placeId, (p, a) => isInside(tree, p, a));
    const today = dayIndexOf(ws.world.now);
    return [...up.running.map((o) => ({ o, when: 'läuft' })), ...up.upcoming.map((o) => ({ o, when: relativeDay(dayIndexOf(occurrenceStart(o)) - today) }))].slice(0, 5);
  }, [cal, ws.events, ws.world.now, ws.world.placeId, tree]);
  const info: EveningInfo = back.evening;
  return (
    <section className="tlog-recap" aria-label="Rückblick auf den letzten Abend">
      <div className="tlog-recap-head">
        <span className="tlog-recap-title">Letztes Mal – {eveningName(info)}</span>
        {info.realAt !== null && <span className="tlog-evening-date">{realDateText(info.realAt)}</span>}
        <button type="button" className="icon-btn" title="Rückblick zuklappen" onClick={onClose}><X size={14} /></button>
      </div>
      {back.lines.length === 0 ? (
        <p className="tlog-recap-none">Zu diesem Abend steht nichts Gewichtiges in der Mitschrift.</p>
      ) : (
        <ul className="tlog-recap-lines">
          {back.lines.map((e: LogEntry) => (
            <li key={e.id}>
              {e.mark !== null && <span className="tlog-recap-kind">{markLabel(e.mark)}</span>}
              <LogText text={e.text} refs={e.refs} onOpen={(id) => app.openPage(id)} />
            </li>
          ))}
        </ul>
      )}
      {back.more > 0 && <p className="tlog-recap-none">{back.more === 1 ? '1 weitere Zeile steht' : `${back.more} weitere Zeilen stehen`} in der Chronik.</p>}
      <dl className="tlog-recap-facts">
        {place && place.deletedAt === null && (
          <>
            <dt>Jetzt</dt>
            <dd>
              <button type="button" className="tlog-page" onClick={() => app.openPage(place.id)}>
                <PageIcon name={place.icon} size={13} /> {displayTitle(place)}
              </button>
            </dd>
          </>
        )}
        {open.length > 0 && (
          <>
            <dt>Noch offen</dt>
            <dd>
              {open.length === 1 ? '1 Abmachung' : `${open.length} Abmachungen`}
              {open.slice(-3).map((e) => (
                <span key={e.id} className="tlog-recap-open"><LogText text={e.text} refs={e.refs} onOpen={(id) => app.openPage(id)} /></span>
              ))}
            </dd>
          </>
        )}
        {next.length > 0 && (
          <>
            <dt>Als Nächstes</dt>
            <dd>
              {next.map(({ o, when }) => (
                <span key={`${o.event.id}:${o.start}`} className="tlog-recap-open">{eventTitle(o.event)} <span className="muted">{when}</span></span>
              ))}
            </dd>
          </>
        )}
      </dl>
    </section>
  );
}
