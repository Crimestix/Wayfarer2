/**
 * Ansicht „Liste“ wie in LegendKeeper: links das Datum und der Abstand zum vorigen Ereignis („50 Jahre später“),
 * eine Linie mit Rauten, rechts große Karten mit Gruppe, Symbol, Titel und Zeitraum. Rechts am Rand eine
 * Mini-Übersicht zum Springen. Gerechnet wird in domain/timelineViews.
 */
import { EllipsisVertical, ExternalLink, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CalendarDef } from '../domain/calendar';
import { formatItemWhen, laneOf, type PageTimeline, type TimelineItem } from '../domain/timelineTab';
import { durationText, listEntries } from '../domain/timelineViews';
import type { Point } from './context';
import { cardVars, imageStyle } from './TimelineParts';
import { PageIcon } from './icons';

interface Props {
  cal: CalendarDef;
  timeline: PageTimeline;
  items: TimelineItem[];
  selected: string | null;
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
  const entries = useMemo(() => listEntries(cal, p.items), [cal, p.items]);
  const scroller = useRef<HTMLDivElement>(null);
  const [miniOpen, setMiniOpen] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const frame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );
  // Welcher Eintrag gerade in der Mitte steht – für die Mini-Übersicht. Höchstens einmal je Bild und mit einem
  // einzigen Treffertest, statt alle Einträge zu vermessen.
  const onScroll = () => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const el = scroller.current;
      const col = el?.querySelector('.tl-list-col');
      if (!el || !col) return;
      const box = el.getBoundingClientRect();
      const c = col.getBoundingClientRect();
      const hit = document.elementFromPoint(c.left + c.width / 2, box.top + box.height / 2);
      const id = hit?.closest<HTMLElement>('[data-entry]')?.dataset['entry'];
      if (id) setCurrent(id);
    });
  };
  const laneName = (i: TimelineItem) => {
    if (i.era) return 'Zeitalter';
    const id = laneOf(timeline, i);
    return timeline.lanes.find((l) => l.id === id)?.name ?? '';
  };
  const jump = (id: string) => {
    const el = scroller.current?.querySelector(`[data-entry="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setCurrent(id);
  };

  // Die Karten hängen nicht an der Mini-Übersicht: Rollen zeichnet sie nicht neu.
  const column = useMemo(
    () => (
    <div className="tl-list-col">
      {entries.map(({ item, date, gap }) => {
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
              {url && <span className="tl-entry-image" style={imageStyle(url, item.image?.source === 'file' ? item.image.fit : 'cover')} />}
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
    [entries, p.selected, p.titleOf, p.imageOf, p.onEdit, p.onMenu, p.onAdd, p.onOpenPage, timeline, cal],
  );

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
            {entries.map(({ item }) => (
              <span key={item.id} className={`tl-mini-mark${item.id === current ? ' active' : ''}`} />
            ))}
          </div>
          {miniOpen && (
            <div className="tl-mini-panel">
              {entries.map(({ item }) => (
                <button key={item.id} type="button" className={`tl-mini-row${item.id === current ? ' active' : ''}`} onClick={() => jump(item.id)}>
                  <PageIcon name={item.icon} size={15} />
                  <span className="tl-card-text">
                    <span className="tl-mini-title">{p.titleOf(item)}</span>
                    <span className="tl-mini-when">{formatItemWhen(cal, item)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
