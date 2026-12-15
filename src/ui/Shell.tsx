import { keyLabel } from '../domain/keys';
import { BookOpen, ChevronRight, Download, Ellipsis, FileInput, History, LayoutGrid, Moon, Plus, Search, Sun, Swords, Trash, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushEditors } from '../editor/flush';
import { clampLeftWidth, LEFT_WIDTH } from '../domain/layout';
import { displayTitle, makeId, newPage, pageFromTemplate } from '../domain/pages';
import { pushRecent } from '../domain/search';
import { activePanel, findByRef, pageRef, setPageTab } from '../domain/table';
import { ancestors, orderAfterLast, sectionOf, subtree, trash, trashEntries } from '../domain/tree';
import type { Page, Section } from '../domain/types';
import { baseName, exportFileName, ONLY_IN_APP } from '../storage/projectFile';
import { extensionOf } from '../storage/store';
import { exportProject, isTauri } from '../storage/tauriStore';
import type { Workspace } from '../storage/workspace';
import { AssignDialog, NoticeBar } from './AssignDialog';
import { withOwnQuestions } from './questionOps';
import { AppContext, readLocal, useApp, useWorkspace, writeLocal, type AppApi, type AssignTarget, type NewPageRequest, type Notice, type Point, type TabRequest } from './context';
import { PageIcon } from './icons';
import { Menu, type MenuEntry } from './Menu';
import { CalendarView } from './CalendarView';
import { ChronicleView } from './ChronicleView';
import { HomeView, QuickTiles } from './Home';
import { LkTabRepair } from './LkTabRepair';
import { LkMapCatchUp } from './LkMapCatchUp';
import { WayfarerImportDialog } from './WayfarerImport';
import { lacksLkMaps } from '../import/legendkeeper';
import { Map as MapIcon } from 'lucide-react';
import { PageView } from './PageView';
import { PlayBar } from './PlayBar';
import { QuestionsDialog } from './QuestionsDialog';
import { SearchDialog } from './SearchDialog';
import { StoryOutlineView } from './StoryOutlineView';
import { newStoryEntries, StoryKindNamesDialog } from './StoryMarks';
import { changeTable, openOnTable, tableNow, watchWorld } from './tableOps';
import { SetupOffer } from './TableSetups';
import { TableTools } from './TableTools';
import { LiveDesk } from './LiveDesk';
import { SaveIndicator } from './SaveIndicator';
import type { DeskView } from '../domain/desk';
import { TableView } from './TableView';
import { TrashDialog } from './TrashDialog';
import { Tree } from './Tree';
import { kindName, STORY_KINDS, storyIcon } from '../domain/story';

export type Theme = 'dark' | 'light';

/** Vorbereiten (Kopfleiste = Menü) oder Leiten (Kopfleiste = Zeit usw.). */
export type Mode = 'prep' | 'play';

/** Ansichten beim Vorbereiten. */
export type PrepView = 'world' | 'calendar' | 'chronicle' | 'outline';

interface Props {
  ws: Workspace;
  theme: Theme;
  onToggleTheme: () => void;
  onLeave: () => void;
}

/** Arbeitsfläche einer geöffneten Kampagne: Baum links, Seite in der Mitte, Seitenleiste rechts. */
export function Shell({ ws, theme, onToggleTheme, onLeave }: Props) {
  const key = `wf2:ui:${ws.store.location}`;
  // Leiten: der Tisch mit einer Ansicht (`LiveDesk`, Vorgabe) oder der klassische Tisch mit Flächen – gemerkt je Kampagne.
  const [classic, setClassic] = useState(() => readLocal(`${key}:classic`, false));
  const classicRef = useRef(classic);
  classicRef.current = classic;
  // Seiten, die der Tisch mit einer Ansicht öffnen soll – der Reihe nach (eine Ankunft öffnet Ziel und Szene).
  const [deskRequests, setDeskRequests] = useState<DeskView[]>([]);
  const takeDeskRequests = useCallback(() => setDeskRequests([]), []);
  const [deskPageId, setDeskPageId] = useState<string | null>(null);
  const [deskTree, setDeskTree] = useState(() => readLocal(`${key}:desk-tree`, false));
  const saved = readLocal<{ current: string | null; expanded: string[]; recent: string[]; templatesOpen: boolean; storyOpen?: boolean; mode?: Mode; view?: PrepView }>(key, {
    current: null,
    expanded: [],
    recent: [],
    templatesOpen: true,
    storyOpen: true,
  });
  const [mode, setMode] = useState<Mode>(saved.mode === 'play' ? 'play' : 'prep');
  const [view, setView] = useState<PrepView>(saved.view === 'calendar' || saved.view === 'chronicle' || saved.view === 'outline' ? saved.view : 'world');
  const [currentId, setCurrentId] = useState<string | null>(saved.current);
  const [expanded, setExpandedState] = useState<Set<string>>(() => new Set(saved.expanded));
  const [recent, setRecent] = useState<string[]>(saved.recent);
  const [templatesOpen, setTemplatesOpen] = useState(saved.templatesOpen);
  const [storyOpen, setStoryOpen] = useState(saved.storyOpen !== false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<AssignTarget | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [newMenu, setNewMenu] = useState<{ at: Point; entries: MenuEntry[] } | null>(null);
  const [kindNamesOpen, setKindNamesOpen] = useState(false);
  const focusTitleFor = useRef<string | null>(null);

  useEffect(() => {
    writeLocal(key, { current: currentId, expanded: [...expanded], recent, templatesOpen, storyOpen, mode, view });
  }, [key, currentId, expanded, recent, templatesOpen, storyOpen, mode, view]);

  const setExpanded = useCallback((fn: (prev: Set<string>) => Set<string>) => setExpandedState((prev) => fn(new Set(prev))), []);

  const expand = useCallback((ids: string[]) => setExpandedState((prev) => (ids.every((i) => prev.has(i)) ? prev : new Set([...prev, ...ids]))), []);

  // Beim Leiten ist „die aktuelle Seite“ die der aktiven Fläche am Tisch (für die Marke im Baum).
  useSyncExternalStore(ws.subscribe, ws.getVersion);
  const tablePanel = mode === 'play' ? activePanel(tableNow(ws)) : null;
  const tablePageId = tablePanel && 'pageId' in tablePanel ? tablePanel.pageId : null;

  // Beim Leiten schreibt die Mitschrift mit, wenn Zeit vergeht oder der Ort wechselt, und die Uhren laufen mit.
  // Wechselt dabei der Ort der Gruppe, bietet der Tisch die dafür gemerkte Aufstellung an.
  const [setupOffer, setSetupOffer] = useState<string | null>(null);
  useEffect(() => {
    if (mode !== 'play') return undefined;
    // Aufstellungen gehören zum klassischen Tisch – nur dort werden sie angeboten.
    const stop = watchWorld(ws, (setup) => setSetupOffer(setup && classicRef.current ? setup.id : null));
    return () => {
      stop();
      setSetupOffer(null);
    };
  }, [ws, mode]);

  const [tabRequest, setTabRequest] = useState<TabRequest | null>(null);
  /** Zeile, an der die Chronik aufgehen soll – gilt, bis die Ansicht wieder wechselt. */
  const [chronicleRequest, setChronicleRequest] = useState<{ entryId: string; n: number } | null>(null);
  const tabSeq = useRef(0);
  const openPage = useCallback<AppApi['openPage']>(
    (id, opts = {}) => {
      // Erst alles Geschriebene übernehmen, dann wechseln.
      flushEditors();
      void ws.flush();
      // Kein Wunsch (weggelassen) ist etwas anderes als „Hauptseite“ (null).
      const wanted = opts.tabId !== undefined;
      const tabId = opts.tabId ?? null;
      const reveal = (pageId: string) => {
        if (opts.reveal !== false) expand(ancestors(ws.tree(), pageId).map((p) => p.id));
      };
      if (mode === 'play') {
        // Am Spieltisch ersetzt nichts etwas: die Seite kommt als Fläche daneben (oder nach vorn, wenn sie schon offen ist).
        if (!id) return;
        if (!classic) {
          setDeskRequests((r) => [...r, { id, tab: wanted ? tabId : null }]);
          setRecent((r) => pushRecent(r, id));
          return;
        }
        const ref = pageRef(id, tabId);
        openOnTable(ws, ref, { activate: true });
        // Ein Verweis-Eintrag mit Zielreiter zeigt ihn auch dann, wenn die Seite schon offen lag.
        if (wanted) {
          changeTable(ws, (t) => {
            const open = findByRef(t, ref);
            return open ? setPageTab(t, open.panel.id, tabId) : t;
          });
        }
        setRecent((r) => pushRecent(r, id));
        reveal(id);
        return;
      }
      setCurrentId(id);
      // Die Nummer läuft immer weiter, sonst gliche eine spätere Anfrage einer schon gesehenen.
      setTabRequest(id && wanted ? { pageId: id, tabId, n: ++tabSeq.current } : null);
      setView('world');
      setChronicleRequest(null);
      if (id) {
        setRecent((r) => pushRecent(r, id));
        reveal(id);
      }
    },
    [ws, expand, mode, classic],
  );

  // Von einer Seite aus zur Zeile der Mitschrift: die Chronik liegt beim Vorbereiten.
  const openChronicle = useCallback<AppApi['openChronicle']>((entryId) => {
    flushEditors();
    setDeskRequests([]);
    setMode('prep');
    setView('chronicle');
    setChronicleRequest(entryId ? { entryId, n: ++tabSeq.current } : null);
  }, []);

  const createPage = useCallback<AppApi['createPage']>(
    ({ parentId, section, templateId, title, open = true, storyKind = null }) => {
      flushEditors();
      const tree = ws.tree();
      // Eine Unterseite steht immer im Bereich ihrer Elternseite (Welt, Geschichte oder Vorlagen).
      const parent = parentId ? tree.get(parentId) : undefined;
      const area = parent && parent.deletedAt === null ? sectionOf(parent) : section;
      const order = orderAfterLast(tree.children(parentId, area));
      const base = { id: makeId(), parentId, order, now: Date.now(), title: title ?? '', isTemplate: area === 'templates', story: area === 'story' };
      const template = templateId ? ws.get(templateId) : undefined;
      // Fragen aus der Vorlage werden eigene Fragen der neuen Seite – sonst hinge jede Seite an derselben Antwort.
      const page: Page = template ? (withOwnQuestions(ws, [pageFromTemplate(template, base, makeId)])[0] as Page) : newPage(base);
      if (template && title === undefined) page.title = '';
      // Die Art gilt nur in der Geschichte.
      if (area === 'story') page.storyKind = storyKind;
      ws.put([page], { immediate: true });
      if (parentId) expand([parentId, ...ancestors(ws.tree(), parentId).map((p) => p.id)]);
      if (open) {
        focusTitleFor.current = page.id;
        openPage(page.id);
      }
      return page;
    },
    [ws, expand, openPage],
  );

  const requestNewPage = useCallback(
    (req: NewPageRequest) => {
      const all = ws.all();
      const templates = all.filter((p) => p.isTemplate && p.deletedAt === null).sort((a, b) => a.title.localeCompare(b.title, 'de'));
      const make = (templateId: string | null) => {
        const page = createPage({ parentId: req.parentId, section: req.section, templateId, title: req.title, open: req.open ?? !req.onCreated, storyKind: req.storyKind ?? null });
        req.onCreated?.(page);
      };
      if (req.section === 'templates' || templates.length === 0) {
        make(null);
        return;
      }
      setNewMenu({
        at: req.at,
        entries: [
          { label: 'Leere Seite', icon: <PageIcon name="file" size={15} />, onSelect: () => make(null) },
          'separator',
          { heading: 'Aus Vorlage' },
          ...templates.map((t) => ({ label: displayTitle(t), icon: <PageIcon name={storyIcon(t)} size={15} />, onSelect: () => make(t.id) })),
        ],
      });
    },
    [ws, createPage],
  );

  const trashPage = useCallback(
    (id: string) => {
      flushEditors();
      const tree = ws.tree();
      const branch = subtree(tree, id).map((p) => p.id);
      const parent = tree.get(id)?.parentId ?? null;
      ws.put(trash(tree, id, Date.now()), { immediate: true });
      if (currentId && branch.includes(currentId)) setCurrentId(parent && ws.get(parent)?.deletedAt === null ? parent : null);
    },
    [ws, currentId],
  );

  const api = useMemo<AppApi>(
    () => ({
      ws,
      playing: mode === 'play',
      currentId: mode === 'play' ? (classic ? tablePageId : deskPageId) : currentId,
      openPage,
      tabRequest,
      openChronicle,
      chronicleRequest,
      createPage,
      requestNewPage,
      trashPage,
      expand,
      showStory: () => setStoryOpen(true),
      openSearch: () => setSearchOpen(true),
      assignPages: (target) => {
        flushEditors();
        setAssignTarget(target);
      },
      notify: setNotice,
      openStoryKindNames: () => {
        flushEditors();
        setKindNamesOpen(true);
      },
      focusTitleFor,
      imageUrl: (file) => ws.store.imageUrl(file),
      saveImageFile: async (file) => ws.store.saveImage(new Uint8Array(await file.arrayBuffer()), extensionOf(file)),
    }),
    [ws, mode, classic, tablePageId, deskPageId, currentId, openPage, tabRequest, openChronicle, chronicleRequest, createPage, requestNewPage, trashPage, expand],
  );

  // Strg+K öffnet die Suche – überall, auch im Text.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        flushEditors();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <AppContext.Provider value={api}>
      <ShellBody
        prepared={currentId ?? undefined}
        classic={classic}
        deskRequests={deskRequests}
        onDeskRequestsTaken={takeDeskRequests}
        onDeskShow={setDeskPageId}
        deskTree={deskTree}
        onToggleDeskTree={() => {
          writeLocal(`${key}:desk-tree`, !deskTree);
          setDeskTree(!deskTree);
        }}
        toggleDesk={() => {
          flushEditors();
          setDeskRequests([]);
          writeLocal(`${key}:classic`, !classic);
          setClassic(!classic);
        }}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onLeave={onLeave}
        expanded={expanded}
        setExpanded={setExpanded}
        templatesOpen={templatesOpen}
        setTemplatesOpen={setTemplatesOpen}
        storyOpen={storyOpen}
        setStoryOpen={setStoryOpen}
        onTrash={() => setTrashOpen(true)}
        mode={mode}
        view={view}
        onView={(v) => {
          flushEditors();
          setView(v);
          setChronicleRequest(null);
        }}
        onToggleMode={() => {
          flushEditors();
          setDeskRequests([]);
          setMode((m) => (m === 'prep' ? 'play' : 'prep'));
        }}
        setupOffer={setupOffer}
        onSetupOfferDone={() => setSetupOffer(null)}
      />
      {searchOpen && <SearchDialog recent={recent} onClose={() => setSearchOpen(false)} />}
      {trashOpen && <TrashDialog onClose={() => setTrashOpen(false)} />}
      {assignTarget && <AssignDialog target={assignTarget} onClose={() => setAssignTarget(null)} />}
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}
      {newMenu && <Menu at={newMenu.at} entries={newMenu.entries} onClose={() => setNewMenu(null)} />}
      {kindNamesOpen && <StoryKindNamesDialog onClose={() => setKindNamesOpen(false)} />}
    </AppContext.Provider>
  );
}

function ShellBody(props: {
  /** Seite, die beim Vorbereiten offen war (der Tisch mit einer Ansicht beginnt mit ihr). */
  prepared?: string;
  classic: boolean;
  deskRequests: DeskView[];
  onDeskRequestsTaken: () => void;
  onDeskShow: (id: string | null) => void;
  /** Am Tisch mit einer Ansicht: steht der Baum (mit Papierkorb und „Mehr“) links daneben? */
  deskTree: boolean;
  onToggleDeskTree: () => void;
  toggleDesk: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  onLeave: () => void;
  expanded: Set<string>;
  setExpanded: (fn: (prev: Set<string>) => Set<string>) => void;
  templatesOpen: boolean;
  setTemplatesOpen: (v: boolean) => void;
  storyOpen: boolean;
  setStoryOpen: (v: boolean) => void;
  onTrash: () => void;
  mode: Mode;
  view: PrepView;
  onView: (v: PrepView) => void;
  onToggleMode: () => void;
  /** Beim Leiten: Aufstellung, die der Tisch nach einem Ortswechsel anbietet. */
  setupOffer: string | null;
  onSetupOfferDone: () => void;
}) {
  const ws = useWorkspace();
  const app = useApp();
  const [leftWidth, setLeftWidth] = useState(() => clampLeftWidth(readLocal(LEFT_WIDTH_KEY, LEFT_WIDTH.default), window.innerWidth));
  useEffect(() => writeLocal(LEFT_WIDTH_KEY, leftWidth), [leftWidth]);
  // Wird das Fenster schmaler, rückt die Leiste nach, damit die Seite Platz behält.
  useEffect(() => {
    const onResize = () => setLeftWidth((w) => clampLeftWidth(w, window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const current = ws.get(app.currentId);
  const page = current && current.deletedAt === null ? current : undefined;
  const trashCount = trashEntries(ws.all()).length;
  const [moreAt, setMoreAt] = useState<Point | null>(null);
  // „+“ bei „Geschichte“: Akt, Kapitel, Szene oder Seite ohne Art.
  const [storyAddAt, setStoryAddAt] = useState<Point | null>(null);
  // Schnelllink: Baum zeigt nur die Unterseiten dieser Seite.
  const [focusId, setFocusId] = useState<string | null>(() => readLocal<string | null>(FOCUS_KEY, null));
  useEffect(() => writeLocal(FOCUS_KEY, focusId), [focusId]);
  const focusPage = focusId ? ws.get(focusId) : undefined;
  const focus = focusPage && focusPage.deletedAt === null && !focusPage.isTemplate ? focusPage : undefined;
  const [repairing, setRepairing] = useState(false);
  const [w1Import, setW1Import] = useState(false);
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [mapCatchUp, setMapCatchUp] = useState<false | 'menu' | 'auto'>(false);
  const exporting = useRef(false);
  /** Ganzes Projekt in eine Datei. Erst alles speichern; die offene Kampagne bleibt unverändert. */
  const exportNow = async () => {
    if (!isTauri()) {
      app.notify({ text: ONLY_IN_APP });
      return;
    }
    if (exporting.current) return;
    exporting.current = true;
    try {
      flushEditors();
      await ws.flush();
      if (ws.hasUnsaved() || ws.saveState === 'error') {
        app.notify({ text: 'Es ist noch nicht alles gespeichert. Bitte gleich noch einmal versuchen.' });
        return;
      }
      const file = await exportProject(exportFileName(ws.store.name, new Date()));
      if (file) app.notify({ text: `Projekt exportiert: ${baseName(file)}` });
    } catch (e) {
      app.notify({ text: `Export gescheitert: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      exporting.current = false;
    }
  };
  // Aus LegendKeeper übernommen, aber noch ohne Karten: einmal von selbst anbieten.
  useEffect(() => {
    let alive = true;
    if (!lacksLkMaps(ws.all())) return;
    void ws.store.loadSetting('lk-maps-asked').then((v) => {
      if (alive && v !== 'never') setMapCatchUp((cur) => cur || 'auto');
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws]);

  useEffect(() => {
    document.title = page ? `${displayTitle(page)} – ${ws.store.name}` : `Weltwerk – ${ws.store.name}`;
  }, [page, ws.store.name]);

  const addRoot = (section: Section, parentId: string | null = null) => (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (section === 'templates') props.setTemplatesOpen(true);
    if (section === 'story') props.setStoryOpen(true);
    app.requestNewPage({ parentId, section, at: { x: r.left, y: r.bottom + 4 } });
  };

  const desk = props.mode === 'play' && !props.classic;
  // Hervorgehoben im Baum ist die offene Seite nur, wenn sie auch in der Mitte steht.
  const showCurrent = props.mode === 'play' || props.view === 'world';
  return (
    <div className={`shell${desk ? ` desk-shell${props.deskTree ? ' desk-tree' : ''}` : ''}`} style={{ '--left-w': `${leftWidth}px` } as React.CSSProperties}>
      <header className={`topbar mode-${props.mode}`}>
        <button type="button" className="project-btn" title={`Zur Projektübersicht
${ws.store.location}`} onClick={props.onLeave}>
          <LayoutGrid size={15} />
          <span className="campaign-name">{ws.store.name}</span>
        </button>
        {props.mode === 'prep' ? (
          <nav className="topnav" aria-label="Ansichten">
            {VIEWS.map(([id, label]) => (
              <button key={id} type="button" className={`topnav-item${props.view === id ? ' active' : ''}`} aria-current={props.view === id ? 'page' : undefined} onClick={() => props.onView(id)}>
                {label}
              </button>
            ))}
          </nav>
        ) : (
          <>
            <PlayBar />
            {props.classic && (
              <button type="button" className="btn" title="Zum Tisch mit einer Ansicht: Ort, Seite oder Karte, Mitschrift" onClick={props.toggleDesk}>
                Neuer Tisch
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className="mode-btn"
          title={props.mode === 'prep' ? 'Zum Leiten am Spieltisch wechseln' : 'Zurück zum Vorbereiten'}
          onClick={props.onToggleMode}
        >
          {props.mode === 'prep' ? <><Swords size={15} /> Leiten</> : <><BookOpen size={15} /> Vorbereiten</>}
        </button>
      </header>
      {(!desk || props.deskTree) && <nav className="left">
        <ResizeHandle width={leftWidth} onChange={setLeftWidth} />
        <button type="button" className="search-trigger" onClick={() => app.openSearch()}>
          <Search size={14} /> <span>Suchen</span> <kbd>{keyLabel('Strg K')}</kbd>
        </button>
        <QuickTiles homeActive={props.mode === 'prep' && props.view === 'world' && !page} focusId={focus ? focus.id : null} onFocus={setFocusId} />
        {props.mode === 'play' && !desk && <TableTools compact />}
        {props.mode === 'play' && !desk && props.setupOffer !== null && <SetupOffer setupId={props.setupOffer} onDone={props.onSetupOfferDone} />}
        <div className="left-scroll">
          {focus ? (
            <div className="section-head focus-head">
              <button type="button" className="focus-title" title={`${displayTitle(focus)} öffnen`} onClick={() => app.openPage(focus.id)}>
                <PageIcon name={storyIcon(focus)} size={14} /> <span>{displayTitle(focus)}</span>
              </button>
              <button type="button" className="icon-btn" title="Neue Unterseite" onClick={addRoot('world', focus.id)}><Plus size={15} /></button>
              <button type="button" className="icon-btn" title="Ganzen Baum zeigen" onClick={() => setFocusId(null)}><X size={15} /></button>
            </div>
          ) : (
            <div className="section-head">
              <span>Seiten</span>
              <button type="button" className="icon-btn" title="Neue Seite" onClick={addRoot('world')}><Plus size={15} /></button>
            </div>
          )}
          <Tree section="world" expanded={props.expanded} setExpanded={props.setExpanded} rootId={focus ? focus.id : null} showCurrent={showCurrent} />
          <div className="section-head">
            <span className="section-toggle-pair">
              <button
                type="button"
                className="section-toggle"
                aria-label={props.storyOpen ? 'Geschichte zuklappen' : 'Geschichte aufklappen'}
                aria-expanded={props.storyOpen}
                onClick={() => props.setStoryOpen(!props.storyOpen)}
              >
                <ChevronRight size={13} className={props.storyOpen ? 'open' : ''} />
              </button>
              <button
                type="button"
                className={`section-name-btn${props.mode === 'prep' && props.view === 'outline' ? ' active' : ''}`}
                title={props.mode === 'prep' ? 'Gliederung der ganzen Geschichte öffnen' : undefined}
                onClick={() => {
                  // Am Spieltisch bleibt alles, wie es ist: dort klappt der Name nur auf und zu.
                  if (props.mode === 'play') props.setStoryOpen(!props.storyOpen);
                  else props.onView('outline');
                }}
              >
                Geschichte
              </button>
            </span>
            <span className="section-tools">
              <button
                type="button"
                className="section-text-btn"
                title="Alle Fragen der Geschichte"
                onClick={() => {
                  flushEditors();
                  setQuestionsOpen(true);
                }}
              >
                Fragen{ws.story.questions.length > 0 ? ` (${ws.story.questions.length})` : ''}
              </button>
              <button
                type="button"
                className="icon-btn"
                title={`Neu in der Geschichte: ${STORY_KINDS.map((k) => kindName(ws.story.kindNames, k)).join(', ')} …`}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  props.setStoryOpen(true);
                  setStoryAddAt({ x: r.left, y: r.bottom + 4 });
                }}
              >
                <Plus size={15} />
              </button>
            </span>
          </div>
          {props.storyOpen && <Tree section="story" expanded={props.expanded} setExpanded={props.setExpanded} showCurrent={showCurrent} />}
          <div className="section-head">
            <button type="button" className="section-toggle" onClick={() => props.setTemplatesOpen(!props.templatesOpen)}>
              <ChevronRight size={13} className={props.templatesOpen ? 'open' : ''} /> Vorlagen
            </button>
            <button type="button" className="icon-btn" title="Neue Vorlage" onClick={addRoot('templates')}><Plus size={15} /></button>
          </div>
          {props.templatesOpen && <Tree section="templates" expanded={props.expanded} setExpanded={props.setExpanded} showCurrent={showCurrent} />}
        </div>
        <div className="left-foot">
          <button type="button" className="foot-btn" onClick={props.onTrash}>
            <Trash size={14} /> Papierkorb{trashCount > 0 ? ` (${trashCount})` : ''}
          </button>
          <SaveIndicator />
          <button
            type="button"
            className="icon-btn"
            title="Mehr"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setMoreAt({ x: r.left, y: r.top - 4 });
            }}
          >
            <Ellipsis size={15} />
          </button>
          <button type="button" className="icon-btn" title={props.theme === 'dark' ? 'Helle Darstellung' : 'Dunkle Darstellung'} onClick={props.onToggleTheme}>
            {props.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </nav>}
      <main className="center">
        {props.mode === 'play' &&
          (desk ? (
            <LiveDesk
              requests={props.deskRequests}
              onRequestsTaken={props.onDeskRequestsTaken}
              initial={props.prepared}
              onShow={props.onDeskShow}
              classic={props.toggleDesk}
              treeOpen={props.deskTree}
              onToggleTree={props.onToggleDeskTree}
              theme={props.theme}
              onToggleTheme={props.onToggleTheme}
            />
          ) : (
            <TableView />
          ))}
        {/* Die Seite des Wikis bleibt beim Leiten ausgeblendet stehen – so steht sie nach dem Abstecher da wie zuvor. */}
        {props.view === 'calendar' ? (
          props.mode === 'play' ? null : <CalendarView />
        ) : props.view === 'chronicle' ? (
          props.mode === 'play' ? null : <ChronicleView />
        ) : props.view === 'outline' ? (
          props.mode === 'play' ? null : <StoryOutlineView />
        ) : page ? (
          <PageView key={page.id} page={page} hidden={props.mode === 'play'} />
        ) : props.mode === 'play' ? null : (
          <HomeView />
        )}
      </main>
      {moreAt && (
        <Menu
          at={moreAt}
          onClose={() => setMoreAt(null)}
          entries={[
            { label: 'Karten aus LegendKeeper nachholen …', icon: <MapIcon size={15} />, onSelect: () => setMapCatchUp('menu') },
            { label: 'Reiter aus LegendKeeper nachholen …', icon: <FileInput size={15} />, onSelect: () => setRepairing(true) },
            { label: 'Mitschrift aus Wayfarer übernehmen …', icon: <History size={15} />, onSelect: () => setW1Import(true) },
            { label: 'Projekt exportieren …', icon: <Download size={15} />, onSelect: () => void exportNow() },
          ]}
        />
      )}
      {storyAddAt && (
        <Menu
          at={storyAddAt}
          onClose={() => setStoryAddAt(null)}
          entries={[...newStoryEntries(app, null, storyAddAt), 'separator', { label: 'Namen der Arten …', onSelect: () => app.openStoryKindNames() }]}
        />
      )}
      {repairing && <LkTabRepair onClose={() => setRepairing(false)} />}
      {w1Import && <WayfarerImportDialog onClose={() => setW1Import(false)} />}
      {questionsOpen && <QuestionsDialog onClose={() => setQuestionsOpen(false)} />}
      {mapCatchUp && (
        <LkMapCatchUp
          auto={mapCatchUp === 'auto'}
          onClose={() => setMapCatchUp(false)}
          onNever={() => {
            void ws.store.saveSetting('lk-maps-asked', 'never');
            setMapCatchUp(false);
          }}
        />
      )}
    </div>
  );
}

const LEFT_WIDTH_KEY = 'wf2:left-width';
const FOCUS_KEY = 'wf2:tree-focus';

const VIEWS: [PrepView, string][] = [
  ['world', 'Welt'],
  ['calendar', 'Kalender'],
  ['chronicle', 'Chronik'],
];

/** Griff am rechten Rand der linken Leiste: ziehen ändert die Breite, Doppelklick stellt sie zurück. */
function ResizeHandle({ width, onChange }: { width: number; onChange: (w: number) => void }) {
  const start = useRef<{ x: number; width: number } | null>(null);
  return (
    <div
      className="left-resize"
      role="separator"
      aria-orientation="vertical"
      title="Ziehen, um die Breite zu ändern – Doppelklick stellt sie zurück"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, width };
        document.body.classList.add('resizing');
      }}
      onPointerMove={(e) => {
        if (start.current) onChange(clampLeftWidth(start.current.width + e.clientX - start.current.x, window.innerWidth));
      }}
      onPointerUp={() => {
        start.current = null;
        document.body.classList.remove('resizing');
      }}
      onLostPointerCapture={() => {
        start.current = null;
        document.body.classList.remove('resizing');
      }}
      onDoubleClick={() => onChange(clampLeftWidth(LEFT_WIDTH.default, window.innerWidth))}
    />
  );
}
