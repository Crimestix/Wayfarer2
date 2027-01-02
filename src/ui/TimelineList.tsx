/**
 * Ansicht „Liste“ wie in LegendKeeper: links das Datum und der Abstand zum vorigen Ereignis („50 Jahre später“),
 * eine Linie mit Rauten, rechts große Karten mit Gruppe, Symbol, Titel und Zeitraum. Rechts am Rand eine
 * Mini-Übersicht zum Springen. Lange Listen zeichnen nur, was im Bild liegt; alle Einträge sind gleich hoch.
 * Gerechnet wird in domain/timelineViews und domain/timelineDense.
 */
import { EllipsisVertical, ExternalLink, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CalendarDef } from '../domain/calendar';
import { rowWindow, sampled } from '../domain/timelineDense';
import { formatItemWhen, laneOf, sortedItems, type PageTimeline, type TimelineItem } from '../domain/timelineTab';
import { durationText, listEntry } from '../domain/timelineViews';
import type { Point } from './context';
import { Picture } from './Picture';
import { cardVars } from './TimelineParts';
import { PageIcon } from './icons';

/** Höhe eines Eintrags samt Abstand und der Rand darüber (timeline.css: 160 + 8, 20). */
const PITCH = 168;
const PAD = 20;
/** Zeile der Mini-Übersicht. */
const MINI = 46;
/** Bis hierher wird die Liste ganz gezeichnet. */
const WHOLE = 120;
const MARKS = 48;

interface Props {
  cal: CalendarDef;
  timeline: PageTimeline;
  items: TimelineItem[];
  selected: string | null;
  /** Diesen Eintrag in die Mitte rollen (jedes Mal ein neues Objekt). */
  reveal: { id: string } | null;
  onEdit: (id: string) => void;
  onMenu: (id: string, at: Point) => void;
  onAdd: () => void;
  onOpenPage: (item: TimelineItem) => void;
  titleOf: (i: TimelineItem) => string;
  imageOf: (i: TimelineItem) => string | null;
}

function Diamond({ dashed = false }: { dashed?: boolean }) {
  return (
    <svg className={`tl-diamond${dashed ? ' dashed' : ''}`} width="30" height="30" viewBox="0 0 30 30" aria-hidden>
      <rect x="5.5" y="5.5" width="19" height="19" rx="1.5" transform="rotate(45 15 15)" />
    </svg>
  );
}

export function TimelineList(p: Props) {
  const { cal, timeline } = p;
  const entries = useMemo(() => sortedItems(p.items, cal), [cal, p.items]);
  const long = entries.length > WHOLE;
  const scroller = useRef<HTMLDivElement>(null);
  const [miniOpen, setMiniOpen] = useState(false);
  const [current, setCurrent] = useState(-1);
  const [range, setRange] = useState(() => rowWindow(entries.length, PITCH, 0, 900));
  const [miniTop, setMiniTop] = useState(0);
  const miniPanel = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );
  const look = (rolled = false) => {
    const el = scroller.current;
    if (!el) return;
    // Welcher Eintrag gerade in der Mitte steht – für die Mini-Übersicht.
    if (rolled) setCurrent(Math.max(0, Math.min(entries.length - 1, Math.floor((el.scrollTop + el.clientHeight / 2 - PAD) / PITCH))));
    const next = rowWindow(entries.length, PITCH, el.scrollTop - PAD, el.clientHeight);
    setRange((r) => (r.from === next.from && r.to === next.to ? r : next));
  };
  useLayoutEffect(() => look(), [entries.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => look());
    ro.observe(el);
    return () => ro.disconnect();
  }, [entries.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Höchstens einmal je Bild.
  const onScroll = () => {
    frame.current ??= requestAnimationFrame(() => {
      frame.current = null;
      look(true);
    });
  };
  const laneName = (i: TimelineItem) => {
    if (i.era) return 'Zeitalter';
    const id = laneOf(timeline, i);
    return timeline.lanes.find((l) => l.id === id)?.name ?? '';
  };
  const jump = (n: number, smooth = true) => {
    const el = scroller.current;
    if (!el || n < 0) return;
    const top = PAD + n * PITCH - (el.clientHeight - PITCH + 8) / 2;
    // Über weite Strecken sofort – sanft gerollt zöge alles dazwischen vorbei.
    el.scrollTo({ top, behavior: smooth && Math.abs(top - el.scrollTop) < 40 * PITCH ? 'smooth' : 'auto' });
    setCurrent(n);
  };
  useLayoutEffect(() => {
    if (p.reveal) jump(entries.findIndex((i) => i.id === p.reveal?.id), false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.reveal]);

  const from = long ? Math.min(range.from, entries.length - 1) : 0;
  const to = long ? Math.min(Math.max(range.to, from + 1), entries.length) : entries.length;
  // Die Karten hängen nicht an der Mini-Übersicht: Rollen zeichnet sie nicht neu.
  const column = useMemo(
    () => (
    <div className="tl-list-col">
      {from > 0 && <div style={{ height: from * PITCH - 8 }} />}
      {entries.slice(from, to).map((item, n) => {
        const { date, gap } = listEntry(cal, item, entries[from + n - 1]);
        const url = p.imageOf(item);
        const tag = laneName(item);
        const duration = durationText(cal, item);
        return (
          <div key={item.id} className="tl-entry" data-entry={item.id}>
            <div className="tl-entry-date">
              {date && (
                <span className="tl-entry-day" title={date}>
                  {date}
                </span>
              )}
              {gap && <span className="tl-entry-gap">{gap}</span>}
            </div>
            <div className="tl-entry-rail" style={cardVars(item)}>
              <Diamond />
              <span className="tl-entry-line" />
            </div>
            <div
              className={`tl-entry-card${item.id === p.selected ? ' selected' : ''}${url ? ' has-image' : ''}`}
              style={cardVars(item)}
              role="button"
              tabIndex={0}
              onClick={() => p.onEdit(item.id)}
              onKeyDown={(e) => e.key === 'Enter' && p.onEdit(item.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                p.onMenu(item.id, { x: e.clientX, y: e.clientY });
              }}
            >
              {url && <Picture url={url} w={800} h={160} fit={item.image?.source === 'file' ? item.image.fit : 'cover'} className="tl-entry-image" />}
              {tag && <span className="tl-entry-tag">{tag}</span>}
              <div className="tl-entry-content">
                <span className="tl-entry-iconbox">
                  <PageIcon name={item.icon} size={30} strokeWidth={1.75} />
                </span>
                <span className="tl-card-text">
                  <span className="tl-card-title">{p.titleOf(item)}</span>
                  <span className="tl-card-when">
                    {formatItemWhen(cal, item)}
                    {duration && ` ${duration}`}
                    {item.place && ` · ${item.place}`}
                  </span>
                </span>
                <span className="tl-grow" />
                {item.pageId && (
                  <button
                    type="button"
                    className="icon-btn tl-entry-btn"
                    title="Seite öffnen"
                    onClick={(e) => {
                      e.stopPropagation();
                      p.onOpenPage(item);
                    }}
                  >
                    <ExternalLink size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn tl-entry-btn tl-entry-more"
                  title="Mehr"
                  onClick={(e) => {
                    e.stopPropagation();
                    const r = e.currentTarget.getBoundingClientRect();
                    p.onMenu(item.id, { x: r.left, y: r.bottom + 4 });
                  }}
                >
                  <EllipsisVertical size={16} />
                </button>
              </div>
            </div>
          </div>
        );
      })}
      {to < entries.length && <div style={{ height: (entries.length - to) * PITCH - 8 }} />}
      <div className="tl-entry">
        <div className="tl-entry-date" />
        <div className="tl-entry-rail">
          <Diamond dashed />
        </div>
        <button type="button" className="tl-entry-card tl-entry-add" onClick={p.onAdd}>
          <Plus size={16} /> Ereignis anlegen
        </button>
      </div>
    </div>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, from, to, p.selected, p.titleOf, p.imageOf, p.onEdit, p.onMenu, p.onAdd, p.onOpenPage, timeline, cal],
  );

  // Die Mini-Übersicht: bei langen Listen nur so viele Striche, wie hinpassen, und ein Feld, das beim Eintrag der Mitte aufgeht.
  const marks = useMemo(() => sampled(entries.length, long ? MARKS : entries.length), [entries.length, long]);
  const activeMark = long && current >= 0 ? marks[Math.round((current / Math.max(1, entries.length - 1)) * (marks.length - 1))] : current;
  const mini = long ? rowWindow(entries.length, MINI, miniTop, 900) : { from: 0, to: entries.length };
  useLayoutEffect(() => {
    const el = miniPanel.current;
    if (!miniOpen || !long || !el) return;
    el.scrollTop = current * MINI - el.clientHeight / 2;
    setMiniTop(el.scrollTop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [miniOpen]);

  return (
    <div className="tl-list-view">
      <div
        ref={scroller}
        className="tl-list-scroll"
        onScroll={onScroll}
      >
        {column}
      </div>

      {entries.length > 1 && (
        <div className="tl-mini" onPointerEnter={() => setMiniOpen(true)} onPointerLeave={() => setMiniOpen(false)}>
          <div className="tl-mini-marks">
            {marks.map((n) => (
              <span key={n} className={`tl-mini-mark${n === activeMark ? ' active' : ''}`} />
            ))}
          </div>
          {miniOpen && (
            <div ref={miniPanel} className="tl-mini-panel" onScroll={(e) => long && setMiniTop(e.currentTarget.scrollTop)}>
              {mini.from > 0 && <div style={{ height: mini.from * MINI }} />}
              {entries.slice(mini.from, mini.to).map((item, k) => (
                <button
                  key={item.id}
                  type="button"
                  className={`tl-mini-row${mini.from + k === current ? ' active' : ''}`}
                  style={long ? { height: MINI, boxSizing: 'border-box' } : undefined}
                  onClick={() => jump(mini.from + k)}
                >
                  <PageIcon name={item.icon} size={15} />
                  <span className="tl-card-text">
                    <span className="tl-mini-title">{p.titleOf(item)}</span>
                    <span className="tl-mini-when">{formatItemWhen(cal, item)}</span>
                  </span>
                </button>
              ))}
              {mini.to < entries.length && <div style={{ height: (entries.length - mini.to) * MINI }} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
