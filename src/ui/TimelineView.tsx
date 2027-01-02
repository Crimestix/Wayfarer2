/**
 * Zeitleistenreiter wie in LegendKeeper: drei Ansichten – Liste, Zeitleiste, Kalender –, umgeschaltet über die
 * schwebende Leiste unten in der Mitte. Dort auch die Werkzeuge Auswählen, Verschieben und Ereignis anlegen.
 * Links unten die Gruppen (ein- und ausblenden, ordnen), rechts unten der Zoom. Bearbeitet wird im Fenster
 * „Ereignis bearbeiten“ (Doppelklick oder Rechtsklick → Bearbeiten). Gerechnet wird in domain/timelineTab und
 * domain/timelineViews; die Sessions der Chronik lassen sich als eigene Spur einblenden.
 */
import {
  CalendarDays, ChartGantt, ChevronDown, ChevronLeft, ChevronRight, Copy, DiamondPlus, Ellipsis, Eye, FileInput, GripVertical, Hand, Layers, List, MousePointer2, Plus, Scan, Undo2, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { keyLabel } from '../domain/keys';
import { excerpt } from '../domain/links';
import { isEmptyDoc, makeId, nextTabName } from '../domain/pages';
import { looksLikeTimeline } from '../domain/timelineFile';
import {
  addItem, addLane, centerView, changeItem, dateAt, duplicateItem, formatHistoryDate, laneOf, moveLane, moveTextToOwnTab, newItem, newLane, patchItem, removeItem, removeLane, restoreLane,
  sessionBars, setViews, sortedItems, timeAtDate, timelineCalendar, timelineMoons, updateTimeline, zoomView,
  type PageTimeline, type TimelineItem, type TimelineMode, type TimeView,
} from '../domain/timelineTab';
import { atPlaces, placeKey } from '../domain/timelineFind';
import { contentTimes, initialView, jumpView, scaleOfView, shiftCalendarMonth, TIMELINE_SCALES, viewForScale, visibleItems, type TimelineScale } from '../domain/timelineViews';
import type { CalendarDef } from '../domain/calendar';
import type { Page } from '../domain/types';
import { useApp, useWorkspace, type Point } from './context';
import { Menu, type MenuEntry } from './Menu';
import { TimelineCalendar } from './TimelineCalendar';
import { DatedMenu, DatedOffer, isDerivedId, pointOfCard, useDated } from './TimelineDated';
import { TimelineEventDialog } from './TimelineEventDialog';
import { TimelineFind } from './TimelineFind';
import { TimelineGantt, type NewDraft, type TimelineTool } from './TimelineGantt';
import { TimelineList } from './TimelineList';
import { TimelineQuickAdd } from './TimelineQuickAdd';
import { holdNotices } from './noticeSlot';
import { copyForClaude, lastImportNote, undoLastImport, watchTimeline } from './timelineImportOps';
import { DatePopover, EventMenu, HoverCard, useHoverPreview, useImageOf, useTitleOf } from './TimelineParts';
import './timeline.css';

/** Ansichtszustand je Reiter – solange die App läuft, steht man nach einem Abstecher wieder an derselben Stelle. */
const views = new Map<string, TimeView>();
const modes = new Map<string, TimelineMode>();
const months = new Map<string, { year: number; month: number }>();
const hiddenLanes = new Map<string, Set<string>>();
const placeFilters = new Map<string, Set<string>>();

const MODE_LABELS: Record<TimelineMode, string> = { list: 'Liste', timeline: 'Zeitleiste', calendar: 'Kalender' };
const MODE_ICONS: Record<TimelineMode, typeof List> = { list: List, timeline: ChartGantt, calendar: CalendarDays };

export function TimelineView({ page, tabId, timeline }: { page: Page; tabId: string; timeline: PageTimeline }) {
  const ws = useWorkspace();
  const app = useApp();
  const cal = timelineCalendar(ws.world.calendar);
  const hasClock = ws.world.calendar !== null;
  const now = ws.world.now;
  const moons = useMemo(() => timelineMoons(ws.world.calendar), [ws.world.calendar]);
  const titleOf = useTitleOf();
  const imageOf = useImageOf();
  const hover = useHoverPreview();

  // Gespeichertes und „Automatisch dazu“ zusammen; `timeline` bleibt das, was hier wirklich steht.
  const dated = useDated(page, timeline, cal);

  const change = (fn: (t: PageTimeline) => PageTimeline) => ws.update(page.id, (p) => updateTimeline(p, tabId, fn), { immediate: true });

  const [modeState, setModeState] = useState<TimelineMode>(() => modes.get(tabId) ?? timeline.defaultView);
  const mode = timeline.views.includes(modeState) ? modeState : timeline.defaultView;
  const setMode = (m: TimelineMode) => {
    modes.set(tabId, m);
    setModeState(m);
    // Ohne Kalender der Welt und ohne gemerkten Monat folgt der Kalender dem Ausschnitt der Zeitleiste – nicht dem
    // Stand beim Öffnen des Reiters (sonst stünde er nach den ersten Ereignissen noch im Jahr 1).
    if (m === 'calendar' && !hasClock && !months.has(tabId)) {
      const d = dateAt(cal, (view.from + view.to) / 2);
      setMonthState({ year: d.year, month: d.month });
    }
    hover.leave();
    setFound(null);
    setGroupsOpen(false);
    if (m !== 'timeline' && tool === 'hand') setTool('select');
  };
  const [tool, setTool] = useState<TimelineTool>('select');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ id: string; fresh: boolean } | null>(null);
  const [menu, setMenu] = useState<{ id: string; at: Point } | null>(null);
  const [viewMenu, setViewMenu] = useState<Point | null>(null);
  const [scaleMenu, setScaleMenu] = useState<Point | null>(null);
  const scaleBtn = useRef<HTMLButtonElement>(null);
  /** Ein Klick auf den Knopf bei offenem Menü schließt es nur (das Menü schließt schon beim Drücken). */
  const scaleClosedAt = useRef(0);
  const [jumpAt, setJumpAt] = useState<Point | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [dragLane, setDragLane] = useState<string | null>(null);

  const allTimes = () => [...contentTimes(cal, dated.shown.items), ...sessions.flatMap((s) => [s.start, s.end])];
  const [view, setViewState] = useState<TimeView>(() => views.get(tabId) ?? initialView(cal, contentTimes(cal, dated.shown.items), hasClock ? now : null));
  const setView = (v: TimeView) => {
    views.set(tabId, v);
    setViewState(v);
  };
  const [ganttWidth, setGanttWidth] = useState(900);
  const [month, setMonthState] = useState(() => {
    const saved = months.get(tabId);
    if (saved) return saved;
    // Ohne Kalender der Welt: der Monat, auf den die Zeitleiste gerade schaut, sonst das erste Ereignis.
    const seen = views.get(tabId);
    const first = [...timeline.items].sort((a, b) => Number(a.era) - Number(b.era) || a.start - b.start)[0];
    const d = dateAt(cal, hasClock ? now : seen ? (seen.from + seen.to) / 2 : (first?.start ?? now));
    return { year: d.year, month: d.month };
  });
  const setMonth = (m: { year: number; month: number }) => {
    months.set(tabId, m);
    setMonthState(m);
  };
  const [hidden, setHiddenState] = useState<Set<string>>(() => hiddenLanes.get(tabId) ?? new Set());
  const toggleHidden = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    hiddenLanes.set(tabId, next);
    setHiddenState(next);
  };

  const sessions = useMemo(() => (timeline.showSessions ? sessionBars(ws.log, now) : []), [timeline.showSessions, ws.log, now]);
  // Filter nach Ort: nur die Anzeige; Neues und Gefundenes hebt ihn auf, statt unsichtbar zu bleiben.
  const [places, setPlacesState] = useState<Set<string>>(() => placeFilters.get(tabId) ?? new Set());
  const setPlaces = (next: Set<string>) => {
    placeFilters.set(tabId, next);
    setPlacesState(next);
  };
  const placed = useMemo(() => (places.size === 0 ? dated.shown : { ...dated.shown, items: atPlaces(dated.shown.items, places) }), [dated.shown, places]);
  const shownItems = useMemo(() => visibleItems(placed, hidden), [placed, hidden]);
  const listItems = useMemo(() => atPlaces(shownItems, places, false), [shownItems, places]);
  /** Ein Ereignis, zu dem die Ansicht rollt („Finden“, eben Eingetragenes). */
  const [found, setFound] = useState<{ id: string } | null>(null);
  const shownLanes = useMemo(() => timeline.lanes.filter((l) => !hidden.has(l.id)), [timeline.lanes, hidden]);
  // Im Kalender stehen Zeitalter über dem Raster, nicht als Leiste in jeder Woche.
  const calendarItems = useMemo(() => shownItems.filter((i) => !i.era), [shownItems]);

  // Das Gruppen-Feld schließt mit Escape und mit einem Klick daneben.
  const groupsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!groupsOpen) return;
    const down = (e: MouseEvent) => {
      if (groupsRef.current && !groupsRef.current.contains(e.target as Node)) setGroupsOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGroupsOpen(false);
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [groupsOpen]);

  // ── Ereignisse ──
  const openPage = (i: TimelineItem) => {
    if (i.pageId && ws.get(i.pageId)) app.openPage(i.pageId);
  };
  const create = (draft: NewDraft) => {
    const id = makeId();
    if (places.size > 0) setPlaces(new Set());
    change((t) => addItem(t, newItem(id, Math.round(draft.start), { end: draft.end, laneId: draft.laneId, precision: draft.precision })));
    setSelected(id);
    setDialog({ id, fresh: true });
  };
  const createInView = () => {
    const laneId = shownLanes[0]?.id ?? timeline.lanes[0]?.id ?? null;
    if (mode === 'calendar') {
      const d = dateAt(cal, now);
      const inMonth = d.year === month.year && d.month === month.month;
      create({ start: inMonth ? Math.floor(now / 1440) * 1440 : (timeOfMonth(cal, month) ?? now), end: null, laneId, precision: 'day' });
    } else create({ start: Math.round((view.from + view.to) / 2), end: null, laneId, precision: 'day' });
  };
  const remove = (item: TimelineItem) => {
    const index = timeline.items.findIndex((i) => i.id === item.id);
    change((t) => removeItem(t, item.id));
    setSelected(null);
    setDialog(null);
    app.notify({ text: `„${titleOf(item)}“ entfernt.`, undo: () => change((t) => ({ ...t, items: [...t.items.slice(0, index), item, ...t.items.slice(index)] })) });
  };
  const removeLaneWithUndo = (id: string) => {
    const index = timeline.lanes.findIndex((l) => l.id === id);
    const lane = timeline.lanes[index];
    if (!lane) return;
    // Rückgängig bringt nur die Gruppe und ihre Ereignisse zurück; was inzwischen geändert wurde, bleibt.
    const itemIds = timeline.items.filter((i) => i.laneId === id).map((i) => i.id);
    change((t) => removeLane(t, id));
    app.notify({ text: `Gruppe „${lane.name || 'ohne Namen'}“ entfernt; ihre Ereignisse stehen jetzt in der ersten Gruppe.`, undo: () => change((t) => restoreLane(t, lane, index, itemIds)) });
  };
  const moved = (before: TimelineItem, after: TimelineItem) => {
    const sameTime = before.start === after.start && before.end === after.end;
    const resized = before.end !== null && (before.start === after.start) !== (before.end === after.end);
    const what = sameTime ? 'in eine andere Gruppe gelegt' : resized ? 'in der Länge geändert' : 'verschoben';
    app.notify({
      text: `„${titleOf(before)}“ ${what}.`,
      undo: () => change((t) => ({ ...t, items: t.items.map((i) => (i.id === before.id ? patchItem(i, { start: before.start, end: before.end, laneId: before.laneId, order: before.order }) : i)) })),
    });
  };

  // ── Import: das Neue zeigen, Strg+V, Menü ──
  const [reveal, setReveal] = useState<string[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => watchTimeline({ pageId: page.id, tabId }, setReveal), [page.id, tabId]);
  useEffect(() => {
    if (!reveal) return;
    setReveal(null);
    const ids = new Set(reveal);
    const items = timeline.items.filter((i) => ids.has(i.id));
    const first = sortedItems(items, cal)[0];
    if (!first) return;
    setView(initialView(cal, contentTimes(cal, items), null));
    const d = dateAt(cal, first.start);
    setMonth({ year: d.year, month: d.month });
    setSelected(items.length === 1 ? first.id : null);
    if (places.size > 0) setPlaces(new Set());
    setFound({ id: first.id });
    // Ausgeblendete Gruppen, in denen Neues liegt, gehen wieder auf.
    const lanes = new Set(items.map((i) => laneOf(timeline, i)));
    const still = new Set([...hidden].filter((l) => !lanes.has(l)));
    if (still.size !== hidden.size) {
      hiddenLanes.set(tabId, still);
      setHiddenState(still);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);
  const openImport = app.openTimelineImport;
  useEffect(() => {
    if (!openImport) return undefined;
    // Nur, wenn die Zeitleiste zu sehen ist und weder ein Feld noch ein Fenster das Einfügen will.
    const mine = (e: Event): boolean => {
      const t = e.target instanceof Element ? e.target : null;
      return !e.defaultPrevented && root.current != null && root.current.closest('[hidden]') === null && !t?.closest('input, textarea, select, [contenteditable="true"]') && !document.querySelector('.dialog-backdrop');
    };
    const paste = (e: ClipboardEvent) => {
      if (!mine(e)) return;
      const open = { pageId: page.id, tabId };
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => /\.(?:zip|json|txt|md)$/i.test(f.name));
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (file) openImport({ file, open });
      else if (looksLikeTimeline(text)) openImport({ text, open });
      else return;
      e.preventDefault();
    };
    // WebKit (Mac) löst „paste“ außerhalb von Feldern nur aus, wenn „beforepaste“ angenommen wird.
    const before = (e: Event) => {
      if (mine(e)) e.preventDefault();
    };
    document.addEventListener('paste', paste);
    document.addEventListener('beforepaste', before);
    return () => {
      document.removeEventListener('paste', paste);
      document.removeEventListener('beforepaste', before);
    };
  }, [openImport, page.id, tabId]);
  const [moreMenu, setMoreMenu] = useState<{ at: Point; undoNote: string | null } | null>(null);
  const moreEntries: MenuEntry[] = [
    { label: 'Für Claude kopieren', note: 'Die Zeitleiste mit Anleitung – die Antwort fügst du hier ein', icon: <Copy size={15} />, onSelect: () => void copyForClaude(app, page, tabId) },
    ...(moreMenu?.undoNote ? [{ label: 'Letzten Import zurücknehmen', note: moreMenu.undoNote, icon: <Undo2 size={15} />, onSelect: () => void undoLastImport(app) }] : []),
  ];

  /** Bearbeiten und Rechtsklick; Abgeleitetes hat nur sein kleines Menü – geändert wird es auf der Seite. */
  const editItem = (id: string) => (isDerivedId(id) ? setMenu({ id, at: pointOfCard(id) }) : setDialog({ id, fresh: false }));
  /** Eben Eingetragenes ins Bild holen. */
  const showAdded = (added: TimelineItem[]) => {
    const last = added[added.length - 1];
    if (!last) return;
    setSelected(last.id);
    // Wer gerade alles sieht, sieht auch danach alles; wer herangezoomt ist, behält den Maßstab.
    const overview = timeline.items.every((i) => i.start >= view.from && i.start <= view.to);
    const inside = last.start >= view.from && last.start <= view.to;
    if (added.length > 1 || timeline.items.length === 0 || (overview && !inside)) setView(initialView(cal, contentTimes(cal, [...dated.shown.items, ...added]), hasClock ? now : null));
    else if (!inside) setView(centerView(view, last.start));
    if (mode === 'calendar') {
      const d = dateAt(cal, last.start);
      setMonth({ year: d.year, month: d.month });
    }
    if (places.size > 0) setPlaces(new Set());
    setFound({ id: last.id });
  };
  /** „Finden“: hinspringen, der Maßstab bleibt. Was ausgeblendet ist, kommt dafür wieder hervor. */
  const showFound = (item: TimelineItem) => {
    setSelected(item.id);
    hover.leave();
    if (places.size > 0 && !(item.era && mode !== 'list') && !places.has(placeKey(item.place))) setPlaces(new Set());
    const lane = laneOf(timeline, item);
    if (!item.era && lane !== null && hidden.has(lane)) toggleHidden(lane);
    if (mode === 'timeline') {
      const span = view.to - view.from;
      // Etwas links der Mitte – rechts davon steht der Text.
      setView({ from: item.start - span * 0.35, to: item.start + span * 0.65 });
    } else if (mode === 'calendar') {
      const d = dateAt(cal, item.start);
      setMonth({ year: d.year, month: d.month });
    }
    setFound({ id: item.id });
  };

  const moveText = () => {
    const id = makeId();
    ws.update(page.id, (p) => moveTextToOwnTab(p, tabId, id, nextTabName(p, 'Notizen')), { immediate: true });
    app.openPage(page.id, { tabId: id });
  };

  const fit = () => setView(initialView(cal, allTimes(), hasClock ? now : null));

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Fenster, Menüs und Datumswahl hängen als Portale an document.body; ihre Tasten gehören ihnen, nicht der
    // Zeitleiste. Ebenso Knöpfe und Eingabefelder.
    if (!e.currentTarget.contains(e.target as Node)) return;
    if ((e.target as HTMLElement).closest('input, textarea, select, button, [contenteditable="true"]')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
      const item = timeline.items.find((i) => i.id === selected);
      if (item) remove(item);
    } else if (e.key === 'Enter' && selected) editItem(selected);
    else if (e.key === 'Escape') {
      setTool('select');
      setSelected(null);
    } else if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey) setTool('select');
    else if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && mode === 'timeline') setTool('hand');
    else if (e.key.toLowerCase() === 'e' && !e.ctrlKey && !e.metaKey) setTool('add');
    else return;
    e.preventDefault();
  };

  const dialogItem = dialog ? timeline.items.find((i) => i.id === dialog.id) : undefined;
  const menuItem = menu ? timeline.items.find((i) => i.id === menu.id) : undefined;
  const menuDerived = menu ? dated.derived.find((d) => d.item.id === menu.id) : undefined;
  const hoverItem = hover.target ? dated.shown.items.find((i) => i.id === hover.target?.id) : undefined;
  const scale: TimelineScale = scaleOfView(cal, view, ganttWidth);

  const viewEntries: MenuEntry[] = [
    { heading: 'Angebotene Ansichten' },
    ...(['list', 'timeline', 'calendar'] as const).map((m) => ({
      label: MODE_LABELS[m],
      checked: timeline.views.includes(m),
      keepOpen: true,
      disabled: timeline.views.length === 1 && timeline.views.includes(m),
      onSelect: () => change((t) => setViews(t, t.views.includes(m) ? t.views.filter((v) => v !== m) : [...t.views, m])),
    })),
    { heading: 'Beim Öffnen' },
    ...timeline.views.map((m) => ({ label: MODE_LABELS[m], checked: timeline.defaultView === m, keepOpen: true, onSelect: () => change((t) => setViews(t, t.views, m)) })),
    'separator',
    {
      label: 'Sessions aus der Chronik',
      note: 'Als eigene Spur in der Zeitleiste',
      checked: timeline.showSessions,
      keepOpen: true,
      onSelect: () => change((t) => ({ ...t, showSessions: !t.showSessions })),
    },
    {
      label: 'Automatisch dazu',
      note: 'Seiten mit Datum und Ereignisse des Kalenders',
      checked: timeline.showDated === true,
      keepOpen: true,
      onSelect: () => change((t) => ({ ...t, showDated: !t.showDated })),
    },
  ];

  // Vom Spieltisch: Text im Reiter der Zeitleiste ist hier sonst nicht zu sehen.
  const stray = page.tabs.find((t) => t.id === tabId)?.content;
  const offer =
    stray && !isEmptyDoc(stray) ? (
      <div className="tl-dated-offer">
        <span title={excerpt(stray)}>In diesem Reiter steht noch Text.</span>
        <button type="button" className="ghost-btn" title={excerpt(stray)} onClick={moveText}>
          In eigenen Reiter legen
        </button>
      </div>
    ) : dated.offer ? (
      <DatedOffer text={dated.offer} onAnswer={(showDated) => change((t) => ({ ...t, showDated }))} />
    ) : null;

  return (
    <div ref={root} className="tl-root" onKeyDown={onKeyDown}>
      <div className="tl-head">
        <button
          type="button"
          className="tl-head-btn tl-head-cal"
          title={hasClock ? 'Den Kalender der Welt öffnen' : 'Die Welt hat noch keinen Kalender – die Zeitleiste rechnet gregorianisch. Klicken, um einen Kalender anzulegen.'}
          onClick={() => app.openCalendar?.()}
        >
          <CalendarDays size={15} /> {hasClock ? cal.name || 'Kalender' : 'Gregorianisch'}
        </button>
        <button
          type="button"
          className="tl-head-btn"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setViewMenu({ x: r.left, y: r.bottom + 4 });
          }}
        >
          <Eye size={15} /> Ansicht
        </button>
        {openImport && (
          <button type="button" className="tl-head-btn" title={keyLabel('Eine Zeitleiste von Claude einfügen (Strg+V) – als JSON oder ZIP')} onClick={() => openImport({ open: { pageId: page.id, tabId } })}>
            <FileInput size={15} /> Importieren
          </button>
        )}
        <button
          type="button"
          className="tl-head-btn"
          title="Mehr"
          aria-label="Mehr"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            void lastImportNote(app).then((undoNote) => setMoreMenu({ at: { x: r.left, y: r.bottom + 4 }, undoNote }));
          }}
        >
          <Ellipsis size={15} />
        </button>
        <span className="tl-grow" />
        <TimelineFind cal={cal} items={dated.shown.items} titleOf={titleOf} onFind={showFound} places={places} onPlaces={setPlaces} />
        {mode === 'timeline' && (
          <>
            <button
              ref={scaleBtn}
              type="button"
              className={`tl-scale${scaleMenu ? ' open' : ''}`}
              title="Maßstab"
              aria-haspopup="menu"
              aria-expanded={scaleMenu !== null}
              onClick={(e) => {
                if (Date.now() - scaleClosedAt.current < 300) return;
                const r = e.currentTarget.getBoundingClientRect();
                setScaleMenu({ x: r.right, y: r.bottom + 4 });
              }}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setScaleMenu({ x: r.right, y: r.bottom + 4 });
              }}
            >
              {TIMELINE_SCALES.find((s) => s.id === scale)?.label} <ChevronDown size={14} />
            </button>
            <button
              type="button"
              className="tl-head-btn tl-jump"
              title="Zu einem Datum springen – es wird der linke Rand"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setJumpAt({ x: r.right - 280, y: r.bottom + 4 });
              }}
            >
              <CalendarDays size={15} /> {formatHistoryDate(cal, view.from, scale === 'centuries' || scale === 'decades' || scale === 'years' ? 'year' : scale === 'months' ? 'month' : 'day')}
            </button>
          </>
        )}
        {mode === 'calendar' && (
          <>
            <span className="tl-scale disabled">
              Monat <ChevronDown size={14} />
            </span>
            <button
              type="button"
              className="tl-head-btn tl-jump"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setJumpAt({ x: r.right - 280, y: r.bottom + 4 });
              }}
            >
              <CalendarDays size={15} /> {formatHistoryDate(cal, timeOfMonth(cal, month) ?? now, 'month')}
            </button>
          </>
        )}
      </div>

      <TimelineQuickAdd cal={cal} timeline={timeline} lanes={shownLanes} now={hasClock ? now : null} change={change} onAdded={showAdded} idle={offer} {...(openImport ? { onFile: (given: { text?: string; file?: File }) => openImport({ ...given, open: { pageId: page.id, tabId } }) } : {})} />

      <div className={`tl-frame mode-${mode}`}>
        {mode === 'timeline' && (
          <TimelineGantt
            cal={cal}
            timeline={placed}
            lanes={shownLanes}
            view={view}
            setView={setView}
            onWidth={setGanttWidth}
            tool={tool}
            selected={selected}
            reveal={found}
            onSelect={setSelected}
            onEdit={editItem}
            onMenu={(id, at) => setMenu({ id, at })}
            onCreate={create}
            onOpenPage={openPage}
            change={change}
            onMoved={moved}
            onAddLane={() => change((t) => addLane(t, newLane(makeId())))}
            onRemoveLane={removeLaneWithUndo}
            sessions={sessions}
            showSessions={timeline.showSessions}
            now={hasClock ? now : null}
            titleOf={titleOf}
            imageOf={imageOf}
            hover={hover}
          />
        )}
        {mode === 'list' && (
          <TimelineList
            cal={cal}
            timeline={timeline}
            items={listItems}
            selected={selected}
            reveal={found}
            onEdit={(id) => {
              setSelected(id);
              editItem(id);
            }}
            onMenu={(id, at) => setMenu({ id, at })}
            onAdd={createInView}
            onOpenPage={openPage}
            titleOf={titleOf}
            imageOf={imageOf}
          />
        )}
        {mode === 'calendar' && (
          <TimelineCalendar
            cal={cal}
            moons={moons}
            year={month.year}
            month={month.month}
            items={calendarItems}
            eras={shownItems}
            today={hasClock ? Math.floor(now / 1440) : null}
            selected={selected}
            onSelect={setSelected}
            addTool={tool === 'add'}
            onEdit={(id) => {
              setSelected(id);
              editItem(id);
            }}
            onMenu={(id, at) => setMenu({ id, at })}
            onCreateDay={(day) => create({ start: day * 1440, end: null, laneId: shownLanes[0]?.id ?? null, precision: 'day' })}
            titleOf={titleOf}
            hover={hover}
          />
        )}

        {/* Schwebende Werkzeugleiste unten in der Mitte */}
        <div className="tl-dock">
          {mode === 'calendar' && (
            <button type="button" className="tl-round" title="Monat zurück" onClick={() => setMonth(shiftCalendarMonth(cal, month.year, month.month, -1))}>
              <ChevronLeft size={16} />
            </button>
          )}
          <menu className="tl-tools">
            <button type="button" className={tool === 'select' ? 'active' : ''} title="Auswählen (V)" onClick={() => setTool('select')}>
              <MousePointer2 size={16} />
            </button>
            {mode === 'timeline' && (
              <button type="button" className={tool === 'hand' ? 'active' : ''} title="Verschieben (H)" onClick={() => setTool('hand')}>
                <Hand size={16} />
              </button>
            )}
            <button
              type="button"
              className={tool === 'add' ? 'active' : ''}
              title={mode === 'timeline' ? 'Ereignis anlegen (E) – klicken für einen Zeitpunkt, ziehen für einen Zeitraum' : mode === 'calendar' ? 'Ereignis anlegen (E) – auf einen Tag klicken' : 'Ereignis anlegen'}
              onClick={() => (mode === 'list' ? createInView() : setTool(tool === 'add' ? 'select' : 'add'))}
            >
              <DiamondPlus size={16} />
            </button>
            {timeline.views.length > 1 && <span className="tl-tools-sep" />}
            {timeline.views.length > 1 &&
              timeline.views.map((m) => {
                const Icon = MODE_ICONS[m];
                return (
                  <button key={m} type="button" className={mode === m ? 'active' : ''} title={MODE_LABELS[m]} onClick={() => setMode(m)}>
                    <Icon size={16} />
                  </button>
                );
              })}
          </menu>
          {mode === 'calendar' && (
            <button type="button" className="tl-round" title="Monat vor" onClick={() => setMonth(shiftCalendarMonth(cal, month.year, month.month, 1))}>
              <ChevronRight size={16} />
            </button>
          )}
        </div>

        {mode === 'timeline' && (
          <div className="tl-corner right">
            <button type="button" title="An Inhalt anpassen" onClick={fit}>
              <Scan size={16} />
            </button>
            <button type="button" title="Herauszoomen (−)" onClick={() => setView(zoomView(view, 0.5, 1 / 0.6))}>
              <ZoomOut size={16} />
            </button>
            <button type="button" title="Hineinzoomen (+)" onClick={() => setView(zoomView(view, 0.5, 0.6))}>
              <ZoomIn size={16} />
            </button>
          </div>
        )}

        <div className="tl-corner left" ref={groupsRef}>
          <button type="button" className={groupsOpen ? 'active' : ''} title="Gruppen" onClick={() => setGroupsOpen(!groupsOpen)}>
            <Layers size={16} />
          </button>
          {groupsOpen && (
            <div className="tl-groups">
              <div className="tl-groups-head">
                Gruppen
                <button type="button" className="icon-btn" title="Neue Gruppe" onClick={() => change((t) => addLane(t, newLane(makeId())))}>
                  <Plus size={14} />
                </button>
              </div>
              {timeline.lanes.map((l, i) => (
                <div
                  key={l.id}
                  className={`tl-group-row${dragLane === l.id ? ' dragging' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    setDragLane(l.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => dragLane && e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragLane && dragLane !== l.id) change((t) => moveLane(t, dragLane, i));
                    setDragLane(null);
                  }}
                  onDragEnd={() => setDragLane(null)}
                >
                  <GripVertical size={14} className="tl-grip" />
                  <input type="checkbox" checked={!hidden.has(l.id)} title="Zeigen oder ausblenden (nur die Anzeige)" onChange={() => toggleHidden(l.id)} />
                  <input
                    className="tl-group-name"
                    defaultValue={l.name}
                    placeholder={`Gruppe ${i + 1}`}
                    onBlur={(e) => e.target.value.trim() !== l.name && change((t) => ({ ...t, lanes: t.lanes.map((x) => (x.id === l.id ? { ...x, name: e.target.value.trim() } : x)) }))}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  />
                  <span className="tl-group-count">{timeline.items.filter((it) => !it.era && laneOf(timeline, it) === l.id).length}</span>
                </div>
              ))}
              <label className="tl-group-row sessions" title="Die Sessions aus der Chronik als eigene Spur in der Zeitleiste">
                <span className="tl-grip" />
                <input type="checkbox" checked={timeline.showSessions} onChange={(e) => change((t) => ({ ...t, showSessions: e.target.checked }))} />
                <span className="tl-group-name">Sessions aus der Chronik</span>
              </label>
            </div>
          )}
        </div>

        {dated.shown.items.length === 0 && mode === 'timeline' && (
          <div className="tl-empty">Noch keine Ereignisse. Oben eine Zeile wie „1204 Titel“ tippen und Enter drücken. Oder mit dem Werkzeug <DiamondPlus size={13} /> unten klicken für einen Zeitpunkt oder ziehen für einen Zeitraum – oder doppelt in eine Gruppe klicken.</div>
        )}
      </div>

      <div ref={holdNotices} className="tl-notice" />

      {moreMenu && <Menu at={moreMenu.at} entries={moreEntries} onClose={() => setMoreMenu(null)} />}
      {viewMenu && <Menu at={viewMenu} entries={viewEntries} onClose={() => setViewMenu(null)} />}
      {scaleMenu && (
        <Menu
          at={scaleMenu}
          align="right"
          className="tl-scale-menu"
          initialActive={Math.max(0, TIMELINE_SCALES.findIndex((s) => s.id === scale))}
          entries={TIMELINE_SCALES.map((s) => ({ label: s.label, checked: s.id === scale, onSelect: () => setView(viewForScale(cal, view, s.id, ganttWidth)) }))}
          onClose={() => {
            scaleClosedAt.current = Date.now();
            setScaleMenu(null);
            scaleBtn.current?.focus();
          }}
        />
      )}
      {jumpAt && (
        <DatePopover
          cal={cal}
          time={mode === 'calendar' ? (timeOfMonth(cal, month) ?? now) : view.from}
          at={jumpAt}
          monthOnly={mode === 'calendar'}
          onPick={(t) => {
            if (mode === 'calendar') {
              const d = dateAt(cal, t);
              setMonth({ year: d.year, month: d.month });
            } else setView(jumpView(view, t));
            setJumpAt(null);
          }}
          onClose={() => setJumpAt(null)}
        />
      )}
      {menu && menuDerived && <DatedMenu at={menu.at} derived={menuDerived} change={change} onKept={setSelected} onClose={() => setMenu(null)} />}
      {menu && menuItem && (
        <EventMenu
          at={menu.at}
          item={menuItem}
          timeline={timeline}
          laneId={laneOf(timeline, menuItem)}
          onClose={() => setMenu(null)}
          actions={{
            onColor: (color) => change((t) => changeItem(t, menuItem.id, { color })),
            onOpacity: (opacity) => change((t) => changeItem(t, menuItem.id, { opacity })),
            onEdit: () => setDialog({ id: menuItem.id, fresh: false }),
            onOpenPage: menuItem.pageId ? () => openPage(menuItem) : null,
            onDuplicate: () => {
              const id = makeId();
              change((t) => duplicateItem(t, menuItem.id, id));
              setSelected(id);
            },
            onLane: (laneId) => change((t) => changeItem(t, menuItem.id, { laneId })),
            onPrecision: (precision) => change((t) => changeItem(t, menuItem.id, { precision })),
            onRemove: () => remove(menuItem),
          }}
        />
      )}
      {dialog && dialogItem && (
        <TimelineEventDialog
          cal={cal}
          timeline={timeline}
          item={dialogItem}
          home={page}
          fresh={dialog.fresh}
          onChange={(patch) => change((t) => changeItem(t, dialogItem.id, patch))}
          onRemove={() => remove(dialogItem)}
          onDiscard={() => {
            change((t) => removeItem(t, dialogItem.id));
            setSelected(null);
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
          onOpenPage={(id) => app.openPage(id)}
          titleOf={titleOf}
        />
      )}
      {hover.target && hoverItem && !menu && !dialog && <HoverCard cal={cal} item={hoverItem} rect={hover.target.rect} title={titleOf(hoverItem)} url={imageOf(hoverItem)} />}
    </div>
  );
}

function timeOfMonth(cal: CalendarDef, m: { year: number; month: number }): number | null {
  return timeAtDate(cal, { year: m.year, month: m.month, day: 1 });
}
