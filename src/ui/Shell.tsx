import { keyLabel } from '../domain/keys';
import { BookOpen, Cast, ChevronRight, Download, Ellipsis, FileInput, FileText, History, LayoutGrid, Library, Moon, Mountain, Plus, RefreshCw, Search, Sun, Swords, Trash, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushEditors } from '../editor/flush';
import { clampLeftWidth, LEFT_WIDTH } from '../domain/layout';
import { displayTitle, makeId, newPage, pageFromTemplate } from '../domain/pages';
import { pushRecent } from '../domain/search';
import { activePanel, blockRef } from '../domain/table';
import { ancestors, orderAfterLast, sectionOf, subtree, trash, trashEntries } from '../domain/tree';
import type { Page, Section, ShelfArea } from '../domain/types';
import { baseName, exportFileName, ONLY_IN_APP } from '../storage/projectFile';
import { extensionOf } from '../storage/store';
import { exportProject, isTauri } from '../storage/tauriStore';
import { ArticleImportDialog } from './ArticleImport';
import { TextExportDialog } from './TextExport';
import type { Workspace } from '../storage/workspace';
import { AssignDialog, NoticeBar } from './AssignDialog';
import { withOwnQuestions } from './questionOps';
import { AppContext, readLocal, useApp, useWorkspace, writeLocal, type AppApi, type AssignTarget, type NewPageRequest, type Notice, type PasteImportRequest, type Point, type TabRequest, type TimelineImportRequest } from './context';
import { PageIcon } from './icons';
import { Menu, type MenuEntry } from './Menu';
import { CalendarView } from './CalendarView';
import { ChronicleView } from './ChronicleView';
import { HomeView, QuickTiles } from './Home';
import { LkTabRepair } from './LkTabRepair';
import { LkMapCatchUp } from './LkMapCatchUp';
import { LkTimelineCatchUp } from './LkTimelineCatchUp';
import { WayfarerImportDialog } from './WayfarerImport';
import { SrdImportDialog } from './SrdImport';
import { PasteRefreshDialog } from './PasteRefresh';
import { RulesHint } from './RulesHint';
import { PlayersDialog } from './Players';
import { useKeepPlayerLink } from './playerLink';
import { useRelief } from './reliefLink';
import { lacksLkMaps, lacksLkTimelines } from '../import/legendkeeper';
import { ClipboardPaste, GanttChart, Map as MapIcon } from 'lucide-react';
import { PasteImportDialog } from './PasteImport';
import { TimelineImportDialog } from './TimelineImport';
import { PageView } from './PageView';
import { PlayBar } from './PlayBar';
import { QuestionsDialog } from './QuestionsDialog';
import { SearchDialog } from './SearchDialog';
import { StoryOutlineView } from './StoryOutlineView';
import { newStoryEntries, StoryKindNamesDialog } from './StoryMarks';
import { openOnTable, tableNow, viewOnTable, watchWorld } from './tableOps';
import { LiveDesk } from './LiveDesk';
import { SaveIndicator } from './SaveIndicator';
import { TrashDialog } from './TrashDialog';
import { Tree } from './Tree';
import { AreaSection } from './AreaSection';
import { flagsFor, isShelfArea, SHELF_AREAS } from '../domain/areas';
import { kindName, STORY_KINDS, storyIcon } from '../domain/story';

export type Theme = 'dark' | 'light';

/** Welche eigenen Bereiche aufgeklappt sind; fehlt ein Bereich, ist er zu. */
type AreasOpen = Partial<Record<ShelfArea, boolean>>;

/** Gemerkte Klappzustände lesen – Unbekanntes fällt still weg. */
function cleanAreasOpen(raw: unknown): AreasOpen {
  const out: AreasOpen = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [k, v] of Object.entries(raw)) if (isShelfArea(k) && v === true) out[k] = true;
  return out;
}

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
  // Am Spieltisch steht der Baum (mit Suche) von sich aus links – die ganze Welt ist jederzeit einen Klick entfernt.
  // Neuer Schlüssel: das „aus“ von 0.1.9 gilt einmal nicht mehr.
  const [deskTree, setDeskTree] = useState(() => readLocal(`${key}:desk-tree2`, true));
  // Den klassischen Tisch gibt es nicht mehr – seine Einstellung fällt weg.
  useEffect(() => {
    localStorage.removeItem(`${key}:classic`);
    localStorage.removeItem(`${key}:desk-tree`);
  }, [key]);
  const saved = readLocal<{
    current: string | null;
    expanded: string[];
    recent: string[];
    templatesOpen: boolean;
    storyOpen?: boolean;
    /** Eigene Bereiche (Gruppe, Bestiarium …): aufgeklappt beim Vorbereiten bzw. am Tisch; fehlt = zu. */
    areasOpen?: AreasOpen;
    areasOpenPlay?: AreasOpen;
    mode?: Mode;
    view?: PrepView;
  }>(key, {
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
  const [areasOpen, setAreasOpen] = useState<AreasOpen>(() => cleanAreasOpen(saved.areasOpen));
  const [areasOpenPlay, setAreasOpenPlay] = useState<AreasOpen>(() => cleanAreasOpen(saved.areasOpenPlay));
  const [searchOpen, setSearchOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<AssignTarget | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [newMenu, setNewMenu] = useState<{ at: Point; entries: MenuEntry[] } | null>(null);
  const [kindNamesOpen, setKindNamesOpen] = useState(false);
  /** „Aus Text übernehmen …“: offen mit Ziel-Vorschlag und schon Eingefügtem; danach ggf. „Spieler am Tisch“. */
  const [pasteImport, setPasteImport] = useState<PasteImportRequest | null>(null);
  const [timelineImport, setTimelineImport] = useState<TimelineImportRequest | null>(null);
  const [pastePlayers, setPastePlayers] = useState(false);
  const [pasteRefresh, setPasteRefresh] = useState(false);
  const focusTitleFor = useRef<string | null>(null);

  useEffect(() => {
    writeLocal(key, { current: currentId, expanded: [...expanded], recent, templatesOpen, storyOpen, areasOpen, areasOpenPlay, mode, view });
  }, [key, currentId, expanded, recent, templatesOpen, storyOpen, areasOpen, areasOpenPlay, mode, view]);

  /** Bereich auf- oder zuklappen – beim Vorbereiten und am Tisch getrennt gemerkt. */
  const setAreaOpen = useCallback(
    (area: ShelfArea, open: boolean) => (mode === 'play' ? setAreasOpenPlay : setAreasOpen)((cur) => (cur[area] === open ? cur : { ...cur, [area]: open })),
    [mode],
  );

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
    // Nur ein Angebot: geladen wird eine Aufstellung nie von allein.
    const stop = watchWorld(ws, (setup) => setSetupOffer(setup ? setup.id : null));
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
        // Am Spieltisch heißt Öffnen nur ansehen: die Seite kommt in die Vorschau (oder nach vorn, wenn sie schon offen
        // ist), eine Karte als eigene Fläche. Ort der Gruppe und aktive Szene bleiben, wie sie sind.
        if (!id || !viewOnTable(ws, id, opts)) return;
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
    [ws, expand, mode],
  );

  // Von einer Seite aus zur Zeile der Mitschrift: die Chronik liegt beim Vorbereiten.
  const openChronicle = useCallback<AppApi['openChronicle']>((entryId) => {
    flushEditors();
    setMode('prep');
    setView('chronicle');
    setChronicleRequest(entryId ? { entryId, n: ++tabSeq.current } : null);
  }, []);

  const createPage = useCallback<AppApi['createPage']>(
    ({ parentId, section, templateId, title, open = true, storyKind = null }) => {
      flushEditors();
      const tree = ws.tree();
      // Eine Unterseite steht immer im Bereich ihrer Elternseite (Welt, Geschichte, Vorlagen, Bestiarium …).
      const parent = parentId ? tree.get(parentId) : undefined;
      const area = parent && parent.deletedAt === null ? sectionOf(parent) : section;
      const order = orderAfterLast(tree.children(parentId, area));
      const base = { id: makeId(), parentId, order, now: Date.now(), title: title ?? '', ...flagsFor(area) };
      const template = templateId ? ws.get(templateId) : undefined;
      // Fragen aus der Vorlage werden eigene Fragen der neuen Seite – sonst hinge jede Seite an derselben Antwort.
      const page: Page = template ? (withOwnQuestions(ws, [pageFromTemplate(template, base, makeId)])[0] as Page) : newPage(base);
      if (template && title === undefined) page.title = '';
      // Die Art gilt nur in der Geschichte.
      if (area === 'story') page.storyKind = storyKind;
      ws.put([page], { immediate: true });
      if (parentId) expand([parentId, ...ancestors(ws.tree(), parentId).map((p) => p.id)]);
      // Auch ohne Öffnen (etwa ein Wesen aus der Begegnung) zeigt sich die neue Seite im Baum.
      if (isShelfArea(area)) setAreaOpen(area, true);
      if (open) {
        focusTitleFor.current = page.id;
        // Am Tisch wird eine eben angelegte Seite behalten, nicht beim nächsten Nachschlagen ersetzt.
        openPage(page.id, { keep: true });
      }
      return page;
    },
    [ws, expand, openPage, setAreaOpen],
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
      ...(mode === 'play'
        ? {
            openBlockPanel: (pageId: string, blockId: string) => {
              flushEditors();
              openOnTable(ws, blockRef(pageId, blockId), { activate: true });
            },
          }
        : {}),
      currentId: mode === 'play' ? tablePageId : currentId,
      openPage,
      tabRequest,
      openChronicle,
      openCalendar: () => {
        flushEditors();
        setMode('prep');
        setView('calendar');
      },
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
      notify: (next) => setNotice((cur) => (next.soft && cur && !cur.soft && (cur.undo || cur.action) ? cur : next)),
      openPasteImport: (req) => {
        flushEditors();
        setPasteImport(req ?? {});
      },
      openTimelineImport: (req) => {
        flushEditors();
        setTimelineImport(req ?? {});
      },
      openPasteRefresh: () => {
        flushEditors();
        setPasteRefresh(true);
      },
      openStoryKindNames: () => {
        flushEditors();
        setKindNamesOpen(true);
      },
      focusTitleFor,
      imageUrl: (file) => ws.store.imageUrl(file),
      saveImageFile: async (file) => ws.store.saveImage(new Uint8Array(await file.arrayBuffer()), extensionOf(file)),
    }),
    [ws, mode, tablePageId, currentId, openPage, tabRequest, openChronicle, chronicleRequest, createPage, requestNewPage, trashPage, expand],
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
        deskTree={deskTree}
        onToggleDeskTree={() => {
          writeLocal(`${key}:desk-tree2`, !deskTree);
          setDeskTree(!deskTree);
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
        areasOpen={mode === 'play' ? areasOpenPlay : areasOpen}
        setAreaOpen={setAreaOpen}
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
      {pasteImport && (
        <PasteImportDialog
          onClose={() => setPasteImport(null)}
          {...(pasteImport.near ? { near: pasteImport.near } : {})}
          {...(pasteImport.initial ? { initial: pasteImport.initial } : {})}
          onOpenPlayers={() => setPastePlayers(true)}
        />
      )}
      {timelineImport && <TimelineImportDialog request={timelineImport} onClose={() => setTimelineImport(null)} />}
      {pasteRefresh && <PasteRefreshDialog onClose={() => setPasteRefresh(false)} />}
      {pastePlayers && <PlayersDialog onClose={() => setPastePlayers(false)} />}
    </AppContext.Provider>
  );
}

function ShellBody(props: {
  /** Seite, die beim Vorbereiten offen war (ein Tisch, auf dem noch nie etwas lag, beginnt mit ihr). */
  prepared?: string;
  /** Am Spieltisch: steht der Baum (mit Suche, Papierkorb und „Mehr“) links daneben? */
  deskTree: boolean;
  onToggleDeskTree: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  onLeave: () => void;
  expanded: Set<string>;
  setExpanded: (fn: (prev: Set<string>) => Set<string>) => void;
  templatesOpen: boolean;
  setTemplatesOpen: (v: boolean) => void;
  storyOpen: boolean;
  setStoryOpen: (v: boolean) => void;
  /** Eigene Bereiche, die gerade aufgeklappt sind (je Modus). */
  areasOpen: AreasOpen;
  setAreaOpen: (area: ShelfArea, open: boolean) => void;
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
  const [srdImport, setSrdImport] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  useKeepPlayerLink(ws);
  const relief = useRelief(ws, app);
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [mapCatchUp, setMapCatchUp] = useState<false | 'menu' | 'auto'>(false);
  const [timelineCatchUp, setTimelineCatchUp] = useState<false | 'menu' | 'auto'>(false);
  const [textExport, setTextExport] = useState(false);
  const [articleImport, setArticleImport] = useState(false);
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
      // „Später“ gilt für den Tag, „Nie mehr fragen“ für immer.
      if (alive && v !== 'never' && v !== `later:${localDay()}`) setMapCatchUp((cur) => cur || 'auto');
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws]);
  // Aus LegendKeeper übernommen, aber noch ohne Zeitleisten: ebenso einmal anbieten – nach den Karten, nie zugleich.
  useEffect(() => {
    let alive = true;
    if (lacksLkMaps(ws.all()) || !lacksLkTimelines(ws.all())) return;
    void ws.store.loadSetting('lk-timelines-asked').then((v) => {
      if (alive && v !== 'never' && v !== `later:${localDay()}`) setTimelineCatchUp((cur) => cur || 'auto');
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
    if (isShelfArea(section)) props.setAreaOpen(section, true);
    app.requestNewPage({ parentId, section, at: { x: r.left, y: r.bottom + 4 } });
  };

  const desk = props.mode === 'play';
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
          <PlayBar />
        )}
        <button
          type="button"
          className={`relief-btn ${relief.state}`}
          aria-label="RELIEF"
          title={relief.state === 'connected' ? 'RELIEF ist verbunden' : 'Die Welt in RELIEF öffnen'}
          onClick={relief.open}
        >
          <Mountain size={15} /> {props.mode === 'prep' && 'RELIEF'}
        </button>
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
          {SHELF_AREAS.map((area) => (
            <AreaSection
              key={area}
              area={area}
              open={props.areasOpen[area] === true}
              setOpen={(open) => props.setAreaOpen(area, open)}
              playing={desk}
              onAdd={addRoot(area)}
              onImportRules={area === 'rules' ? () => setSrdImport(true) : undefined}
              expanded={props.expanded}
              setExpanded={props.setExpanded}
              showCurrent={showCurrent}
            />
          ))}
          <div className="section-head">
            <button type="button" className="section-toggle" onClick={() => props.setTemplatesOpen(!props.templatesOpen)}>
              <ChevronRight size={13} className={props.templatesOpen ? 'open' : ''} /> Vorlagen
            </button>
            <button type="button" className="icon-btn" title="Neue Vorlage" onClick={addRoot('templates')}><Plus size={15} /></button>
          </div>
          {props.templatesOpen && <Tree section="templates" expanded={props.expanded} setExpanded={props.setExpanded} showCurrent={showCurrent} />}
        </div>
        <RulesHint preparing={props.mode === 'prep'} />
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
        {desk && (
          <LiveDesk
            initial={props.prepared}
            setupOffer={props.setupOffer}
            onSetupOfferDone={props.onSetupOfferDone}
            treeOpen={props.deskTree}
            onToggleTree={props.onToggleDeskTree}
            theme={props.theme}
            onToggleTheme={props.onToggleTheme}
          />
        )}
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
            { label: 'Spieler am Tisch …', note: 'Einladen, Regelwerk an die Spieler geben', icon: <Cast size={15} />, onSelect: () => setPlayersOpen(true) },
            { label: 'Andere RELIEF-Datei öffnen …', note: 'Etwa nach einem Update von RELIEF', icon: <Mountain size={15} />, onSelect: relief.pick },
            'separator',
            { label: 'Karten aus LegendKeeper nachholen …', icon: <MapIcon size={15} />, onSelect: () => setMapCatchUp('menu') },
            { label: 'Zeitleisten aus LegendKeeper nachholen …', icon: <GanttChart size={15} />, onSelect: () => setTimelineCatchUp('menu') },
            { label: 'Reiter aus LegendKeeper nachholen …', icon: <FileInput size={15} />, onSelect: () => setRepairing(true) },
            { label: 'Mitschrift aus Wayfarer übernehmen …', icon: <History size={15} />, onSelect: () => setW1Import(true) },
            { label: 'Regelwerk übernehmen … (SRD 5.2.1, 5E-kompatibel)', icon: <Library size={15} />, onSelect: () => setSrdImport(true) },
            { label: 'Aus Text übernehmen …', note: 'Kopierten Regeltext als neue Seiten anlegen', icon: <ClipboardPaste size={15} />, onSelect: () => app.openPasteImport?.() },
            { label: 'Regeln auffrischen …', note: 'Ältere Regelseiten rechnen lassen, was Weltwerk heute kann – dein Text bleibt', icon: <RefreshCw size={15} />, onSelect: () => app.openPasteRefresh?.() },
            { label: 'Zeitleiste importieren …', note: 'Eine Zeitleiste von Claude (JSON oder ZIP mit Bildern) mit Karten und Seiten', icon: <GanttChart size={15} />, onSelect: () => app.openTimelineImport?.() },
            { label: 'Dateien importieren …', note: 'Artikel (Markdown) und Statblocks (JSON) als neue Seiten', icon: <FileInput size={15} />, onSelect: () => setArticleImport(true) },
            { label: 'Projekt exportieren …', note: 'Sicherung mit allem, auch Bildern – zum Wiederöffnen', icon: <Download size={15} />, onSelect: () => void exportNow() },
            { label: 'Als Text exportieren …', note: 'Eine lesbare Datei, zum Beispiel für Claude', icon: <FileText size={15} />, onSelect: () => setTextExport(true) },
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
      {articleImport && <ArticleImportDialog onClose={() => setArticleImport(false)} />}
      {textExport && <TextExportDialog onClose={() => setTextExport(false)} />}
      {repairing && <LkTabRepair onClose={() => setRepairing(false)} />}
      {w1Import && <WayfarerImportDialog onClose={() => setW1Import(false)} />}
      {srdImport && <SrdImportDialog onClose={() => setSrdImport(false)} />}
      {playersOpen && <PlayersDialog onClose={() => setPlayersOpen(false)} />}
      {questionsOpen && <QuestionsDialog onClose={() => setQuestionsOpen(false)} />}
      {/* Von selbst nie über den laufenden Tisch – das Angebot wartet bis zum Vorbereiten. */}
      {mapCatchUp && !(mapCatchUp === 'auto' && props.mode === 'play') && (
        <LkMapCatchUp
          auto={mapCatchUp === 'auto'}
          onClose={() => {
            if (mapCatchUp === 'auto') void ws.store.saveSetting('lk-maps-asked', `later:${localDay()}`);
            setMapCatchUp(false);
          }}
          onNever={() => {
            void ws.store.saveSetting('lk-maps-asked', 'never');
            setMapCatchUp(false);
          }}
        />
      )}
      {timelineCatchUp && !(timelineCatchUp === 'auto' && (props.mode === 'play' || mapCatchUp !== false)) && (
        <LkTimelineCatchUp
          auto={timelineCatchUp === 'auto'}
          onClose={() => {
            if (timelineCatchUp === 'auto') void ws.store.saveSetting('lk-timelines-asked', `later:${localDay()}`);
            setTimelineCatchUp(false);
          }}
          onNever={() => {
            void ws.store.saveSetting('lk-timelines-asked', 'never');
            setTimelineCatchUp(false);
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

/** Heutiger Tag auf diesem Rechner, z. B. „2026-12-15“ – für „Später“ beim Angebot der LegendKeeper-Karten. */
function localDay(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
