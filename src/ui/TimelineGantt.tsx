/**
 * Ansicht „Zeitleiste“ wie in LegendKeeper: zweistufiges Lineal, Zeitalter als dünne Bänder fest darunter, Gruppen
 * untereinander, Ereignisse als Karten mit Symbol, Titel und Datum. Strg+Rad (und das Zusammenziehen auf dem
 * Trackpad) zoomt um den Zeiger; das Rad rollt die Gruppen, solange sie nicht in die Fläche passen, sonst zoomt es
 * wie in LegendKeeper. Seitliches Wischen und Umschalt+Rad verschieben. Ziehen verschiebt den Ausschnitt in beide
 * Richtungen (Hand-Werkzeug überall, sonst auf freier Fläche), eine Karte in der Zeit und in eine andere Gruppe, ihre
 * Kanten den Beginn oder das Ende. Gezeichnet wird nur, was im Ausschnitt liegt; Gruppen mit sehr vielen Ereignissen
 * fassen dicht Liegendes als „+37“ zusammen (domain/timelineDense).
 * Mit dem Anlege-Werkzeug legt ein Klick einen Zeitpunkt an, Ziehen einen Zeitraum. Gerechnet wird in
 * domain/timelineTab und domain/timelineViews.
 */
import { ArrowRightToLine, ChevronDown, ChevronRight, EllipsisVertical, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { CalendarDef } from '../domain/calendar';
import {
  changeLane, formatHistoryDate, formatItemWhen, itemEnd, itemRanks, laneOf, moveItem, panView, patchItem, resizeItem, zoomView,
  type PageTimeline, type SessionBar, type TimelineItem, type TimelineLane, type TimelinePrecision, type TimeView,
} from '../domain/timelineTab';
import { CARD, CARD_PICTURE, cardBox, cardFootprint, cardTextLeft, draggedStart, laneHeight, laneRows, LANE_PAD_TOP, pictureSpace, POINT_SLACK, pointWidth, precisionOfUnit, rangeText, rowPitch, rulerTiers, snapTime } from '../domain/timelineViews';
import { CLUSTER_ROW, CLUSTER_WIDTH, clusterView, DENSE_ROWS, isDense, packDense, scaleOf, type DenseCluster } from '../domain/timelineDense';
import { isDerivedId } from '../domain/timelineQuick';
import type { Point } from './context';
import { Menu, type MenuEntry } from './Menu';
import { Picture } from './Picture';
import { cardVars, CardText } from './TimelineParts';
import { PageIcon } from './icons';

export const GUTTER = 56;
const RULER = 80;
const ERA_ROW = 22;

export type TimelineTool = 'select' | 'hand' | 'add';

export interface NewDraft {
  start: number;
  end: number | null;
  laneId: string | null;
  precision: TimelinePrecision;
}

interface Props {
  cal: CalendarDef;
  timeline: PageTimeline;
  /** Sichtbare Gruppen (ausgeblendete fehlen). */
  lanes: TimelineLane[];
  view: TimeView;
  setView: (v: TimeView) => void;
  onWidth: (w: number) => void;
  tool: TimelineTool;
  selected: string | null;
  /** Dieses Ereignis ins Bild rollen (jedes Mal ein neues Objekt). */
  reveal: { id: string } | null;
  onSelect: (id: string | null) => void;
  onEdit: (id: string) => void;
  onMenu: (id: string, at: Point) => void;
  onCreate: (draft: NewDraft) => void;
  onOpenPage: (item: TimelineItem) => void;
  change: (fn: (t: PageTimeline) => PageTimeline) => void;
  /** Eine Karte wurde gezogen (verschoben oder in der Länge geändert) – für „Rückgängig“. */
  onMoved: (before: TimelineItem, after: TimelineItem) => void;
  onAddLane: () => void;
  onRemoveLane: (id: string) => void;
  sessions: SessionBar[];
  showSessions: boolean;
  now: number | null;
  titleOf: (i: TimelineItem) => string;
  imageOf: (i: TimelineItem) => string | null;
  hover: { enter: (id: string, el: Element) => void; leave: () => void };
}

type Drag =
  | { kind: 'pan'; x: number; y: number; from: TimeView; scrollTop: number; moved: boolean }
  | { kind: 'move'; id: string; x: number; y: number; orig: TimelineItem; moved: boolean }
  | { kind: 'resize'; id: string; x: number; edge: 'start' | 'end'; orig: TimelineItem; moved: boolean }
  | { kind: 'create'; laneId: string | null; a: number; b: number; x: number; moved: boolean };

/** Breite eines Textes in einer Schrift (gemessen, nicht geschätzt); zwischengespeichert. */
const measureCache = new Map<string, number>();
let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, font: string): number {
  const key = `${font}|${text}`;
  const hit = measureCache.get(key);
  if (hit !== undefined) return hit;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  let w = text.length * 7;
  if (measureCtx) {
    measureCtx.font = font;
    w = measureCtx.measureText(text).width;
  }
  if (measureCache.size > 50000) measureCache.clear();
  measureCache.set(key, w);
  return w;
}
const TITLE_FONT = '600 14px "Inter Variable", Inter, sans-serif';
const DATE_FONT = '400 11px "Inter Variable", Inter, sans-serif';

export function TimelineGantt(p: Props) {
  const { cal, timeline, view } = p;
  const stage = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<TimelineItem | null>(null);
  const [ghost, setGhost] = useState<{ time: number; laneId: string | null } | null>(null);
  const [laneMenu, setLaneMenu] = useState<{ id: string; at: Point } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** „+37“, das sich nicht weiter aufzoomen lässt: seine Ereignisse als Liste. */
  const [clusterMenu, setClusterMenu] = useState<{ ids: string[]; at: Point } | null>(null);
  const [scrolled, setScrolled] = useState(0);

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const w = Math.max(200, el.clientWidth - GUTTER);
      setWidth(w);
      p.onWidth(w);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const span = Math.max(1, view.to - view.from);
  const x = (time: number) => ((time - view.from) / span) * width;
  const timeAtClient = (clientX: number) => {
    const r = stage.current?.getBoundingClientRect();
    return view.from + ((clientX - (r?.left ?? 0) - GUTTER) / width) * span;
  };

  const ruler = useMemo(() => rulerTiers(cal, view, width), [cal, view, width]);
  const snap = (t: number) => snapTime(cal, t, ruler.unit);

  // Während des Ziehens zeigt die Karte schon ihre neue Lage; gespeichert wird beim Loslassen.
  const itemsShown = useMemo(() => (preview ? timeline.items.map((i) => (i.id === preview.id ? preview : i)) : timeline.items), [timeline.items, preview]);
  const eras = useMemo(() => itemsShown.filter((i) => i.era), [itemsShown]);
  const events = useMemo(() => itemsShown.filter((i) => !i.era), [itemsShown]);

  // Titel, Datum und Textbreite je Ereignis nur einmal rechnen, solange es sich nicht ändert.
  const infos = useMemo(() => new WeakMap<TimelineItem, { title: string; when: string; text: number }>(), [cal]); // eslint-disable-line react-hooks/exhaustive-deps
  const infoOf = (i: TimelineItem) => {
    const title = p.titleOf(i);
    const known = infos.get(i);
    if (known?.title === title) return known;
    const when = formatItemWhen(cal, i);
    const info = { title, when, text: Math.max(textWidth(title, TITLE_FONT), textWidth(when, DATE_FONT)) };
    infos.set(i, info);
    return info;
  };
  const textOf = (i: TimelineItem) => infoOf(i).text;
  const spaceOf = (i: TimelineItem, lane: TimelineLane) => pictureSpace(lane.size, p.imageOf(i) !== null);
  const sessionWhen = (s: SessionBar) => formatItemWhen(cal, { ...s, precision: 'time' });
  const sessionTextOf = (s: SessionBar) => Math.max(textWidth(s.title, TITLE_FONT), textWidth(sessionWhen(s), DATE_FONT));
  /** Belegte Breite ab der linken Kante: daneben stehender Text zählt mit (cardTextLeft). */
  const packWidth = (i: TimelineItem, lane: TimelineLane, left: number, right: number, view = width) =>
    i.end === null ? pointWidth(textOf(i), spaceOf(i, lane)) : cardFootprint(left, right, view, textOf(i), spaceOf(i, lane));

  // Was im selben Jahr beginnt, steht in der Reihenfolge der Liste übereinander.
  const ranks = useMemo(() => itemRanks(timeline.items, cal), [timeline.items, cal]);
  const ranked = (id: string) => (ranks.has(id) ? { rank: ranks.get(id) as number } : {});

  const laneItems = useMemo(() => {
    const out = new Map<string, TimelineItem[]>();
    for (const i of events) {
      const id = laneOf(timeline, i) ?? '';
      const list = out.get(id);
      if (list) list.push(i);
      else out.set(id, [i]);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, timeline.lanes]);
  const inView = (i: TimelineItem) => i.start <= view.to && (i.end === null ? x(i.start) >= -POINT_SLACK : i.end >= view.from);

  // Sehr volle Gruppen: über alles gepackt, nur vom Maßstab abhängig – Verschieben rechnet nichts neu.
  const scale = scaleOf(view, width);
  const pinned = preview?.id ?? p.selected;
  const packed = useMemo(() => {
    const out = new Map<string, ReturnType<typeof packDense>>();
    for (const lane of p.lanes) {
      const mine = laneItems.get(lane.id) ?? [];
      if (lane.collapsed || !isDense(mine.length, events.length)) continue;
      const entries = mine.map((i) => {
        const a = i.start * scale;
        const right = Math.max(4, (itemEnd(i) - i.start) * scale);
        return { id: i.id, a, b: a + packWidth(i, lane, 0, right, Infinity) + 8, start: i.start, ...ranked(i.id) };
      });
      out.set(lane.id, packDense(entries, DENSE_ROWS[lane.size], pinned));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.lanes, laneItems, scale, pinned, ranks, cal, p.imageOf]);

  const lanes = useMemo(() => {
    let top = 0;
    return p.lanes.map((lane) => {
      const all = laneItems.get(lane.id) ?? [];
      const dense = packed.get(lane.id);
      const mine = lane.collapsed ? [] : all.filter((i) => inView(i) && (!dense || dense.rows.has(i.id)));
      const clusters = dense ? dense.clusters.filter((c) => x(c.from) <= width && x(c.from) >= -CLUSTER_WIDTH) : [];
      const { rows, count } = dense
        ? { rows: dense.rows, count: mine.reduce((n, i) => Math.max(n, (dense.rows.get(i.id) ?? 0) + 1), 1) }
        : laneRows(mine.map((i) => ({ id: i.id, left: x(i.start), right: x(itemEnd(i)), labelWidth: packWidth(i, lane, x(i.start), x(itemEnd(i))), ...ranked(i.id) })), 8, width);
      const offset = LANE_PAD_TOP + (clusters.length > 0 ? CLUSTER_ROW : 0);
      const height = laneHeight(count, lane.size, lane.collapsed) + offset - LANE_PAD_TOP;
      const at = top;
      top += height + 1;
      return { lane, total: all.length, items: mine, rows, clusters, dense: dense !== undefined, offset, top: at, height };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.lanes, laneItems, packed, view, width, cal, ranks, p.imageOf]);

  // Viele volle Gruppen untereinander: Karten nur für die, die (fast) zu sehen sind.
  const shownHeight = body.current?.clientHeight ?? 900;
  const laneShown = (l: { top: number; height: number; dense: boolean }) => !l.dense || (l.top < scrolled + shownHeight + 400 && l.top + l.height > scrolled - 400);

  // „Finden“: die Gruppe aufklappen und zur Zeile rollen. Waagerecht hat die Ansicht den Ausschnitt schon gesetzt.
  const toReveal = useRef<string | null>(null);
  useEffect(() => {
    toReveal.current = p.reveal?.id ?? null;
  }, [p.reveal]);
  useEffect(() => {
    const el = body.current;
    if (toReveal.current === null || !el) return;
    const item = timeline.items.find((i) => i.id === toReveal.current);
    const lane = item && !item.era ? lanes.find((l) => l.lane.id === laneOf(timeline, item)) : undefined;
    if (item && lane?.lane.collapsed) {
      // Erst aufklappen; gerollt wird, sobald die Zeilen feststehen.
      p.change((t) => changeLane(t, lane.lane.id, { collapsed: false }));
      return;
    }
    toReveal.current = null;
    if (!item || !lane) return;
    const top = lane.top + lane.offset + (lane.rows.get(item.id) ?? 0) * rowPitch(lane.lane.size);
    // Unten verdeckt die schwebende Leiste einen Streifen.
    if (top < el.scrollTop + 8 || top + CARD[lane.lane.size] > el.scrollTop + el.clientHeight - 84) el.scrollTop = Math.max(0, top - el.clientHeight / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.reveal, lanes]);

  const openCluster = (c: DenseCluster, at: Point) => {
    const next = clusterView(c, view);
    if (next) p.setView(next);
    else setClusterMenu({ ids: c.ids, at });
  };

  const eraLayout = useMemo(() => {
    const { rows, count } = laneRows(eras.map((i) => ({ id: i.id, left: x(i.start), right: x(itemEnd(i)), labelWidth: 30 + textWidth(p.titleOf(i), '600 11px Inter'), ...ranked(i.id) })), 4, width);
    return { rows, height: eras.length > 0 ? count * ERA_ROW + 6 : 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eras, view, width]);

  const sessionLayout = useMemo(() => {
    const { rows, count } = laneRows(p.sessions.map((s) => ({ id: s.id, left: x(s.start), right: x(s.end), labelWidth: cardFootprint(x(s.start), x(s.end), width, sessionTextOf(s)) })), 8, width);
    return { rows, height: laneHeight(count, 'small', false) + 14 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.sessions, view, width]);

  // Strg+Rad (auf dem Mac auch das Zusammenziehen mit zwei Fingern) zoomt um den Zeiger; Umschalt+Rad oder
  // seitliches Wischen verschiebt. Das Rad allein rollt die Gruppen, wenn sie nicht in die Fläche passen – sonst
  // zoomt es wie in LegendKeeper.
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.tl-dock, .tl-corner')) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const at = (e.clientX - r.left - GUTTER) / Math.max(1, r.width - GUTTER);
      const v = viewRef.current;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
      const dy = e.deltaY * unit;
      const dx = e.deltaX * unit;
      const b = body.current;
      // Das Zusammenziehen auf dem Trackpad kommt als Strg+Rad mit kleinen Schritten – etwas verstärkt.
      if (e.ctrlKey || e.metaKey) p.setView(zoomView(v, at, Math.pow(1.0015, Math.max(-300, Math.min(300, Math.abs(dy) < 40 ? dy * 4 : dy)))));
      else if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) p.setView(panView(v, (dx || dy) / 800));
      else if (b && b.scrollHeight > b.clientHeight + 1) b.scrollTop += dy;
      else p.setView(zoomView(v, at, Math.pow(1.0015, dy)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const begin = (d: Drag, e: React.PointerEvent) => {
    dragRef.current = d;
    setDrag(d);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  // Die Gruppe unter dem Zeiger – aus den bekannten Höhen gerechnet (je Gruppe 1 px Trennlinie), ohne bei jeder
  // Mausbewegung das Layout abzufragen.
  const laneAtClientY = (clientY: number): string | null => {
    const el = body.current;
    if (!el) return null;
    let y = clientY - el.getBoundingClientRect().top + el.scrollTop;
    if (y < 0) return null;
    for (const l of lanes) {
      if (y < l.height + 1) return l.lane.id;
      y -= l.height + 1;
    }
    return null;
  };

  const onStagePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('.tl-gutter, .tl-dock, .tl-corner, input, button:not(.tl-card)')) return;
    if (p.tool === 'add') {
      if (target.closest('.tl-ruler')) return;
      const laneId = laneAtClientY(e.clientY) ?? p.lanes[p.lanes.length - 1]?.id ?? null;
      const t = snap(timeAtClient(e.clientX));
      begin({ kind: 'create', laneId, a: t, b: t, x: e.clientX, moved: false }, e);
      return;
    }
    if (p.tool === 'hand' || !target.closest('.tl-card, .tl-era')) begin({ kind: 'pan', x: e.clientX, y: e.clientY, from: view, scrollTop: body.current?.scrollTop ?? 0, moved: false }, e);
  };

  const onCardPointerDown = (e: React.PointerEvent, item: TimelineItem, edge: 'start' | 'end' | null) => {
    if (e.button !== 0 || p.tool !== 'select') return;
    e.stopPropagation();
    // Abgeleitetes ändert sich auf seiner Seite, nicht durch Ziehen.
    if (isDerivedId(item.id)) return;
    if (edge) begin({ kind: 'resize', id: item.id, x: e.clientX, edge, orig: item, moved: false }, e);
    else begin({ kind: 'move', id: item.id, x: e.clientX, y: e.clientY, orig: item, moved: false }, e);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) {
      if (p.tool === 'add' && !(e.target as HTMLElement).closest('.tl-gutter, .tl-dock, .tl-corner')) {
        const time = snap(timeAtClient(e.clientX));
        const laneId = laneAtClientY(e.clientY);
        if (ghost?.time !== time || ghost.laneId !== laneId) setGhost({ time, laneId });
      }
      return;
    }
    if (d.kind === 'pan') {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) > 3) d.moved = true;
      if (d.moved) {
        p.setView(panView(d.from, -dx / width));
        if (body.current) body.current.scrollTop = d.scrollTop - dy;
      }
      return;
    }
    if (d.kind === 'create') {
      const b = snap(timeAtClient(e.clientX));
      if (!d.moved && Math.abs(e.clientX - d.x) > 4) d.moved = true;
      const next = { ...d, b };
      dragRef.current = next;
      setDrag(next);
      setGhost({ time: b, laneId: d.laneId });
      return;
    }
    if (d.kind === 'move') {
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      d.moved = true;
      // Nur waagerecht Gezogenes ändert die Zeit, und dann um ganze Einheiten – Tag und Uhrzeit bleiben.
      const dx = e.clientX - d.x;
      const delta = Math.abs(dx) < 6 ? 0 : draggedStart(cal, d.orig.start, (dx / width) * span, ruler.unit) - d.orig.start;
      const lane = d.orig.era ? undefined : (laneAtClientY(e.clientY) ?? undefined);
      setPreview(moveItem(d.orig, delta, lane));
      return;
    }
    if (!d.moved && Math.abs(e.clientX - d.x) < 4) return;
    d.moved = true;
    setPreview(resizeItem(d.orig, d.edge, snap(timeAtClient(e.clientX))));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d) return;
    if (d.kind === 'pan') {
      if (!d.moved && !(e.target as HTMLElement).closest('.tl-card')) p.onSelect(null);
      return;
    }
    if (d.kind === 'create') {
      const [a, b] = d.a <= d.b ? [d.a, d.b] : [d.b, d.a];
      p.onCreate({ start: a, end: d.moved && b > a ? b : null, laneId: d.laneId, precision: precisionOfUnit(ruler.unit) });
      return;
    }
    const moved = preview;
    setPreview(null);
    if (!d.moved || !moved || (moved.start === d.orig.start && moved.end === d.orig.end && moved.laneId === d.orig.laneId)) {
      if (d.kind === 'move') p.onSelect(d.id);
      return;
    }
    // Nur Zeit und Gruppe übernehmen – was inzwischen sonst geändert wurde, bleibt.
    p.change((t) => ({ ...t, items: t.items.map((i) => (i.id === moved.id ? patchItem(i, { start: moved.start, end: moved.end, laneId: moved.laneId }) : i)) }));
    p.onMoved(d.orig, moved);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') p.setView(zoomView(view, 0.5, 0.7));
    else if (e.key === '-') p.setView(zoomView(view, 0.5, 1 / 0.7));
    else if (e.key === 'ArrowLeft') p.setView(panView(view, -0.1));
    else if (e.key === 'ArrowRight') p.setView(panView(view, 0.1));
    else return;
    e.preventDefault();
  };

  const renderCard = (i: TimelineItem, top: number, height: number, large: boolean, dense: boolean) => {
    const left = x(i.start);
    const right = x(itemEnd(i));
    if (left > width || (i.end === null && left < -POINT_SLACK)) return null;
    const { title, when } = infoOf(i);
    const common = {
      'data-id': i.id,
      title: undefined,
      tabIndex: 0,
      role: 'button',
      'aria-label': `${title}, ${when}`,
      onFocus: () => p.onSelect(i.id),
      onPointerDown: (e: React.PointerEvent) => onCardPointerDown(e, i, null),
      onDoubleClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        if (p.tool === 'select') p.onEdit(i.id);
      },
      onClick: (e: React.MouseEvent) => {
        if ((e.ctrlKey || e.metaKey) && i.pageId) p.onOpenPage(i);
      },
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        p.hover.leave();
        p.onSelect(i.id);
        p.onMenu(i.id, { x: e.clientX, y: e.clientY });
      },
      onPointerEnter: (e: React.PointerEvent) => !dragRef.current && p.hover.enter(i.id, e.currentTarget),
      onPointerLeave: () => p.hover.leave(),
    };
    const url = p.imageOf(i);
    const fit = i.image?.source === 'file' ? i.image.fit : 'cover';
    const { w, h } = CARD_PICTURE[large ? 'large' : 'small'];
    const picture = url && <Picture url={url} w={w} h={h} fit={fit} className="tl-card-picture" />;
    const cls = `${i.id === p.selected ? ' selected' : ''}${preview?.id === i.id ? ' dragging' : ''}${large ? ' large' : ''}`;
    if (i.end === null) {
      return (
        <div key={i.id} className={`tl-card point${cls}`} style={{ left: left - 2, top, height, ...cardVars(i) }} {...common}>
          <span className="tl-card-stick" />
          <span className="tl-card-body">
            {large && picture}
            <CardText icon={i.icon} title={title} when={when} {...(picture && !large ? { picture } : {})} />
          </span>
        </div>
      );
    }
    const box = cardBox(left, right, width);
    const text = rangeText(box, textOf(i), large ? 'large' : 'small', url !== null, dense, right - left);
    const filled = url !== null && large && !text.outside;
    const style: CSSProperties = { left: box.left, top, width: box.width, height, ...cardVars(i) };
    return (
      <div key={i.id} className={`tl-card range${cls}${box.fadeRight ? ' fade' : ''}${filled ? ' has-image' : ''}${text.outside ? ' spills' : ''}${text.clipped ? ' clipped' : ''}`} style={style} {...common}>
        <span className="tl-card-fill" />
        {filled && <Picture url={url} w={Math.min(1200, Math.max(200, Math.ceil(box.width / 200) * 200))} h={84} fit={fit} className="tl-card-image" />}
        {(!dense || text.outside || box.width - text.iconLeft >= 24) && (
          <span className="tl-card-body" style={{ paddingLeft: text.iconLeft }}>
            {large && !filled && picture}
            <CardText icon={i.icon} title={title} when={when} {...(picture && text.picture && !large ? { picture } : {})} />
          </span>
        )}
        {p.tool === 'select' && box.width >= 24 && box.stick === 0 && <span className="tl-edge tl-edge-start" onPointerDown={(e) => onCardPointerDown(e, i, 'start')} />}
        {p.tool === 'select' && box.width >= 24 && !box.fadeRight && <span className="tl-edge tl-edge-end" onPointerDown={(e) => onCardPointerDown(e, i, 'end')} />}
      </div>
    );
  };

  const nowX = p.now !== null ? x(p.now) : null;
  const createGhost = drag?.kind === 'create' ? drag : null;
  const edgeTime = drag?.kind === 'resize' && preview ? (drag.edge === 'start' ? preview.start : itemEnd(preview)) : drag?.kind === 'move' && preview ? preview.start : null;
  const pillTime = edgeTime ?? (p.tool === 'add' ? ghost?.time ?? null : null);

  const laneEntries = (lane: TimelineLane, i: number): MenuEntry[] => [
    { heading: lane.name || `Gruppe ${i + 1}` },
    { label: 'Klein', checked: lane.size === 'small', onSelect: () => p.change((t) => changeLane(t, lane.id, { size: 'small' })) },
    { label: 'Groß (mit Bild)', checked: lane.size === 'large', onSelect: () => p.change((t) => changeLane(t, lane.id, { size: 'large' })) },
    'separator',
    { label: 'Umbenennen', onSelect: () => setRenaming(lane.id) },
    { label: lane.collapsed ? 'Aufklappen' : 'Einklappen', onSelect: () => p.change((t) => changeLane(t, lane.id, { collapsed: !lane.collapsed })) },
    'separator',
    {
      label: 'Gruppe entfernen',
      note: 'Ihre Ereignisse rücken in die erste Gruppe',
      danger: true,
      disabled: timeline.lanes.length <= 1,
      onSelect: () => p.onRemoveLane(lane.id),
    },
  ];

  return (
    <div
      ref={stage}
      className={`tl-gantt tool-${p.tool}${drag?.kind === 'pan' && drag.moved ? ' panning' : ''}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onStagePointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
        setDrag(null);
        setPreview(null);
      }}
      onPointerLeave={() => setGhost(null)}
      onDoubleClick={(e) => {
        // Doppelklick in eine Gruppe (auch in die freie Fläche darunter) legt dort einen Zeitpunkt an.
        if (p.tool !== 'select' || (e.target as HTMLElement).closest('.tl-card, .tl-cluster, .tl-gutter, .tl-ruler, .tl-dock, .tl-corner, .tl-eras')) return;
        const laneId = laneAtClientY(e.clientY) ?? p.lanes[p.lanes.length - 1]?.id ?? null;
        p.onCreate({ start: snap(timeAtClient(e.clientX)), end: null, laneId, precision: precisionOfUnit(ruler.unit) });
      }}
    >
      {/* Teilstriche über die ganze Höhe */}
      <div className="tl-lines" style={{ left: GUTTER }}>
        {ruler.lower.map((t) => (
          <span key={`l${t.time}`} className="tl-line minor" style={{ left: x(t.time) }} />
        ))}
        {ruler.upper.map((t) => (
          <span key={`u${t.time}`} className="tl-line" style={{ left: x(t.time) }} />
        ))}
        {nowX !== null && nowX >= 0 && nowX <= width && <span className="tl-now" style={{ left: nowX }} title={`Jetzt: ${formatHistoryDate(cal, p.now ?? 0)}`} />}
        {p.tool === 'add' && ghost && !createGhost && <span className="tl-ghost-line" style={{ left: x(ghost.time) }} />}
      </div>

      <div className="tl-ruler">
        <div className="tl-gutter tl-ruler-gutter">
          <button
            type="button"
            className="icon-btn"
            title={p.lanes.every((l) => l.collapsed) ? 'Alle Gruppen aufklappen' : 'Alle Gruppen einklappen'}
            onClick={() => {
              const all = p.lanes.every((l) => l.collapsed);
              p.change((t) => ({ ...t, lanes: t.lanes.map((l) => ({ ...l, collapsed: !all })) }));
            }}
          >
            <ArrowRightToLine size={14} />
          </button>
          <button type="button" className="icon-btn" title="Neue Gruppe" onClick={p.onAddLane}>
            <Plus size={14} />
          </button>
        </div>
        <div className="tl-ruler-tiers" style={{ left: GUTTER }}>
          {ruler.upper.map((t) => {
            // Die Beschriftung klebt am linken Rand, solange ihr Abschnitt sichtbar ist.
            const left = Math.max(0, x(t.time));
            const room = Math.min(x(t.end), width) - left - 4;
            if (room < 90) return null;
            return (
              <span key={t.time} className="tl-tick upper" style={{ left, maxWidth: room }}>
                {t.label}
              </span>
            );
          })}
          {ruler.lowerLabelled &&
            ruler.lower.map((t) => {
              const left = Math.max(0, x(t.time));
              const room = Math.min(x(t.end), width) - left;
              if (room < 36) return null;
              return (
                <span key={t.time} className="tl-tick lower" style={{ left, maxWidth: room }}>
                  {t.label}
                </span>
              );
            })}
          {pillTime !== null && (
            <span className="tl-date-pill" style={{ left: x(pillTime) }}>
              {formatHistoryDate(cal, pillTime, precisionOfUnit(ruler.unit))}
            </span>
          )}
        </div>
      </div>

      {eras.length > 0 && (
        <div className="tl-eras" style={{ top: RULER, height: eraLayout.height, left: GUTTER }}>
          {eras.map((era) => {
            const left = x(era.start);
            const right = x(itemEnd(era));
            if (right < 0 || left > width) return null;
            const box = cardBox(left, right, width);
            return (
              <div
                key={era.id}
                className={`tl-era${era.id === p.selected ? ' selected' : ''}`}
                style={{ left: box.left, width: box.width, top: 3 + (eraLayout.rows.get(era.id) ?? 0) * ERA_ROW, ...cardVars(era) }}
                tabIndex={0}
                role="button"
                aria-label={`Zeitalter ${p.titleOf(era)}, ${formatItemWhen(cal, era)}`}
                onFocus={() => p.onSelect(era.id)}
                onPointerDown={(e) => onCardPointerDown(e, era, null)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  p.onEdit(era.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  p.onSelect(era.id);
                  p.onMenu(era.id, { x: e.clientX, y: e.clientY });
                }}
                onPointerEnter={(e) => !dragRef.current && p.hover.enter(era.id, e.currentTarget)}
                onPointerLeave={() => p.hover.leave()}
              >
                <span className="tl-era-label" style={{ paddingLeft: 6 + box.stick }}>
                  <PageIcon name={era.icon} size={12} strokeWidth={2.2} /> {p.titleOf(era)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div ref={body} className="tl-body" style={{ top: RULER + (eras.length > 0 ? eraLayout.height : 0) }}
        onScroll={(e) => {
          const at = Math.round(e.currentTarget.scrollTop / 200) * 200;
          if (at !== scrolled) setScrolled(at);
        }}
      >
        {lanes.map(({ lane, total, items, rows, clusters, dense, offset, top, height }, n) => (
          <div key={lane.id} className={`tl-lane${lane.collapsed ? ' collapsed' : ''}`} style={{ height }} data-lane={lane.id}>
            <div className="tl-gutter">
              <button
                type="button"
                className="icon-btn tl-lane-toggle"
                title={`${lane.name || `Gruppe ${n + 1}`} – ${lane.collapsed ? 'aufklappen' : 'einklappen'}`}
                onClick={() => p.change((t) => changeLane(t, lane.id, { collapsed: !lane.collapsed }))}
              >
                {lane.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              </button>
              <button
                type="button"
                className="icon-btn tl-lane-more"
                title="Gruppe: Größe, Name, entfernen"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setLaneMenu({ id: lane.id, at: { x: r.right + 4, y: r.top } });
                }}
              >
                <EllipsisVertical size={14} />
              </button>
            </div>
            {renaming === lane.id ? (
              <input
                className="input small tl-lane-rename"
                autoFocus
                defaultValue={lane.name}
                placeholder="Name der Gruppe"
                onPointerDown={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  p.change((t) => changeLane(t, lane.id, { name }));
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              // Wie in LegendKeeper steht der Name nur an einer eingeklappten Gruppe; sonst im Knopf links und im ⋮-Menü.
              lane.collapsed && (
                <span className="tl-lane-name shown" onDoubleClick={() => setRenaming(lane.id)}>
                  {lane.name || `Gruppe ${n + 1}`}
                  {lane.collapsed && total > 0 && <span className="muted"> · {total}</span>}
                </span>
              )
            )}
            {!lane.collapsed && (
              <div className="tl-lane-area" style={{ left: GUTTER }}>
                {clusters.map((c) => (
                  <button
                    key={`+${c.id}`}
                    type="button"
                    className="tl-cluster"
                    style={{ left: x(c.from), top: LANE_PAD_TOP - 2 }}
                    title={`${c.ids.length.toLocaleString('de-DE')} weitere Ereignisse – klicken zum ${clusterView(c, view) ? 'Hineinzoomen' : 'Auswählen'}`}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      openCluster(c, { x: r.left, y: r.bottom + 4 });
                    }}
                  >
                    +{c.ids.length.toLocaleString('de-DE')}
                  </button>
                ))}
                {laneShown({ top, height, dense }) &&
                  items.map((i) => {
                    const row = rows.get(i.id);
                    return row === undefined ? null : renderCard(i, offset + row * rowPitch(lane.size), CARD[lane.size], lane.size === 'large', dense);
                  })}
                {createGhost && createGhost.laneId === lane.id && (
                  <span
                    className="tl-create-ghost"
                    style={{ left: x(Math.min(createGhost.a, createGhost.b)), width: Math.max(2, Math.abs(x(createGhost.b) - x(createGhost.a))), top: offset, height: CARD[lane.size] }}
                  />
                )}
              </div>
            )}
          </div>
        ))}

        {p.showSessions && (
          <div className="tl-lane tl-sessions" style={{ height: p.sessions.length === 0 ? 44 : sessionLayout.height }}>
            <div className="tl-gutter" />
            <span className="tl-lane-name shown">Sessions</span>
            <div className="tl-lane-area" style={{ left: GUTTER, top: 14 }}>
              {p.sessions.length === 0 && <span className="tl-empty-lane">In der Chronik gibt es noch keine Sessions.</span>}
              {p.sessions.map((s) => {
                const left = x(s.start);
                const right = x(s.end);
                const row = sessionLayout.rows.get(s.id);
                if (row === undefined || left > width + 40) return null;
                const box = cardBox(left, right, width);
                const text = cardTextLeft(box, sessionTextOf(s));
                return (
                  <div
                    key={s.id}
                    className={`tl-card range session${box.fadeRight ? ' fade' : ''}${text.outside ? ' spills' : ''}${text.clipped ? ' clipped' : ''}`}
                    style={{ left: box.left, width: box.width, top: LANE_PAD_TOP + row * rowPitch('small'), height: CARD.small }}
                    title={`${s.title} · ${formatItemWhen(cal, s)}`}
                  >
                    <span className="tl-card-fill" />
                    <span className="tl-card-body" style={{ paddingLeft: text.iconLeft }}>
                      <CardText icon="dice" title={s.title} when={sessionWhen(s)} />
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="tl-body-rest" />
      </div>

      {clusterMenu && (
        <Menu
          at={clusterMenu.at}
          className="tl-long-menu"
          onClose={() => setClusterMenu(null)}
          entries={[
            { heading: `${clusterMenu.ids.length.toLocaleString('de-DE')} zur selben Zeit` },
            ...clusterMenu.ids.flatMap((id) => {
              const item = timeline.items.find((i) => i.id === id);
              return item ? [{ label: infoOf(item).title, icon: <PageIcon name={item.icon} size={14} />, onSelect: () => p.onSelect(id) }] : [];
            }),
          ]}
        />
      )}
      {laneMenu &&
        (() => {
          const at = timeline.lanes.findIndex((l) => l.id === laneMenu.id);
          const lane = timeline.lanes[at];
          return lane ? <Menu at={laneMenu.at} entries={laneEntries(lane, at)} onClose={() => setLaneMenu(null)} /> : null;
        })()}
    </div>
  );
}
