/**
 * Die Flächen des Spieltisches: die Mitte beim Leiten (in `LiveDesk` zwischen Ort und Mitschrift). Höchstens zwei
 * Spalten mit je zwei Zellen; in jeder Zelle liegt ein Stapel von Flächen (Reiter). Flächen rasten ein wie Fenster –
 * gezogen wird am Reiter im Kopf: linker/rechter Rand = Hälfte, Ecke = Viertel, über den oberen Rand hinaus =
 * Vollbild, Mitte einer Zelle = dort Reiter. Auch die Reiter hinten bleiben stehen (nur ausgeblendet): eine Reise auf
 * einer Karte, Messen und Route überstehen so eine Szene, die als Reiter davor kommt. Gerechnet wird in
 * `domain/table`; hier wird nur gezeigt und gezogen.
 */
import { Maximize2, Minimize2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { flushEditors } from '../editor/flush';
import {
  activePanel, canPeekBack, cellCount, cellRects, clampSplit, closePanel, findPanel, focusPanel, frontPanel, isEmptyTable, isPeek, keepPanel, movePanel, pageRef, panelTitle, peekBackStep,
  previewRect, reorderPanel, setColumnSplit, setRowSplit, snapPanel, stackAt, toggleZoom, zoneAt,
  type CellPos, type MoveDirection, type Rect, type Table, type Zone,
} from '../domain/table';
import { useWorkspace } from './context';
import { PAGE_DRAG_TYPE } from './Home';
import { PanelBody, PanelIcon } from './TablePanels';
import { changeTable, openOnTable, tableArea, tableNow } from './tableOps';

/** Ab so vielen Bildpunkten wird aus einem Klick auf einen Reiter ein Ziehen. */
const DRAG_START_PX = 6;
/** Streifen am oberen Rand, der „Vollbild“ meint: beim Ziehen einer Fläche (auch darüber hinaus) und einer Seite aus dem Baum. */
const TOP_PX = 6;
const TOP_PX_TREE = 14;
/** Unterhalb dieses Anteils meint `zoneAt` „Vollbild“ – das entscheidet hier allein der Streifen oben. */
const BELOW_TOP = 0.125;

const ARROWS: Record<string, MoveDirection> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

const pct = (v: number) => `${Math.round(v * 10000) / 100}%`;
const boxStyle = (r: Rect): CSSProperties => ({ left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) });
const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
const isCell = (zone: Zone): zone is CellPos => typeof zone === 'object';
const sameZone = (a: Zone, b: Zone) => (isCell(a) && isCell(b) ? a.col === b.col && a.row === b.row : a === b);

interface DragPreview {
  /** Gezogene Fläche; null = eine Seite aus dem Baum. */
  panelId: string | null;
  zone: Zone;
}

type LiveSplit = { kind: 'col'; fraction: number } | { kind: 'row'; col: number; fraction: number };

/** `empty`: was der leere Tisch zeigt. */
export function PanelArea({ empty }: { empty?: ReactNode }) {
  const ws = useWorkspace();
  const table = tableNow(ws);
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const [live, setLive] = useState<LiveSplit | null>(null);
  const drag = useRef<{ id: string; x: number; y: number; active: boolean } | null>(null);

  // Größe des Tisches: für die Grenzen der Teilungen und für „daneben oder Reiter“ beim Öffnen.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      tableArea.width = r.width;
      tableArea.height = r.height;
      setSize((s) => (s.w === r.width && s.h === r.height ? s : { w: r.width, h: r.height }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => {
      ro.disconnect();
      tableArea.width = 0;
      tableArea.height = 0;
    };
  }, []);

  /** Der Tisch, wie er gerade gezeichnet wird: Teilungen in den Grenzen des Fensters, beim Ziehen einer Trennlinie die gezogene. */
  const view = useMemo<Table>(() => {
    const split = clampSplit(live?.kind === 'col' ? live.fraction : table.split, size.w);
    const columns = table.columns.map((c, i) => {
      const s = clampSplit(live?.kind === 'row' && live.col === i ? live.fraction : c.split, size.h);
      return s === c.split ? c : { ...c, split: s };
    });
    return { ...table, split, columns };
  }, [table, live, size]);

  const act = (change: (t: Table) => Table) => changeTable(ws, change);

  // Strg+Alt+Pfeiltasten schieben die aktive Fläche; Esc bricht ein Ziehen ab.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drag.current?.active) {
        e.preventDefault();
        drag.current = null;
        document.body.classList.remove('table-dragging');
        setPreview(null);
        return;
      }
      // Alt+← (außerhalb von Text): die Vorschau zeigt wieder die Seite davor.
      if (e.key === 'ArrowLeft' && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && !inText(e.target)) {
        const t = tableNow(ws);
        if (t.peekId != null && canPeekBack(t, t.peekId)) {
          e.preventDefault();
          flushEditors();
          changeTable(ws, peekBackStep);
        }
        return;
      }
      const dir = ARROWS[e.key];
      if (!dir || !e.ctrlKey || !e.altKey || e.shiftKey || e.metaKey) return;
      const panel = activePanel(tableNow(ws));
      if (!panel) return;
      e.preventDefault();
      e.stopPropagation();
      changeTable(ws, (t) => movePanel(t, panel.id, dir));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [ws]);

  // Der vordere Reiter jeder Fläche bleibt sichtbar, auch wenn die Reiterzeile seitlich rollt.
  useLayoutEffect(() => {
    root.current?.querySelectorAll<HTMLElement>('.tp-tabs > .tp-tab.front').forEach((tab) => {
      const row = tab.parentElement;
      if (!row) return;
      const left = tab.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
      if (left < row.scrollLeft) row.scrollLeft = left;
      else if (left + tab.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = left + tab.offsetWidth - row.clientWidth;
    });
  });

  // Ein abgebrochenes Ziehen aus dem Baum (Esc, außerhalb losgelassen) nimmt die Vorschau mit.
  useEffect(() => {
    const end = () => setPreview(null);
    window.addEventListener('dragend', end);
    return () => {
      window.removeEventListener('dragend', end);
      document.body.classList.remove('table-dragging', 'table-resizing-col', 'table-resizing-row');
    };
  }, []);

  /** Zone unter einer Bildschirmstelle. */
  const zoneFor = (x: number, y: number, topPx: number): Zone => {
    const r = root.current?.getBoundingClientRect();
    if (!r || r.width <= 0 || r.height <= 0) return 'full';
    if (isEmptyTable(view) || y < r.top + topPx) return 'full';
    return zoneAt(view, (x - r.left) / r.width, Math.max(BELOW_TOP, (y - r.top) / r.height));
  };

  /**
   * Zone beim Ziehen einer Fläche. Über einer Reiterleiste zählt die Zelle dieser Leiste – nicht der Rand
   * des Tisches, in dem die Reiter der äußeren Zellen selbst liegen: sonst baute schon ein kleiner Wackler
   * beim Anklicken eines Reiters den Tisch um, und Umsortieren ginge dort nie. Vorschau und Loslassen
   * fragen beide hier, damit die Vorschau zeigt, was geschieht.
   */
  const panelZone = (x: number, y: number): Zone => {
    const r = root.current?.getBoundingClientRect();
    if (r && y >= r.top + TOP_PX) {
      const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('.tp-head')?.dataset['cell']?.split(':').map(Number);
      const [col, row] = cell ?? [];
      if (col !== undefined && row !== undefined && root.current?.contains(document.elementFromPoint(x, y)) && stackAt(view, { col, row })) return { col, row };
    }
    return zoneFor(x, y, TOP_PX);
  };

  const showPreview = (next: DragPreview) => setPreview((cur) => (cur && cur.panelId === next.panelId && sameZone(cur.zone, next.zone) ? cur : next));

  const endDrag = () => {
    drag.current = null;
    document.body.classList.remove('table-dragging');
    setPreview(null);
  };

  /** Eine gezogene Fläche loslassen. */
  const dropPanel = (id: string, x: number, y: number) => {
    const zone = panelZone(x, y);
    const place = findPanel(view, id);
    if (place && isCell(zone) && zone.col === place.col && zone.row === place.row) {
      // In der eigenen Zelle: auf einen anderen Reiter gezogen = dorthin umsortieren, sonst bleibt alles.
      const over = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-tab]')?.dataset['tab'];
      const to = over && over !== id ? findPanel(view, over) : null;
      // Gezogen ist gezogen: eine Vorschau wird damit behalten.
      act((t) => keepPanel(focusPanel(to && to.col === place.col && to.row === place.row ? reorderPanel(t, id, to.index) : t, id), id));
      return;
    }
    act((t) => snapPanel(t, id, zone));
  };

  // ── Seiten aus dem Baum ──
  const treeZone = (e: React.DragEvent): Zone | null => {
    if (!e.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return null;
    const zone = zoneFor(e.clientX, e.clientY, TOP_PX_TREE);
    // Mitten auf einer Karte gehört die Seite der Karte: dort wird sie ein Pin.
    if (isCell(zone) && e.target instanceof Element && e.target.closest('.map-stage')) return null;
    return zone;
  };

  const zoomed = view.zoom !== null ? findPanel(view, view.zoom) : null;
  const cells = cellRects(view);
  const many = cellCount(view) > 1;
  const get = (id: string) => ws.get(id);

  /**
   * Alle Flächen aller Zellen, in fester Reihenfolge – so bleibt ein Editor beim Umräumen derselbe, und eine Fläche
   * hinten im Stapel bleibt stehen (nur ausgeblendet).
   */
  const shown = cells
    .flatMap((r) => {
      const stack = stackAt(view, r);
      if (!stack) return [];
      const front = frontPanel(stack).id;
      return stack.panels.map((panel) => ({ panel, cell: r, front: panel.id === front }));
    })
    .sort((a, b) => (a.panel.id < b.panel.id ? -1 : 1));

  const hiddenByZoom = (cell: CellPos) => zoomed !== null && (zoomed.col !== cell.col || zoomed.row !== cell.row);
  const rectOf = (cell: (typeof cells)[number]): Rect => (zoomed ? FULL : cell);
  const edgeClass = (cell: CellPos) => (zoomed ? '' : `${cell.col > 0 ? ' tcol-1' : ''}${cell.row > 0 ? ' trow-1' : ''}`);

  const ghost = preview
    ? (() => {
        const place = preview.panelId !== null ? findPanel(view, preview.panelId) : null;
        // Über der eigenen Zelle ändert sich nichts – dann zeigt die Vorschau auch nichts.
        if (place && isCell(preview.zone) && preview.zone.col === place.col && preview.zone.row === place.row) return null;
        return previewRect(view, preview.panelId, preview.zone);
      })()
    : null;

  return (
    <div
      ref={root}
      className={`table${isEmptyTable(view) ? ' empty' : ''}`}
      onDragOverCapture={(e) => {
        const zone = treeZone(e);
        if (zone === null) {
          if (preview) setPreview(null);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        showPreview({ panelId: null, zone });
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setPreview(null);
      }}
      onDropCapture={(e) => {
        const zone = treeZone(e);
        setPreview(null);
        if (zone === null) return;
        e.preventDefault();
        e.stopPropagation();
        const page = ws.get(e.dataTransfer.getData(PAGE_DRAG_TYPE));
        if (!page || page.deletedAt !== null) return;
        flushEditors();
        openOnTable(ws, pageRef(page.id), { zone });
      }}
    >
      {isEmptyTable(view) && empty !== undefined && <div className="table-empty">{empty}</div>}

      {cells.map((cell) => {
        const stack = stackAt(view, cell);
        if (!stack) return null;
        const front = frontPanel(stack);
        const isActive = view.active.col === cell.col && view.active.row === cell.row;
        const r = rectOf(cell);
        return (
          <div
            key={`${cell.col}:${cell.row}`}
            data-cell={`${cell.col}:${cell.row}`}
            className={`tp-head${isActive ? ' active' : ''}${edgeClass(cell)}`}
            style={{ left: pct(r.x), top: pct(r.y), width: pct(r.w) }}
            hidden={hiddenByZoom(cell)}
            role="tablist"
          >
            <div
              className="tp-tabs"
              onWheel={(e) => {
                // Mausrad nach unten rollt die Reiter seitlich.
                if (e.deltaX === 0 && e.deltaY !== 0) e.currentTarget.scrollLeft += e.deltaY;
              }}
            >
              {stack.panels.map((p) => {
                const title = panelTitle(p, get, view.clocks);
                const isFront = p.id === front.id;
                const peek = isPeek(view, p.id);
                return (
                  <div
                    key={p.id}
                    data-tab={p.id}
                    role="tab"
                    aria-selected={isFront}
                    className={`tp-tab${isFront ? ' front' : ''}${peek ? ' peek' : ''}`}
                    title={peek ? `${title} – Vorschau: die nächste geöffnete Seite ersetzt sie. Doppelklick: behalten` : `${title} – ziehen zum Einrasten, Doppelklick für Vollbild`}
                    onPointerDown={(e) => {
                      if (e.button !== 0 || (e.target as HTMLElement).closest('.tp-tab-close')) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      drag.current = { id: p.id, x: e.clientX, y: e.clientY, active: false };
                    }}
                    onPointerMove={(e) => {
                      const d = drag.current;
                      if (!d || d.id !== p.id) return;
                      if (!d.active) {
                        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_START_PX) return;
                        d.active = true;
                        document.body.classList.add('table-dragging');
                      }
                      showPreview({ panelId: p.id, zone: panelZone(e.clientX, e.clientY) });
                    }}
                    onPointerUp={(e) => {
                      const d = drag.current;
                      endDrag();
                      if (!d || d.id !== p.id) return;
                      if (d.active) dropPanel(p.id, e.clientX, e.clientY);
                      else act((t) => focusPanel(t, p.id));
                    }}
                    onPointerCancel={endDrag}
                    onDoubleClick={(e) => {
                      if ((e.target as HTMLElement).closest('.tp-tab-close')) return;
                      // Die Vorschau wird mit einem Doppelklick behalten; sonst Vollbild an oder aus.
                      act((t) => (isPeek(t, p.id) ? keepPanel(t, p.id) : toggleZoom(t, p.id)));
                    }}
                    onAuxClick={(e) => {
                      // Mittelklick schließt, wie bei Reitern üblich.
                      if (e.button === 1) act((t) => closePanel(t, p.id));
                    }}
                  >
                    <span className="tp-tab-icon"><PanelIcon panel={p} page={'pageId' in p ? ws.get(p.pageId) : undefined} /></span>
                    <span className="tp-tab-title">{title}</span>
                    <button
                      type="button"
                      className="tp-tab-close"
                      title="Fläche schließen"
                      onClick={() => {
                        flushEditors();
                        act((t) => closePanel(t, p.id));
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
            {many && (
              <button
                type="button"
                className={`icon-btn tp-zoom${view.zoom === front.id ? ' on' : ''}`}
                title={view.zoom === front.id ? 'Vollbild beenden – die anderen Flächen stehen noch da' : 'Vollbild (nur Ansicht, die anderen Flächen bleiben)'}
                onClick={() => act((t) => toggleZoom(t, front.id))}
              >
                {view.zoom === front.id ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            )}
          </div>
        );
      })}

      {shown.map(({ panel, cell, front }) => {
        const r = rectOf(cell);
        const visible = front && !hiddenByZoom(cell);
        return (
          <div
            key={panel.id}
            className={`tp-body kind-${panel.kind}${edgeClass(cell)}`}
            style={{ left: pct(r.x), top: `calc(${pct(r.y)} + var(--tp-head))`, width: pct(r.w), height: `calc(${pct(r.h)} - var(--tp-head))` }}
            hidden={!visible}
            role="tabpanel"
            onPointerDownCapture={() => act((t) => focusPanel(t, panel.id))}
            onFocusCapture={() => act((t) => focusPanel(t, panel.id))}
          >
            <PanelBody panel={panel} shown={visible} />
          </div>
        );
      })}

      {!zoomed && view.columns.length > 1 && (
        <Splitter
          kind="col"
          style={{ left: pct(view.split) }}
          area={root}
          onLive={(fraction) => setLive({ kind: 'col', fraction })}
          onCommit={(fraction) => {
            setLive(null);
            if (fraction !== null) act((t) => setColumnSplit(t, fraction, size.w));
          }}
        />
      )}
      {!zoomed &&
        view.columns.map((c, col) => {
          if (c.cells.length < 2) return null;
          const first = cells.find((r) => r.col === col && r.row === 0);
          if (!first) return null;
          return (
            <Splitter
              key={col}
              kind="row"
              style={{ left: pct(first.x), width: pct(first.w), top: pct(c.split) }}
              area={root}
              onLive={(fraction) => setLive({ kind: 'row', col, fraction })}
              onCommit={(fraction) => {
                setLive(null);
                if (fraction !== null) act((t) => setRowSplit(t, col, fraction, size.h));
              }}
            />
          );
        })}

      {ghost && <div className="table-ghost" style={boxStyle(ghost)} />}
    </div>
  );
}

/**
 * Trennlinie zwischen Spalten oder Zeilen: ziehen ändert die Teilung (übernommen wird beim Loslassen),
 * Doppelklick stellt halbe-halbe her.
 */
function Splitter({
  kind,
  style,
  area,
  onLive,
  onCommit,
}: {
  kind: 'col' | 'row';
  style: CSSProperties;
  area: React.RefObject<HTMLDivElement | null>;
  onLive: (fraction: number) => void;
  /** null = abgebrochen. */
  onCommit: (fraction: number | null) => void;
}) {
  const moving = useRef<number | null>(null);
  const moved = useRef(false);
  const at = (e: React.PointerEvent): number | null => {
    const r = area.current?.getBoundingClientRect();
    if (!r || r.width <= 0 || r.height <= 0) return null;
    return kind === 'col' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
  };
  const stop = (commit: boolean) => {
    if (moving.current === null) return;
    const f = moving.current;
    moving.current = null;
    document.body.classList.remove(`table-resizing-${kind}`);
    onCommit(commit && moved.current ? f : null);
  };
  return (
    <div
      className={`table-split ${kind}`}
      style={style}
      role="separator"
      aria-orientation={kind === 'col' ? 'vertical' : 'horizontal'}
      title="Ziehen, um die Teilung zu ändern – Doppelklick: halbe-halbe"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const f = at(e);
        if (f === null) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        moving.current = f;
        moved.current = false;
        document.body.classList.add(`table-resizing-${kind}`);
      }}
      onPointerMove={(e) => {
        if (moving.current === null) return;
        const f = at(e);
        if (f === null) return;
        moving.current = f;
        moved.current = true;
        onLive(f);
      }}
      onPointerUp={() => stop(true)}
      onPointerCancel={() => stop(false)}
      onLostPointerCapture={() => stop(false)}
      onDoubleClick={() => {
        moving.current = 0.5;
        moved.current = true;
        stop(true);
      }}
    />
  );
}

/** Steht die Schreibmarke in Text (Editor oder Eingabefeld)? Dort gehören Pfeiltasten dem Text. */
function inText(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'));
}
