/**
 * Ansicht „Sessions“ der Chronik (wie in Wayfarer 1): links die Liste der Spielabende, rechts die gewählte Session
 * mit Titel, echtem Datum, Weltzeit und ihrem Verlauf. Geschrieben wird sofort.
 */
import { CircleStop, Copy, Feather, History, Play, Trash2, Users } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { displayTitle } from '../domain/pages';
import type { LogEntry } from '../domain/sessionLog';
import { deleteSession, redateSession, resumableSessionId, retitleSession, sessionLabel, sessionSpans, sessionTitle, spanDuration, type SessionSpan } from '../domain/sessions';
import { chronicleSorted, entryCountText, formatRealDate, parseRealDate, realDateInput, sessionListTitle, sessionSummaryText, spanRange, timelineRows } from '../domain/timeline';
import { realDateOf } from '../domain/sessionLog';
import { formatDuration } from '../domain/travel';
import { PastSessionDialog } from './ChronicleDialogs';
import { Timeline } from './ChronicleTimeline';
import { useApp, useWorkspace } from './context';
import { Dialog } from './Menu';
import { beginSession, continueSession, finishSession } from './tableOps';

/** Echtes Datum des Spielabends, deutsch getippt („3.11.2026“). */
function RealDateField({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const app = useApp();
  const [text, setText] = useState(realDateInput(value));
  useEffect(() => setText(realDateInput(value)), [value]);
  const commit = () => {
    const parsed = parseRealDate(text);
    if (parsed === null) {
      setText(realDateInput(value));
      app.notify({ text: 'Datum nicht erkannt. Schreibe es als Tag.Monat.Jahr, zum Beispiel 3.11.2026.' });
    } else {
      setText(realDateInput(parsed));
      if (parsed !== value) onChange(parsed);
    }
  };
  return (
    <>
      <input
        className="input small chron-facts-date"
        aria-label="Echtes Datum des Spielabends"
        placeholder="TT.MM.JJJJ"
        inputMode="numeric"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      {value !== '' ? (
        <span className="muted">{formatRealDate(value).split(',')[0]}</span>
      ) : (
        <button type="button" className="ghost-btn" onClick={() => onChange(realDateOf(Date.now()))}>Heute</button>
      )}
    </>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

interface DetailProps {
  span: SessionSpan;
  /** Die Session ist beendet, lässt sich aber fortsetzen. */
  resumable: boolean;
  onBackfill: (sessionId: string) => void;
  onRemove: (entry: LogEntry) => void;
  focusId: string | null;
}

function SessionDetail({ span, resumable, onBackfill, onRemove, focusId }: DetailProps) {
  const ws = useWorkspace();
  const app = useApp();
  const log = ws.log;
  const cal = ws.world.calendar;
  const { session } = span;
  // Ein Titel, der nur „Session 12“ wiederholt, gilt als leer.
  const [title, setTitle] = useState(() => sessionTitle(session));
  const [summary, setSummary] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  // Der Titel wächst mit seinem Text.
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [title]);

  const rows = useMemo(() => timelineRows(chronicleSorted(log).filter((e) => e.sessionId === session.id), [], false), [log, session.id]);

  const copy = async () => {
    const text = sessionSummaryText(ws.log, session.id, {
      cal,
      now: ws.world.now,
      titleOf: (id) => {
        const p = ws.get(id);
        return p && p.deletedAt === null ? displayTitle(p) : null;
      },
    });
    if (await copyText(text)) app.notify({ text: `Zusammenfassung kopiert: ${sessionLabel(session)} · ${entryCountText(span.entryCount)}.` });
    else setSummary(text);
  };

  const remove = () => {
    setAsking(false);
    ws.setLog(deleteSession(ws.log, session.id));
    app.notify({ text: `Session ${session.number} gelöscht. Ihre Einträge stehen weiter im Verlauf.` });
  };

  return (
    <section className="chron-panel chron-fill chron-detail">
      <div className="chron-scroll">
        <header className="chron-detail-head">
          <div className="chron-detail-top">
            <span className="chron-detail-eyebrow">
              <span>Session {session.number}</span>
              {span.running && <span className="chron-running"><i className="chron-dot" /> läuft gerade</span>}
            </span>
            <span className="chron-grow" />
            {resumable && (
              <button type="button" className="btn small" title="Die Session läuft weiter, als wäre sie nicht beendet worden" onClick={() => continueSession(ws, session.id)}><Play size={13} /> Fortsetzen</button>
            )}
            <button type="button" className="btn small" title="Die Mitschrift dieser Session als Text in die Zwischenablage legen" onClick={() => void copy()}><Copy size={13} /> Zusammenfassung kopieren</button>
            <button type="button" className="icon-btn chron-danger" title="Session löschen" aria-label="Session löschen" onClick={() => setAsking(true)}><Trash2 size={14} /></button>
          </div>
          <textarea
            ref={titleRef}
            rows={1}
            className="chron-title"
            value={title}
            placeholder="Titel des Spielabends …"
            aria-label="Titel der Session"
            onChange={(e) => {
              const next = e.target.value.replace(/\s*\n\s*/g, ' ');
              setTitle(next);
              ws.setLog(retitleSession(ws.log, session.id, next));
            }}
            onBlur={() => setTitle((v) => v.trim().replace(/\s+/g, ' '))}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              e.currentTarget.blur();
            }}
          />
          <dl className="chron-facts">
            <div>
              <dt>Spielabend</dt>
              <dd><RealDateField value={session.realDate} onChange={(realDate) => ws.setLog(redateSession(ws.log, session.id, realDate))} /></dd>
            </div>
            <div>
              <dt>Weltzeit</dt>
              <dd>{spanRange(cal, span)}</dd>
            </div>
            <div>
              <dt>Dauer</dt>
              <dd>{formatDuration(spanDuration(span, ws.world.now))}</dd>
            </div>
            <div>
              <dt>Festgehalten</dt>
              <dd>{entryCountText(span.entryCount)}</dd>
            </div>
          </dl>
        </header>

        <section className="chron-detail-section">
          <div className="chron-detail-sechead">
            <span className="chron-panel-title">Verlauf dieser Session</span>
            <span className="chron-grow" />
            <button type="button" className="ghost-btn" onClick={() => onBackfill(session.id)}><History size={13} /> Eintrag nachtragen</button>
          </div>
          {span.entryCount === 0 ? (
            <div className="chron-blank">
              <Feather size={22} />
              <div className="chron-blank-title">Noch nichts festgehalten</div>
              <p>{span.running ? 'Alles, was du während dieser Session am Spieltisch festhältst, erscheint hier.' : 'In dieser Session steht nichts in der Chronik. Du kannst Vergangenes nachtragen.'}</p>
              {!span.running && <button type="button" className="btn" onClick={() => onBackfill(session.id)}><History size={14} /> Eintrag nachtragen</button>}
            </div>
          ) : (
            <Timeline rows={rows} onRemove={onRemove} stickyDays={false} focusId={focusId} />
          )}
        </section>
      </div>

      {asking && (
        <Dialog title={`Session ${session.number} löschen?`} onClose={() => setAsking(false)} width={460}>
          <p className="dialog-text">
            Titel und Datum dieser Session gehen verloren.{' '}
            {span.entryCount > 0
              ? `Was in ihr festgehalten wurde (${entryCountText(span.entryCount)}), bleibt in der Chronik, gehört dann aber zu keiner Session mehr.`
              : 'In ihr wurde nichts festgehalten.'}
            {span.running && ' Die Session läuft gerade und endet damit.'}
          </p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setAsking(false)}>Abbrechen</button>
            <button type="button" className="btn danger" onClick={remove}>Session löschen</button>
          </div>
        </Dialog>
      )}
      {summary !== null && (
        <Dialog title="Zusammenfassung" onClose={() => setSummary(null)} width={640}>
          <p className="dialog-text">Die Zwischenablage ließ sich nicht direkt füllen. Der Text ist schon markiert – kopiere ihn mit Strg+C (am Mac: Cmd+C).</p>
          <textarea readOnly autoFocus className="input chron-summary" value={summary} onFocus={(e) => e.currentTarget.select()} />
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setSummary(null)}>Schließen</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

export interface SessionsProps {
  selectedId: string | null;
  onSelect: (sessionId: string) => void;
  onBackfill: (sessionId: string) => void;
  onRemove: (entry: LogEntry) => void;
  focusId: string | null;
}

export function Sessions({ selectedId, onSelect, onBackfill, onRemove, focusId }: SessionsProps) {
  const ws = useWorkspace();
  const app = useApp();
  const log = ws.log;
  const cal = ws.world.calendar;
  const spans = useMemo(() => sessionSpans(log).reverse(), [log]);
  const running = spans.find((span) => span.running) ?? null;
  const selected = spans.find((span) => span.session.id === selectedId) ?? running ?? spans[0] ?? null;
  const resumableId = useMemo(() => resumableSessionId(log), [log]);

  const begin = () => {
    const session = beginSession(ws);
    if (session) onSelect(session.id);
  };
  const [pastOpen, setPastOpen] = useState(false);
  const past = (
    <>
      <button type="button" className="btn" onClick={() => setPastOpen(true)}><History size={14} /> Frühere Session nachtragen</button>
      {pastOpen && (
        <PastSessionDialog
          onClose={() => setPastOpen(false)}
          onCreated={(id) => {
            setPastOpen(false);
            onSelect(id);
          }}
        />
      )}
    </>
  );
  // Ein Fehlgriff darf die Session nicht kosten: Beenden lässt sich zurücknehmen.
  const end = () => {
    const ended = finishSession(ws);
    if (ended) app.notify({ text: `Session ${ended.session.number} beendet. Was du ab jetzt festhältst, gehört zu keiner Session.`, undo: ended.undo });
  };
  const toggle = running ? (
    <button type="button" className="btn" onClick={end}><CircleStop size={14} /> Session {running.session.number} beenden</button>
  ) : (
    <button type="button" className="btn primary" onClick={begin}><Play size={14} /> Session beginnen</button>
  );

  if (spans.length === 0) {
    return (
      <div className="chron-sessions empty">
        <div className="chron-blank">
          <Users size={22} />
          <div className="chron-blank-title">Noch keine Session</div>
          <p>Eine Session bündelt, was an einem Spielabend geschieht – mit Titel und Datum. Beginne eine, sobald ihr spielt.</p>
          <div className="chron-blank-actions">
            <button type="button" className="btn primary" onClick={begin}><Play size={14} /> Session beginnen</button>
            {past}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="chron-sessions">
      <section className="chron-panel chron-list">
        <header className="chron-panel-head">
          <span className="chron-panel-title">Spielabende</span>
          <span className="chron-panel-count">{spans.length}</span>
        </header>
        <div className="chron-list-action">
          {toggle}
          {past}
        </div>
        <div className="chron-panel-body">
          {spans.map((span) => {
            const { session } = span;
            const { title, real } = sessionListTitle(session);
            return (
              <button key={session.id} type="button" className={`chron-session${span.running ? ' running' : ''}`} aria-current={selected?.session.id === session.id} onClick={() => onSelect(session.id)}>
                <span className="chron-session-no">{session.number}</span>
                <span className="chron-session-main">
                  <span className="chron-session-title">{title || real || <span className="muted">Ohne Titel</span>}</span>
                  {(title !== '' || real === '' || span.running) && (
                    <span className="chron-session-real">
                      {title !== '' && real !== '' ? real : real === '' ? 'Datum offen' : null}
                      {span.running && <span className="chron-running"><i className="chron-dot" /> läuft</span>}
                    </span>
                  )}
                  <span className="chron-session-world">{spanRange(cal, span)}</span>
                  <span className="chron-session-world">{formatDuration(spanDuration(span, ws.world.now))} · {entryCountText(span.entryCount)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
      {selected && <SessionDetail key={selected.session.id} span={selected} resumable={selected.session.id === resumableId} onBackfill={onBackfill} onRemove={onRemove} focusId={focusId} />}
    </div>
  );
}
