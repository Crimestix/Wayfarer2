/**
 * Zeitstrahl der Chronik (wie in Wayfarer 1): Tagesüberschriften, Einträge und Session-Grenzen. Lädt beim Rollen
 * portionsweise nach, damit auch eine Mitschrift mit Tausenden Zeilen flüssig bleibt.
 */
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MINUTES_PER_DAY, dayIndexOf, weekdayOfDay } from '../domain/calendar';
import type { LogEntry } from '../domain/sessionLog';
import { sessionTitle } from '../domain/sessions';
import { formatRealDate, relativeDay, rowsUntil, worldDate, worldDateTime, worldDayMonth, type SessionMarker, type TimelineRow } from '../domain/timeline';
import { useWorkspace } from './context';
import { LogLine } from './LogLine';
import { MoonGlyph } from './MoonGlyph';

/** So viele Zeilen erscheinen zuerst und kommen je Nachladen dazu. */
export const TIMELINE_PAGE = 120;

function DayHeader({ day, count }: { day: number; count: number }) {
  const ws = useWorkspace();
  const cal = ws.world.calendar;
  const time = day * MINUTES_PER_DAY;
  const today = dayIndexOf(ws.world.now);
  const weekday = cal ? cal.weekdays[weekdayOfDay(cal, day)] ?? '' : '';
  return (
    <header className="chron-day" data-today={day === today || undefined}>
      <span className="chron-day-date">{worldDate(cal, time)}</span>
      {weekday !== '' && <span className="chron-day-weekday">{weekday}</span>}
      {cal && cal.moons.length > 0 && (
        <span className="chron-day-moons">
          {cal.moons.map((moon) => <MoonGlyph key={moon.id} moon={moon} time={time + MINUTES_PER_DAY / 2} size={15} />)}
        </span>
      )}
      <span className="chron-grow" />
      <span className="chron-day-rel">{relativeDay(today, day)}</span>
      <span className="chron-day-count" title={count === 1 ? '1 Eintrag' : `${count} Einträge`}>{count}</span>
    </header>
  );
}

function Marker({ marker, dated, onOpen }: { marker: SessionMarker; dated: boolean; onOpen?: ((sessionId: string) => void) | undefined }) {
  const cal = useWorkspace().world.calendar;
  const { session, edge, at } = marker;
  const title = sessionTitle(session);
  const detail = [dated ? `am ${worldDayMonth(cal, at)}` : '', title !== '' ? `„${title}“` : '', edge === 'start' && session.realDate !== '' ? formatRealDate(session.realDate) : '']
    .filter((t) => t !== '')
    .join(' · ');
  const when = worldDateTime(cal, at);
  const body = (
    <>
      <span className="chron-marker-label">Session {session.number} {edge === 'start' ? 'beginnt' : 'endet'}</span>
      {detail !== '' && <span className="chron-marker-detail">{detail}</span>}
    </>
  );
  return onOpen ? (
    <button type="button" className="chron-marker" data-edge={edge} title={`${when} – diese Session öffnen`} onClick={() => onOpen(session.id)}>{body}</button>
  ) : (
    <div className="chron-marker" data-edge={edge} title={when}>{body}</div>
  );
}

/** Ein Eintrag, der beim Nachladen weiterer Einträge nicht neu gezeichnet wird. */
const Entry = memo(function Entry({ entry, focus, onRemove }: { entry: LogEntry; focus: boolean; onRemove: (entry: LogEntry) => void }) {
  return <LogLine entry={entry} focus={focus} onRemove={onRemove} />;
});

export interface TimelineProps {
  rows: TimelineRow[];
  onRemove: (entry: LogEntry) => void;
  onOpenSession?: (sessionId: string) => void;
  /** Tagesüberschriften bleiben beim Rollen oben stehen. */
  stickyDays?: boolean;
  /** So viele Zeilen sofort zeigen – um eine frühere Rollstelle wiederherzustellen. */
  initialLimit?: number;
  /** Meldet, wie viele Zeilen gerade geladen sind. */
  onLimit?: (limit: number) => void;
  /** Eintrag, der hervorgehoben und in den Blick gerollt wird. */
  focusId?: string | null;
}

export function Timeline({ rows, onRemove, onOpenSession, stickyDays = true, initialLimit = TIMELINE_PAGE, onLimit, focusId = null }: TimelineProps) {
  const [limit, setLimit] = useState(Math.max(TIMELINE_PAGE, initialLimit));
  useEffect(() => onLimit?.(limit), [limit, onLimit]);
  // Der gesuchte Eintrag liegt weiter hinten: so weit laden, dass er dabei ist.
  const needed = focusId !== null ? rowsUntil(rows, focusId) : 0;
  useEffect(() => {
    if (needed > 0) setLimit((n) => (needed + 20 > n ? needed + TIMELINE_PAGE : n));
  }, [needed]);
  const sentinel = useRef<HTMLDivElement>(null);
  const more = rows.length > limit;

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more) return undefined;
    const grow = () => setLimit((n) => n + TIMELINE_PAGE);
    // Beim Rollen prüfen, ob die Schwelle in den Blick kommt – und zusätzlich beobachten, falls sie schon dort steht.
    const box = el.closest('.chron-scroll');
    const onScroll = () => {
      if (box && el.getBoundingClientRect().top < box.getBoundingClientRect().bottom) grow();
    };
    box?.addEventListener('scroll', onScroll, { passive: true });
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((hits) => { if (hits.some((hit) => hit.isIntersecting)) grow(); });
    observer?.observe(el);
    return () => {
      box?.removeEventListener('scroll', onScroll);
      observer?.disconnect();
    };
  }, [more, limit]);

  const blocks = useMemo(() => {
    let shown = rows.slice(0, limit);
    // Keine Tagesüberschrift ohne ihre Einträge am Ende stehen lassen.
    while (shown.length > 0 && (shown[shown.length - 1] as TimelineRow).type === 'day') shown = shown.slice(0, -1);
    const out: ReactNode[] = [];
    let run: LogEntry[] = [];
    const flush = () => {
      const first = run[0];
      if (!first) return;
      out.push(
        <div key={`e-${first.id}`} className="chron-run">
          {run.map((entry) => <Entry key={entry.id} entry={entry} focus={entry.id === focusId} onRemove={onRemove} />)}
        </div>,
      );
      run = [];
    };
    for (const row of shown) {
      if (row.type === 'entry') {
        run.push(row.entry);
        continue;
      }
      flush();
      if (row.type === 'day') out.push(<DayHeader key={`d-${row.day}-${out.length}`} day={row.day} count={row.count} />);
      else out.push(<Marker key={`m-${row.session.id}-${row.edge}`} marker={row} dated={row.dated} onOpen={onOpenSession} />);
    }
    flush();
    return out;
  }, [rows, limit, onRemove, onOpenSession, focusId]);

  const remaining = rows.slice(limit).filter((row) => row.type === 'entry').length;
  return (
    <div className="chron-timeline" data-sticky={stickyDays || undefined}>
      {blocks}
      {more && (
        <div className="chron-more">
          <div ref={sentinel} className="chron-more-sentinel" aria-hidden />
          <button type="button" className="ghost-btn" onClick={() => setLimit((n) => n + TIMELINE_PAGE)}>
            Weitere Einträge zeigen ({remaining.toLocaleString('de-DE')})
          </button>
        </div>
      )}
    </div>
  );
}
