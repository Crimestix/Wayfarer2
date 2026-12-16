/**
 * Ansicht „Kalender“ wie in LegendKeeper – im Kalender der Welt: ein Monat als Raster mit Wochentagen, heute
 * hervorgehoben, Mondphasen, Ereignisse als Leisten, die über mehrere Tage und Wochen laufen. Volle Wochen wachsen;
 * nichts wird versteckt. Zeitalter, die in den Monat reichen, stehen als kleine Marken neben dem Monatsnamen.
 * Gerechnet wird in domain/timelineViews.
 */
import { useMemo } from 'react';
import type { CalendarDef, MoonDef } from '../domain/calendar';
import type { TimelineItem } from '../domain/timelineTab';
import { calendarMonth, erasInMonth, monthTitle, moonMarksOnDay, quietMoonTone, weekdayNames } from '../domain/timelineViews';
import type { Point } from './context';
import { MoonGlyph } from './MoonGlyph';
import { cardVars } from './TimelineParts';
import { PageIcon } from './icons';

const BAR = 28;
const BAR_GAP = 4;
const HEAD = 32;

interface Props {
  cal: CalendarDef;
  /** Monde des Weltkalenders (ohne Kalender der Welt: der echte Mond); leer = keine Mondphasen. */
  moons: MoonDef[];
  year: number;
  month: number;
  /** Ereignisse ohne Zeitalter. */
  items: TimelineItem[];
  /** Alle sichtbaren Einträge; daraus die Zeitalter, die in den Monat reichen. */
  eras: TimelineItem[];
  /** Heute in der Welt (Tagesnummer); null ohne Kalender. */
  today: number | null;
  selected: string | null;
  onSelect: (id: string | null) => void;
  addTool: boolean;
  onEdit: (id: string) => void;
  onMenu: (id: string, at: Point) => void;
  onCreateDay: (dayIndex: number) => void;
  titleOf: (i: TimelineItem) => string;
  hover: { enter: (id: string, el: Element) => void; leave: () => void };
}

export function TimelineCalendar(p: Props) {
  const { cal } = p;
  const weeks = useMemo(() => calendarMonth(cal, p.year, p.month, p.items), [cal, p.year, p.month, p.items]);
  const byId = useMemo(() => new Map(p.items.map((i) => [i.id, i])), [p.items]);
  const cols = weeks[0]?.days.length ?? 7;
  const eras = useMemo(() => erasInMonth(cal, p.year, p.month, p.eras), [cal, p.year, p.month, p.eras]);
  const bar = (item: TimelineItem) => ({
    tabIndex: 0,
    role: 'button',
    'aria-label': p.titleOf(item),
    onFocus: () => p.onSelect(item.id),
    onClick: () => p.onEdit(item.id),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      p.onEdit(item.id);
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      p.hover.leave();
      p.onSelect(item.id);
      p.onMenu(item.id, { x: e.clientX, y: e.clientY });
    },
    onPointerEnter: (e: React.PointerEvent) => p.hover.enter(item.id, e.currentTarget),
    onPointerLeave: () => p.hover.leave(),
  });

  return (
    <div className="tl-cal">
      <div className="tl-cal-title">
        {monthTitle(cal, p.year, p.month)}
        {eras.map((era) => (
          <span key={era.id} className={`tl-cal-era${era.id === p.selected ? ' selected' : ''}`} style={cardVars(era)} title="Zeitalter" {...bar(era)}>
            <PageIcon name={era.icon} size={13} strokeWidth={2.2} />
            {p.titleOf(era)}
          </span>
        ))}
      </div>
      <div className="tl-cal-weekdays" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {weekdayNames(cal).slice(0, cols).map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className="tl-cal-weeks">
        {weeks.map((week, n) => (
          <div key={n} className="tl-cal-week" style={{ minHeight: Math.max(120, HEAD + week.rows * (BAR + BAR_GAP) + 10) }}>
            <div className="tl-cal-cells" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
              {week.days.map((d) => (
                <div
                  key={d.dayIndex}
                  className={`tl-cal-cell${d.inMonth ? '' : ' other'}${p.addTool ? ' adding' : ''}`}
                  onClick={() => p.addTool && p.onCreateDay(d.dayIndex)}
                  onDoubleClick={() => !p.addTool && p.onCreateDay(d.dayIndex)}
                  title={p.addTool ? 'Ereignis an diesem Tag anlegen' : undefined}
                >
                  <span className={`tl-cal-day${d.dayIndex === p.today ? ' today' : ''}`}>{d.day}</span>
                  <MoonMarks moons={p.moons} dayIndex={d.dayIndex} />
                </div>
              ))}
            </div>
            {week.segments.map((s) => {
              const item = byId.get(s.id);
              if (!item) return null;
              return (
                <div
                  key={s.id}
                  className={`tl-cal-bar${item.end === null ? ' point' : ''}${s.continuesLeft ? ' cont-left' : ''}${s.continuesRight ? ' cont-right' : ''}${item.id === p.selected ? ' selected' : ''}`}
                  style={{
                    left: `calc(${(s.from / cols) * 100}% + 4px)`,
                    width: `calc(${((s.to - s.from + 1) / cols) * 100}% - 8px)`,
                    top: HEAD + s.row * (BAR + BAR_GAP),
                    height: BAR,
                    ...cardVars(item),
                  }}
                  {...bar(item)}
                >
                  {item.end === null && <span className="tl-cal-stick" />}
                  <PageIcon name={item.icon} size={17} strokeWidth={2.2} />
                  <span className="tl-cal-bar-title">{p.titleOf(item)}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Mondphase oben rechts in der Zelle wie in LegendKeeper – nur an dem Tag, an dem ein Abschnitt eintritt. */
function MoonMarks({ moons, dayIndex }: { moons: MoonDef[]; dayIndex: number }) {
  const marks = moonMarksOnDay(moons, dayIndex);
  if (marks.length === 0) return null;
  // Die eigene Farbe des Mondes, halb mit dem ruhigen Grau gemischt (nie Rot oder Gold – dann nur das Grau).
  const toneOf = (m: MoonDef) => {
    const own = quietMoonTone(m.color);
    return own ? `color-mix(in srgb, ${own} 55%, var(--text-3))` : 'var(--text-3)';
  };
  return (
    <span className="tl-cal-moon">
      {marks.map((m) => (
        <MoonGlyph key={m.moon.id} moon={m.moon} time={m.time} phase={m.phase} size={14} tone={toneOf(m.moon)} />
      ))}
    </span>
  );
}
