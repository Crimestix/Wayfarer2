/**
 * Chronik (beim Vorbereiten) – aufgebaut wie in Wayfarer 1: das Gedächtnis der Kampagne als „Verlauf“ aller Einträge
 * und nach „Sessions“. Es sind dieselben Zeilen wie in der Mitschrift am Spieltisch; hier wird nichts eigens
 * gepflegt. Einträge lassen sich berichtigen wie am Tisch, Vergangenes lässt sich nachtragen.
 */
import { History } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { entryKindLabel } from '../domain/logLine';
import type { LogEntry } from '../domain/sessionLog';
import { sessionOfEntry } from '../domain/sessions';
import { EMPTY_FILTER, sanitizeFilter, sessionBackfillTime, type ChronicleFilter } from '../domain/timeline';
import type { Workspace } from '../storage/workspace';
import { BackfillDialog, type BackfillRequest } from './ChronicleDialogs';
import { Sessions } from './ChronicleSessions';
import { newPosition, Verlauf, type VerlaufPosition } from './ChronicleVerlauf';
import { useApp, useWorkspace } from './context';
import { LogText, useLineRemoval } from './LogLine';

type View = 'verlauf' | 'sessions';

interface Remembered {
  view: View;
  filter: ChronicleFilter;
  newestFirst: boolean;
  sessionId: string | null;
  position: VerlaufPosition;
}

/** Wie die Chronik zuletzt stand – je Kampagne, solange die App läuft. Nach einem Abstecher zu einer Seite steht man wieder dort. */
const remembered = new WeakMap<Workspace, Remembered>();

function recall(ws: Workspace): Remembered {
  let r = remembered.get(ws);
  if (!r) {
    r = { view: 'verlauf', filter: EMPTY_FILTER, newestFirst: true, sessionId: null, position: newPosition() };
    remembered.set(ws, r);
  }
  return r;
}

export function ChronicleView() {
  const ws = useWorkspace();
  const app = useApp();
  const log = ws.log;
  const memory = recall(ws);
  const [view, setView] = useState<View>(memory.view);
  const [storedFilter, setFilter] = useState(memory.filter);
  const [newestFirst, setNewestFirst] = useState(memory.newestFirst);
  const [sessionId, setSessionId] = useState(memory.sessionId);
  const [dialog, setDialog] = useState<(BackfillRequest & { key: number }) | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const removal = useLineRemoval();
  const all = ws.all();
  const filter = useMemo(
    () => sanitizeFilter(log, storedFilter, (id) => ws.get(id) !== undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [storedFilter, log.sessions, all],
  );

  useEffect(() => {
    Object.assign(memory, { view, filter, newestFirst, sessionId });
  }, [memory, view, filter, newestFirst, sessionId]);

  // Von einer Seite aus („In der Mitschrift“): der Verlauf geht gleich an dieser Zeile auf.
  const request = app.chronicleRequest;
  const seen = useRef(0);
  useEffect(() => {
    if (!request || request.n === seen.current) return;
    seen.current = request.n;
    if (!ws.log.entries.some((e) => e.id === request.entryId)) return;
    setView('verlauf');
    setFilter(EMPTY_FILTER);
    setFocusId(request.entryId);
  }, [request, ws]);

  const changeFilter = useCallback((next: ChronicleFilter) => {
    setFocusId(null);
    setFilter(next);
  }, []);
  const openSession = useCallback((id: string) => {
    setFocusId(null);
    setSessionId(id);
    setView('sessions');
  }, []);
  const backfill = (forSession?: string) =>
    setDialog(forSession !== undefined ? { sessionId: forSession, at: sessionBackfillTime(ws.log, forSession, ws.world.now), key: Date.now() } : { key: Date.now() });

  const tabs: [View, string, number][] = [
    ['verlauf', 'Verlauf', log.entries.length],
    ['sessions', 'Sessions', log.sessions.length],
  ];

  return (
    <div className="chron">
      <header className="chron-top">
        <h1 className="chron-heading">Chronik</h1>
        <div className="chron-tabs" role="tablist" aria-label="Ansicht der Chronik">
          {tabs.map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={view === id}
              className={`chron-tab${view === id ? ' active' : ''}`}
              onClick={() => {
                setFocusId(null);
                setView(id);
              }}
            >
              {label} <span className="chron-tab-count">{count.toLocaleString('de-DE')}</span>
            </button>
          ))}
        </div>
        <span className="chron-grow" />
        <button type="button" className="btn" title="Etwas Vergangenes mit frei wählbarem Zeitpunkt in die Chronik schreiben" onClick={() => backfill()}>
          <History size={14} /> Eintrag nachtragen
        </button>
      </header>
      <div className="chron-body">
        {view === 'verlauf' ? (
          <Verlauf
            filter={filter}
            onFilter={changeFilter}
            newestFirst={newestFirst}
            onNewestFirst={(value) => {
              setFocusId(null);
              setNewestFirst(value);
            }}
            onBackfill={() => backfill()}
            onOpenSession={openSession}
            onRemove={removal.remove}
            focusId={focusId}
            position={memory.position}
          />
        ) : (
          <Sessions selectedId={sessionId} onSelect={setSessionId} onBackfill={backfill} onRemove={removal.remove} focusId={focusId} />
        )}
      </div>
      {removal.bar}
      {dialog && (
        <BackfillDialog
          key={dialog.key}
          request={dialog}
          onClose={() => setDialog(null)}
          onAdded={(entryId) => {
            setDialog(null);
            removal.clear();
            setFocusId(entryId);
          }}
        />
      )}
    </div>
  );
}

/** „In der Mitschrift“ unter einer Seite: Zeilen, die sie nennen – ein Klick führt in die Chronik an die Zeile. */
export function PageLog({ pageId, lines }: { pageId: string; lines: LogEntry[] }) {
  const ws = useWorkspace();
  const app = useApp();
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  const shown = all ? lines.slice(0, 200) : lines.slice(0, 5);
  return (
    <section className="mentioned page-log" data-page={pageId}>
      <div className="mentioned-title">In der Mitschrift</div>
      <div className="page-log-list">
        {shown.map((e) => {
          const session = sessionOfEntry(ws.log, e);
          const kind = entryKindLabel(e);
          return (
            <button key={e.id} type="button" className="page-log-item" title="In der Chronik an dieser Zeile öffnen" onClick={() => app.openChronicle(e.id)}>
              <span className="page-log-when">{session ? `Session ${session.number}` : 'Ohne Session'}</span>
              <span className="page-log-text">
                {kind !== '' && <span className="page-log-kind">{kind} · </span>}
                <LogText text={e.text} refs={[]} />
              </span>
            </button>
          );
        })}
      </div>
      {lines.length > 5 && !all && (
        <button type="button" className="ghost-btn page-events-add" onClick={() => setAll(true)}>Alle {lines.length} Zeilen zeigen</button>
      )}
    </section>
  );
}
