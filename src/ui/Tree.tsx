import {
  ArrowUpRight, ChartGantt, ChevronRight, ClipboardPaste, Columns2, ChevronsDownUp, ChevronsUpDown, Copy, Ellipsis, EyeOff, Eye, FolderInput, House, LayoutTemplate, ListChecks, Pencil, Pin, PinOff, Plus, RefreshCw, Shapes, Tags, Trash, Unlink, UserRound, UserRoundX, X,
} from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { AREA_INFO } from '../domain/areas';
import { RULES_AREAS } from '../domain/rulesPackage';
import { toggleQuickLink } from '../domain/home';
import { pasteNearOf } from '../domain/pasteView';
import { keyLabel } from '../domain/keys';
import { displayTitle, MAIN_TAB_NAME, makeId } from '../domain/pages';
import { dropSlot, movePlacement, placementLabel, placementTab, placementTabName, renamePlacement } from '../domain/placements';
import { ancestors, applyMove, duplicate, isInside, movedManyText, pickedTops, planMoves, rowKey, sectionChangeText, sectionOf, subtree, undoMove, visibleRows, type TreeIndex, type VisibleRow } from '../domain/tree';
import type { DropPosition, Page, Placement, Section } from '../domain/types';
import { useApp, useWorkspace, type AppApi, type Point } from './context';
import { CategoryAssign, PAGE_DRAG_TYPE } from './Home';
import { IconPicker } from './IconPicker';
import { PageIcon } from './icons';
import { Menu, type MenuEntry } from './Menu';
import { MoveDialog } from './MoveDialog';
import { getPicks, setPicks, usePicks } from './treePicks';
import { PlacesDialog, removeRefEntry, retargetRefEntry } from './PlacesDialog';
import { withOwnQuestions } from './questionOps';
import { TimelinePlaceDialog } from './TimelineDated';
import { kindName, storyIcon, storyKindOf } from '../domain/story';
import { ForkMark, kindChoiceEntries, newStoryEntries, PlayMark, storyMenuEntries } from './StoryMarks';

interface Props {
  section: Section;
  expanded: ReadonlySet<string>;
  setExpanded: (fn: (prev: Set<string>) => Set<string>) => void;
  /** Nur die Unterseiten dieser Seite zeigen (Schnelllink). */
  rootId?: string | null;
  /** Die offene Seite hervorheben – nicht, solange die Mitte etwas anderes zeigt (Gliederung, Kalender, Chronik). */
  showCurrent?: boolean;
}

/** `key`: Schlüssel der Zeile (siehe `rowKey`) – eine Seite kann als Verweis-Eintrag mehrfach im Baum stehen. */
interface DropTarget {
  key: string | null;
  position: DropPosition;
}

/**
 * Die gerade gezogene Zeile – für alle Bereiche gemeinsam, damit eine Seite zwischen Welt, Geschichte und
 * Vorlagen gezogen werden kann (der ganze Zweig wechselt dabei den Bereich).
 */
const sharedDrag: { current: { pageId: string; /** Alle gezogenen Seiten (Auswahl), in Reihenfolge des Baums. */ ids: string[]; placementId?: string } | null } = { current: null };

/**
 * Schreibt einen Zug. Wechselt die Seite dabei den Bereich, sagt ein Hinweis es – mit „Zurücknehmen“.
 * `moved[0]` ist die gezogene Seite.
 */
function putMove(app: AppApi, tree: TreeIndex, moved: Page[], to: Section, tops = 1) {
  const ws = app.ws;
  const before = moved.map((p) => tree.get(p.id)).filter((p): p is Page => p !== undefined);
  ws.put(moved, { immediate: true });
  const old = before[0];
  // Mehrere Seiten auf einmal: immer mit „Zurücknehmen“.
  const text = tops > 1 ? movedManyText(tops, before.every((p) => sectionOf(p) === to) ? null : to) : old ? sectionChangeText(old.title, sectionOf(old), to) : null;
  if (text) app.notify({ text, undo: () => ws.put(undoMove(before, (id) => ws.get(id), Date.now()), { immediate: true }) });
}

/** Verschiebt eine oder mehrere Seiten an ein Ziel; false, wenn das nicht geht. */
function movePages(app: AppApi, tree: TreeIndex, ids: readonly string[], targetId: string | null, position: DropPosition, section: Section): boolean {
  const plans = planMoves(tree, ids, targetId, position, section);
  const to = plans?.[0]?.section;
  if (!plans || !to) return false;
  const now = Date.now();
  putMove(app, tree, ids.flatMap((id, i) => applyMove(tree, id, plans[i]!, now)), to, ids.length);
  setPicks([]);
  return true;
}

/**
 * Ablegen auf der Überschrift eines Bereichs (auch zugeklappt oder leer): die gezogene Seite kommt samt Zweig ans Ende
 * der obersten Ebene dieses Bereichs. Verweis-Einträge lassen sich dort nicht ablegen – sie stehen nur unter einer Seite.
 */
export function useAreaDrop(section: Section, onMoved?: () => void): {
  over: boolean;
  handlers: Pick<React.HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'>;
} {
  const app = useApp();
  const [over, setOver] = useState(false);
  const canTake = () => sharedDrag.current !== null && sharedDrag.current.placementId === undefined;
  return {
    over,
    handlers: {
      onDragOver: (e) => {
        if (!canTake()) return;
        e.preventDefault();
        if (!over) setOver(true);
      },
      onDragLeave: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
      },
      onDrop: (e) => {
        setOver(false);
        const drag = sharedDrag.current;
        if (!drag || drag.placementId !== undefined) return;
        e.preventDefault();
        sharedDrag.current = null;
        const tree = app.ws.tree();
        if (!movePages(app, tree, drag.ids, null, 'after', section)) return;
        // Ein zugeklappter (oder leerer) Bereich geht auf – die Seite verschwindet nicht aus dem Blick.
        onMoved?.();
      },
    },
  };
}

/** Text eines leeren Bereichs. */
function emptyText(section: Section, rootId: string | null): string {
  if (rootId) return 'Noch keine Unterseiten.';
  if (section === 'world') return 'Noch keine Seiten.';
  if (section === 'story') return 'Noch keine Geschichte.';
  if (section === 'templates') return 'Noch keine Vorlagen.';
  return `Noch keine Seiten ${AREA_INFO[section].where}.`;
}

/** Eine Zeile, auf die sich Menü, Ziehen oder Umbenennen beziehen: die Seite, bei einem Verweis-Eintrag samt Eintrag. */
type RowRef = Pick<VisibleRow, 'page' | 'placement'>;

/** Ein Bereich des Seitenbaums (Welt, Geschichte, Vorlagen oder ein eigener Bereich wie das Bestiarium). */
export function Tree({ section, expanded, setExpanded, rootId = null, showCurrent = true }: Props) {
  const app = useApp();
  const ws = useWorkspace();
  const tree = ws.tree();
  const placed = ws.placements();
  const rows = useMemo(() => visibleRows(tree, section, expanded, rootId, placed), [tree, section, expanded, rootId, placed]);
  // Zeiger, Umbenennen und Ablegeziel merken sich den Schlüssel der Zeile, nicht die Seite.
  const [cursor, setCursor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<({ at: Point } & RowRef) | null>(null);
  // Der zuletzt angeklickte Verweis-Eintrag: er ist „gewählt“, solange seine Seite offen ist.
  const [activeRef, setActiveRef] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const [iconFor, setIconFor] = useState<{ at: Point; page: Page } | null>(null);
  const [timelining, setTimelining] = useState<Page | null>(null);
  const [moving, setMoving] = useState<Page[] | null>(null);
  const picks = usePicks();
  // Zuletzt angeklickte Seite: von ihr aus wählt Umschalt+Klick einen Bereich.
  const anchor = useRef<string | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  // Zweites Menü an derselben Stelle: Art wählen oder Unterseite einer Art anlegen (Geschichte).
  const [subMenu, setSubMenu] = useState<{ at: Point; entries: MenuEntry[] } | null>(null);
  const dragRow = sharedDrag;
  const listRef = useRef<HTMLDivElement>(null);

  const toggle = useCallback(
    (id: string, open?: boolean) =>
      setExpanded((prev) => {
        const next = new Set(prev);
        const shouldOpen = open ?? !next.has(id);
        if (shouldOpen) next.add(id);
        else next.delete(id);
        return next;
      }),
    [setExpanded],
  );

  const setAll = (page: Page, open: boolean) => {
    const ids = subtree(tree, page.id).map((p) => p.id);
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (open) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const commitRename = (page: Page, title: string) => {
    setRenaming(null);
    if (title !== page.title) ws.update(page.id, (p) => ({ ...p, title }), { immediate: true });
    listRef.current?.focus();
  };

  const commitLabel = (page: Page, placement: Placement, label: string) => {
    setRenaming(null);
    ws.update(page.id, (p) => renamePlacement(p, placement.id, label), { immediate: true });
    listRef.current?.focus();
  };

  /** Öffnet, was die Zeile zeigt; ein Verweis-Eintrag lässt den Baum dabei stehen, wie er ist. */
  /** `beside` (nur am Tisch): als eigene, behaltene Fläche daneben statt in die Vorschau. */
  const openRow = (row: RowRef, beside = false) => {
    setCursor(rowKey(row));
    const side = beside && app.playing ? { beside: true } : {};
    if (row.placement) {
      setActiveRef(rowKey(row));
      app.openPage(row.page.id, { tabId: placementTab(row.page, row.placement), reveal: false, ...side });
    } else {
      setActiveRef(null);
      app.openPage(row.page.id, side);
    }
  };
  /** Strg+Klick: Seite zur Auswahl dazu oder heraus. Die eben angeklickte, offene Seite gehört schon dazu. */
  const togglePick = (pageId: string) => {
    const next = new Set(getPicks());
    if (next.size === 0 && anchor.current !== null && anchor.current !== pageId && anchor.current === app.currentId) next.add(anchor.current);
    if (!next.delete(pageId)) next.add(pageId);
    anchor.current = pageId;
    setPicks(next);
  };
  /** Umschalt+Klick: alle sichtbaren Seiten von der zuletzt angeklickten bis hierher. */
  const pickRange = (pageId: string) => {
    const ids = rows.filter((r) => !r.placement).map((r) => r.page.id);
    const to = ids.indexOf(pageId);
    const from = ids.indexOf(anchor.current ?? app.currentId ?? pageId);
    if (from < 0) anchor.current = pageId;
    setPicks(from < 0 ? [pageId] : ids.slice(Math.min(from, to), Math.max(from, to) + 1));
  };
  const onRowClick = (e: React.MouseEvent, row: RowRef) => {
    if (!row.placement && e.shiftKey) return pickRange(row.page.id);
    // Am Tisch öffnet Strg+Klick wie bisher daneben.
    if (!row.placement && !app.playing && (e.ctrlKey || e.metaKey)) return togglePick(row.page.id);
    setPicks([]);
    anchor.current = row.placement ? null : row.page.id;
    openRow(row, e.ctrlKey || e.metaKey);
  };
  const trashPicked = () => {
    const ids = pickedTops(tree, getPicks());
    setPicks([]);
    ids.forEach((id) => app.trashPage(id));
    if (ids.length > 1) app.notify({ text: `${ids.length} Seiten liegen jetzt im Papierkorb.` });
  };
  /** Menü der Auswahl: gilt für alle ausgewählten Seiten samt Unterseiten. */
  const pickEntries = (): MenuEntry[] => {
    const pages = pickedTops(tree, picks).map((id) => tree.get(id)).filter((p): p is Page => p !== undefined);
    return [
      { heading: `${picks.size} Seiten ausgewählt` },
      { label: 'Verschieben …', icon: <FolderInput size={15} />, onSelect: () => setMoving(pages) },
      { label: 'Auswahl aufheben', icon: <X size={15} />, hint: 'Esc', onSelect: () => setPicks([]) },
      'separator',
      { label: 'In den Papierkorb', icon: <Trash size={15} />, hint: 'Entf', danger: true, onSelect: trashPicked },
    ];
  };
  const besideEntry = (row: RowRef): MenuEntry[] =>
    app.playing ? [{ label: 'Daneben öffnen', icon: <Columns2 size={15} />, hint: keyLabel('Strg+Klick'), onSelect: () => openRow(row, true) }, 'separator'] : [];

  const newChild = (page: Page, at: Point) => {
    toggle(page.id, true);
    // In der Geschichte: erst die Art (die natürlichste zuerst), dann wie immer „Leere Seite“ oder Vorlage.
    if (section === 'story') setSubMenu({ at, entries: newStoryEntries(app, page, at) });
    else app.requestNewPage({ parentId: page.id, section, at });
  };

  /** Regelwerk, Zauber, Gegenstände: „Für Spieler ausblenden“ – die Seite samt Unterseiten geht nie ins Regelpaket. */
  const playerHiddenEntry = (page: Page): MenuEntry[] => {
    if (!(RULES_AREAS as readonly string[]).includes(section)) return [];
    if (page.playerHidden)
      return [{ label: 'Für Spieler einblenden', icon: <UserRound size={15} />, onSelect: () => ws.update(page.id, ({ playerHidden: _gone, ...p }) => p, { immediate: true }) }];
    const by = ancestors(tree, page.id).find((a) => a.playerHidden);
    return [
      {
        label: 'Für Spieler ausblenden',
        icon: <UserRoundX size={15} />,
        hint: by ? 'schon über Oberseite' : undefined,
        onSelect: () => ws.update(page.id, (p) => ({ ...p, playerHidden: true }), { immediate: true }),
      },
    ];
  };

  const menuEntries = (page: Page): MenuEntry[] => {
    const at = menu?.at ?? { x: 0, y: 0 };
    const kind = storyKindOf(page);
    const near = section === 'templates' ? null : pasteNearOf(page);
    return [
      ...besideEntry({ page }),
      ...(section === 'story' ? [...storyMenuEntries(app, page, tree.children(page.id, section).length > 0), 'separator' as const] : []),
      { label: section === 'story' ? 'Unterseite anlegen …' : 'Unterseite anlegen', icon: <Plus size={15} />, onSelect: () => newChild(page, at) },
      ...(near && app.openPasteImport ? [{ label: 'Aus Text übernehmen …', icon: <ClipboardPaste size={15} />, onSelect: () => app.openPasteImport?.({ near }) }] : []),
      ...(section === 'rules' && app.openPasteRefresh ? [{ label: 'Regeln auffrischen …', icon: <RefreshCw size={15} />, onSelect: () => app.openPasteRefresh?.() }] : []),
      ...(section === 'story'
        ? [{ label: 'Art …', icon: <Shapes size={15} />, hint: kind ? kindName(ws.story.kindNames, kind) : 'keine', onSelect: () => setSubMenu({ at, entries: kindChoiceEntries(app, page) }) }]
        : []),
      { label: 'Umbenennen', icon: <Pencil size={15} />, hint: 'F2', onSelect: () => setRenaming(page.id) },
      { label: 'Symbol ändern', icon: <Shapes size={15} />, onSelect: () => setIconFor({ at, page }) },
      { label: 'Duplizieren', icon: <Copy size={15} />, onSelect: () => ws.put(withOwnQuestions(ws, duplicate(tree, page.id, Date.now(), makeId, { titleSuffix: ' (Kopie)' })), { immediate: true }) },
      { label: 'Verschieben …', icon: <FolderInput size={15} />, onSelect: () => setMoving([page]) },
      ...(section !== 'templates' ? [{ label: 'In die Zeitleiste …', icon: <ChartGantt size={15} />, onSelect: () => setTimelining(page) }] : []),
      ...(section === 'world'
        ? [
            { label: 'Erscheint auch unter …', icon: <ArrowUpRight size={15} />, onSelect: () => setPlacing(page.id) },
            ws.layout.quickLinks.includes(page.id)
              ? { label: 'Aus den Schnelllinks nehmen', icon: <PinOff size={15} />, onSelect: () => ws.setLayout({ ...ws.layout, quickLinks: toggleQuickLink(ws.layout.quickLinks, page.id) }) }
              : { label: 'Als Schnelllink anheften', icon: <Pin size={15} />, onSelect: () => ws.setLayout({ ...ws.layout, quickLinks: toggleQuickLink(ws.layout.quickLinks, page.id) }) },
            { label: 'Kategorien …', icon: <Tags size={15} />, onSelect: () => setAssigning(page.id) },
          ]
        : section === 'templates'
          ? [{ label: 'Seiten zuweisen …', icon: <ListChecks size={15} />, onSelect: () => app.assignPages({ kindId: page.id }) }]
          : []),
      page.hidden
        ? { label: 'Wieder zeigen', icon: <Eye size={15} />, onSelect: () => ws.update(page.id, (p) => ({ ...p, hidden: false }), { immediate: true }) }
        : { label: 'Verbergen', icon: <EyeOff size={15} />, onSelect: () => ws.update(page.id, (p) => ({ ...p, hidden: true }), { immediate: true }) },
      ...playerHiddenEntry(page),
      ...(section !== 'templates'
        ? [{ label: 'Als Vorlage speichern', icon: <LayoutTemplate size={15} />, onSelect: () => ws.put(withOwnQuestions(ws, duplicate(tree, page.id, Date.now(), makeId, { asTemplate: true })), { immediate: true }) }]
        : []),
      'separator',
      { label: 'Alles aufklappen', icon: <ChevronsUpDown size={15} />, onSelect: () => setAll(page, true) },
      { label: 'Alles zuklappen', icon: <ChevronsDownUp size={15} />, onSelect: () => setAll(page, false) },
      'separator',
      { label: 'In den Papierkorb', icon: <Trash size={15} />, hint: 'Entf', danger: true, onSelect: () => app.trashPage(page.id) },
    ];
  };

  /** Menü eines Verweis-Eintrags: alles gilt dem Eintrag, nichts davon ändert oder entfernt die Seite. */
  const refEntries = (page: Page, placement: Placement): MenuEntry[] => {
    const entry = { page, placement };
    const tab = placementTab(page, placement);
    return [
      { heading: `Verweis auf „${displayTitle(page)}“` },
      { label: 'Anzeigename ändern', icon: <Pencil size={15} />, hint: 'F2', onSelect: () => setRenaming(rowKey(entry)) },
      {
        label: 'Zuhause im Baum zeigen',
        icon: <House size={15} />,
        onSelect: () => {
          setActiveRef(null);
          setCursor(page.id);
          app.openPage(page.id);
        },
      },
      { label: 'Erscheint auch unter …', icon: <ArrowUpRight size={15} />, onSelect: () => setPlacing(page.id) },
      ...(page.tabs.length > 0
        ? [
            'separator' as const,
            { heading: 'Ein Klick öffnet' },
            { label: MAIN_TAB_NAME, checked: tab === null, onSelect: () => retargetRefEntry(app, entry, null) },
            ...page.tabs.map((t) => ({ label: t.name || 'Ohne Namen', checked: tab === t.id, onSelect: () => retargetRefEntry(app, entry, t.id) })),
          ]
        : []),
      'separator',
      { label: 'Verweis entfernen', icon: <Unlink size={15} />, hint: 'Entf', onSelect: () => removeRefEntry(app, entry) },
    ];
  };

  // ---------- Ziehen ----------
  /** Auf einem Verweis-Eintrag gibt es kein „hinein“: er hat keine Unterseiten. */
  const positionFor = (e: React.DragEvent, el: HTMLElement, isRef: boolean): DropPosition => {
    const r = el.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    if (isRef) return y < 0.5 ? 'before' : 'after';
    if (y < 0.28) return 'before';
    if (y > 0.72) return 'after';
    return 'inside';
  };

  const worldKids = (parentId: string) => tree.children(parentId, 'world');

  /** `row`: die Zeile, auf der abgelegt wird; null = freie Fläche unter dem Baum. */
  const onDrop = (row: RowRef | null, position: DropPosition) => {
    const drag = dragRow.current;
    dragRow.current = null;
    setDrop(null);
    if (!drag) return;
    const rootPage = rootId ? tree.get(rootId) : undefined;
    if (drag.placementId !== undefined) {
      if (section !== 'world') return;
      // Ein Verweis-Eintrag wandert: nur der Eintrag, die Seite bleibt an ihrem Zuhause.
      const placementId = drag.placementId;
      const slot = row ? dropSlot(worldKids, placed, row, position) : rootPage ? dropSlot(worldKids, placed, { page: rootPage }, 'inside') : null;
      if (!slot) return;
      ws.update(drag.pageId, (p) => movePlacement(p, placementId, slot.parentId, slot.order, (id) => ws.get(id)), { immediate: true });
      if (row && !row.placement && position === 'inside') toggle(slot.parentId, true);
      return;
    }
    if (row?.placement) {
      // Eine echte Seite neben einen Verweis-Eintrag: sie zieht unter dessen Ort, an genau diese Stelle.
      const slot = dropSlot(worldKids, placed, row, position);
      if (!slot || drag.ids.some((id) => !tree.get(id) || isInside(tree, slot.parentId, id))) return;
      const now = Date.now();
      putMove(app, tree, drag.ids.flatMap((id, i) => applyMove(tree, id, { parentId: slot.parentId, order: slot.order + i * 1e-6, section: 'world' }, now)), 'world', drag.ids.length);
      setPicks([]);
      return;
    }
    const targetId = row ? row.page.id : rootId;
    if (!movePages(app, tree, drag.ids, targetId, row ? position : rootId ? 'inside' : 'after', section)) return;
    if (row && position === 'inside') toggle(row.page.id, true);
  };


  // ---------- Tastatur ----------
  const currentKey = activeRef !== null && rows.some((r) => rowKey(r) === activeRef && r.page.id === app.currentId) ? activeRef : app.currentId;
  const focusKey = cursor ?? currentKey;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (renaming) return;
    const idx = rows.findIndex((r) => rowKey(r) === focusKey);
    const row = rows[idx];
    const go = (i: number) => {
      const r = rows[Math.max(0, Math.min(rows.length - 1, i))];
      if (r) setCursor(rowKey(r));
    };
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        go(idx + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        go(idx < 0 ? rows.length - 1 : idx - 1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (row?.hasChildren && !row.expanded) toggle(row.page.id, true);
        else if (row?.expanded) go(idx + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        // Von einem Verweis-Eintrag geht es zu der Seite, unter der er steht – nicht zum Zuhause der Seite.
        if (row?.placement) setCursor(row.placement.parentId);
        else if (row?.expanded) toggle(row.page.id, false);
        else if (row?.page.parentId) setCursor(row.page.parentId);
        break;
      case 'Enter':
        e.preventDefault();
        if (row) openRow(row);
        break;
      case 'F2':
        e.preventDefault();
        if (row) setRenaming(rowKey(row));
        break;
      case 'Escape':
        if (picks.size === 0) break;
        e.preventDefault();
        e.stopPropagation();
        setPicks([]);
        break;
      case 'Delete':
        e.preventDefault();
        if (picks.size > 0) {
          trashPicked();
          break;
        }
        if (row) {
          go(idx + 1 < rows.length ? idx + 1 : idx - 1);
          // Auf einem Verweis-Eintrag entfernt Entf nur den Eintrag, nie die Seite.
          if (row.placement) removeRefEntry(app, { page: row.page, placement: row.placement });
          else app.trashPage(row.page.id);
        }
        break;
      case 'ContextMenu':
        if (row) {
          e.preventDefault();
          const el = listRef.current?.querySelector<HTMLElement>(`[data-key="${rowKey(row)}"]`);
          const r = el?.getBoundingClientRect();
          setMenu({ at: { x: (r?.left ?? 0) + 24, y: r?.bottom ?? 0 }, page: row.page, placement: row.placement });
        }
        break;
    }
  };

  return (
    <div
      ref={listRef}
      className={`tree${picks.size > 0 ? ' has-picks' : ''}`}
      tabIndex={0}
      role="tree"
      onKeyDown={onKeyDown}
      onBlur={() => setCursor(null)}
      onDragOver={(e) => {
        if (!dragRow.current || e.target !== e.currentTarget) return;
        // Verweis-Einträge stehen nur unter einer Seite, nie auf oberster Ebene – und nur in der Welt.
        if (dragRow.current.placementId !== undefined && (!rootId || section !== 'world')) return;
        e.preventDefault();
        setDrop({ key: null, position: 'after' });
      }}
      onDrop={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onDrop(null, 'after');
      }}
    >
      {rows.length === 0 && <div className="tree-empty">{emptyText(section, rootId)}</div>}
      {rows.map((row) => {
        const { page, depth, hasChildren, expanded: isOpen, placement } = row;
        const key = rowKey(row);
        const isDrop = drop?.key === key ? drop.position : null;
        const isCurrent = showCurrent && page.id === app.currentId && (!placement || key === currentKey);
        const isPicked = !placement && picks.has(page.id);
        const tabName = placement ? placementTabName(page, placement) : null;
        return (
          <div
            key={key}
            data-key={key}
            role="treeitem"
            aria-expanded={hasChildren ? isOpen : undefined}
            aria-selected={picks.size > 0 ? isPicked : isCurrent}
            title={placement ? refTitle(page, tabName, ancestors(tree, page.id)) : undefined}
            className={[
              'tree-row',
              placement ? 'is-ref' : '',
              isCurrent ? 'current' : '',
              isPicked ? 'picked' : '',
              key === focusKey && !isCurrent ? 'cursor' : '',
              page.hidden ? 'is-hidden' : '',
              isDrop ? `drop-${isDrop}` : '',
            ].join(' ')}
            style={{ paddingLeft: 6 + depth * 16 }}
            draggable={renaming !== key}
            onDragStart={(e) => {
              // Eine ausgewählte Zeile zieht die ganze Auswahl mit; jede andere hebt die Auswahl auf.
              const all = isPicked ? pickedTops(tree, picks) : [];
              if (!isPicked) setPicks([]);
              dragRow.current = { pageId: page.id, ids: all.length ? all : [page.id], placementId: placement?.id };
              if (all.length > 1) setDragCount(e, all.length);
              e.dataTransfer.effectAllowed = 'copyMove';
              e.dataTransfer.setData('text/plain', displayTitle(page));
              e.dataTransfer.setData(PAGE_DRAG_TYPE, page.id);
            }}
            onDragEnd={() => {
              dragRow.current = null;
              setDrop(null);
            }}
            onDragOver={(e) => {
              if (!dragRow.current) return;
              const position = positionFor(e, e.currentTarget, placement !== undefined);
              // Ein Verweis-Eintrag kann nicht auf die oberste Ebene: dort gibt es kein Ablegezeichen.
              if (dragRow.current.placementId !== undefined && (section !== 'world' || dropSlot(worldKids, placed, row, position) === null)) return;
              e.preventDefault();
              if (drop?.key !== key || drop.position !== position) setDrop({ key, position });
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop((d) => (d?.key === key ? null : d));
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDrop(row, positionFor(e, e.currentTarget, placement !== undefined));
            }}
            onClick={(e) => onRowClick(e, row)}
            onMouseDown={(e) => {
              // Mittlere Taste: kein Rollen, sondern „daneben öffnen“.
              if (e.button === 1 && app.playing) e.preventDefault();
            }}
            onAuxClick={(e) => {
              if (e.button !== 1 || !app.playing) return;
              e.preventDefault();
              openRow(row, true);
            }}
            onDoubleClick={() => setRenaming(key)}
            onContextMenu={(e) => {
              e.preventDefault();
              setCursor(key);
              if (!isPicked) setPicks([]);
              setMenu({ at: { x: e.clientX, y: e.clientY }, page, placement });
            }}
          >
            <button
              type="button"
              className={`tree-chevron${hasChildren ? '' : ' empty'}${isOpen ? ' open' : ''}`}
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                if (hasChildren) toggle(page.id);
              }}
              aria-label={isOpen ? 'Zuklappen' : 'Aufklappen'}
            >
              <ChevronRight size={14} />
            </button>
            {section === 'story' && !placement && page.parentId !== null && tree.get(page.parentId)?.branching === true && <ForkMark />}
            {section === 'story' && !placement && <PlayMark state={page.playState} />}
            <PageIcon name={storyIcon(page)} size={15} className="tree-icon" />
            {renaming === key ? (
              placement ? (
                <RenameInput initial={placement.label} placeholder={displayTitle(page)} onDone={(t) => commitLabel(page, placement, t)} onCancel={() => setRenaming(null)} />
              ) : (
                <RenameInput initial={page.title} placeholder="Ohne Titel" onDone={(t) => commitRename(page, t)} onCancel={() => setRenaming(null)} />
              )
            ) : placement ? (
              <span className="tree-title">
                {placementLabel(page, placement)}
                {tabName !== null && <span className="tree-ref-tab"> · {tabName || 'Ohne Namen'}</span>}
              </span>
            ) : (
              <span className={`tree-title${page.title.trim() === '' ? ' untitled' : ''}`}>{displayTitle(page)}</span>
            )}
            {placement && <ArrowUpRight size={13} className="tree-ref-mark" aria-label="Verweis-Eintrag" />}
            {page.hidden && <EyeOff size={13} className="tree-hidden-mark" aria-label="verborgen" />}
            {page.playerHidden && <UserRoundX size={13} className="tree-hidden-mark" aria-label="für Spieler ausgeblendet" />}
            <span className="tree-actions">
              <button
                type="button"
                tabIndex={-1}
                title="Mehr"
                onClick={(e) => {
                  e.stopPropagation();
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({ at: { x: r.left, y: r.bottom + 4 }, page, placement });
                }}
              >
                <Ellipsis size={14} />
              </button>
              {!placement && (
                <button
                  type="button"
                  tabIndex={-1}
                  title="Unterseite anlegen"
                  onClick={(e) => {
                    e.stopPropagation();
                    const r = e.currentTarget.getBoundingClientRect();
                    newChild(page, { x: r.left, y: r.bottom + 4 });
                  }}
                >
                  <Plus size={14} />
                </button>
              )}
            </span>
          </div>
        );
      })}
      {drop?.key === null && <div className="tree-drop-end" />}
      {menu && <Menu at={menu.at} entries={menu.placement ? refEntries(menu.page, menu.placement) : picks.size > 1 && picks.has(menu.page.id) ? pickEntries() : menuEntries(menu.page)} onClose={() => setMenu(null)} />}
      {subMenu && <Menu at={subMenu.at} entries={subMenu.entries} onClose={() => setSubMenu(null)} />}
      {placing && <PlacesDialog pageId={placing} onClose={() => setPlacing(null)} />}
      {iconFor && (
        <IconPicker
          at={iconFor.at}
          current={storyIcon(iconFor.page)}
          onPick={(icon) => ws.update(iconFor.page.id, (p) => ({ ...p, icon }), { immediate: true })}
          onClose={() => setIconFor(null)}
        />
      )}
      {assigning && <CategoryAssign pageId={assigning} onClose={() => setAssigning(null)} />}
      {timelining && <TimelinePlaceDialog page={timelining} onClose={() => setTimelining(null)} />}
      {moving && (
        <MoveDialog
          pages={moving}
          onClose={() => setMoving(null)}
          onMove={(targetId, position, targetSection) => {
            // Wechselt der Bereich, sagt es ein Hinweis – mit „Zurücknehmen“, wie beim Ziehen.
            movePages(app, tree, moving.map((p) => p.id), targetId, position, targetSection);
            if (targetId && position === 'inside') toggle(targetId, true);
            setMoving(null);
          }}
        />
      )}
    </div>
  );
}

/** Beim Ziehen einer Auswahl steht am Zeiger, wie viele Seiten mitkommen. */
function setDragCount(e: React.DragEvent, count: number) {
  const chip = document.createElement('div');
  chip.className = 'tree-drag-count';
  chip.textContent = `${count} Seiten`;
  document.body.append(chip);
  e.dataTransfer.setDragImage(chip, -10, 10);
  setTimeout(() => chip.remove(), 0);
}

/** Tooltip eines Verweis-Eintrags: welche Seite es ist und wo sie zu Hause ist. */
function refTitle(page: Page, tabName: string | null, path: Page[]): string {
  const home = [...path].reverse().map(displayTitle).join(' › ');
  return `Verweis auf „${displayTitle(page)}“${tabName !== null ? `, öffnet den Reiter „${tabName || 'Ohne Namen'}“` : ''}\nZuhause: ${home === '' ? 'oberste Ebene' : home}`;
}

/** Namensfeld in der Zeile: Titel einer Seite oder Anzeigename eines Verweis-Eintrags. */
function RenameInput({ initial, placeholder, onDone, onCancel }: { initial: string; placeholder: string; onDone: (title: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (fn: () => void) => {
    if (done.current) return;
    done.current = true;
    fn();
  };
  return (
    <input
      className="tree-rename"
      autoFocus
      value={value}
      placeholder={placeholder}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(() => onDone(value));
        if (e.key === 'Escape') finish(onCancel);
      }}
      onBlur={() => finish(() => onDone(value))}
    />
  );
}
