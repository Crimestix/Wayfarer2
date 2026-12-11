import { ArrowUpRight, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { displayTitle, MAIN_TAB_NAME, makeId } from '../domain/pages';
import {
  addPlacement, placementProblem, placementProblemText, placementTab, placesOf, putPlacement, removePlacement, renamePlacement, setPlacementTab,
  type PlacedEntry,
} from '../domain/placements';
import { normalize } from '../domain/search';
import { ancestors } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp, useWorkspace, type AppApi } from './context';
import { PageIcon } from './icons';
import { Dialog } from './Menu';
import { storyIcon } from '../domain/story';

/** Entfernt einen Verweis-Eintrag – nie die Seite – und bietet das Zurücknehmen an. */
export function removeRefEntry(app: AppApi, entry: Pick<PlacedEntry, 'page' | 'placement'>): void {
  const { ws } = app;
  const { page, placement } = entry;
  const parent = ws.get(placement.parentId);
  ws.update(page.id, (p) => removePlacement(p, placement.id), { immediate: true });
  app.notify({
    text: `„${displayTitle(page)}“ erscheint nicht mehr unter „${parent ? displayTitle(parent) : '?'}“. Die Seite selbst bleibt, wo sie ist.`,
    undo: () => ws.update(page.id, (p) => putPlacement(p, placement), { immediate: true }),
  });
}

/** Stellt den Zielreiter eines Eintrags um; geht das nicht, sagt eine Meldung, warum. */
export function retargetRefEntry(app: AppApi, entry: Pick<PlacedEntry, 'page' | 'placement'>, tabId: string | null): void {
  const { page, placement } = entry;
  const problem = placementProblem((id) => app.ws.get(id), page.id, placement.parentId, tabId, placement.id);
  if (problem !== null) {
    app.notify({ text: placementProblemText(problem) });
    return;
  }
  app.ws.update(page.id, (p) => setPlacementTab(p, placement.id, tabId), { immediate: true });
}

/**
 * „Erscheint auch unter …“: wo die Seite außer an ihrem Zuhause noch im Baum steht.
 * Oben die vorhandenen Stellen (Anzeigename, Zielreiter, entfernen), darunter die Seitenwahl für eine weitere.
 */
export function PlacesDialog({ pageId, onClose }: { pageId: string; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const tree = ws.tree();
  const all = ws.all();
  const [q, setQ] = useState('');
  const page = ws.get(pageId);
  const usable = page !== undefined && page.deletedAt === null && !page.isTemplate && !page.story;

  const pathOf = (p: Page) =>
    ancestors(tree, p.id)
      .reverse()
      .map((a) => displayTitle(a))
      .join(' › ');

  const targets = useMemo(() => {
    if (!usable) return [];
    const nq = normalize(q.trim());
    const get = (id: string) => ws.get(id);
    return all
      .filter((p) => placementProblem(get, pageId, p.id) === null)
      .filter((p) => nq === '' || normalize(p.title).includes(nq) || p.aliases.some((a) => normalize(a).includes(nq)))
      .sort((a, b) => displayTitle(a).localeCompare(displayTitle(b), 'de'))
      .slice(0, 60);
  }, [ws, all, q, pageId, usable]);

  if (!page || !usable) return null;
  const places = placesOf(page, (id) => ws.get(id));
  const home = pathOf(page);

  const add = (parent: Page) => {
    const next = addPlacement(ws.all(), page.id, parent.id, { id: makeId() });
    if (!next) return;
    ws.put([next], { immediate: true });
    // Aufklappen, damit der neue Eintrag im Baum gleich zu sehen ist.
    app.expand([parent.id, ...ancestors(ws.tree(), parent.id).map((p) => p.id)]);
    setQ('');
  };

  return (
    <Dialog title={`„${displayTitle(page)}“ erscheint auch unter …`} onClose={onClose}>
      <p className="muted small places-home">
        Zuhause: {home === '' ? 'oberste Ebene' : home}. Das bleibt so – weitere Stellen zeigen dieselbe Seite, keine Kopie.
      </p>
      {places.length > 0 && (
        <div className="places-list">
          {places.map((entry) => (
            <div key={entry.placement.id} className="places-row">
              <PageIcon name={storyIcon(entry.parent)} size={15} />
              <span className="places-parent" title={pathOf(entry.parent) || undefined}>{displayTitle(entry.parent)}</span>
              <LabelInput
                key={entry.placement.label}
                initial={entry.placement.label}
                placeholder={`heißt dort: ${displayTitle(page)}`}
                onDone={(label) => ws.update(page.id, (p) => renamePlacement(p, entry.placement.id, label), { immediate: true })}
              />
              {page.tabs.length > 0 && (
                <select
                  className="input small places-tab"
                  title="Was ein Klick auf den Eintrag öffnet"
                  value={placementTab(page, entry.placement) ?? ''}
                  onChange={(e) => retargetRefEntry(app, entry, e.target.value === '' ? null : e.target.value)}
                >
                  <option value="">{MAIN_TAB_NAME}</option>
                  {page.tabs.map((t) => (
                    <option key={t.id} value={t.id}>{t.name || 'Ohne Namen'}</option>
                  ))}
                </select>
              )}
              <button type="button" className="icon-btn" title="Verweis entfernen – die Seite selbst bleibt" onClick={() => removeRefEntry(app, entry)}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      <input autoFocus className="input" placeholder="Unter welcher Seite soll sie noch erscheinen?" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="pick-list">
        {targets.map((t) => (
          <button key={t.id} type="button" className="pick-row" onClick={() => add(t)}>
            <PageIcon name={storyIcon(t)} size={15} />
            <span>{displayTitle(t)}</span>
            <span className="pick-path">{pathOf(t)}</span>
          </button>
        ))}
        {targets.length === 0 && <p className="muted small places-empty">{q.trim() === '' ? 'Es gibt noch keine andere Seite, unter der sie erscheinen könnte.' : 'Keine passende Seite gefunden.'}</p>}
      </div>
      <div className="dialog-actions">
        <span className="muted small places-hint"><ArrowUpRight size={13} /> Dieses Zeichen trägt der Eintrag im Baum.</span>
        <button type="button" className="btn" onClick={onClose}>Fertig</button>
      </div>
    </Dialog>
  );
}

/** Anzeigename eines Eintrags: gilt mit Enter oder beim Verlassen des Feldes; Esc lässt ihn, wie er war. */
function LabelInput({ initial, placeholder, onDone }: { initial: string; placeholder: string; onDone: (label: string) => void }) {
  const [value, setValue] = useState(initial);
  const skip = useRef(false);
  return (
    <input
      className="input small places-label"
      value={value}
      placeholder={placeholder}
      title="Eigener Anzeigename an dieser Stelle (leer = Titel der Seite)"
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          // Nur das Feld zurücksetzen, nicht gleich das ganze Fenster schließen.
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
          skip.current = true;
          setValue(initial);
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        if (skip.current) skip.current = false;
        else if (value.trim() !== initial) onDone(value);
      }}
    />
  );
}
