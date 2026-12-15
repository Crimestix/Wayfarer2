import { ArrowLeft, ArrowRight, FileText, GanttChart, Map as MapIcon, Pencil, Plus, Trash } from 'lucide-react';
import { addMapTab, isMapUsed, mapInventory } from '../domain/map';
import { addTimelineTab, isTimelineUsed, timelineInventory } from '../domain/timelineTab';
import { useEffect, useRef, useState } from 'react';
import { flushEditors } from '../editor/flush';
import { addTab, isEmptyDoc, MAIN_TAB_NAME, makeId, moveTab, nextTabName, removeTab, renameTab } from '../domain/pages';
import type { Page } from '../domain/types';
import { useWorkspace, type Point } from './context';
import { Dialog, Menu } from './Menu';

interface Props {
  page: Page;
  current: string | null;
  onSelect: (tabId: string | null) => void;
  /** Frisch angelegter Reiter: gleich zum Benennen öffnen. */
  renameFirst?: string | null;
}

/** Reiter einer Seite unter dem Titel, wie in LegendKeeper: „Übersicht“, weitere und „+“ für einen neuen. */
export function PageTabs({ page, current, onSelect, renameFirst = null }: Props) {
  const ws = useWorkspace();
  const [renaming, setRenaming] = useState<string | null>(renameFirst);
  useEffect(() => {
    if (renameFirst) setRenaming(renameFirst);
  }, [renameFirst]);
  const [menu, setMenu] = useState<{ at: Point; tabId: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const select = (tabId: string | null) => {
    flushEditors();
    onSelect(tabId);
  };

  const remove = (tabId: string) => {
    flushEditors();
    if (current === tabId) onSelect(null);
    ws.update(page.id, (p) => removeTab(p, tabId), { immediate: true });
    setConfirmDelete(null);
  };

  const askRemove = (tabId: string) => {
    flushEditors();
    const tab = ws.get(page.id)?.tabs.find((t) => t.id === tabId);
    const mapUsed = tab?.map !== undefined && isMapUsed(tab.map);
    const timelineUsed = tab?.timeline !== undefined && isTimelineUsed(tab.timeline);
    if (!tab || (isEmptyDoc(tab.content) && !mapUsed && !timelineUsed)) remove(tabId);
    else setConfirmDelete(tabId);
  };

  const index = (tabId: string) => page.tabs.findIndex((t) => t.id === tabId);
  const toDelete = page.tabs.find((t) => t.id === confirmDelete);

  return (
    <div className="page-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={current === null} className={`page-tab${current === null ? ' active' : ''}`} onClick={() => select(null)}>
        <FileText size={15} /> {MAIN_TAB_NAME}
      </button>
      {page.tabs.map((t) =>
        renaming === t.id ? (
          <TabNameInput
            key={t.id}
            initial={t.name}
            onDone={(name) => {
              if (name !== null && name.trim() !== '') ws.update(page.id, (p) => renameTab(p, t.id, name.trim()), { immediate: true });
              setRenaming(null);
            }}
          />
        ) : (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={current === t.id}
            className={`page-tab${current === t.id ? ' active' : ''}`}
            onClick={() => select(t.id)}
            onDoubleClick={() => setRenaming(t.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ at: { x: e.clientX, y: e.clientY }, tabId: t.id });
            }}
            title="Doppelklick zum Umbenennen, Rechtsklick für mehr"
          >
            {t.map ? <MapIcon size={15} /> : t.timeline ? <GanttChart size={15} /> : <FileText size={15} />} {t.name || 'Ohne Namen'}
          </button>
        ),
      )}
      <AddTabButton page={page} onAdded={(id) => { select(id); setRenaming(id); }} />
      {menu && (
        <Menu
          at={menu.at}
          onClose={() => setMenu(null)}
          entries={[
            { label: 'Umbenennen', icon: <Pencil size={14} />, onSelect: () => setRenaming(menu.tabId) },
            { label: 'Nach links', icon: <ArrowLeft size={14} />, disabled: index(menu.tabId) <= 0, onSelect: () => ws.update(page.id, (p) => moveTab(p, menu.tabId, -1), { immediate: true }) },
            { label: 'Nach rechts', icon: <ArrowRight size={14} />, disabled: index(menu.tabId) >= page.tabs.length - 1, onSelect: () => ws.update(page.id, (p) => moveTab(p, menu.tabId, 1), { immediate: true }) },
            'separator',
            { label: 'Reiter löschen', icon: <Trash size={14} />, danger: true, onSelect: () => askRemove(menu.tabId) },
          ]}
        />
      )}
      {toDelete && (
        <Dialog title="Reiter löschen?" onClose={() => setConfirmDelete(null)} width={420}>
          <p className="dialog-text">
            {toDelete.map
              ? `Der Reiter „${toDelete.name}“ enthält eine Karte${mapInventory(toDelete.map) ? `: ${mapInventory(toDelete.map)}` : ''}.`
              : toDelete.timeline
                ? `Der Reiter „${toDelete.name}“ enthält eine Zeitleiste${timelineInventory(toDelete.timeline) ? `: ${timelineInventory(toDelete.timeline)}` : ''}.`
                : `Im Reiter „${toDelete.name}“ steht Text.`} Gelöschte Reiter kommen nicht in den Papierkorb.
          </p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setConfirmDelete(null)}>Behalten</button>
            <button type="button" className="btn danger" onClick={() => remove(toDelete.id)}>Löschen</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** „+“ am Ende der Reiterleiste: neuer Reiter, gleich zum Benennen offen. */
function AddTabButton({ page, onAdded }: { page: Page; onAdded: (tabId: string) => void }) {
  const ws = useWorkspace();
  const [at, setAt] = useState<Point | null>(null);
  const add = (kind: 'text' | 'map' | 'timeline') => {
    flushEditors();
    const id = makeId();
    const laneId = makeId();
    ws.update(
      page.id,
      (p) => (kind === 'map' ? addMapTab(p, id, nextTabName(p, 'Karte')) : kind === 'timeline' ? addTimelineTab(p, id, nextTabName(p, 'Zeitleiste'), laneId) : addTab(p, id, nextTabName(p))),
      { immediate: true },
    );
    onAdded(id);
  };
  return (
    <>
      <button
        type="button"
        className="page-tab-add"
        title="Neuer Reiter"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <Plus size={15} />
      </button>
      {at && (
        <Menu
          at={at}
          onClose={() => setAt(null)}
          entries={[
            { label: 'Text', icon: <FileText size={14} />, onSelect: () => add('text') },
            { label: 'Karte', icon: <MapIcon size={14} />, onSelect: () => add('map') },
            { label: 'Zeitleiste', icon: <GanttChart size={14} />, onSelect: () => add('timeline') },
          ]}
        />
      )}
    </>
  );
}

function TabNameInput({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className="page-tab-input"
      value={value}
      size={Math.max(6, value.length + 1)}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => onDone(value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(value);
        if (e.key === 'Escape') onDone(null);
      }}
    />
  );
}
