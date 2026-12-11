/** Startseite (Übersicht der Welt) und Schnelllinks unter der Suche. */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronLeft, Home, ListChecks, Pencil, PinOff, Plus, Settings2, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { flushEditors } from '../editor/flush';
import {
  addToCategory,
  categoriesShowing,
  categoryIcon,
  categoryMembers,
  categoryName,
  categoryPlace,
  categoryTemplate,
  changeCategories,
  categoryEffectLines,
  leaveCategory,
  undoCategoryChange,
  undoLeave,
  moveItem,
  newCategory,
  shownQuickLinks,
  toggleQuickLink,
  type CategoryMember,
  type HomeCategory,
} from '../domain/home';
import { kindOptions, kindsWithin } from '../domain/kinds';
import { displayTitle, makeId } from '../domain/pages';
import { ancestors, subtree } from '../domain/tree';
import type { Page } from '../domain/types';
import { joinPages } from './AssignDialog';
import { useApp, useWorkspace, type Point } from './context';
import { IconPicker } from './IconPicker';
import { PageIcon } from './icons';
import { Dialog, Menu, type MenuEntry } from './Menu';
import { storyIcon } from '../domain/story';

/**
 * Schnelllinks als Kachelreihe unter der Suche (wie LegendKeeper): Startseite und angeheftete Seiten.
 * Ein Klick öffnet die Seite und der Baum zeigt nur noch ihre Unterseiten; ein zweiter Klick zeigt
 * wieder alles. Seiten aus dem Baum lassen sich hineinziehen.
 */
export function QuickTiles({ homeActive, focusId, onFocus }: { homeActive: boolean; focusId: string | null; onFocus: (id: string | null) => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const [menu, setMenu] = useState<{ at: Point; id: string } | null>(null);
  const [dropping, setDropping] = useState(false);
  const [overTile, setOverTile] = useState<string | null>(null);
  const links = shownQuickLinks(ws.layout.quickLinks, ws.tree());
  const setIds = (next: string[]) => ws.setLayout({ ...ws.layout, quickLinks: next });
  const shown = links.map((p) => p.id);

  /** Seite `id` vor `beforeId` einsortieren (oder ans Ende). */
  const place = (id: string, beforeId: string | null) => {
    const rest = ws.layout.quickLinks.filter((x) => x !== id);
    const at = beforeId ? rest.indexOf(beforeId) : -1;
    setIds(at < 0 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)]);
  };

  const dragged = (e: React.DragEvent): boolean => e.dataTransfer.types.includes(PAGE_DRAG_TYPE) || e.dataTransfer.types.includes(TILE_DRAG_TYPE);
  const droppedId = (e: React.DragEvent): string => e.dataTransfer.getData(TILE_DRAG_TYPE) || e.dataTransfer.getData(PAGE_DRAG_TYPE);

  useEffect(() => {
    if (!dropping) return;
    const end = () => {
      setDropping(false);
      setOverTile(null);
    };
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
    };
  }, [dropping]);

  const entries = (id: string): MenuEntry[] => {
    const i = shown.indexOf(id);
    return [
      { label: 'Nach links', icon: <ArrowLeft size={15} />, disabled: i <= 0, onSelect: () => place(id, shown[i - 1] ?? null) },
      { label: 'Nach rechts', icon: <ArrowRight size={15} />, disabled: i >= shown.length - 1, onSelect: () => place(id, shown[i + 2] ?? null) },
      'separator',
      { label: 'Aus den Schnelllinks nehmen', icon: <PinOff size={15} />, onSelect: () => {
        setIds(toggleQuickLink(ws.layout.quickLinks, id));
        if (focusId === id) onFocus(null);
      } },
    ];
  };

  return (
    <div
      className={`quick-tiles${dropping ? ' dropping' : ''}`}
      onDragOver={(e) => {
        if (!dragged(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = e.dataTransfer.types.includes(TILE_DRAG_TYPE) ? 'move' : 'copy';
        if (!dropping) setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setDropping(false);
          setOverTile(null);
        }
      }}
      onDrop={(e) => {
        if (!dragged(e)) return;
        e.preventDefault();
        const id = droppedId(e);
        if (id && ws.get(id)) place(id, overTile !== id ? overTile : null);
        setDropping(false);
        setOverTile(null);
      }}
    >
      <button
        type="button"
        className={`quick-tile${homeActive && !focusId ? ' current' : ''}`}
        title="Startseite"
        onClick={() => {
          onFocus(null);
          app.openPage(null);
        }}
      >
        <Home size={19} />
      </button>
      {links.map((p) => (
        <button
          key={p.id}
          type="button"
          draggable
          className={`quick-tile${focusId === p.id ? ' current' : ''}${overTile === p.id ? ' drop-before' : ''}`}
          title={focusId === p.id ? `${displayTitle(p)} – nochmal klicken für den ganzen Baum` : displayTitle(p)}
          onClick={() => {
            if (focusId === p.id) {
              onFocus(null);
              app.expand(ancestors(ws.tree(), p.id).map((a) => a.id));
              return;
            }
            onFocus(p.id);
            app.openPage(p.id);
          }}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData(TILE_DRAG_TYPE, p.id);
          }}
          onDragOver={(e) => {
            if (dragged(e) && overTile !== p.id) setOverTile(p.id);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ at: { x: e.clientX, y: e.clientY }, id: p.id });
          }}
        >
          <PageIcon name={storyIcon(p)} size={19} />
        </button>
      ))}
      {dropping && (
        <div className="quick-tile quick-tile-add" onDragOver={() => overTile && setOverTile(null)} title="Als Schnelllink anheften">
          <Plus size={19} />
        </div>
      )}
      {menu && <Menu at={menu.at} entries={entries(menu.id)} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** Datentyp beim Ziehen einer Seite aus dem Baum (z. B. in die Schnelllinks). */
export const PAGE_DRAG_TYPE = 'application/x-weltwerk-page';
const TILE_DRAG_TYPE = 'application/x-weltwerk-tile';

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

/** Kategorien lesen und ändern – immer vom neuesten Stand aus. */
function useCategories() {
  const ws = useWorkspace();
  const save = (change: (cats: HomeCategory[]) => HomeCategory[]) =>
    ws.setLayout({ ...ws.layout, home: { ...ws.layout.home, categories: change(ws.layout.home.categories) } });
  return { cats: ws.layout.home.categories, save };
}

/**
 * Neue Seite für eine Kategorie, an ihrem Ort: aus ihrer Vorlage – dann hat sie deren Art und gehört
 * dadurch dazu –, sonst nach Wahl und von Hand zugeordnet.
 */
function useCreateIn() {
  const ws = useWorkspace();
  const app = useApp();
  const { save } = useCategories();
  return (cat: HomeCategory, at: Point) => {
    const get = (id: string) => ws.get(id);
    const place = categoryPlace(cat, get);
    const template = categoryTemplate(cat, get);
    const add = (page: Page) => save((cs) => addToCategory(cs, cat.id, [page.id]));
    if (place) app.expand([place.id, ...ancestors(ws.tree(), place.id).map((a) => a.id)]);
    if (template) app.createPage({ parentId: place?.id ?? null, section: 'world', templateId: template.id });
    else app.requestNewPage({ parentId: place?.id ?? null, section: 'world', at, onCreated: add, open: true });
  };
}

const below = (e: { currentTarget: Element }): Point => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: r.left, y: r.bottom + 4 };
};

type Editing = { what: 'home' } | { what: 'category'; category: HomeCategory | null };

/** Übersicht der Welt: Kategorien mit Anzahl und „+ anlegen“; ein Klick zeigt ihre Seiten. */
export function HomeView() {
  const ws = useWorkspace();
  const { cats, save } = useCategories();
  const app = useApp();
  const create = useCreateIn();
  const all = ws.all();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [menu, setMenu] = useState<{ at: Point; index: number } | null>(null);
  const get = (id: string) => ws.get(id);
  const title = ws.layout.home.title.trim() || ws.store.name;

  const entries = (index: number): MenuEntry[] => {
    const cat = cats[index];
    if (!cat) return [];
    return [
      { label: 'Seiten zuweisen …', icon: <ListChecks size={15} />, onSelect: () => app.assignPages({ categoryId: cat.id }) },
      { label: 'Bearbeiten …', icon: <Pencil size={15} />, onSelect: () => setEditing({ what: 'category', category: cat }) },
      { label: 'Nach links', icon: <ArrowLeft size={15} />, disabled: index === 0, onSelect: () => save((cs) => moveItem(cs, index, -1)) },
      { label: 'Nach rechts', icon: <ArrowRight size={15} />, disabled: index === cats.length - 1, onSelect: () => save((cs) => moveItem(cs, index, 1)) },
      'separator',
      { label: 'Kategorie entfernen', icon: <Trash2 size={15} />, danger: true, onSelect: () => save((cs) => cs.filter((c) => c.id !== cat.id)) },
    ];
  };

  const open = cats.find((c) => c.id === openId);
  const editor =
    editing &&
    (editing.what === 'home' ? (
      <HomeEditor onClose={() => setEditing(null)} />
    ) : (
      <CategoryEditor
        category={editing.category}
        onSave={(cat) => save((cs) => (cs.some((c) => c.id === cat.id) ? cs.map((c) => (c.id === cat.id ? cat : c)) : [...cs, cat]))}
        onRemove={() => {
          save((cs) => cs.filter((c) => c.id !== editing.category?.id));
          setOpenId(null);
        }}
        onClose={() => setEditing(null)}
      />
    ));

  if (open)
    return (
      <>
        <CategoryList category={open} onBack={() => setOpenId(null)} onEdit={() => setEditing({ what: 'category', category: open })} />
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
                <span className="home-tile-count">{categoryMembers(c, all, get).length}</span>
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
          ? 'Eine Kategorie (z. B. Personen) sammelt Seiten. Mit einer Vorlage zeigt sie von selbst alle Seiten dieser Art.'
          : 'Seiten ordnest du in der Kategorie zu (auch viele auf einmal) oder mit Rechtsklick auf eine Seite im Baum.'}
      </p>
      {menu && <Menu at={menu.at} entries={entries(menu.index)} onClose={() => setMenu(null)} />}
      {editor}
    </div>
  );
}

/** Alle Seiten einer Kategorie, A–Z: öffnen, hinzufügen, herausnehmen. */
function CategoryList({ category, onBack, onEdit }: { category: HomeCategory; onBack: () => void; onEdit: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const pathOf = usePath();
  const { save } = useCategories();
  const create = useCreateIn();
  const [query, setQuery] = useState('');
  const get = (id: string) => ws.get(id);
  const tree = ws.tree();
  const kind = categoryTemplate(category, get);
  const name = categoryName(category, get);
  const pages = categoryMembers(category, ws.all(), get);
  const memberIds = useMemo(() => pages.map((m) => m.page.id), [pages]);
  const q = query.trim().toLowerCase();
  const shown = q ? pages.filter((m) => displayTitle(m.page).toLowerCase().includes(q)) : pages;

  /** Unterart, derentwegen die Seite dazugehört, oder der Hinweis, dass sie nur von Hand dabei ist. */
  const note = (m: CategoryMember): string => {
    if (!kind) return '';
    if (!m.byKind) return 'ohne Art';
    return kindsWithin(m.page, kind.id, get)
      .filter((id) => id !== kind.id)
      .map((id) => get(id))
      .filter((k): k is Page => k !== undefined)
      .map(displayTitle)
      .join(', ');
  };
  const removeTitle = (m: CategoryMember): string => {
    if (!kind || !m.byKind) return 'Aus der Kategorie nehmen (die Seite bleibt)';
    const kinds = kindsWithin(m.page, kind.id, get).map((id) => get(id)).filter((k): k is Page => k !== undefined).map(displayTitle).join(', ');
    return `Aus „${name}“ nehmen: Die Art ${kinds} wird abgewählt (Seite, Text und Felder bleiben)`;
  };
  const remove = (m: CategoryMember) => {
    flushEditors();
    const out = leaveCategory(ws.layout.home.categories, category.id, [m.page.id], get, Date.now());
    if (out.changed.length > 0) ws.put(out.changed, { immediate: true });
    save(() => out.categories);
    // Wurde dabei eine Art abgewählt, lässt es sich zurücknehmen.
    if (out.changed.length > 0)
      app.notify({
        text: `„${displayTitle(m.page)}“ steht nicht mehr in „${name}“.`,
        undo: () => {
          flushEditors();
          const back = undoLeave(ws.layout.home.categories, out.undo, (id) => ws.get(id), Date.now());
          if (back.changed.length > 0) ws.put(back.changed, { immediate: true });
          save(() => back.categories);
        },
      });
  };

  return (
    <div className="home cat-page">
      <button type="button" className="btn cat-back" onClick={onBack}>
        <ChevronLeft size={15} /> Startseite
      </button>
      <div className="cat-head">
        <PageIcon name={categoryIcon(category, get)} size={22} className="home-tile-icon" />
        <h1 className="cat-title">{name}</h1>
        <span className="cat-count">{pages.length}</span>
        <span className="grow" />
        <button type="button" className="btn" onClick={onEdit}>
          <Pencil size={14} /> Bearbeiten
        </button>
        <button type="button" className="btn" title={kind ? `Vielen Seiten auf einmal die Art ${displayTitle(kind)} geben` : 'Viele Seiten auf einmal zuordnen'} onClick={() => app.assignPages({ categoryId: category.id })}>
          <ListChecks size={14} /> Seiten zuweisen …
        </button>
        <button type="button" className="btn primary" onClick={(e) => create(category, below(e))}>
          <Plus size={14} /> Neue Seite
        </button>
      </div>
      <div className="cat-tools">
        <PageSearch
          placeholder="Vorhandene Seite hinzufügen …"
          exclude={memberIds}
          onPick={(p) => joinPages(app, category.id, [p.id])}
        />
        {pages.length > 6 && <input className="input small" placeholder="Liste filtern …" value={query} onChange={(e) => setQuery(e.target.value)} />}
      </div>
      <div className="cat-list">
        {shown.map((m) => {
          const p = m.page;
          const tag = note(m);
          return (
          <div key={p.id} className="cat-row">
            <button
              type="button"
              className="cat-row-open"
              onClick={() => {
                app.expand(ancestors(tree, p.id).map((a) => a.id));
                app.openPage(p.id);
              }}
            >
              <PageIcon name={storyIcon(p)} size={15} />
              <span className="cat-row-title">{displayTitle(p)}</span>
              {tag && <span className="cat-row-kind">{tag}</span>}
              <span className="cat-row-path">{pathOf(p)}</span>
            </button>
            <button
              type="button"
              className="icon-btn cat-row-remove"
              title={removeTitle(m)}
              onClick={() => remove(m)}
            >
              <X size={13} />
            </button>
          </div>
          );
        })}
        {pages.length === 0 && <p className="muted">Noch keine Seiten. Lege oben eine neue an oder füge eine vorhandene hinzu.</p>}
        {pages.length > 0 && shown.length === 0 && <p className="muted">Nichts gefunden.</p>}
      </div>
    </div>
  );
}

/** Seite suchen und auswählen. */
export function PageSearch({
  placeholder,
  exclude = [],
  onPick,
  autoFocus = false,
  only,
}: {
  placeholder: string;
  exclude?: string[];
  onPick: (p: Page) => void;
  autoFocus?: boolean;
  /** Nur diese Seiten kommen in Frage – dann stehen sie auch ohne Suchwort schon da (die ersten acht). */
  only?: (p: Page) => boolean;
}) {
  const ws = useWorkspace();
  const pathOf = usePath();
  const [query, setQuery] = useState('');
  const all = ws.all();
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q && !only) return [];
    const skip = new Set(exclude);
    return all
      .filter((p) => !p.isTemplate && p.deletedAt === null && !skip.has(p.id) && (!only || only(p)) && (!q || displayTitle(p).toLowerCase().includes(q) || p.aliases.some((a) => a.toLowerCase().includes(q))))
      .sort((a, b) => (q ? displayTitle(a).length - displayTitle(b).length : displayTitle(a).localeCompare(displayTitle(b), 'de')))
      .slice(0, 8);
  }, [all, query, exclude, only]);
  // Pfeiltasten wählen unter den Treffern, Enter nimmt den gewählten (sonst den ersten).
  const [active, setActive] = useState(0);
  const current = Math.min(active, Math.max(0, found.length - 1));
  const pick = (p: Page) => {
    onPick(p);
    setQuery('');
    setActive(0);
  };
  return (
    <div className="home-add">
      <input
        className="input small"
        placeholder={placeholder}
        value={query}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (found.length === 0) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive((current + step + found.length) % found.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const p = found[current];
            if (p) pick(p);
          }
        }}
      />
      {found.length > 0 && (
        <div className="home-add-results">
          {found.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={i === current ? 'active' : undefined}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(p)}
            >
              <PageIcon name={storyIcon(p)} size={14} />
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
  const tree = ws.tree();
  const templates = useMemo(() => kindOptions(tree), [tree]);
  const place = categoryPlace(cat, get);

  return (
    <Dialog title={category ? 'Kategorie bearbeiten' : 'Neue Kategorie'} onClose={onClose} width={520}>
      <div className="home-editor">
        <div className="cat-edit-name">
          <button type="button" className="icon-btn" title="Symbol wählen" onClick={(e) => setIconAt(below(e))}>
            <PageIcon name={categoryIcon(cat, get)} size={16} />
          </button>
          <input className="input" autoFocus placeholder="Name, z. B. Personen" value={cat.name} onChange={(e) => setCat({ ...cat, name: e.target.value })} />
        </div>
        <section>
          <h3>Art (Vorlage)</h3>
          <p className="muted small">
            Freiwillig. Die Kategorie zeigt dann alle Seiten dieser Art samt Unterarten, und „+ anlegen“ nimmt gleich diese Vorlage. Von Hand Zugeordnetes bleibt.
          </p>
          <select className="input small" value={cat.templateId ?? ''} onChange={(e) => setCat({ ...cat, templateId: e.target.value || null })}>
            <option value="">Keine – nur von Hand zugeordnete Seiten</option>
            {templates.map(({ kind, depth }) => (
              <option key={kind.id} value={kind.id}>
                {'\u00A0\u00A0\u00A0'.repeat(depth)}
                {displayTitle(kind)}
              </option>
            ))}
          </select>
        </section>
        <section>
          <h3>Neue Seiten landen unter</h3>
          <p className="muted small">Freiwillig. Ohne Angabe ganz oben im Baum.</p>
          {place ? (
            <div className="cat-place">
              <PageIcon name={storyIcon(place)} size={14} />
              <span>{displayTitle(place)}</span>
              <span className="muted small">{pathOf(place)}</span>
              <span className="grow" />
              <button type="button" className="icon-btn" title="Keine Seite (ganz oben)" onClick={() => setCat({ ...cat, placeId: null })}>
                <X size={13} />
              </button>
            </div>
          ) : (
            <PageSearch placeholder="Seite suchen …" onPick={(p) => setCat({ ...cat, placeId: p.id })} />
          )}
        </section>
      </div>
      <div className="dialog-actions cal-edit-actions">
        {category && (
          <button
            type="button"
            className="btn danger"
            title="Die Seiten selbst bleiben erhalten"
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

/** Rechtsklick im Baum: in welchen Kategorien steht diese Seite? */
export function CategoryAssign({ pageId, onClose }: { pageId: string; onClose: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const { cats, save } = useCategories();
  const get = (id: string) => ws.get(id);
  const page = ws.get(pageId);
  const below = useMemo(() => subtree(ws.tree(), pageId).slice(1).map((p) => p.id), [ws, pageId]);
  // Angekreuzt ist, wo die Seite erscheint – von Hand zugeordnet oder über ihre Art.
  const [was] = useState<ReadonlySet<string>>(() => new Set(page ? categoriesShowing(cats, page, get).map((c) => c.id) : []));
  const [on, setOn] = useState<Set<string>>(() => new Set(was));
  const [withChildren, setWithChildren] = useState(false);
  const [fresh, setFresh] = useState<HomeCategory[]>([]);
  const [newName, setNewName] = useState('');
  const list = [...cats, ...fresh];

  const addNew = () => {
    const name = newName.trim();
    if (!name) return;
    const c = { ...newCategory(makeId()), name };
    setFresh([...fresh, c]);
    setOn(new Set([...on, c.id]));
    setNewName('');
  };

  const plan = (now: number) => changeCategories([...ws.layout.home.categories, ...fresh], pageId, withChildren ? below : [], was, on, get, makeId, now);
  // Vor dem Übernehmen steht, was sich an den Seiten selbst ändert (Arten und ihre Felder).
  const lines = categoryEffectLines(plan(0).effects);

  const apply = () => {
    flushEditors();
    const change = plan(Date.now());
    if (change.changed.length > 0) ws.put(change.changed, { immediate: true });
    save(() => change.categories);
    const done = categoryEffectLines(change.effects, true);
    // Ändern sich Seiten (Arten), lässt es sich mit einem Klick zurücknehmen.
    if (done.length > 0)
      app.notify({
        text: done.join(' '),
        undo: () => {
          flushEditors();
          const back = undoCategoryChange(ws.layout.home.categories, change.undo, (id) => ws.get(id), Date.now());
          if (back.changed.length > 0) ws.put(back.changed, { immediate: true });
          save(() => back.categories);
        },
      });
    onClose();
  };

  return (
    <Dialog title={`Kategorien für „${page ? displayTitle(page) : ''}“`} onClose={onClose} width={420}>
      <div className="home-editor">
        <div className="cat-assign">
          {list.map((c) => (
            <label key={c.id} className="cat-assign-row">
              <input type="checkbox" checked={on.has(c.id)} onChange={() => setOn(on.has(c.id) ? new Set([...on].filter((x) => x !== c.id)) : new Set([...on, c.id]))} />
              <PageIcon name={categoryIcon(c, get)} size={15} />
              <span>{categoryName(c, get)}</span>
            </label>
          ))}
          {list.length === 0 && <p className="muted small">Noch keine Kategorien.</p>}
        </div>
        <div className="cat-edit-name">
          <input
            className="input small"
            placeholder="Neue Kategorie, z. B. Personen"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addNew();
            }}
          />
          <button type="button" className="btn" disabled={!newName.trim()} onClick={addNew}>
            <Plus size={14} /> Anlegen
          </button>
        </div>
        {below.length > 0 && (
          <label className="cat-assign-row">
            <input type="checkbox" checked={withChildren} onChange={() => setWithChildren(!withChildren)} />
            <span>Auch für {below.length === 1 ? 'die Unterseite' : `alle ${below.length} Unterseiten`}</span>
          </label>
        )}
      </div>
      {lines.length > 0 && (
        <p className="assign-summary">
          {lines.map((l) => (
            <span key={l} className="cat-assign-effect">
              {l}
            </span>
          ))}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button type="button" className="btn primary" onClick={apply}>
          Übernehmen
        </button>
      </div>
    </Dialog>
  );
}

function HomeEditor({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const home = ws.layout.home;
  const get = (id: string) => ws.get(id);
  const [title, setTitle] = useState(home.title);
  const [subtitle, setSubtitle] = useState(home.subtitle);
  const [cats, setCats] = useState<HomeCategory[]>(home.categories);

  const save = () => {
    ws.setLayout({ ...ws.layout, home: { title: title.trim(), subtitle: subtitle.trim(), categories: cats } });
    onClose();
  };

  return (
    <Dialog title="Startseite einstellen" onClose={onClose} width={520}>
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
