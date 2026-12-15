/**
 * Zeitleistenreiter wie in LegendKeeper: oben der Strahl mit Spuren (Rad = zoomen, Ziehen = verschieben,
 * Doppelklick = neues Ereignis an dieser Stelle), darunter alle Ereignisse als Liste. Rechts wird das gewählte
 * Ereignis bearbeitet. Zeitalter liegen als Band hinter allen Spuren; die Sessions der Chronik lassen sich als
 * eigene Spur einblenden. Gerechnet wird in domain/timelineTab.
 */
import { GanttChart, Maximize2, Plus, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { displayTitle, makeId } from '../domain/pages';
import { storyIcon } from '../domain/story';
import {
  addItem, addLane, addYears, axisTicks, centerView, changeItem, dateDraftOf, fitView, formatHistoryDate, formatItemWhen, itemEnd, laneOf, newItem, packRows, panView, removeItem,
  removeLane, renameLane, sessionBars, sortedItems, TIMELINE_COLORS, timelineCalendar, timeOfDateDraft, updateTimeline, zoomView,
  type DateDraft, type PageTimeline, type TimelineItem, type TimeView,
} from '../domain/timelineTab';
import type { CalendarDef } from '../domain/calendar';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { PagePick } from './EventDialog';
import { PageIcon } from './icons';
import './timeline.css';

const ROW = 26;
const AXIS = 30;
const GUTTER = 132;

/** Ausschnitt je Reiter – solange die App läuft, steht man nach einem Abstecher wieder an derselben Stelle. */
const views = new Map<string, TimeView>();

export function TimelineView({ page, tabId, timeline }: { page: Page; tabId: string; timeline: PageTimeline }) {
  const ws = useWorkspace();
  const app = useApp();
  const cal = timelineCalendar(ws.world.calendar);
  const now = ws.world.now;
  const hasClock = ws.world.calendar !== null;
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setViewState] = useState<TimeView>(() => views.get(tabId) ?? fitView(timeline.items.flatMap((i) => [i.start, itemEnd(i)]), now));
  const setView = (v: TimeView) => {
    views.set(tabId, v);
    setViewState(v);
  };
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(200, el.clientWidth - GUTTER)));
    ro.observe(el);
    setWidth(Math.max(200, el.clientWidth - GUTTER));
    return () => ro.disconnect();
  }, []);

  const change = (fn: (t: PageTimeline) => PageTimeline) => ws.update(page.id, (p) => updateTimeline(p, tabId, fn), { immediate: true });

  const span = view.to - view.from;
  const x = (time: number) => ((time - view.from) / span) * width;
  const timeAtX = (px: number) => view.from + (px / width) * span;

  const { ticks, unit } = useMemo(() => axisTicks(cal, view, width), [cal, view, width]);
  const eras = timeline.items.filter((i) => i.era);
  const events = timeline.items.filter((i) => !i.era);
  const sessions = useMemo(() => (timeline.showSessions ? sessionBars(ws.log, now) : []), [timeline.showSessions, ws.log, now]);

  /** Je Spur die Ereignisse mit ihrer Zeile; Beschriftungen brauchen Platz, deshalb zählt ihre Breite mit. */
  const lanes = useMemo(() => {
    const labelPx = (title: string) => 18 + Math.min(240, title.length * 6.6);
    return timeline.lanes.map((lane) => {
      const mine = events.filter((i) => laneOf(timeline, i) === lane.id);
      const rows = packRows(mine.map((i) => ({ id: i.id, a: x(i.start), b: Math.max(x(itemEnd(i)), x(i.start) + labelPx(i.title || 'Ohne Titel')) + 6 })));
      const height = Math.max(1, ...[...rows.values()].map((r) => r + 1)) * ROW + 8;
      return { lane, items: mine, rows, height };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline, view, width]);
  const sessionRows = useMemo(() => packRows(sessions.map((s) => ({ id: s.id, a: x(s.start), b: Math.max(x(s.end), x(s.start) + 120) }))), [sessions, view, width]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rad zoomt um den Zeiger; Umschalt+Rad oder seitliches Rollen verschiebt.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const at = (e.clientX - r.left - GUTTER) / Math.max(1, r.width - GUTTER);
      const v = views.get(tabId) ?? view;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) setView(panView(v, (e.deltaX || e.deltaY) / 600));
      else setView(zoomView(v, at, Math.pow(1.0015, e.deltaY)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const drag = useRef<{ x: number; from: TimeView; moved: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.tl-item, .tl-era, .tl-lane-name')) return;
    drag.current = { x: e.clientX, from: view, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    // Erst beim Ziehen festhalten – sonst kämen Doppelklicks nicht mehr bei der Spur an.
    if (!d.moved && Math.abs(dx) > 3) {
      d.moved = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    if (d.moved) setView(panView(d.from, -dx / width));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) setSelected(null);
  };

  const create = (start: number, laneId: string | null) => {
    const id = makeId();
    change((t) => addItem(t, newItem(id, Math.round(start), { laneId })));
    setSelected(id);
  };
  const addAtCenter = () => create(view.from + span / 2, timeline.lanes[0]?.id ?? null);
  const addNewLane = () => change((t) => addLane(t, { id: makeId(), name: '' }));

  const openLinked = (item: TimelineItem) => {
    if (item.pageId && ws.get(item.pageId)) app.openPage(item.pageId);
  };
  const focusItem = (item: TimelineItem) => {
    setSelected(item.id);
    const inView = item.start >= view.from && itemEnd(item) <= view.to;
    if (!inView) setView(itemEnd(item) - item.start > span * 0.8 ? fitView([item.start, itemEnd(item)], item.start) : centerView(view, (item.start + itemEnd(item)) / 2));
  };

  const item = timeline.items.find((i) => i.id === selected) ?? null;
  const sorted = useMemo(() => sortedItems(timeline.items), [timeline.items]);
  const titleOf = (i: TimelineItem) => i.title.trim() || (i.pageId ? displayTitle(ws.get(i.pageId) ?? { title: '' }) : '') || 'Ohne Titel';
  const nowShown = hasClock && now >= view.from && now <= view.to;

  return (
    <div className="tl-layout">
      <div className="tl-main">
        <div className="tl-toolbar">
          <button type="button" className="ghost-btn" onClick={addAtCenter} title="Neues Ereignis in der Mitte des Ausschnitts (oder doppelt in eine Spur klicken)">
            <Plus size={14} /> Ereignis
          </button>
          <button type="button" className="ghost-btn" onClick={addNewLane}>
            <Plus size={14} /> Spur
          </button>
          <span className="tl-grow" />
          <label className="tl-check" title="Die Sessions aus der Chronik als eigene Spur zeigen">
            <input type="checkbox" checked={timeline.showSessions} onChange={(e) => change((t) => ({ ...t, showSessions: e.target.checked }))} /> Sessions
          </label>
          <button type="button" className="icon-btn" title="Hineinzoomen" onClick={() => setView(zoomView(view, 0.5, 0.6))}>
            <ZoomIn size={15} />
          </button>
          <button type="button" className="icon-btn" title="Herauszoomen" onClick={() => setView(zoomView(view, 0.5, 1 / 0.6))}>
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Alles zeigen"
            onClick={() => setView(fitView([...timeline.items.flatMap((i) => [i.start, itemEnd(i)]), ...sessions.flatMap((s) => [s.start, s.end])], now))}
          >
            <Maximize2 size={15} />
          </button>
        </div>

        <div
          ref={stage}
          className="tl-stage"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (drag.current = null)}
        >
          <div className="tl-axis" style={{ height: AXIS }}>
            {ticks.map((t) => (
              <span key={t.time} className="tl-tick" style={{ left: GUTTER + x(t.time) }}>
                {t.label}
              </span>
            ))}
          </div>
          <div
            className="tl-body"
            onDoubleClick={(e) => {
              // Freie Fläche unter den Spuren gehört optisch zur letzten Spur.
              if ((e.target as HTMLElement).closest('.tl-lane, .tl-item, .tl-era-strip, .tl-lane-name')) return;
              const last = lanes[lanes.length - 1];
              if (!last) return;
              const r = e.currentTarget.getBoundingClientRect();
              create(timeAtX(e.clientX - r.left - GUTTER), last.lane.id);
            }}
          >
            {ticks.map((t) => (
              <span key={t.time} className="tl-grid" style={{ left: GUTTER + x(t.time) }} />
            ))}
            {eras.map((era) => {
              const left = Math.max(0, x(era.start));
              const right = Math.min(width, x(itemEnd(era)));
              if (right < 0 || left > width) return null;
              return (
                <span
                  key={era.id}
                  className={`tl-era${era.id === selected ? ' selected' : ''}`}
                  style={{ left: GUTTER + left, width: Math.max(3, right - left), ['--tl-color' as string]: era.color }}
                />
              );
            })}
            {eras.length > 0 && (
              <div className="tl-era-strip">
                <span className="tl-lane-name static">Zeitalter</span>
                {eras.map((era) => {
                  const left = Math.max(0, x(era.start));
                  const right = Math.min(width, x(itemEnd(era)));
                  if (right < 0 || left > width) return null;
                  return (
                    <button
                      type="button"
                      key={era.id}
                      className={`tl-item tl-era-name${era.id === selected ? ' selected' : ''}`}
                      style={{ left: GUTTER + left, maxWidth: Math.max(40, right - left) }}
                      title={`${titleOf(era)} · ${formatItemWhen(cal, era)}${era.pageId ? ' · Doppelklick öffnet die Seite' : ''}`}
                      onClick={() => setSelected(era.id)}
                      onDoubleClick={() => openLinked(era)}
                    >
                      <span className="tl-label">{titleOf(era)}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {nowShown && <span className="tl-now" style={{ left: GUTTER + x(now) }} title={`Jetzt: ${formatHistoryDate(cal, now)}`} />}
            {lanes.map(({ lane, items, rows, height }) => (
              <div
                key={lane.id}
                className="tl-lane"
                style={{ height }}
                onDoubleClick={(e) => {
                  if ((e.target as HTMLElement).closest('.tl-item, .tl-era, .tl-lane-name')) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  create(timeAtX(e.clientX - r.left - GUTTER), lane.id);
                }}
              >
                <LaneName
                  name={lane.name}
                  removable={timeline.lanes.length > 1}
                  onRename={(name) => change((t) => renameLane(t, lane.id, name))}
                  onRemove={() => change((t) => removeLane(t, lane.id))}
                />
                {items.map((i) => {
                  const left = x(i.start);
                  const right = x(itemEnd(i));
                  if (right < -300 || left > width + 20) return null;
                  const row = rows.get(i.id) ?? 0;
                  return (
                    <button
                      type="button"
                      key={i.id}
                      className={`tl-item ${i.end === null ? 'tl-point' : 'tl-range'}${i.id === selected ? ' selected' : ''}`}
                      style={{ left: GUTTER + left, top: 4 + row * ROW, width: i.end === null ? undefined : Math.max(4, right - left), ['--tl-color' as string]: i.color }}
                      title={`${titleOf(i)} · ${formatItemWhen(cal, i)}${i.pageId ? ' · Doppelklick öffnet die Seite' : ''}`}
                      onClick={(e) => {
                        if ((e.ctrlKey || e.metaKey) && i.pageId) openLinked(i);
                        else setSelected(i.id);
                      }}
                      onDoubleClick={() => openLinked(i)}
                    >
                      {i.end === null && <span className="tl-dot" />}
                      <span className="tl-label">{titleOf(i)}</span>
                    </button>
                  );
                })}
              </div>
            ))}
            {timeline.showSessions && (
              <div className="tl-lane tl-sessions" style={{ height: Math.max(1, ...[...sessionRows.values()].map((r) => r + 1)) * ROW + 8 }}>
                <span className="tl-lane-name static">Sessions</span>
                {sessions.length === 0 && <span className="tl-empty-lane">In der Chronik gibt es noch keine Sessions.</span>}
                {sessions.map((s) => {
                  const left = x(s.start);
                  const right = x(s.end);
                  if (right < -300 || left > width + 20) return null;
                  return (
                    <span
                      key={s.id}
                      className="tl-session"
                      style={{ left: GUTTER + left, top: 4 + (sessionRows.get(s.id) ?? 0) * ROW, minWidth: Math.max(4, right - left) }}
                      title={`${s.title} · ${formatItemWhen(cal, s)}`}
                    >
                      {s.title}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          <div className="tl-scale-hint">{unit === 'year' ? 'Jahre' : unit === 'month' ? 'Monate' : 'Tage'}</div>
        </div>

        <div className="tl-list">
          {sorted.length === 0 ? (
            <p className="tl-list-empty">
              <GanttChart size={16} /> Noch keine Ereignisse. „Ereignis“ oben legt eines an, ein Doppelklick in eine Spur setzt es genau dorthin.
            </p>
          ) : (
            sorted.map((i) => {
              const linked = i.pageId ? ws.get(i.pageId) : undefined;
              return (
                <button type="button" key={i.id} className={`tl-row${i.id === selected ? ' selected' : ''}`} onClick={() => focusItem(i)} onDoubleClick={() => openLinked(i)}>
                  <span className="tl-row-color" style={{ background: i.color }} />
                  <span className="tl-row-when">{formatItemWhen(cal, i)}</span>
                  <span className="tl-row-title">
                    {titleOf(i)}
                    {i.era && <span className="tl-row-era">Zeitalter</span>}
                  </span>
                  {linked && (
                    <span className="tl-row-page">
                      <PageIcon name={storyIcon(linked)} size={13} /> {displayTitle(linked)}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {item && (
        <aside className="tl-side">
          <ItemEditor
            key={item.id}
            cal={cal}
            item={item}
            timeline={timeline}
            onChange={(patch) => change((t) => changeItem(t, item.id, patch))}
            onRemove={() => {
              const before = item;
              const index = timeline.items.findIndex((i) => i.id === before.id);
              change((t) => removeItem(t, before.id));
              setSelected(null);
              app.notify({
                text: `„${titleOf(before)}“ entfernt.`,
                undo: () => change((t) => ({ ...t, items: [...t.items.slice(0, index), before, ...t.items.slice(index)] })),
              });
            }}
            onClose={() => setSelected(null)}
            onOpen={(id) => app.openPage(id)}
          />
        </aside>
      )}
    </div>
  );
}

function LaneName({ name, removable, onRename, onRemove }: { name: string; removable: boolean; onRename: (name: string) => void; onRemove: () => void }) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <input
        className="tl-lane-name input small"
        autoFocus
        defaultValue={name}
        placeholder="Name der Spur"
        onBlur={(e) => {
          onRename(e.target.value.trim());
          setEditing(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setEditing(false);
        }}
      />
    );
  return (
    <span className="tl-lane-name" title="Klicken zum Umbenennen" onClick={() => setEditing(true)}>
      <span className={name ? '' : 'muted'}>{name || 'Spur'}</span>
      {removable && (
        <button
          type="button"
          className="icon-btn tl-lane-remove"
          title="Spur entfernen – ihre Ereignisse rücken in die erste Spur"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X size={12} />
        </button>
      )}
    </span>
  );
}

function ItemEditor({
  cal, item, timeline, onChange, onRemove, onClose, onOpen,
}: {
  cal: CalendarDef;
  item: TimelineItem;
  timeline: PageTimeline;
  onChange: (patch: Partial<Omit<TimelineItem, 'id'>>) => void;
  onRemove: () => void;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="tl-editor">
      <div className="tl-editor-head">
        <input
          className="input tl-editor-title"
          placeholder="Titel"
          value={item.title}
          autoFocus={item.title === ''}
          onChange={(e) => onChange({ title: e.target.value })}
        />
        <button type="button" className="icon-btn" title="Schließen" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <label className="tl-field-label">Beginn</label>
      <DateInput cal={cal} time={item.start} onCommit={(start) => onChange({ start })} />

      <label className="tl-field-label">
        <input type="checkbox" checked={item.end !== null} onChange={(e) => onChange({ end: e.target.checked ? addYears(cal, item.start, 1) : null })} /> Zeitraum – Ende
      </label>
      {item.end !== null && <DateInput cal={cal} time={item.end} onCommit={(end) => onChange({ end })} />}

      <label className="tl-field-label" title="Ein Zeitalter liegt als Band hinter allen Spuren">
        <input type="checkbox" checked={item.era} onChange={(e) => onChange({ era: e.target.checked, end: e.target.checked && item.end === null ? addYears(cal, item.start, 100) : item.end })} /> Zeitalter
      </label>

      {!item.era && timeline.lanes.length > 1 && (
        <>
          <label className="tl-field-label">Spur</label>
          <select className="input small" value={laneOf(timeline, item) ?? ''} onChange={(e) => onChange({ laneId: e.target.value })}>
            {timeline.lanes.map((l, i) => (
              <option key={l.id} value={l.id}>
                {l.name || `Spur ${i + 1}`}
              </option>
            ))}
          </select>
        </>
      )}

      <label className="tl-field-label">Farbe</label>
      <div className="tl-colors">
        {TIMELINE_COLORS.map((c) => (
          <button key={c} type="button" className={`tl-color${item.color === c ? ' active' : ''}`} style={{ background: c }} title={c} onClick={() => onChange({ color: c })} />
        ))}
      </div>

      <label className="tl-field-label">Seite</label>
      <PagePick pageId={item.pageId} placeholder="Seite suchen" onPick={(pageId) => onChange({ pageId })} onOpen={onOpen} />

      <label className="tl-field-label">Notiz</label>
      <textarea className="input tl-note" rows={3} value={item.note} onChange={(e) => onChange({ note: e.target.value })} />

      <div className="tl-editor-foot">
        <button type="button" className="ghost-btn danger-text" onClick={onRemove}>
          <Trash2 size={14} /> Entfernen
        </button>
      </div>
    </div>
  );
}

/** Tag, Monat, Jahr (auch negativ). Übernommen wird, sobald die Eingabe ein gültiges Datum ist. */
function DateInput({ cal, time, onCommit }: { cal: CalendarDef; time: number; onCommit: (time: number) => void }) {
  const [draft, setDraft] = useState<DateDraft>(() => dateDraftOf(cal, time));
  const shown = useRef(time);
  useEffect(() => {
    if (time !== shown.current) {
      shown.current = time;
      setDraft(dateDraftOf(cal, time));
    }
  }, [cal, time]);
  const update = (patch: Partial<DateDraft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    const t = timeOfDateDraft(cal, next, time);
    if (t !== null) {
      shown.current = t;
      onCommit(t);
    }
  };
  const invalid = timeOfDateDraft(cal, draft, time) === null;
  return (
    <div className={`tl-date${invalid ? ' invalid' : ''}`} title={invalid ? 'Diesen Tag gibt es im Kalender nicht.' : undefined}>
      <input className="input small tl-date-day" inputMode="numeric" value={draft.day} onChange={(e) => update({ day: e.target.value })} aria-label="Tag" />
      <select className="input small" value={draft.month} onChange={(e) => update({ month: Number(e.target.value) })} aria-label="Monat">
        {cal.months.map((m, i) => (
          <option key={i} value={i}>
            {m.name}
          </option>
        ))}
      </select>
      <input className="input small tl-date-year" inputMode="numeric" value={draft.year} onChange={(e) => update({ year: e.target.value })} aria-label="Jahr" />
    </div>
  );
}
