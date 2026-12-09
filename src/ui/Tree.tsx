import {
  ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, Ellipsis, EyeOff, Eye, FolderInput, LayoutTemplate, Pencil, Pin, PinOff, Plus, Shapes, Tags, Trash,
} from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { toggleQuickLink } from '../domain/home';
import { displayTitle, makeId } from '../domain/pages';
import { applyMove, duplicate, planMove, subtree, visibleRows } from '../domain/tree';
import type { DropPosition, Page, Section } from '../domain/types';
import { useApp, useWorkspace, type Point } from './context';
import { CategoryAssign, PAGE_DRAG_TYPE } from './Home';
import { IconPicker } from './IconPicker';
import { PageIcon } from './icons';
import { Menu, type MenuEntry } from './Menu';
import { MoveDialog } from './MoveDialog';

interface Props {
  section: Section;
  expanded: ReadonlySet<string>;
  setExpanded: (fn: (prev: Set<string>) => Set<string>) => void;
  /** Nur die Unterseiten dieser Seite zeigen (Schnelllink). */
  rootId?: string | null;
}

interface DropTarget {
  id: string | null;
  position: DropPosition;
}

/** Ein Bereich des Seitenbaums (Welt oder Vorlagen). */
export function Tree({ section, expanded, setExpanded, rootId = null }: Props) {
  const app = useApp();
  const ws = useWorkspace();
  const tree = ws.tree();
  const rows = useMemo(() => visibleRows(tree, section, expanded, rootId), [tree, section, expanded, rootId]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ at: Point; page: Page } | null>(null);
  const [iconFor, setIconFor] = useState<{ at: Point; page: Page } | null>(null);
  const [moving, setMoving] = useState<Page | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const dragId = useRef<string | null>(null);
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

  const newChild = (page: Page, at: Point) => {
    toggle(page.id, true);
    app.requestNewPage({ parentId: page.id, section, at });
  };

  const menuEntries = (page: Page): MenuEntry[] => {
    const at = menu?.at ?? { x: 0, y: 0 };
    return [
      { label: 'Unterseite anlegen', icon: <Plus size={15} />, onSelect: () => newChild(page, at) },
      { label: 'Umbenennen', icon: <Pencil size={15} />, hint: 'F2', onSelect: () => setRenaming(page.id) },
      { label: 'Symbol ändern', icon: <Shapes size={15} />, onSelect: () => setIconFor({ at, page }) },
      { label: 'Duplizieren', icon: <Copy size={15} />, onSelect: () => ws.put(duplicate(tree, page.id, Date.now(), makeId, { titleSuffix: ' (Kopie)' }), { immediate: true }) },
      { label: 'Verschieben …', icon: <FolderInput size={15} />, onSelect: () => setMoving(page) },
      ...(section === 'world'
        ? [
            ws.layout.quickLinks.includes(page.id)
              ? { label: 'Aus den Schnelllinks nehmen', icon: <PinOff size={15} />, onSelect: () => ws.setLayout({ ...ws.layout, quickLinks: toggleQuickLink(ws.layout.quickLinks, page.id) }) }
              : { label: 'Als Schnelllink anheften', icon: <Pin size={15} />, onSelect: () => ws.setLayout({ ...ws.layout, quickLinks: toggleQuickLink(ws.layout.quickLinks, page.id) }) },
            { label: 'Kategorien …', icon: <Tags size={15} />, onSelect: () => setAssigning(page.id) },
          ]
        : []),
      page.hidden
        ? { label: 'Wieder zeigen', icon: <Eye size={15} />, onSelect: () => ws.update(page.id, (p) => ({ ...p, hidden: false }), { immediate: true }) }
        : { label: 'Verbergen', icon: <EyeOff size={15} />, onSelect: () => ws.update(page.id, (p) => ({ ...p, hidden: true }), { immediate: true }) },
      ...(section === 'world'
        ? [{ label: 'Als Vorlage speichern', icon: <LayoutTemplate size={15} />, onSelect: () => ws.put(duplicate(tree, page.id, Date.now(), makeId, { asTemplate: true }), { immediate: true }) }]
        : []),
      'separator',
      { label: 'Alles aufklappen', icon: <ChevronsUpDown size={15} />, onSelect: () => setAll(page, true) },
      { label: 'Alles zuklappen', icon: <ChevronsDownUp size={15} />, onSelect: () => setAll(page, false) },
      'separator',
      { label: 'In den Papierkorb', icon: <Trash size={15} />, hint: 'Entf', danger: true, onSelect: () => app.trashPage(page.id) },
    ];
  };

  // ---------- Ziehen ----------
  const positionFor = (e: React.DragEvent, el: HTMLElement): DropPosition => {
    const r = el.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    if (y < 0.28) return 'before';
    if (y > 0.72) return 'after';
    return 'inside';
  };

  const onDrop = (target: DropTarget) => {
    const id = dragId.current;
    dragId.current = null;
    setDrop(null);
    if (!id) return;
    const plan = planMove(tree, id, target.id, target.position, section);
    if (!plan) return;
    ws.put(applyMove(tree, id, plan, Date.now()), { immediate: true });
    if (target.position === 'inside' && target.id) toggle(target.id, true);
  };

  // ---------- Tastatur ----------
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (renaming) return;
    const idx = rows.findIndex((r) => r.page.id === (cursor ?? app.currentId));
    const row = rows[idx];
    const go = (i: number) => {
      const r = rows[Math.max(0, Math.min(rows.length - 1, i))];
      if (r) setCursor(r.page.id);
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
        if (row?.expanded) toggle(row.page.id, false);
        else if (row?.page.parentId) setCursor(row.page.parentId);
        break;
      case 'Enter':
        e.preventDefault();
        if (row) app.openPage(row.page.id);
        break;
      case 'F2':
        e.preventDefault();
        if (row) setRenaming(row.page.id);
        break;
      case 'Delete':
        e.preventDefault();
        if (row) {
          go(idx + 1 < rows.length ? idx + 1 : idx - 1);
          app.trashPage(row.page.id);
        }
        break;
      case 'ContextMenu':
        if (row) {
          e.preventDefault();
          const el = listRef.current?.querySelector<HTMLElement>(`[data-id="${row.page.id}"]`);
          const r = el?.getBoundingClientRect();
          setMenu({ at: { x: (r?.left ?? 0) + 24, y: r?.bottom ?? 0 }, page: row.page });
        }
        break;
    }
  };

  const focusId = cursor ?? app.currentId;

  return (
    <div
      ref={listRef}
      className="tree"
      tabIndex={0}
      role="tree"
      onKeyDown={onKeyDown}
      onBlur={() => setCursor(null)}
      onDragOver={(e) => {
        if (!dragId.current || e.target !== e.currentTarget) return;
        e.preventDefault();
        setDrop({ id: null, position: 'after' });
      }}
      onDrop={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onDrop(rootId ? { id: rootId, position: 'inside' } : { id: null, position: 'after' });
      }}
    >
      {rows.length === 0 && <div className="tree-empty">{rootId ? 'Noch keine Unterseiten.' : section === 'world' ? 'Noch keine Seiten.' : 'Noch keine Vorlagen.'}</div>}
      {rows.map(({ page, depth, hasChildren, expanded: isOpen }) => {
        const isDrop = drop?.id === page.id ? drop.position : null;
        return (
          <div
            key={page.id}
            data-id={page.id}
            role="treeitem"
            aria-expanded={hasChildren ? isOpen : undefined}
            aria-selected={page.id === app.currentId}
            className={[
              'tree-row',
              page.id === app.currentId ? 'current' : '',
              page.id === focusId && page.id !== app.currentId ? 'cursor' : '',
              page.hidden ? 'is-hidden' : '',
              isDrop ? `drop-${isDrop}` : '',
            ].join(' ')}
            style={{ paddingLeft: 6 + depth * 16 }}
            draggable={renaming !== page.id}
            onDragStart={(e) => {
              dragId.current = page.id;
              e.dataTransfer.effectAllowed = 'copyMove';
              e.dataTransfer.setData('text/plain', displayTitle(page));
              e.dataTransfer.setData(PAGE_DRAG_TYPE, page.id);
            }}
            onDragEnd={() => {
              dragId.current = null;
              setDrop(null);
            }}
            onDragOver={(e) => {
              if (!dragId.current) return;
              e.preventDefault();
              const position = positionFor(e, e.currentTarget);
              if (drop?.id !== page.id || drop.position !== position) setDrop({ id: page.id, position });
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop((d) => (d?.id === page.id ? null : d));
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDrop({ id: page.id, position: positionFor(e, e.currentTarget) });
            }}
            onClick={() => {
              setCursor(page.id);
              app.openPage(page.id);
            }}
            onDoubleClick={() => setRenaming(page.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setCursor(page.id);
              setMenu({ at: { x: e.clientX, y: e.clientY }, page });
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
            <PageIcon name={page.icon} size={15} className="tree-icon" />
            {renaming === page.id ? (
              <RenameInput page={page} onDone={(t) => commitRename(page, t)} onCancel={() => setRenaming(null)} />
            ) : (
              <span className={`tree-title${page.title.trim() === '' ? ' untitled' : ''}`}>{displayTitle(page)}</span>
            )}
            {page.hidden && <EyeOff size={13} className="tree-hidden-mark" aria-label="verborgen" />}
            <span className="tree-actions">
              <button
                type="button"
                tabIndex={-1}
                title="Mehr"
                onClick={(e) => {
                  e.stopPropagation();
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({ at: { x: r.left, y: r.bottom + 4 }, page });
                }}
              >
                <Ellipsis size={14} />
              </button>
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
            </span>
          </div>
        );
      })}
      {drop?.id === null && <div className="tree-drop-end" />}
      {menu && <Menu at={menu.at} entries={menuEntries(menu.page)} onClose={() => setMenu(null)} />}
      {iconFor && (
        <IconPicker
          at={iconFor.at}
          current={iconFor.page.icon}
          onPick={(icon) => ws.update(iconFor.page.id, (p) => ({ ...p, icon }), { immediate: true })}
          onClose={() => setIconFor(null)}
        />
      )}
      {assigning && <CategoryAssign pageId={assigning} onClose={() => setAssigning(null)} />}
      {moving && (
        <MoveDialog
          page={moving}
          onClose={() => setMoving(null)}
          onMove={(targetId, position, targetSection) => {
            const plan = planMove(tree, moving.id, targetId, position, targetSection);
            if (plan) ws.put(applyMove(tree, moving.id, plan, Date.now()), { immediate: true });
            if (targetId && position === 'inside') toggle(targetId, true);
            setMoving(null);
          }}
        />
      )}
    </div>
  );
}

function RenameInput({ page, onDone, onCancel }: { page: Page; onDone: (title: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(page.title);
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
      placeholder="Ohne Titel"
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
