import { ChevronRight, Plus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { AREA_INFO } from '../domain/areas';
import type { ShelfArea } from '../domain/types';
import { useWorkspace } from './context';
import { Tree, useAreaDrop } from './Tree';

/**
 * Ein eigener Bereich im Baum (Gruppe, Bestiarium …). Leer ist er nur eine leise Überschrift; mit Seiten wie
 * „Vorlagen“: aufklappbar, zugeklappt mit der Zahl der Seiten. Ziehen auf die Überschrift legt eine Seite hinein.
 */
export function AreaSection({
  area,
  open,
  setOpen,
  playing,
  onAdd,
  expanded,
  setExpanded,
  showCurrent,
  onImportRules,
}: {
  area: ShelfArea;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Am Tisch klappt ein Klick auf den Namen nur auf oder zu. */
  playing: boolean;
  onAdd: (e: React.MouseEvent<HTMLElement>) => void;
  expanded: ReadonlySet<string>;
  setExpanded: (fn: (prev: Set<string>) => Set<string>) => void;
  showCurrent: boolean;
  /** Nur im leeren Regelwerk: ein leiser Hinweis „Regelwerk übernehmen …“. */
  onImportRules?: () => void;
}) {
  const ws = useWorkspace();
  const count = ws.tree().children(null, area).length;
  const info = AREA_INFO[area];
  const drop = useAreaDrop(area, () => setOpen(true));
  // Kommt eine Seite hinzu (Verschieben-Dialog, Zurücknehmen, neu angelegt), geht ein zugeklappter Bereich auf –
  // die Seite verschwindet nicht aus dem Blick.
  const seen = useRef(count);
  useEffect(() => {
    if (count > seen.current && !open) setOpen(true);
    seen.current = count;
  }, [count, open, setOpen]);
  const empty = count === 0;
  const addTitle = info.newTitle || `Neue Seite ${info.where}`;
  return (
    <>
      <div className={`section-head area-head${empty ? ' empty' : ''}${drop.over ? ' drop' : ''}`} {...drop.handlers}>
        {empty && playing ? (
          <span className="area-name">{info.name}</span>
        ) : empty ? (
          // Ein Klick auf den Namen tut dasselbe wie „+“: „Leere Seite / Vorlage“, Esc bricht ab.
          <button type="button" className="area-name" title={addTitle} onClick={onAdd}>
            {info.name}
          </button>
        ) : (
          <button type="button" className="section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            <ChevronRight size={13} className={open ? 'open' : ''} /> {info.name}
            {!open && <span className="area-count">{count}</span>}
          </button>
        )}
        <button type="button" className="icon-btn area-add" title={addTitle} aria-label={addTitle} onClick={onAdd}>
          <Plus size={15} />
        </button>
      </div>
      {empty && !playing && onImportRules && (
        <button type="button" className="area-hint" title="Regeln des SRD 5.2.1 (5E-kompatibel) als Seiten übernehmen" onClick={onImportRules}>
          Regelwerk übernehmen …
        </button>
      )}
      {open && !empty && <Tree section={area} expanded={expanded} setExpanded={setExpanded} showCurrent={showCurrent} />}
    </>
  );
}
