import { CornerLeftUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { displayTitle } from '../domain/pages';
import { normalize } from '../domain/search';
import { ancestors, isInside, sectionOf } from '../domain/tree';
import type { DropPosition, Page, Section } from '../domain/types';
import { useWorkspace } from './context';
import { PageIcon } from './icons';
import { Dialog } from './Menu';

/** „Verschieben …“: Ziel wählen, die Seite wird dort als Unterseite eingehängt. */
export function MoveDialog({
  page,
  onClose,
  onMove,
}: {
  page: Page;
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
      .filter((p) => p.deletedAt === null && !isInside(tree, p.id, page.id) && p.id !== page.parentId)
      .filter((p) => nq === '' || normalize(p.title).includes(nq))
      .sort((a, b) => a.title.localeCompare(b.title, 'de'))
      .slice(0, 60);
  }, [ws, tree, q, page]);

  const path = (p: Page) =>
    ancestors(tree, p.id)
      .reverse()
      .map((a) => displayTitle(a))
      .join(' › ');

  return (
    <Dialog title={`„${displayTitle(page)}“ verschieben nach …`} onClose={onClose}>
      <input autoFocus className="input" placeholder="Seite suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="pick-list">
        {page.parentId !== null || page.isTemplate ? (
          <button type="button" className="pick-row" onClick={() => onMove(null, 'after', 'world')}>
            <CornerLeftUp size={15} /> <span>Oberste Ebene der Seiten</span>
          </button>
        ) : null}
        {page.parentId !== null || !page.isTemplate ? (
          <button type="button" className="pick-row" onClick={() => onMove(null, 'after', 'templates')}>
            <CornerLeftUp size={15} /> <span>Oberste Ebene der Vorlagen</span>
          </button>
        ) : null}
        {targets.map((t) => (
          <button key={t.id} type="button" className="pick-row" onClick={() => onMove(t.id, 'inside', sectionOf(t))}>
            <PageIcon name={t.icon} size={15} />
            <span>{displayTitle(t)}</span>
            <span className="pick-path">
              {t.isTemplate ? 'Vorlagen' : ''}
              {t.isTemplate && path(t) ? ' › ' : ''}
              {path(t)}
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
