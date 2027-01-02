/**
 * Bausteine der Zeitleiste, die alle drei Ansichten teilen: Farben einer Karte, die Karte selbst, die Vorschau
 * beim Darüberfahren, das Rechtsklick-Menü und die Datumswahl. Gerechnet wird in domain/timelineTab und
 * domain/timelineViews.
 */
import { Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Copy, ExternalLink, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CalendarDef } from '../domain/calendar';
import { displayTitle } from '../domain/pages';
import {
  dateAt, formatHistoryDate, formatItemWhen, TIMELINE_OPACITIES, TIMELINE_PALETTE, timeAtDate,
  type PageTimeline, type TimelineItem, type TimelinePrecision,
} from '../domain/timelineTab';
import { calendarMonth, CARD_TEXT, cardFill, durationText, monthTitle, parseHistoryDate, shiftCalendarMonth, weekdayNames } from '../domain/timelineViews';
import type { Page } from '../domain/types';
import { useWorkspace, type Point } from './context';
import { PageIcon } from './icons';
import { Picture } from './Picture';

export const PRECISION_LABELS: Record<TimelinePrecision, string> = { year: 'Jahr', month: 'Monat', day: 'Tag', time: 'Uhrzeit' };

/**
 * CSS-Variablen einer Karte: Farbe (für Kante und Rand), Füllung für die dunkle und die helle Fassung, Deckkraft und
 * Schrift. Die Schrift ist immer hell wie in LegendKeeper; die Füllung wird dafür nötigenfalls dunkler (cardFill).
 */
export function cardVars(item: Pick<TimelineItem, 'color' | 'opacity'>): CSSProperties {
  const fill = cardFill(item.color, item.opacity);
  return {
    ['--ev' as string]: item.color,
    ['--ev-fill' as string]: fill.dark,
    ['--ev-shown' as string]: fill.shown,
    ['--ev-solid' as string]: fill.light,
    ['--ev-p' as string]: `${Math.round(item.opacity * 100)}%`,
    ['--ev-text' as string]: CARD_TEXT,
  };
}

/**
 * Ein Farbfeld (Farbwahl, Deckkraft, Raute in der Liste) zeigt die Füllung, die die Karte wirklich bekommt – im
 * Dunkeln wie im Hellen –, nicht die gespeicherte Farbe.
 */
export function swatchVars(color: string, opacity: number): CSSProperties {
  const fill = cardFill(color, opacity);
  return { ['--sw-dark' as string]: fill.shown, ['--sw-light' as string]: fill.light, ['--sw-edge' as string]: color };
}

/** Titel eines Ereignisses; ohne eigenen Titel der der verknüpften Seite. */
export function useTitleOf(): (i: TimelineItem) => string {
  const ws = useWorkspace();
  return (i) => i.title.trim() || (i.pageId ? displayTitle(ws.get(i.pageId) ?? { title: '' }) : '') || 'Ohne Titel';
}

/** Bildadresse eines Ereignisses: das Banner der verknüpften Seite oder die eigene Datei; null ohne Bild. */
export function useImageOf(): (i: TimelineItem) => string | null {
  const ws = useWorkspace();
  const version = ws.getVersion();
  return useCallback((i) => {
    if (!i.image) return null;
    if (i.image.source === 'page') {
      const banner = i.pageId ? ws.get(i.pageId)?.banner : null;
      return banner ? ws.store.imageUrl(banner.file) || null : null;
    }
    return /^https?:\/\//i.test(i.image.name) ? i.image.name : ws.store.imageUrl(i.image.name) || null;
    // `version` steht für den Stand der Welt: Ein neues Banner ändert die Karten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws, version]);
}

export function imageStyle(url: string | null, fit: 'cover' | 'tile' = 'cover'): CSSProperties | undefined {
  if (!url) return undefined;
  return fit === 'tile' ? { backgroundImage: `url("${url}")`, backgroundSize: '96px', backgroundRepeat: 'repeat' } : { backgroundImage: `url("${url}")`, backgroundSize: 'cover', backgroundPosition: 'center' };
}

/** Symbol (oder an seiner Stelle das Bild), fetter Titel und Datumszeile – der Inhalt jeder Karte. Wo sie stehen, sagt cardTextLeft. */
export function CardText({ icon, title, when, iconSize = 20, picture }: { icon: string; title: string; when: string; iconSize?: number; picture?: ReactNode }) {
  return (
    <>
      {picture ?? <PageIcon name={icon} size={iconSize} strokeWidth={2} className="tl-card-icon" />}
      <span className="tl-card-text">
        <span className="tl-card-title">{title}</span>
        <span className="tl-card-when">{when}</span>
      </span>
    </>
  );
}

// ── Vorschau beim Darüberfahren ────────────────────────────────────────────

export interface HoverTarget {
  id: string;
  rect: DOMRect;
}

/** Nach einer halben Sekunde über einer Karte erscheint darunter eine Vorschau. */
export function useHoverPreview(): { target: HoverTarget | null; enter: (id: string, el: Element) => void; leave: () => void } {
  const [target, setTarget] = useState<HoverTarget | null>(null);
  const timer = useRef<number | null>(null);
  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  return {
    target,
    enter: (id, el) => {
      clear();
      timer.current = window.setTimeout(() => setTarget({ id, rect: el.getBoundingClientRect() }), 500);
    },
    leave: () => {
      clear();
      setTarget(null);
    },
  };
}

export function HoverCard({ cal, item, rect, title, url }: { cal: CalendarDef; item: TimelineItem; rect: DOMRect; title: string; url: string | null }) {
  const ws = useWorkspace();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Point>({ x: rect.left, y: rect.bottom + 6 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = rect.bottom + 6 + r.height < window.innerHeight - 8;
    setPos({ x: Math.max(8, Math.min(Math.max(rect.left, 8), window.innerWidth - r.width - 8)), y: below ? rect.bottom + 6 : Math.max(8, rect.top - r.height - 6) });
  }, [rect]);
  const linked: Page | undefined = item.pageId ? ws.get(item.pageId) : undefined;
  const note = item.note.trim();
  return createPortal(
    <div ref={ref} className={`tl-hover${url ? ' has-image' : ''}`} style={{ left: pos.x, top: pos.y, ...cardVars(item) }}>
      {url && <Picture url={url} w={320} h={108} className="tl-hover-image" fit={item.image?.source === 'file' ? item.image.fit : 'cover'} />}
      <div className="tl-hover-head">
        <span className="tl-hover-icon">
          <PageIcon name={item.icon} size={18} strokeWidth={2} />
        </span>
        <span className="tl-card-text">
          <span className="tl-card-title">{title}</span>
          <span className="tl-card-when">
            {formatItemWhen(cal, item)} {durationText(cal, item)}
          </span>
        </span>
      </div>
      {linked && (
        <div className="tl-hover-page">
          <PageIcon name={linked.icon} size={13} /> {displayTitle(linked)}
        </div>
      )}
      {item.place && (
        <div className="tl-hover-page">
          <MapPin size={13} /> {item.place}
        </div>
      )}
      {note && <div className="tl-hover-note">{note.length > 180 ? `${note.slice(0, 180)} …` : note}</div>}
    </div>,
    document.body,
  );
}

// ── Rechtsklick-Menü ───────────────────────────────────────────────────────

/** Die sechs Farben der Schnellwahl wie in LegendKeeper (Hell, Türkis, Blau, Violett, Rosé, Lehm) – gedämpft. */
const QUICK_COLORS = [TIMELINE_PALETTE[0]?.[0], TIMELINE_PALETTE[1]?.[3], TIMELINE_PALETTE[1]?.[4], TIMELINE_PALETTE[1]?.[5], TIMELINE_PALETTE[1]?.[6], TIMELINE_PALETTE[1]?.[7]].filter((c): c is string => typeof c === 'string');

export interface EventMenuActions {
  onColor: (color: string) => void;
  onOpacity: (opacity: number) => void;
  onEdit: () => void;
  onOpenPage: (() => void) | null;
  onDuplicate: () => void;
  onLane: (laneId: string) => void;
  onPrecision: (p: TimelinePrecision) => void;
  onRemove: () => void;
}

/** Rechtsklick auf ein Ereignis: Farbe, Deckkraft, Bearbeiten, Duplizieren, Gruppe, Genauigkeit, Entfernen. */
export function EventMenu({ at, item, timeline, laneId, actions, onClose }: { at: Point; item: TimelineItem; timeline: PageTimeline; laneId: string | null; actions: EventMenuActions; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const [open, setOpen] = useState<'lane' | 'precision' | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)) });
    el.focus();
  }, [at, open]);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const entry = (label: string, icon: ReactNode, fn: () => void, extra = '') => (
    <button type="button" className={`menu-item${extra}`} onClick={run(fn)}>
      <span className="menu-icon">{icon}</span>
      <span className="menu-label">{label}</span>
    </button>
  );
  return createPortal(
    <div
      ref={ref}
      className="menu tl-menu"
      style={{ left: pos.x, top: pos.y }}
      tabIndex={-1}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="tl-menu-colors">
        {QUICK_COLORS.map((c) => (
          <button key={c} type="button" className={`tl-swatch fill${item.color.toLowerCase() === c ? ' active' : ''}`} style={swatchVars(c, 1)} title={c} onClick={run(() => actions.onColor(c))} />
        ))}
        <button type="button" className="tl-swatch tl-swatch-more" title="Weitere Farben" onClick={run(actions.onEdit)}>
          <Plus size={13} />
        </button>
      </div>
      <div className="tl-menu-opacity">
        <span>Deckkraft</span>
        {TIMELINE_OPACITIES.map((o) => (
          <button
            key={o}
            type="button"
            className={`tl-opacity${item.opacity === o ? ' active' : ''}`}
            title={`${Math.round(o * 100)} %`}
            style={swatchVars(item.color, o)}
            onClick={run(() => actions.onOpacity(o))}
          />
        ))}
      </div>
      <div className="menu-sep" />
      {entry('Bearbeiten', <Pencil size={14} />, actions.onEdit)}
      {actions.onOpenPage && entry('Seite öffnen', <ExternalLink size={14} />, actions.onOpenPage)}
      {entry('Duplizieren', <Copy size={14} />, actions.onDuplicate)}
      {!item.era && timeline.lanes.length > 1 && (
        <button type="button" className="menu-item" onClick={() => setOpen(open === 'lane' ? null : 'lane')}>
          <span className="menu-icon" />
          <span className="menu-label">In Gruppe verschieben</span>
          <ChevronRight size={14} className={`tl-menu-more${open === 'lane' ? ' open' : ''}`} />
        </button>
      )}
      {open === 'lane' &&
        timeline.lanes.map((l, i) => (
          <button key={l.id} type="button" className="menu-item tl-menu-sub" onClick={run(() => actions.onLane(l.id))}>
            <span className="menu-check">{l.id === laneId && <Check size={14} />}</span>
            <span className="menu-label">{l.name || `Gruppe ${i + 1}`}</span>
          </button>
        ))}
      <button type="button" className="menu-item" onClick={() => setOpen(open === 'precision' ? null : 'precision')}>
        <span className="menu-icon" />
        <span className="menu-label">Genauigkeit</span>
        <ChevronRight size={14} className={`tl-menu-more${open === 'precision' ? ' open' : ''}`} />
      </button>
      {open === 'precision' && (
        <>
          <div className="tl-menu-note">Welche Teile des Datums zählen</div>
          {(['year', 'month', 'day', 'time'] as const).map((p) => (
            <button key={p} type="button" className="menu-item tl-menu-sub" onClick={run(() => actions.onPrecision(p))}>
              <span className="menu-check">{item.precision === p && <Check size={14} />}</span>
              <span className="menu-label">{PRECISION_LABELS[p]}</span>
            </button>
          ))}
        </>
      )}
      <div className="menu-sep" />
      {entry('Entfernen', <Trash2 size={14} />, actions.onRemove, ' danger')}
    </div>,
    document.body,
  );
}

// ── Datumswahl ─────────────────────────────────────────────────────────────

/**
 * Schwebende Datumswahl wie in LegendKeeper: « ‹ Monat Jahr › », Tagesraster und ein Feld zum Eintippen. Ein Klick
 * auf einen Tag wählt ihn (Genauigkeit Tag); Eingetipptes bringt seine eigene Genauigkeit mit.
 */
export function DatePopover({
  cal, time, at, onPick, onClose, monthOnly = false,
}: {
  cal: CalendarDef;
  time: number;
  at: Point;
  onPick: (time: number, precision: TimelinePrecision) => void;
  onClose: () => void;
  monthOnly?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const start = dateAt(cal, time);
  const [shown, setShown] = useState({ year: start.year, month: start.month });
  const [text, setText] = useState('');
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)) });
  }, [at]);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('mousedown', down, true);
    return () => window.removeEventListener('mousedown', down, true);
  }, [onClose]);
  const weeks = useMemo(() => calendarMonth(cal, shown.year, shown.month, []), [cal, shown]);
  const step = (delta: number) => setShown(shiftCalendarMonth(cal, shown.year, shown.month, delta));
  const parsed = text.trim() ? parseHistoryDate(cal, text) : null;
  const offset = cal.eras[0]?.offset ?? 0;
  const selectedDay = Math.floor(time / 1440);
  // Ein anderer Tag behält die Uhrzeit des bisherigen Datums.
  const minuteOfDay = time - selectedDay * 1440;
  return createPortal(
    <div ref={ref} className="tl-datepop" style={{ left: pos.x, top: pos.y }} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="tl-datepop-nav">
        <button type="button" className="icon-btn" title="Ein Jahr zurück" onClick={() => step(-cal.months.length)}>
          <ChevronsLeft size={15} />
        </button>
        <button type="button" className="icon-btn" title="Einen Monat zurück" onClick={() => step(-1)}>
          <ChevronLeft size={15} />
        </button>
        <span className="tl-datepop-title">{monthTitle(cal, shown.year, shown.month)}</span>
        <button type="button" className="icon-btn" title="Einen Monat vor" onClick={() => step(1)}>
          <ChevronRight size={15} />
        </button>
        <button type="button" className="icon-btn" title="Ein Jahr vor" onClick={() => step(cal.months.length)}>
          <ChevronsRight size={15} />
        </button>
      </div>
      <div className="tl-datepop-pick">
        <select className="input small" value={shown.month} onChange={(e) => setShown({ ...shown, month: Number(e.target.value) })} aria-label="Monat">
          {cal.months.map((m, i) => (
            <option key={i} value={i}>
              {m.name}
            </option>
          ))}
        </select>
        <input
          className="input small"
          inputMode="numeric"
          aria-label="Jahr"
          value={shown.year - offset}
          onChange={(e) => {
            const y = Number(e.target.value);
            if (Number.isInteger(y) && e.target.value.trim() !== '') setShown({ ...shown, year: y + offset });
          }}
        />
      </div>
      {monthOnly ? (
        <button
          type="button"
          className="btn primary tl-datepop-month"
          onClick={() => {
            const t = timeAtDate(cal, { year: shown.year, month: shown.month, day: 1 });
            if (t !== null) onPick(t, 'month');
          }}
        >
          Diesen Monat zeigen
        </button>
      ) : (
        <div className="tl-datepop-grid" style={{ gridTemplateColumns: `repeat(${weeks[0]?.days.length ?? 7}, 1fr)` }}>
          {weekdayNames(cal).map((w, i) => (
            <span key={`w${i}`} className="tl-datepop-wd">
              {w.slice(0, 2)}
            </span>
          ))}
          {weeks.flatMap((w) =>
            w.days.map((d) => (
              <button
                key={d.dayIndex}
                type="button"
                className={`tl-datepop-day${d.inMonth ? '' : ' other'}${d.dayIndex === selectedDay ? ' active' : ''}`}
                onClick={() => onPick(d.dayIndex * 1440 + minuteOfDay, 'day')}
              >
                {d.day}
              </button>
            )),
          )}
        </div>
      )}
      <form
        className="tl-datepop-text"
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed) onPick(parsed.time, parsed.precision);
        }}
      >
        <input
          className={`input small${text.trim() && !parsed ? ' invalid' : ''}`}
          placeholder={`z. B. ${formatHistoryDate(cal, time, 'year')}`}
          title={`Datum eintippen, z. B. „${formatHistoryDate(cal, time, 'year')}“, „${formatHistoryDate(cal, time, 'month')}“ oder „${formatHistoryDate(cal, time, 'day')}“`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
        <button type="submit" className="btn" disabled={!parsed}>
          Übernehmen
        </button>
      </form>
    </div>,
    document.body,
  );
}
