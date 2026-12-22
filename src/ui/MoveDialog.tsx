import { CornerLeftUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { AREA_INFO, SECTION_ORDER } from '../domain/areas';
import { displayTitle } from '../domain/pages';
import { normalize } from '../domain/search';
import { ancestors, isInside, sectionOf } from '../domain/tree';
import type { DropPosition, Page, Section } from '../domain/types';
import { useWorkspace } from './context';
import { PageIcon } from './icons';
import { Dialog } from './Menu';
import { storyIcon } from '../domain/story';

/** „Verschieben …“: Ziel wählen, die Seite (oder jede der ausgewählten) wird dort als Unterseite eingehängt. */
export function MoveDialog({
  pages,
  onClose,
  onMove,
}: {
  pages: Page[];
  onClose: () => void;
  onMove: (targetId: string | null, position: DropPosition, section: Section) => void;
}) {
  const ws = useWorkspace();
  const tree = ws.tree();
  const [q, setQ] = useState('');
  const targets = useMemo(() => {
    const nq = normalize(q.trim());
    return ws
      .all()
      .filter((p) => p.deletedAt === null && !pages.some((x) => isInside(tree, p.id, x.id)) && !pages.every((x) => p.id === x.parentId))
      .filter((p) => nq === '' || normalize(p.title).includes(nq))
      .sort((a, b) => a.title.localeCompare(b.title, 'de'))
      .slice(0, 60);
  }, [ws, tree, q, pages]);

  const path = (p: Page) =>
    ancestors(tree, p.id)
      .reverse()
      .map((a) => displayTitle(a))
      .join(' › ');

  return (
    <Dialog title={pages.length === 1 ? `„${displayTitle(pages[0]!)}“ verschieben nach …` : `${pages.length} Seiten verschieben nach …`} onClose={onClose}>
      <input autoFocus className="input" placeholder="Seite suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="pick-list">
        {ROOTS.filter(([section]) => pages.some((x) => x.parentId !== null || sectionOf(x) !== section)).map(([section, label]) => (
          <button key={section} type="button" className="pick-row" onClick={() => onMove(null, 'after', section)}>
            <CornerLeftUp size={15} /> <span>{label}</span>
          </button>
        ))}
        {targets.map((t) => (
          <button key={t.id} type="button" className="pick-row" onClick={() => onMove(t.id, 'inside', sectionOf(t))}>
            <PageIcon name={storyIcon(t)} size={15} />
            <span>{displayTitle(t)}</span>
            <span className="pick-path">{[areaName(sectionOf(t)), path(t)].filter((x) => x !== '').join(' › ')}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

/** Oberste Ebene jedes Bereichs, in der Reihenfolge des Baums. */
const ROOTS: [Section, string][] = SECTION_ORDER.map((section) => [section, `Oberste Ebene ${AREA_INFO[section].where}`]);

/** Vor dem Pfad steht der Bereich – nur außerhalb der Welt, die Welt ist der Normalfall. */
const areaName = (section: Section): string => (section === 'world' ? '' : AREA_INFO[section].name);
