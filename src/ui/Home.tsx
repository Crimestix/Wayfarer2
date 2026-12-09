/** Startseite (Übersicht der Welt) und Schnelllinks unter der Suche. */
import { ArrowDown, ArrowUp, Home, PinOff, Plus, Settings2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { moveItem, shownQuickLinks, shownTiles, tileFor, toggleQuickLink, type HomeTile } from '../domain/home';
import { displayTitle } from '../domain/pages';
import { ancestors } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp, useWorkspace, type Point } from './context';
import { IconPicker } from './IconPicker';
import { PageIcon } from './icons';
import { Dialog, Menu, type MenuEntry } from './Menu';

/** „Startseite“ und angeheftete Seiten, direkt unter der Suche. */
export function QuickLinks({ homeActive }: { homeActive: boolean }) {
  const ws = useWorkspace();
  const app = useApp();
  const [menu, setMenu] = useState<{ at: Point; index: number } | null>(null);
  const links = shownQuickLinks(ws.layout.quickLinks, ws.tree());
  const ids = ws.layout.quickLinks;
  const setIds = (next: string[]) => ws.setLayout({ ...ws.layout, quickLinks: next });

  const entries = (index: number): MenuEntry[] => {
    const page = links[index];
    if (!page) return [];
    const at = ids.indexOf(page.id);
    return [
      { label: 'Nach oben', icon: <ArrowUp size={15} />, disabled: index === 0, onSelect: () => setIds(moveItem(ids, at, ids.indexOf(links[index - 1]?.id ?? '') - at)) },
      { label: 'Nach unten', icon: <ArrowDown size={15} />, disabled: index === links.length - 1, onSelect: () => setIds(moveItem(ids, at, ids.indexOf(links[index + 1]?.id ?? '') - at)) },
      'separator',
      { label: 'Aus den Schnelllinks nehmen', icon: <PinOff size={15} />, onSelect: () => setIds(toggleQuickLink(ids, page.id)) },
    ];
  };

  return (
    <div className="quick-links">
      <button type="button" className={`quick-link${homeActive ? ' current' : ''}`} onClick={() => app.openPage(null)}>
        <Home size={15} className="quick-icon" />
        <span>Startseite</span>
      </button>
      {links.map((p, i) => (
        <button
          key={p.id}
          type="button"
          className={`quick-link${app.currentId === p.id && !homeActive ? ' current' : ''}`}
          title={displayTitle(p)}
          onClick={() => {
            app.expand(ancestors(ws.tree(), p.id).map((a) => a.id));
            app.openPage(p.id);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ at: { x: e.clientX, y: e.clientY }, index: i });
          }}
        >
          <PageIcon name={p.icon} size={15} className="quick-icon" />
          <span>{displayTitle(p)}</span>
        </button>
      ))}
      {menu && <Menu at={menu.at} entries={entries(menu.index)} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** Übersicht der Welt: Kacheln je Bereich mit Anzahl und „+ anlegen“. */
export function HomeView() {
  const ws = useWorkspace();
  const app = useApp();
  const [editing, setEditing] = useState(false);
  const tree = ws.tree();
  const tiles = shownTiles(ws.layout.home, tree);
  const title = ws.layout.home.title.trim() || ws.store.name;

  const create = (tile: HomeTile, at: Point) => {
    const template = tile.templateId ? ws.get(tile.templateId) : undefined;
    if (template && template.deletedAt === null) app.createPage({ parentId: tile.pageId, section: 'world', templateId: template.id });
    else app.requestNewPage({ parentId: tile.pageId, section: 'world', at });
  };

  return (
    <div className="home">
      <button type="button" className="btn home-edit-btn" onClick={() => setEditing(true)}>
        <Settings2 size={14} /> Startseite einstellen
      </button>
      <h1 className="home-title">{title}</h1>
      {ws.layout.home.subtitle.trim() && <p className="home-subtitle">{ws.layout.home.subtitle}</p>}
      {tiles.length > 0 ? (
        <div className="home-tiles">
          {tiles.map((t) => (
            <div key={t.pageId} className="home-tile">
              <button type="button" className="home-tile-main" title={`${displayTitle(t.page)} öffnen`} onClick={() => app.openPage(t.pageId)}>
                <PageIcon name={t.icon ?? t.page.icon} size={18} className="home-tile-icon" />
                <span className="home-tile-count">{t.count}</span>
                <span className="home-tile-label">{t.label.trim() || displayTitle(t.page)}</span>
              </button>
              <button
                type="button"
                className="home-tile-add"
                title={`Neue Seite unter „${displayTitle(t.page)}“`}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  create(t, { x: r.left, y: r.bottom + 4 });
                }}
              >
                <Plus size={13} /> anlegen
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">Noch keine Seiten. Lege links unter „Seiten“ die erste an – oder stelle hier ein, was die Startseite zeigt.</p>
      )}
      <p className="home-hint muted small">Strg+K sucht, „/“ im Text zeigt alle Bausteine.</p>
      {editing && <HomeEditor onClose={() => setEditing(false)} />}
    </div>
  );
}

function HomeEditor({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const tree = ws.tree();
  const home = ws.layout.home;
  const [title, setTitle] = useState(home.title);
  const [subtitle, setSubtitle] = useState(home.subtitle);
  const [tiles, setTiles] = useState<HomeTile[]>(() => home.tiles ?? tree.children(null, 'world').map(tileFor));
  const [query, setQuery] = useState('');
  const [iconFor, setIconFor] = useState<{ at: Point; index: number } | null>(null);
  const all = ws.all();
  const templates = useMemo(
    () => all.filter((p) => p.isTemplate && p.deletedAt === null).sort((a, b) => displayTitle(a).localeCompare(displayTitle(b), 'de')),
    [all],
  );
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const taken = new Set(tiles.map((t) => t.pageId));
    return all
      .filter((p) => !p.isTemplate && p.deletedAt === null && !taken.has(p.id) && displayTitle(p).toLowerCase().includes(q))
      .sort((a, b) => displayTitle(a).length - displayTitle(b).length)
      .slice(0, 8);
  }, [all, query, tiles]);

  const set = (i: number, t: HomeTile) => setTiles(tiles.map((x, j) => (j === i ? t : x)));
  const pathOf = (p: Page) =>
    ancestors(tree, p.id)
      .map(displayTitle)
      .join(' › ');

  const save = () => {
    ws.setLayout({ ...ws.layout, home: { title: title.trim(), subtitle: subtitle.trim(), tiles } });
    onClose();
  };

  return (
    <Dialog title="Startseite einstellen" onClose={onClose} width={720}>
      <div className="home-editor">
        <label className="cal-edit-field">
          <span>Überschrift</span>
          <input className="input" placeholder={ws.store.name} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="cal-edit-field">
          <span>Zeile darunter</span>
          <input className="input" placeholder="Leer lassen oder z. B. eine Notiz an dich" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
        </label>
        <section>
          <h3>Kacheln</h3>
          <p className="muted small">Jede Kachel zeigt eine Seite mit der Zahl ihrer Unterseiten. „+ anlegen“ legt dort eine neue Unterseite an – auf Wunsch gleich aus einer Vorlage.</p>
          <div className="cal-edit-list">
            {tiles.length > 0 && (
              <div className="home-edit-row head">
                <span />
                <span>Beschriftung</span>
                <span>Seite</span>
                <span>„+ anlegen“ mit</span>
                <span />
              </div>
            )}
            {tiles.map((t, i) => {
              const page = tree.get(t.pageId);
              return (
                <div key={t.pageId} className="home-edit-row">
                  <button
                    type="button"
                    className="icon-btn"
                    title="Symbol wählen"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setIconFor({ at: { x: r.left, y: r.bottom + 4 }, index: i });
                    }}
                  >
                    <PageIcon name={t.icon ?? page?.icon ?? 'file'} size={15} />
                  </button>
                  <input className="input small" placeholder={page ? displayTitle(page) : 'Seite fehlt'} value={t.label} onChange={(e) => set(i, { ...t, label: e.target.value })} />
                  <span className="home-edit-page" title={page ? pathOf(page) : undefined}>
                    {page ? displayTitle(page) : 'Seite fehlt (Papierkorb?)'}
                  </span>
                  <select className="input small" value={t.templateId ?? ''} onChange={(e) => set(i, { ...t, templateId: e.target.value || null })}>
                    <option value="">Jedes Mal fragen</option>
                    {templates.map((p) => (
                      <option key={p.id} value={p.id}>
                        {displayTitle(p)}
                      </option>
                    ))}
                  </select>
                  <span className="cal-row-tools">
                    <button type="button" className="icon-btn" title="Nach vorn" onClick={() => setTiles(moveItem(tiles, i, -1))}>
                      <ArrowUp size={13} />
                    </button>
                    <button type="button" className="icon-btn" title="Nach hinten" onClick={() => setTiles(moveItem(tiles, i, 1))}>
                      <ArrowDown size={13} />
                    </button>
                    <button type="button" className="icon-btn" title="Kachel entfernen (die Seite bleibt)" onClick={() => setTiles(tiles.filter((_, j) => j !== i))}>
                      <X size={13} />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="home-add">
            <input className="input small" placeholder="Kachel hinzufügen: Seite suchen …" value={query} onChange={(e) => setQuery(e.target.value)} />
            {found.length > 0 && (
              <div className="home-add-results">
                {found.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setTiles([...tiles, tileFor(p)]);
                      setQuery('');
                    }}
                  >
                    <PageIcon name={p.icon} size={14} />
                    <span>{displayTitle(p)}</span>
                    <span className="muted small">{pathOf(p)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
      <div className="dialog-actions cal-edit-actions">
        <button type="button" className="btn" title="Alle obersten Seiten als Kacheln, wie am Anfang" onClick={() => setTiles(tree.children(null, 'world').map(tileFor))}>
          Oberste Seiten zeigen
        </button>
        <span className="grow" />
        <button type="button" className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button type="button" className="btn primary" onClick={save}>
          Übernehmen
        </button>
      </div>
      {iconFor && (
        <IconPicker
          at={iconFor.at}
          current={tiles[iconFor.index]?.icon ?? ''}
          onPick={(name) => {
            const t = tiles[iconFor.index];
            if (t) set(iconFor.index, { ...t, icon: name });
          }}
          onClose={() => setIconFor(null)}
        />
      )}
    </Dialog>
  );
}
