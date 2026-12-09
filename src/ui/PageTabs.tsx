import { ArrowLeft, ArrowRight, FileText, Pencil, Plus, Trash } from 'lucide-react';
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

/** Reiter einer Seite: „Hauptseite“ und weitere. Erst sichtbar, wenn es mehr als die Hauptseite gibt. */
export function PageTabs({ page, current, onSelect, renameFirst = null }: Props) {
  const ws = useWorkspace();
  const [renaming, setRenaming] = useState<string | null>(renameFirst);
  useEffect(() => {
    if (renameFirst) setRenaming(renameFirst);
  }, [renameFirst]);
  const [menu, setMenu] = useState<{ at: Point; tabId: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  if (page.tabs.length === 0) return null;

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
    if (!tab || isEmptyDoc(tab.content)) remove(tabId);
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
            <FileText size={15} /> {t.name || 'Ohne Namen'}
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
            Im Reiter „{toDelete.name}“ steht Text. Gelöschte Reiter kommen nicht in den Papierkorb.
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

/** „+“: neuer Reiter. Erscheint in der Reiterleiste und – solange es keine gibt – oben auf der Seite. */
export function AddTabButton({ page, onAdded, label }: { page: Page; onAdded: (tabId: string) => void; label?: string }) {
  const ws = useWorkspace();
  return (
    <button
      type="button"
      className={label ? 'ghost-btn' : 'page-tab-add'}
      title="Neuer Reiter"
      onClick={() => {
        flushEditors();
        const id = makeId();
        ws.update(page.id, (p) => addTab(p, id, nextTabName(p)), { immediate: true });
        onAdded(id);
      }}
    >
      <Plus size={14} />{label && ` ${label}`}
    </button>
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
