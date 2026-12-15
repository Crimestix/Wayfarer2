import { Clock, Plus, Search } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AREA_INFO } from '../domain/areas';
import { displayTitle } from '../domain/pages';
import { searchPages } from '../domain/search';
import { storyIcon } from '../domain/story';
import { ancestors, sectionOf } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { Dialog } from './Menu';

/** Bereich als leises Schild hinter dem Titel – nur außerhalb der Welt. Nichts wird gefiltert. */
function sectionBadge(page: Page): string | null {
  const section = sectionOf(page);
  if (section === 'world') return null;
  return section === 'templates' ? 'Vorlage' : AREA_INFO[section].name;
}

type Entry = { kind: 'page'; page: Page; snippet: string | null; alias: string | null } | { kind: 'create'; title: string };

/** Strg+K: Seiten finden, zuletzt Besuchtes, neu anlegen. */
export function SearchDialog({ recent, onClose }: { recent: string[]; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const entries = useMemo<Entry[]>(() => {
    const query = q.trim();
    if (query === '') {
      return recent
        .map((id) => ws.get(id))
        .filter((p): p is Page => p !== undefined && p.deletedAt === null)
        .map((page) => ({ kind: 'page', page, snippet: null, alias: null }));
    }
    const hits: Entry[] = searchPages(ws.all(), query, 40).map((h) => ({ kind: 'page', page: h.page, snippet: h.snippet, alias: h.alias }));
    return [...hits, { kind: 'create', title: query }];
  }, [q, recent, ws]);

  useLayoutEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  /** `beside` (Strg/⌘ oder mittlere Taste, nur am Tisch): als eigene Fläche daneben statt in die Vorschau. */
  const choose = (e: Entry | undefined, beside = false) => {
    if (!e) return;
    onClose();
    if (e.kind === 'page') app.openPage(e.page.id, beside && app.playing ? { beside: true } : undefined);
    else app.createPage({ parentId: null, section: 'world', title: e.title, open: true });
  };

  const tree = ws.tree();
  return (
    <Dialog onClose={onClose} width={600}>
      <div className="search-box">
        <Search size={17} />
        <input
          autoFocus
          className="search-input"
          placeholder="Seite suchen oder anlegen …"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((i) => Math.min(entries.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(entries[index], e.ctrlKey || e.metaKey);
            }
          }}
        />
      </div>
      {q.trim() === '' && entries.length > 0 && <div className="search-section"><Clock size={12} /> Zuletzt besucht</div>}
      <div className="search-results" ref={listRef}>
        {q.trim() === '' && entries.length === 0 && <div className="search-empty">Tippe, um zu suchen.</div>}
        {entries.map((e, i) => (
          <button
            key={e.kind === 'page' ? e.page.id : '#create'}
            type="button"
            className={`search-row${i === index ? ' active' : ''}`}
            onMouseEnter={() => setIndex(i)}
            onClick={(ev) => choose(e, ev.ctrlKey || ev.metaKey)}
            onAuxClick={(ev) => {
              if (ev.button !== 1) return;
              ev.preventDefault();
              choose(e, true);
            }}
          >
            {e.kind === 'page' ? (
              <>
                <PageIcon name={storyIcon(e.page)} size={16} className="search-icon" />
                <span className="search-main">
                  <span className="search-title">
                    {e.alias !== null ? (
                      <>
                        {e.alias} <span className="alias-of" title={`„${e.alias}“ ist ein Zweitname von „${displayTitle(e.page)}“`}>→ {displayTitle(e.page)}</span>
                      </>
                    ) : (
                      displayTitle(e.page)
                    )}
                    {sectionBadge(e.page) !== null && <span className="badge small">{sectionBadge(e.page)}</span>}
                  </span>
                  {e.snippet ? (
                    <span className="search-snippet">{e.snippet}</span>
                  ) : e.page.summary.trim() !== '' ? (
                    <span className="search-snippet">{e.page.summary.trim()}</span>
                  ) : (
                    <span className="search-path">
                      {ancestors(tree, e.page.id)
                        .reverse()
                        .map((a) => displayTitle(a))
                        .join(' › ')}
                    </span>
                  )}
                </span>
              </>
            ) : (
              <>
                <Plus size={16} className="search-icon" />
                <span className="search-main">
                  <span className="search-title">„{e.title}“ neu anlegen</span>
                </span>
              </>
            )}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
