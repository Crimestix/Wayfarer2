/** Startseite (Übersicht der Welt) und Schnelllinks unter der Suche. */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronLeft, Home, Pencil, PinOff, Plus, Settings2, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  categoryIcon,
  categoryKinds,
  categoryName,
  categoryPages,
  categoryPlace,
  moveItem,
  newCategory,
  shownCategories,
  shownQuickLinks,
  toggleQuickLink,
  type HomeCategory,
} from '../domain/home';
import { displayTitle, makeId } from '../domain/pages';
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

/** Weg zur Seite, von oben nach unten, ohne die Seite selbst. */
function usePath() {
  const ws = useWorkspace();
  const tree = ws.tree();
  return (p: Page) =>
    ancestors(tree, p.id)
      .reverse()
      .map(displayTitle)
      .join(' › ');
}

type Editing = { what: 'home' } | { what: 'category'; category: HomeCategory | null };

/** Übersicht der Welt: Kategorien mit Anzahl und „+ anlegen“; ein Klick zeigt ihre Seiten. */
export function HomeView() {
  const ws = useWorkspace();
  const app = useApp();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [menu, setMenu] = useState<{ at: Point; index: number } | null>(null);
  const tree = ws.tree();
  const all = ws.all();
  const get = (id: string) => ws.get(id);
  const cats = shownCategories(ws.layout.home, all, tree);
  const title = ws.layout.home.title.trim() || ws.store.name;
  const saveCats = (next: HomeCategory[]) => ws.setLayout({ ...ws.layout, home: { ...ws.layout.home, categories: next } });

  const create = (cat: HomeCategory, at: Point) => {
    const place = categoryPlace(cat, get);
    const kind = categoryKinds(cat, get)[0];
    if (place) app.expand([place.id, ...ancestors(tree, place.id).map((a) => a.id)]);
    if (kind) app.createPage({ parentId: place?.id ?? null, section: 'world', templateId: kind.id });
    else app.requestNewPage({ parentId: place?.id ?? null, section: 'world', at });
  };
  const below = (e: { currentTarget: Element }): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: r.left, y: r.bottom + 4 };
  };

  const entries = (index: number): MenuEntry[] => {
    const cat = cats[index];
    if (!cat) return [];
    return [
      { label: 'Bearbeiten …', icon: <Pencil size={15} />, onSelect: () => setEditing({ what: 'category', category: cat }) },
      { label: 'Nach links', icon: <ArrowLeft size={15} />, disabled: index === 0, onSelect: () => saveCats(moveItem(cats, index, -1)) },
      { label: 'Nach rechts', icon: <ArrowRight size={15} />, disabled: index === cats.length - 1, onSelect: () => saveCats(moveItem(cats, index, 1)) },
      'separator',
      { label: 'Kategorie entfernen', icon: <Trash2 size={15} />, danger: true, onSelect: () => saveCats(cats.filter((c) => c.id !== cat.id)) },
    ];
  };

  const open = cats.find((c) => c.id === openId);
  const editor = editing && (
    editing.what === 'home' ? (
      <HomeEditor onClose={() => setEditing(null)} />
    ) : (
      <CategoryEditor
        category={editing.category}
        onSave={(cat) => saveCats(editing.category ? cats.map((c) => (c.id === cat.id ? cat : c)) : [...cats, cat])}
        onRemove={() => {
          saveCats(cats.filter((c) => c.id !== editing.category?.id));
          setOpenId(null);
        }}
        onClose={() => setEditing(null)}
      />
    )
  );

  if (open)
    return (
      <>
        <CategoryList
          category={open}
          onBack={() => setOpenId(null)}
          onCreate={(at) => create(open, at)}
          onEdit={() => setEditing({ what: 'category', category: open })}
        />
        {editor}
      </>
    );

  return (
    <div className="home">
      <button type="button" className="btn home-edit-btn" onClick={() => setEditing({ what: 'home' })}>
        <Settings2 size={14} /> Startseite einstellen
      </button>
      <h1 className="home-title">{title}</h1>
      {ws.layout.home.subtitle.trim() && <p className="home-subtitle">{ws.layout.home.subtitle}</p>}
      <div className="home-tiles">
        {cats.map((c, i) => {
          const name = categoryName(c, get);
          return (
            <div
              key={c.id}
              className="home-tile"
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ at: { x: e.clientX, y: e.clientY }, index: i });
              }}
            >
              <button type="button" className="home-tile-main" title={`${name}: alle Seiten zeigen`} onClick={() => setOpenId(c.id)}>
                <PageIcon name={categoryIcon(c, get)} size={18} className="home-tile-icon" />
                <span className="home-tile-count">{categoryPages(c, all, tree).length}</span>
                <span className="home-tile-label">{name}</span>
              </button>
              <button type="button" className="home-tile-add" title={`Neue Seite in „${name}“`} onClick={(e) => create(c, below(e))}>
                <Plus size={13} /> anlegen
              </button>
            </div>
          );
        })}
        <button type="button" className="home-tile home-tile-new" onClick={() => setEditing({ what: 'category', category: null })}>
          <Plus size={18} />
          <span>Neue Kategorie</span>
        </button>
      </div>
      <p className="home-hint muted small">
        {cats.length === 0
          ? 'Eine Kategorie sammelt Seiten einer Seitenart (z. B. alle Personen) oder alles unter einer Seite.'
          : 'Rechtsklick auf eine Kategorie: bearbeiten, verschieben, entfernen.'}
      </p>
      {menu && <Menu at={menu.at} entries={entries(menu.index)} onClose={() => setMenu(null)} />}
      {editor}
    </div>
  );
}

/** Alle Seiten einer Kategorie, A–Z, mit Filter. */
function CategoryList({ category, onBack, onCreate, onEdit }: { category: HomeCategory; onBack: () => void; onCreate: (at: Point) => void; onEdit: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const pathOf = usePath();
  const [query, setQuery] = useState('');
  const get = (id: string) => ws.get(id);
  const tree = ws.tree();
  const pages = categoryPages(category, ws.all(), tree);
  const q = query.trim().toLowerCase();
  const shown = q ? pages.filter((p) => displayTitle(p).toLowerCase().includes(q)) : pages;

  return (
    <div className="home cat-page">
      <button type="button" className="btn cat-back" onClick={onBack}>
        <ChevronLeft size={15} /> Startseite
      </button>
      <div className="cat-head">
        <PageIcon name={categoryIcon(category, get)} size={22} className="home-tile-icon" />
        <h1 className="cat-title">{categoryName(category, get)}</h1>
        <span className="cat-count">{pages.length}</span>
        <span className="grow" />
        <button type="button" className="btn" onClick={onEdit}>
          <Pencil size={14} /> Bearbeiten
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onCreate({ x: r.left, y: r.bottom + 4 });
          }}
        >
          <Plus size={14} /> Neue Seite
        </button>
      </div>
      {pages.length > 6 && <input className="input cat-filter" placeholder="Filtern …" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />}
      <div className="cat-list">
        {shown.map((p) => (
          <button
            key={p.id}
            type="button"
            className="cat-row"
            onClick={() => {
              app.expand(ancestors(tree, p.id).map((a) => a.id));
              app.openPage(p.id);
            }}
          >
            <PageIcon name={p.icon} size={15} className="quick-icon" />
            <span className="cat-row-title">{displayTitle(p)}</span>
            <span className="cat-row-path">{pathOf(p)}</span>
          </button>
        ))}
        {pages.length === 0 && <p className="muted">Noch keine Seiten in dieser Kategorie.</p>}
        {pages.length > 0 && shown.length === 0 && <p className="muted">Nichts gefunden.</p>}
      </div>
    </div>
  );
}

/** Seite suchen und auswählen (für den Ort einer Kategorie). */
function PageSearch({ placeholder, onPick }: { placeholder: string; onPick: (p: Page) => void }) {
  const ws = useWorkspace();
  const pathOf = usePath();
  const [query, setQuery] = useState('');
  const all = ws.all();
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return all
      .filter((p) => !p.isTemplate && p.deletedAt === null && displayTitle(p).toLowerCase().includes(q))
      .sort((a, b) => displayTitle(a).length - displayTitle(b).length)
      .slice(0, 8);
  }, [all, query]);
  return (
    <div className="home-add">
      <input className="input small" placeholder={placeholder} value={query} onChange={(e) => setQuery(e.target.value)} />
      {found.length > 0 && (
        <div className="home-add-results">
          {found.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onPick(p);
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
  );
}

function CategoryEditor({
  category,
  onSave,
  onRemove,
  onClose,
}: {
  category: HomeCategory | null;
  onSave: (c: HomeCategory) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const ws = useWorkspace();
  const pathOf = usePath();
  const get = (id: string) => ws.get(id);
  const [cat, setCat] = useState<HomeCategory>(() => category ?? newCategory(makeId()));
  const [iconAt, setIconAt] = useState<Point | null>(null);
  const all = ws.all();
  const templates = useMemo(
    () => all.filter((p) => p.isTemplate && p.deletedAt === null).sort((a, b) => displayTitle(a).localeCompare(displayTitle(b), 'de')),
    [all],
  );
  const place = categoryPlace(cat, get);
  const count = categoryPages(cat, all, ws.tree()).length;
  const toggleKind = (id: string) => setCat({ ...cat, kinds: cat.kinds.includes(id) ? cat.kinds.filter((k) => k !== id) : [...cat.kinds, id] });
  const firstKind = categoryKinds(cat, get)[0];

  return (
    <Dialog title={category ? 'Kategorie bearbeiten' : 'Neue Kategorie'} onClose={onClose} width={560}>
      <div className="home-editor">
        <div className="cat-edit-name">
          <button
            type="button"
            className="icon-btn"
            title="Symbol wählen"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setIconAt({ x: r.left, y: r.bottom + 4 });
            }}
          >
            <PageIcon name={categoryIcon(cat, get)} size={16} />
          </button>
          <input className="input" autoFocus placeholder={`Name, z. B. Personen`} value={cat.name} onChange={(e) => setCat({ ...cat, name: e.target.value })} />
        </div>
        <section>
          <h3>Welche Seiten gehören dazu?</h3>
          <p className="muted small">Seiten dieser Seitenarten (Vorlagen). Wählst du keine, gehört alles unter der Seite unten dazu.</p>
          {templates.length > 0 ? (
            <div className="cat-kinds">
              {templates.map((t) => (
                <label key={t.id} className={`cat-kind${cat.kinds.includes(t.id) ? ' on' : ''}`}>
                  <input type="checkbox" checked={cat.kinds.includes(t.id)} onChange={() => toggleKind(t.id)} />
                  <PageIcon name={t.icon} size={14} />
                  <span>{displayTitle(t)}</span>
                </label>
              ))}
            </div>
          ) : (
            <p className="muted small">Es gibt noch keine Vorlagen. Lege links unter „Vorlagen“ eine an, z. B. „Person“.</p>
          )}
        </section>
        <section>
          <h3>Wo?</h3>
          <p className="muted small">{cat.kinds.length > 0 ? 'Leer = überall in der Welt. Mit einer Seite zählen nur Seiten darunter.' : 'Die Seite, unter der alles liegt.'} Neue Seiten landen dort.</p>
          {place ? (
            <div className="cat-place">
              <PageIcon name={place.icon} size={14} />
              <span>{displayTitle(place)}</span>
              <span className="muted small">{pathOf(place)}</span>
              <span className="grow" />
              <button type="button" className="icon-btn" title="Keine Seite (überall)" onClick={() => setCat({ ...cat, placeId: null })}>
                <X size={13} />
              </button>
            </div>
          ) : (
            <PageSearch placeholder="Seite suchen …" onPick={(p) => setCat({ ...cat, placeId: p.id })} />
          )}
        </section>
        <p className="muted small">
          Gerade {count === 1 ? '1 Seite' : `${count} Seiten`}. „+ anlegen“ {firstKind ? `nimmt die Vorlage „${displayTitle(firstKind)}“` : 'fragt nach der Vorlage'}.
        </p>
      </div>
      <div className="dialog-actions cal-edit-actions">
        {category && (
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              onRemove();
              onClose();
            }}
          >
            Kategorie entfernen
          </button>
        )}
        <span className="grow" />
        <button type="button" className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            onSave({ ...cat, name: cat.name.trim() });
            onClose();
          }}
        >
          Übernehmen
        </button>
      </div>
      {iconAt && <IconPicker at={iconAt} current={cat.icon} onPick={(name) => setCat({ ...cat, icon: name })} onClose={() => setIconAt(null)} />}
    </Dialog>
  );
}

function HomeEditor({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const home = ws.layout.home;
  const get = (id: string) => ws.get(id);
  const [title, setTitle] = useState(home.title);
  const [subtitle, setSubtitle] = useState(home.subtitle);
  const [cats, setCats] = useState<HomeCategory[]>(() => shownCategories(home, ws.all(), ws.tree()));

  const save = () => {
    ws.setLayout({ ...ws.layout, home: { title: title.trim(), subtitle: subtitle.trim(), categories: cats } });
    onClose();
  };

  return (
    <Dialog title="Startseite einstellen" onClose={onClose} width={560}>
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
          <h3>Reihenfolge der Kategorien</h3>
          <p className="muted small">Was zu einer Kategorie gehört, stellst du mit Rechtsklick auf ihre Kachel ein.</p>
          <div className="cal-edit-list">
            {cats.map((c, i) => (
              <div key={c.id} className="cat-order-row">
                <PageIcon name={categoryIcon(c, get)} size={15} />
                <span>{categoryName(c, get)}</span>
                <span className="cal-row-tools">
                  <button type="button" className="icon-btn" title="Nach vorn" onClick={() => setCats(moveItem(cats, i, -1))}>
                    <ArrowUp size={13} />
                  </button>
                  <button type="button" className="icon-btn" title="Nach hinten" onClick={() => setCats(moveItem(cats, i, 1))}>
                    <ArrowDown size={13} />
                  </button>
                  <button type="button" className="icon-btn" title="Kategorie entfernen (die Seiten bleiben)" onClick={() => setCats(cats.filter((_, j) => j !== i))}>
                    <X size={13} />
                  </button>
                </span>
              </div>
            ))}
            {cats.length === 0 && <p className="muted small">Noch keine Kategorien.</p>}
          </div>
        </section>
      </div>
      <div className="dialog-actions cal-edit-actions">
        <span className="grow" />
        <button type="button" className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button type="button" className="btn primary" onClick={save}>
          Übernehmen
        </button>
      </div>
    </Dialog>
  );
}
