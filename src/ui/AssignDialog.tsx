/** „Seiten zuweisen …“: vielen Seiten auf einmal eine Art geben (oder sie einer Handliste zuordnen). */
import { keyLabel } from '../domain/keys';
import { Check, ChevronRight, Undo2, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { flushEditors } from '../editor/flush';
import { categoryName, categoryTemplate, handSummaryText, joinCategory, undoJoin, type HomeCategory } from '../domain/home';
import { assignCandidates, assignDoneText, assignSummaryText, moveActiveRow, planAssign, scrollToRow, selectRange, undoAssign } from '../domain/kinds';
import { displayTitle, kindsOf, makeId } from '../domain/pages';
import { ancestors } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp, useWorkspace, type AppApi, type AssignTarget, type Notice } from './context';
import { PageSearch } from './Home';
import { PageIcon } from './icons';
import { Dialog } from './Menu';
import { useNoticeSlot } from './noticeSlot';
import { storyIcon } from '../domain/story';

const defined = (p: Page | undefined): p is Page => p !== undefined;

/**
 * Gibt den Seiten die Art: Es kommen nur fehlende Bausteine und Felder der Seitenleiste dazu, der
 * Text bleibt. Danach steht unten eine Meldung, mit der es sich zurücknehmen lässt.
 */
export function assignKind(app: AppApi, kindId: string, pageIds: readonly string[]): void {
  flushEditors();
  const ws = app.ws;
  const kind = ws.get(kindId);
  if (!kind) return;
  const plan = planAssign(kind, pageIds.map((id) => ws.get(id)).filter(defined), makeId, Date.now());
  if (plan.changed.length === 0) return;
  ws.put(plan.changed, { immediate: true });
  app.notify({
    text: assignDoneText(plan.summary, displayTitle(kind)),
    undo: () => {
      flushEditors();
      const back = undoAssign(plan.undo, (id) => ws.get(id), Date.now());
      if (back.length > 0) ws.put(back, { immediate: true });
    },
  });
}

/** Ordnet Seiten einer Kategorie zu: mit Vorlage über die Art, ohne Vorlage in die Handliste. */
export function joinPages(app: AppApi, categoryId: string, pageIds: readonly string[]): void {
  const ws = app.ws;
  const get = (id: string) => ws.get(id);
  const cats = ws.layout.home.categories;
  const cat = cats.find((c) => c.id === categoryId);
  if (!cat) return;
  const kind = categoryTemplate(cat, get);
  if (kind) {
    assignKind(app, kind.id, pageIds);
    return;
  }
  const join = joinCategory(cats, categoryId, pageIds.map(get).filter(defined), get, makeId, Date.now());
  const n = join.undo.addedIds.length;
  if (n === 0) return;
  const setCats = (categories: HomeCategory[]) => ws.setLayout({ ...ws.layout, home: { ...ws.layout.home, categories } });
  setCats(join.categories);
  app.notify({
    text: `${n} ${n === 1 ? 'Seite steht' : 'Seiten stehen'} jetzt in „${categoryName(cat, get)}“.`,
    undo: () => setCats(undoJoin(ws.layout.home.categories, join.undo, get, Date.now()).categories),
  });
}

const ROW = 32;
/** Zeilen, die über und unter dem sichtbaren Ausschnitt mitgezeichnet werden. */
const SPARE = 8;

export function AssignDialog({ target, onClose }: { target: AssignTarget; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const get = (id: string) => ws.get(id);
  const tree = ws.tree();
  const all = ws.all();
  const category = 'categoryId' in target ? ws.layout.home.categories.find((c) => c.id === target.categoryId) : undefined;
  const kindPage = 'kindId' in target ? ws.get(target.kindId) : category ? categoryTemplate(category, get) : undefined;
  const kind = kindPage && kindPage.isTemplate && kindPage.deletedAt === null ? kindPage : undefined;

  const [query, setQuery] = useState('');
  const [withoutKind, setWithoutKind] = useState(false);
  const [underId, setUnderId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  // Zeile, auf der die Tastatur steht (die Liste ist ein einziger Tab-Halt).
  const [activeId, setActiveId] = useState<string | null>(null);
  const underPage = underId ? ws.get(underId) : undefined;
  const under = underPage && underPage.deletedAt === null ? underPage : undefined;

  const shown = useMemo(
    () => assignCandidates(all, tree, { query, withoutKind, underId: under ? under.id : null }),
    [all, tree, query, withoutKind, under],
  );
  const shownIds = useMemo(() => shown.map((p) => p.id), [shown]);

  // Neue Auswahl an Seiten: die Liste beginnt wieder oben.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
    setTop(0);
  }, [query, withoutKind, underId]);

  const chosen = useMemo(() => [...selected].map((id) => ws.get(id)).filter((p): p is Page => p !== undefined && p.deletedAt === null && !p.isTemplate), [selected, ws, all]);
  // Die Zusammenfassung darf einen Augenblick nachziehen, damit das Ankreuzen auch bei sehr vielen Seiten sofort reagiert.
  const counted = useDeferredValue(chosen);
  const summary = useMemo(() => {
    if (kind) return assignSummaryText(planAssign(kind, counted, makeId, 0).summary, displayTitle(kind));
    if (category) return handSummaryText(category, counted.map((p) => p.id), categoryName(category, (id) => ws.get(id)));
    return '';
  }, [kind, category, counted, ws]);

  if (!kind && !category) {
    return (
      <Dialog title="Seiten zuweisen" onClose={onClose} width={420}>
        <p className="dialog-text">Diese Vorlage oder Kategorie gibt es nicht mehr.</p>
        <div className="dialog-actions">
          <button type="button" className="btn primary" onClick={onClose}>
            Schließen
          </button>
        </div>
      </Dialog>
    );
  }

  const click = (id: string, shift: boolean) => {
    const next = new Set(selected);
    if (shift && anchor.current !== null && anchor.current !== id) {
      // Der Bereich bekommt den Zustand, den der Anker hat: angekreuzt oder abgewählt.
      const on = selected.has(anchor.current);
      for (const x of selectRange(shownIds, anchor.current, id)) {
        if (on) next.add(x);
        else next.delete(x);
      }
    } else if (next.has(id)) next.delete(id);
    else next.add(id);
    anchor.current = id;
    setSelected(next);
  };

  const hiddenCount = chosen.length - shownIds.filter((id) => selected.has(id)).length;
  const allShownOn = shownIds.length > 0 && shownIds.every((id) => selected.has(id));
  const height = listRef.current?.clientHeight ?? 360;
  const first = Math.max(0, Math.floor(top / ROW) - SPARE);
  const last = Math.min(shown.length, Math.ceil((top + height) / ROW) + SPARE);

  const activeIndex = activeId === null ? -1 : shownIds.indexOf(activeId);
  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setSelected(new Set([...selected, ...shownIds]));
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      const id = shownIds[Math.max(activeIndex, 0)];
      if (id === undefined) return;
      setActiveId(id);
      click(id, e.shiftKey);
      return;
    }
    const next = moveActiveRow(activeIndex, e.key, shownIds.length, Math.floor(height / ROW) - 1);
    if (next === null) return;
    e.preventDefault();
    setActiveId(shownIds[next] ?? null);
    const el = listRef.current;
    if (el) el.scrollTop = scrollToRow(next, el.scrollTop, el.clientHeight, ROW);
  };

  const apply = () => {
    if (chosen.length === 0) return;
    const ids = chosen.map((p) => p.id);
    if (kind) assignKind(app, kind.id, ids);
    else if (category) joinPages(app, category.id, ids);
    onClose();
  };

  const title = !kind
    ? `Seiten zuweisen: ${category ? categoryName(category, get) : ''}`
    : category
      ? `Seiten zuweisen: ${categoryName(category, get)} (Art ${displayTitle(kind)})`
      : `Seiten zuweisen: Art ${displayTitle(kind)}`;

  return (
    <Dialog title={title} onClose={onClose} width={660}>
      {/* Strg+Enter bestätigt von überall im Fenster. */}
      <div
        className="assign-keys"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            apply();
          }
        }}
      >
      <div className="assign-filters">
        <input
          className="input small assign-query"
          autoFocus
          placeholder="Seiten suchen …"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Pfeil ab führt in die Liste.
            if (e.key !== 'ArrowDown' || shownIds.length === 0) return;
            e.preventDefault();
            if (activeIndex < 0) setActiveId(shownIds[0] ?? null);
            listRef.current?.focus();
          }}
        />
        <label className="assign-check">
          <input type="checkbox" checked={withoutKind} onChange={() => setWithoutKind(!withoutKind)} />
          <span>nur ohne Art</span>
        </label>
        {under ? (
          <span className="assign-under">
            <span className="muted">nur unter</span>
            <PageIcon name={storyIcon(under)} size={13} />
            <span className="assign-under-name">{displayTitle(under)}</span>
            <button type="button" className="icon-btn" title="Wieder alle Seiten zeigen" onClick={() => setUnderId(null)}>
              <X size={13} />
            </button>
          </span>
        ) : (
          <label className="assign-check">
            <input type="checkbox" checked={picking} onChange={() => setPicking(!picking)} />
            <span>nur unter Seite …</span>
          </label>
        )}
      </div>
      {picking && !under && (
        <PageSearch
          placeholder="Unter welcher Seite? Tippen zum Suchen …"
          autoFocus
          onPick={(p) => {
            setUnderId(p.id);
            setPicking(false);
          }}
        />
      )}
      <div className="assign-bar">
        <span className="muted small">
          {shown.length} {shown.length === 1 ? 'Seite' : 'Seiten'} · Umschalt-Klick wählt einen Bereich
        </span>
        <span className="grow" />
        <button type="button" className="ghost-btn" disabled={shown.length === 0 || allShownOn} onClick={() => setSelected(new Set([...selected, ...shownIds]))}>
          Alle sichtbaren wählen
        </button>
        <button type="button" className="ghost-btn" disabled={selected.size === 0} onClick={() => setSelected(new Set())}>
          Auswahl aufheben
        </button>
      </div>
      <div
        ref={listRef}
        className="assign-list"
        role="listbox"
        aria-multiselectable
        aria-label="Seiten zur Auswahl"
        title={keyLabel('Tastatur: Pfeile bewegen, Leertaste kreuzt an, Umschalt+Leertaste wählt einen Bereich, Strg+A alle sichtbaren, Strg+Enter weist zu')}
        aria-activedescendant={activeIndex >= 0 ? `assign-${activeId}` : undefined}
        tabIndex={0}
        onKeyDown={onListKey}
        onScroll={(e) => setTop(e.currentTarget.scrollTop)}
      >
        <div className="assign-rows" style={{ height: shown.length * ROW }}>
          {shown.slice(first, last).map((p, i) => {
            const on = selected.has(p.id);
            const kinds = kindsOf(p, get);
            const path = ancestors(tree, p.id).reverse().map(displayTitle).join(' › ');
            return (
              <button
                key={p.id}
                id={`assign-${p.id}`}
                type="button"
                role="option"
                aria-selected={on}
                tabIndex={-1}
                className={`assign-row${on ? ' on' : ''}${p.id === activeId ? ' active' : ''}`}
                style={{ top: (first + i) * ROW, height: ROW }}
                onMouseDown={(e) => {
                  // Umschalt-Klick soll wählen, nicht Text markieren.
                  if (e.shiftKey) e.preventDefault();
                }}
                onClick={(e) => {
                  setActiveId(p.id);
                  click(p.id, e.shiftKey);
                  // Der Fokus gehört der Liste, damit Pfeile und Leertaste von hier weitergehen.
                  listRef.current?.focus();
                }}
              >
                <span className="assign-box">{on && <Check size={12} strokeWidth={3} />}</span>
                <PageIcon name={storyIcon(p)} size={14} />
                <span className="assign-title">{displayTitle(p)}</span>
                {kinds.length > 0 && <span className="assign-kinds">{kinds.map(displayTitle).join(', ')}</span>}
                <span className="assign-path">{path}</span>
              </button>
            );
          })}
        </div>
        {shown.length === 0 && <p className="muted assign-none">Keine Seite passt zu dieser Suche.</p>}
      </div>
      <p className="assign-summary">
        {summary}
        {hiddenCount > 0 && <span className="muted"> {hiddenCount} der gewählten {hiddenCount === 1 ? 'steht' : 'stehen'} gerade nicht in der Liste.</span>}
      </p>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button type="button" className="btn primary" disabled={chosen.length === 0} onClick={apply}>
          {chosen.length === 0 ? 'Zuweisen' : `${chosen.length} ${chosen.length === 1 ? 'Seite' : 'Seiten'} zuweisen`}
        </button>
      </div>
      </div>
    </Dialog>
  );
}

/** Meldung am unteren Rand. Mit „Zurücknehmen“ bleibt sie stehen, sonst geht sie von selbst. */
export function NoticeBar({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const app = useApp();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (notice.undo || notice.action) return undefined;
    const t = window.setTimeout(() => close.current(), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);
  const slot = useNoticeSlot();
  const [listed, setListed] = useState(false);
  useEffect(() => setListed(false), [notice]);
  const bar = (docked: boolean) => (
    <div className={`notice${docked ? ' docked' : ''}`} role="status">
      <div className="notice-row">
        <span>{notice.text}</span>
        {notice.details && (
          <button type="button" className="notice-more" aria-expanded={listed} onClick={() => setListed(!listed)}>
            {notice.details.text} <ChevronRight size={13} className={listed ? 'open' : ''} />
          </button>
        )}
        {docked && <span className="notice-gap" />}
        {notice.action && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              notice.action?.run();
              // Mit „Zurücknehmen“ bleibt die Meldung stehen – die Wahl soll nicht verloren gehen.
              if (!notice.undo) onClose();
            }}
          >
            {notice.action.label}
          </button>
        )}
        {notice.undo && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              notice.undo?.();
              app.notify({ text: notice.undone?.() ?? 'Zurückgenommen.' });
            }}
          >
            <Undo2 size={14} /> Zurücknehmen
          </button>
        )}
        <button type="button" className="icon-btn" title="Meldung schließen" onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      {notice.details && listed && (
        <ul className="notice-list">
          {notice.details.list.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}
    </div>
  );
  // Über einer Zeitleiste steht sie in deren eigener Zeile; schwebend nur, solange ein Fenster offen ist (styles.css).
  return (
    <>
      {bar(false)}
      {slot && createPortal(bar(true), slot)}
    </>
  );
}
