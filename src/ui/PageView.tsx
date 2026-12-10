import { ArrowUpRight, AtSign, CalendarPlus, FileStack, ImagePlus, ListChecks, MoveVertical, PanelRight, Replace, Shapes, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pickImageFile } from '../editor/commands';
import { PageEditor } from '../editor/Editor';
import { dayIndexOf } from '../domain/calendar';
import { newEvent, type WorldEvent } from '../domain/events';
import { mentionedIn } from '../domain/links';
import { clearLiveKinds, impliedKindIds, kindOptions, removeKind } from '../domain/kinds';
import { aliasesText, displayTitle, fillFromTemplate, isBlankPage, kindsOf, makeId, parseAliases, setAliases, validTab } from '../domain/pages';
import { placesOf, placeText } from '../domain/placements';
import { ancestors, sectionOf, type TreeIndex } from '../domain/tree';
import { playStateLabel, storyOutline, summaryText } from '../domain/story';
import type { Page } from '../domain/types';
import { withOwnQuestions } from './questionOps';
import { assignKind } from './AssignDialog';
import { readLocal, useApp, useWorkspace, writeLocal, type Point } from './context';
import { IconPicker } from './IconPicker';
import { EventDialog } from './EventDialog';
import { PageIcon } from './icons';
import { PageEvents } from './PageEvents';
import { PageLog } from './ChronicleView';
import { linesOfPage } from '../domain/sessionLog';
import { Menu, type MenuEntry } from './Menu';
import { PageTabs } from './PageTabs';
import { PlacesDialog } from './PlacesDialog';
import { Sidebar } from './Sidebar';
import { ForkMark, PlayMark, storyMenuEntries } from './StoryMarks';
import { TemplateSyncButton } from './TemplateSync';
import { MapView, type MapFocusRequest } from './MapView';
import { MapList } from './MapList';
import { MapSide } from './MapSide';
import { useMapTravel } from './MapTravel';
import { firstMapTab, objectById } from '../domain/map';
import { useMapHistory } from './useMapHistory';
import { flushEditors } from '../editor/flush';

/**
 * `hidden`: Beim Leiten liegt der Spieltisch in der Mitte; die Seite bleibt dahinter stehen (Reiter, Rollstelle,
 * Auswahl und Rückgängig der Karte), damit sie nach dem Abstecher unverändert dasteht. Ihre Textfelder
 * ruhen solange – am Tisch kann dieselbe Seite geschrieben werden, und zurück im Wiki zeigt ein frisches
 * Textfeld den Stand von dann.
 */
export function PageView({ page, hidden = false }: { page: Page; hidden?: boolean }) {
  const app = useApp();
  const ws = useWorkspace();
  const scroller = useRef<HTMLDivElement>(null);
  const scrolled = useRef(0);
  // Zurück aus dem Leiten: die Seite steht wieder an der Stelle, an der sie verlassen wurde.
  // Das Textfeld füllt sich erst kurz nach dem Einblenden; bis dahin wird die Stelle nachgestellt.
  const restoring = useRef(false);
  useLayoutEffect(() => {
    const el = scroller.current;
    const want = scrolled.current;
    if (hidden || !el || want <= 0) return undefined;
    restoring.current = true;
    let tries = 0;
    let frame = 0;
    const apply = () => {
      el.scrollTop = want;
      if (Math.abs(el.scrollTop - want) > 1 && tries++ < 30) frame = requestAnimationFrame(apply);
      else restoring.current = false;
    };
    apply();
    return () => {
      cancelAnimationFrame(frame);
      restoring.current = false;
    };
  }, [hidden]);
  const [iconAt, setIconAt] = useState<Point | null>(null);
  const [eventOpen, setEventOpen] = useState<WorldEvent | null>(null);
  /** Neues Ereignis zu dieser Seite: heute, mit der Seite verbunden. Ohne Kalender nur ein Hinweis. */
  const addEvent = () => {
    if (!ws.world.calendar) return app.notify({ text: 'Ereignisse brauchen einen Kalender. Lege ihn oben unter „Kalender“ an.' });
    setEventOpen(newEvent(makeId(), dayIndexOf(ws.world.now), { pageId: page.id }));
  };
  const [kindAt, setKindAt] = useState<Point | null>(null);
  // Seiten der Geschichte: Spielstand und Wahl der Unterseiten.
  const isStory = sectionOf(page) === 'story';
  const [playAt, setPlayAt] = useState<Point | null>(null);
  // Eine komplett leere Seite bietet an, sie aus einer Vorlage zu füllen.
  const [fillAt, setFillAt] = useState<Point | null>(null);
  const [editorRev, setEditorRev] = useState(0);
  const blank = isBlankPage(page);
  const templates = blank ? ws.all().filter((p) => p.isTemplate && p.deletedAt === null).sort((a, b) => a.title.localeCompare(b.title, 'de')) : [];
  const fillFrom = (template: Page) => {
    flushEditors();
    const before = ws.get(page.id);
    if (!before || !isBlankPage(before)) return;
    // Fragen aus der Vorlage werden eigene Fragen dieser Seite.
    const filled = ws.update(page.id, (p) => {
      const next = fillFromTemplate(p, template, makeId, Date.now());
      return next === p ? p : (withOwnQuestions(ws, [next])[0] as Page);
    }, { immediate: true });
    const same = (p: Page) => JSON.stringify([p.content, p.tabs, p.blocks, p.banner, p.kindIds]);
    setEditorRev((n) => n + 1);
    app.notify({
      text: `Die Seite ist jetzt aus der Vorlage „${displayTitle(template)}“ gefüllt.`,
      undo: () => {
        flushEditors();
        const cur = ws.get(page.id);
        // Seither weitergeschrieben? Dann bleibt alles stehen – es geht nie Text verloren.
        if (!cur || !filled || same(cur) !== same(filled)) return app.notify({ text: 'Die Seite wurde seither geändert. Es wurde nichts zurückgenommen.' });
        ws.update(page.id, (p) => ({ ...before, title: p.title, parentId: p.parentId, order: p.order, aliases: p.aliases, placements: p.placements }), { immediate: true });
        setEditorRev((n) => n + 1);
      },
    });
  };
  // Eine Seite mit Karte öffnet auf ihrer Karte; der Text steht dann rechts daneben.
  // Ein Verweis-Eintrag mit Zielreiter öffnet gleich diesen Reiter.
  const [tabState, setTabState] = useState<string | null>(() => (app.tabRequest?.pageId === page.id ? app.tabRequest.tabId : firstMapTab(page)));
  const [aliasEdit, setAliasEdit] = useState(false);
  const [placesOpen, setPlacesOpen] = useState(false);
  // Auswahl auf der Karte: Kennungen von Pins, Formen und Beschriftungen.
  const [mapSelection, setMapSelection] = useState<string[]>([]);
  const [mapZoom, setMapZoom] = useState(0);
  const [mapListOpen, setMapListOpen] = useState(() => readLocal<boolean>('wf2:map-list-open', false));
  const [mapFocus, setMapFocus] = useState<MapFocusRequest | null>(null);
  const toggleMapList = () => {
    writeLocal('wf2:map-list-open', !mapListOpen);
    setMapListOpen(!mapListOpen);
  };
  /** Aus der Liste: Objekt wählen und die Karte dorthin bewegen. */
  const focusOnMap = (id: string) => {
    if (travelTool) travel.setTool('select');
    setMapSelection([id]);
    setMapFocus((cur) => ({ id, n: (cur?.n ?? 0) + 1 }));
  };
  const setTab = (id: string | null) => {
    // Ein Werkzeug oder eine angefangene Messung gilt nur für diesen Besuch des Reiters.
    travel.rest();
    setMapSelection([]);
    setTabState(id);
  };
  // Dieselbe Seite ist schon offen und ein Verweis-Eintrag zeigt auf einen anderen Reiter.
  const tabRequest = app.tabRequest;
  const seenRequest = useRef(tabRequest?.pageId === page.id ? tabRequest.n : 0);
  useEffect(() => {
    if (!tabRequest || tabRequest.pageId !== page.id || tabRequest.n === seenRequest.current) return;
    seenRequest.current = tabRequest.n;
    setTab(tabRequest.tabId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabRequest, page.id]);
  const tab = validTab(page, tabState);
  const mapTab = page.tabs.find((t) => t.id === tab && t.map !== undefined);
  // Alle Kartenänderungen laufen hierdurch (sofort gespeichert, mit Rückgängig für diesen Besuch).
  const mapHistory = useMapHistory(ws, page.id, mapTab?.id ?? null);
  const currentMap = mapTab?.map;
  // Was es nicht mehr gibt (gelöscht, rückgängig gemacht), ist auch nicht mehr gewählt.
  const selection = useMemo(() => {
    if (!currentMap) return mapSelection;
    const kept = mapSelection.filter((id) => objectById(currentMap, id) !== null);
    return kept.length === mapSelection.length ? mapSelection : kept;
  }, [mapSelection, currentMap]);
  // Messen und Reisen: Werkzeug, Strecke und Route teilen sich Karte und rechte Fläche.
  const travel = useMapTravel(currentMap, `${page.id}:${mapTab?.id ?? ''}`);
  const travelTool = travel.tool === 'measure' || travel.tool === 'route';
  /** Strg+Z / Strg+Y: springt die Gruppenmarke dabei über die letzte Reise, gehen Zeit und Ort mit. */
  const mapStep = (step: () => boolean) => () => {
    const party = () => ws.get(page.id)?.tabs.find((t) => t.id === mapTab?.id)?.map?.party ?? null;
    const before = party();
    if (step()) travel.afterHistoryStep(before, party());
  };
  /** Aus der Liste gewählt: das gilt dem Objekt, nicht mehr dem Messen oder der Route. */
  const selectFromList = (ids: string[]) => {
    if (travelTool && ids.length > 0) travel.setTool('select');
    setMapSelection(ids);
  };
  const [mapSideOpen, setMapSideOpen] = useState(() => readLocal<boolean>('wf2:map-side-open', true));
  const [mapSideWidth, setMapSideWidth] = useState(() => readLocal<number>('wf2:map-side-width', 420));
  const openFromMap = (id: string) => {
    flushEditors();
    app.openPage(id);
  };
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = mapSideWidth;
    let w = startW;
    const move = (ev: PointerEvent) => {
      w = Math.min(Math.max(280, startW + startX - ev.clientX), Math.max(280, window.innerWidth - 560));
      setMapSideWidth(w);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      writeLocal('wf2:map-side-width', w);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const kinds = kindsOf(page, (id) => ws.get(id));
  const openKindMenu = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    setKindAt({ x: r.left, y: r.bottom + 4 });
  };
  const path = ancestors(ws.tree(), page.id).reverse();
  const places = placesOf(page, (id) => ws.get(id));
  const [sideOpen, setSideOpen] = useState(() => readLocal<boolean>('wf2:side-open', true));
  const toggleSide = () => {
    if (mapTab) {
      writeLocal('wf2:map-side-open', !mapSideOpen);
      setMapSideOpen(!mapSideOpen);
      return;
    }
    writeLocal('wf2:side-open', !sideOpen);
    setSideOpen(!sideOpen);
  };
  const sideShown = mapTab ? mapSideOpen : sideOpen;

  const addBanner = async () => {
    const f = await pickImageFile();
    if (!f) return;
    const file = await app.saveImageFile(f);
    ws.update(page.id, (p) => ({ ...p, banner: { file, offsetY: p.banner?.offsetY ?? 50 } }), { immediate: true });
  };

  return (
    <div
      ref={scroller}
      className={`page-scroll${mapTab ? ' map-mode' : ''}`}
      hidden={hidden}
      onScroll={(e) => {
        // Ausgeblendet hat die Fläche keine Rollstelle; gemerkt wird nur, was zu sehen war.
        if (e.target === e.currentTarget && e.currentTarget.clientHeight > 0 && !restoring.current) scrolled.current = e.currentTarget.scrollTop;
      }}
    >
      {page.banner && !mapTab && <BannerView page={page} onReplace={addBanner} />}
      <header className={`page-head${page.banner && !mapTab ? ' has-banner' : ''}`}>
        <div className="page-top">
          <Crumbs path={path} />
          {page.isTemplate && <span className="badge">Vorlage</span>}
          {page.isTemplate && (
            <button type="button" className="ghost-btn" title="Vielen Seiten auf einmal diese Art geben" onClick={() => app.assignPages({ kindId: page.id })}>
              <ListChecks size={14} /> Seiten zuweisen …
            </button>
          )}
          {page.isTemplate && <TemplateSyncButton template={page} />}
          {isStory && (
            <button
              type="button"
              className={`ghost-btn play-state-btn${page.playState ? ` is-${page.playState}` : ''}`}
              title="Spielstand dieser Seite der Geschichte"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setPlayAt({ x: r.left, y: r.bottom + 4 });
              }}
            >
              <PlayMark state={page.playState} size={13} /> {playStateLabel(page.playState)}
              {page.branching && ws.tree().children(page.id, 'story').length > 0 && <span className="play-state-note">· freie Wahl</span>}
            </button>
          )}
          {kinds.length > 0 && (
            <span className="kind-chips">
              {kinds.map((k) => (
                <button key={k.id} type="button" className="kind-chip" title="Arten dieser Seite ändern" onClick={openKindMenu}>
                  <PageIcon name={k.icon} size={13} /> {displayTitle(k)}
                </button>
              ))}
            </span>
          )}
          <div className="page-adders">
            {!page.isTemplate && kinds.length === 0 && (
              <button type="button" className="ghost-btn" title="Dieser Seite eine oder mehrere Arten geben" onClick={openKindMenu}>
                <Shapes size={14} /> Art
              </button>
            )}
            {!page.isTemplate && page.aliases.length === 0 && !aliasEdit && (
              <button type="button" className="ghost-btn" title="Weitere Namen, unter denen Suche und „@“ diese Seite finden" onClick={() => setAliasEdit(true)}>
                <AtSign size={14} /> Zweitname
              </button>
            )}
            {!page.isTemplate && !isStory && places.length === 0 && (
              <button type="button" className="ghost-btn" title="Diese Seite zusätzlich unter einer anderen Seite im Baum zeigen – dieselbe Seite, keine Kopie" onClick={() => setPlacesOpen(true)}>
                <ArrowUpRight size={14} /> Auch unter
              </button>
            )}
            {!page.isTemplate && (
              <button type="button" className="ghost-btn" title="Ein Ereignis im Kalender anlegen, das zu dieser Seite gehört" onClick={addEvent}>
                <CalendarPlus size={14} /> Ereignis
              </button>
            )}
            {!page.banner && (
              <button type="button" className="ghost-btn" onClick={() => void addBanner()}>
                <ImagePlus size={14} /> Banner
              </button>
            )}
          </div>
          <button type="button" className={`icon-btn side-toggle${sideShown ? ' on' : ''}`} title={mapTab ? (sideShown ? 'Text ausblenden' : 'Text zeigen') : sideShown ? 'Seitenleiste ausblenden' : 'Seitenleiste zeigen'} onClick={toggleSide}>
            <PanelRight size={16} />
          </button>
        </div>
        <div className="title-row">
          <button
            type="button"
            className="title-icon"
            title="Symbol ändern"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setIconAt({ x: r.left, y: r.bottom + 6 });
            }}
          >
            <PageIcon name={page.icon} size={30} strokeWidth={2.25} />
          </button>
          <TitleInput page={page} compact={mapTab !== undefined} />
        </div>
        {!page.isTemplate && (page.aliases.length > 0 || aliasEdit || places.length > 0) && (
          <div className="page-also">
            {aliasEdit ? (
              <AliasInput page={page} onClose={() => setAliasEdit(false)} />
            ) : (
              page.aliases.length > 0 && (
                <button type="button" className="also-item" title="Zweitnamen ändern – Suche und „@“ finden die Seite auch darüber" onClick={() => setAliasEdit(true)}>
                  <span className="also-label">auch:</span> {aliasesText(page)}
                </button>
              )
            )}
            {places.length > 0 && (
              <span className="also-places">
                <span className="also-label"><ArrowUpRight size={12} /> erscheint auch unter</span>
                {places.map((e) => (
                  <button key={e.placement.id} type="button" className="also-item" title={`${displayTitle(e.parent)} öffnen`} onClick={() => app.openPage(e.parent.id)}>
                    {placeText(e)}
                  </button>
                ))}
                <button type="button" className="also-item also-edit" title="Stellen ändern, hinzufügen oder entfernen" onClick={() => setPlacesOpen(true)}>
                  ändern
                </button>
              </span>
            )}
          </div>
        )}
        <PageTabs page={page} current={tab} onSelect={setTab} />
      </header>
      {mapTab?.map ? (
        <div className="map-layout">
          {mapListOpen && mapTab.map.file !== null && (
            <MapList key={`list:${mapTab.id}`} map={mapTab.map} selection={selection} onSelect={selectFromList} onFocus={focusOnMap} commit={mapHistory.commit} onClose={toggleMapList} />
          )}
          <MapView
            key={mapTab.id}
            map={mapTab.map}
            selection={selection}
            onSelect={setMapSelection}
            onOpen={openFromMap}
            commit={mapHistory.commit}
            onUndo={mapStep(mapHistory.undo)}
            onRedo={mapStep(mapHistory.redo)}
            onZoomFraction={setMapZoom}
            listOpen={mapListOpen}
            onToggleList={toggleMapList}
            focusRequest={mapFocus}
            travel={travel}
            keysActive={!hidden}
          />
          {!hidden && (mapSideOpen || travelTool) && (
            <>
              <div className="map-resizer" title="Breite ziehen" onPointerDown={startResize} />
              <aside className="map-side" style={{ width: mapSideWidth }}>
                <MapSide page={page} tabId={mapTab.id} map={mapTab.map} selection={selection} onSelect={setMapSelection} onOpen={openFromMap} commit={mapHistory.commit} zoomFraction={mapZoom} travel={travel} />
              </aside>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="page-layout">
            <article className="page-main">
              {blank && templates.length > 0 && (
                <button
                  type="button"
                  className="ghost-btn blank-offer"
                  title="Diese leere Seite aus einer deiner Vorlagen füllen"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setFillAt({ x: r.left, y: r.bottom + 4 });
                  }}
                >
                  <FileStack size={14} /> Vorlage wählen
                </button>
              )}
              {!hidden && <PageEditor key={`${page.id}:${tab ?? 'main'}:${editorRev}`} page={page} tabId={tab} />}
              {isStory && <StoryContents page={page} />}
              <MentionedIn page={page} />
              {!page.isTemplate && <PageEvents page={page} onOpen={setEventOpen} onAdd={addEvent} />}
              {!page.isTemplate && <PageLogSection page={page} />}
            </article>
            {sideOpen && (
              <aside className="page-side">
                <Sidebar page={page} />
              </aside>
            )}
          </div>
          {!hidden && <Outline key={`${page.id}:${tab ?? 'main'}`} />}
        </>
      )}
      {playAt && <Menu at={playAt} entries={storyMenuEntries(app, page, ws.tree().children(page.id, 'story').length > 0)} onClose={() => setPlayAt(null)} />}
      {kindAt && (
        <Menu
          at={kindAt}
          entries={kindEntries(page, ws.tree(), (kindId) => {
            // Ankreuzen bringt fehlende Felder der Seitenleiste mit (zurücknehmbar); Abwählen lässt alles stehen.
            if (kindId === null) ws.update(page.id, (p) => clearLiveKinds(p, (id) => ws.get(id)), { immediate: true });
            else if (page.kindIds.includes(kindId)) ws.update(page.id, (p) => removeKind(p, kindId), { immediate: true });
            else assignKind(app, kindId, [page.id]);
          })}
          onClose={() => setKindAt(null)}
        />
      )}
      {fillAt && (
        <Menu
          at={fillAt}
          entries={[{ heading: 'Aus Vorlage füllen' }, ...templates.map((t) => ({ label: displayTitle(t), icon: <PageIcon name={t.icon} size={15} />, onSelect: () => fillFrom(t) }))]}
          onClose={() => setFillAt(null)}
        />
      )}
      {placesOpen && <PlacesDialog pageId={page.id} onClose={() => setPlacesOpen(false)} />}
      {eventOpen && <EventDialog key={eventOpen.id} event={eventOpen} onClose={() => setEventOpen(null)} />}
      {iconAt && (
        <IconPicker at={iconAt} current={page.icon} onPick={(icon) => ws.update(page.id, (p) => ({ ...p, icon }), { immediate: true })} onClose={() => setIconAt(null)} />
      )}
    </div>
  );
}

/** Zweitnamen in einer Zeile, durch Komma getrennt; gilt mit Enter oder beim Verlassen, Esc lässt alles, wie es war. */
function AliasInput({ page, onClose }: { page: Page; onClose: () => void }) {
  const ws = useWorkspace();
  const [value, setValue] = useState(() => aliasesText(page));
  const done = useRef(false);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save) ws.update(page.id, (p) => setAliases(p, parseAliases(value, p.title)), { immediate: true });
    onClose();
  };
  return (
    <span className="also-edit-row">
      <span className="also-label">auch:</span>
      <input
        autoFocus
        className="input small also-input"
        value={value}
        placeholder="Zweitnamen, durch Komma getrennt"
        aria-label="Zweitnamen"
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish(true);
          if (e.key === 'Escape') finish(false);
        }}
        onBlur={() => finish(true)}
      />
    </span>
  );
}

/** Pfad wie in LegendKeeper: erste Ebene / … / Elternseite; „…“ zeigt die Ebenen dazwischen. */
function Crumbs({ path }: { path: Page[] }) {
  const app = useApp();
  const [menuAt, setMenuAt] = useState<Point | null>(null);
  if (path.length === 0) return <nav className="crumbs" />;
  const first = path[0] as Page;
  const last = path[path.length - 1] as Page;
  const middle = path.slice(1, -1);
  const link = (p: Page) => (
    <button type="button" className="crumb" onClick={() => app.openPage(p.id)}>
      {displayTitle(p)}
    </button>
  );
  return (
    <nav className="crumbs">
      {link(first)}
      {middle.length > 0 && (
        <>
          <span className="crumb-sep">/</span>
          <button
            type="button"
            className="crumb"
            title={middle.map(displayTitle).join(' / ')}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setMenuAt({ x: r.left, y: r.bottom + 4 });
            }}
          >
            ···
          </button>
        </>
      )}
      {path.length > 1 && (
        <>
          <span className="crumb-sep">/</span>
          {link(last)}
        </>
      )}
      {menuAt && (
        <Menu
          at={menuAt}
          onClose={() => setMenuAt(null)}
          entries={middle.map((p) => ({ label: displayTitle(p), icon: <PageIcon name={p.icon} size={14} />, onSelect: () => app.openPage(p.id) }))}
        />
      )}
    </nav>
  );
}

/** Gliederung am rechten Rand: ein Strich je Überschrift, beim Darüberfahren die Liste. */
function Outline() {
  const [heads, setHeads] = useState<{ el: HTMLElement; text: string; level: number }[]>([]);
  const [current, setCurrent] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scroller = ref.current?.closest('.page-scroll');
    const prose = scroller?.querySelector('.page-main .prose');
    if (!scroller || !prose) return;
    const read = () =>
      setHeads(
        [...prose.querySelectorAll<HTMLElement>(':scope > h1, :scope > h2, :scope > h3')]
          .filter((el) => (el.textContent ?? '').trim() !== '')
          .map((el) => ({ el, text: (el.textContent ?? '').trim(), level: Number(el.tagName.slice(1)) })),
      );
    const onScroll = () => {
      const top = scroller.getBoundingClientRect().top + 80;
      const list = [...prose.querySelectorAll<HTMLElement>(':scope > h1, :scope > h2, :scope > h3')].filter((el) => (el.textContent ?? '').trim() !== '');
      let i = 0;
      list.forEach((el, j) => {
        if (el.getBoundingClientRect().top <= top) i = j;
      });
      setCurrent(i);
    };
    read();
    onScroll();
    const mo = new MutationObserver(() => {
      read();
      onScroll();
    });
    mo.observe(prose, { childList: true, subtree: true, characterData: true });
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      mo.disconnect();
      scroller.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <div ref={ref} className="outline" hidden={heads.length < 2}>
      <div className="outline-marks">
        {heads.map((h, i) => (
          <span key={i} className={`outline-mark l${h.level}${i === current ? ' on' : ''}`} />
        ))}
      </div>
      <div className="outline-list">
        {heads.map((h, i) => (
          <button
            key={i}
            type="button"
            className={`outline-item l${h.level}${i === current ? ' on' : ''}`}
            onClick={() => h.el.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            {h.text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** `compact`: kleinere Schrift neben der Karte – die Höhe muss dann neu gemessen werden. */
export function TitleInput({ page, compact }: { page: Page; compact: boolean }) {
  const app = useApp();
  const ref = useRef<HTMLTextAreaElement>(null);
  const resize = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(resize, [page.title, compact]);
  useEffect(() => {
    if (app.focusTitleFor.current === page.id) {
      app.focusTitleFor.current = null;
      ref.current?.focus();
      ref.current?.select();
    }
  }, [app, page.id]);
  return (
    <textarea
      ref={ref}
      className="title-input"
      rows={1}
      placeholder="Ohne Titel"
      value={page.title}
      spellCheck={false}
      onChange={(e) => app.ws.update(page.id, (p) => ({ ...p, title: e.target.value.replace(/\n/g, ' ') }))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === e.currentTarget.value.length)) {
          e.preventDefault();
          const pm = e.currentTarget.closest('.page-scroll, .tp-page')?.querySelector<HTMLElement>('.page-main .ProseMirror, .tp-text .ProseMirror');
          pm?.focus();
        }
      }}
    />
  );
}

function BannerView({ page, onReplace }: { page: Page; onReplace: () => Promise<void> }) {
  const app = useApp();
  const banner = page.banner;
  const [dragY, setDragY] = useState<number | null>(null);
  const start = useRef<{ y: number; offset: number; h: number } | null>(null);
  if (!banner) return null;
  const offset = dragY ?? banner.offsetY;

  return (
    <div
      className={`banner${dragY !== null ? ' dragging' : ''}`}
      style={{ backgroundImage: `url("${app.imageUrl(banner.file)}")`, backgroundPositionY: `${offset}%` }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { y: e.clientY, offset: banner.offsetY, h: e.currentTarget.offsetHeight };
        setDragY(banner.offsetY);
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        // Nach oben ziehen zeigt den unteren Teil des Bildes.
        const next = Math.min(100, Math.max(0, s.offset - ((e.clientY - s.y) / s.h) * 100));
        setDragY(next);
      }}
      onPointerUp={() => {
        if (start.current && dragY !== null) app.ws.update(page.id, (p) => (p.banner ? { ...p, banner: { ...p.banner, offsetY: Math.round(dragY) } } : p), { immediate: true });
        start.current = null;
        setDragY(null);
      }}
    >
      <div className="banner-tools">
        <span className="banner-hint"><MoveVertical size={13} /> Ziehen zum Verschieben</span>
        <button type="button" onClick={() => void onReplace()}><Replace size={13} /> Ändern</button>
        <button type="button" onClick={() => app.ws.update(page.id, (p) => ({ ...p, banner: null }), { immediate: true })}><X size={13} /> Entfernen</button>
      </div>
    </div>
  );
}

/** Zeilen der Mitschrift, die diese Seite nennen – abgeleitet, nicht eigens gepflegt. */
function PageLogSection({ page }: { page: Page }) {
  const ws = useWorkspace();
  const log = ws.log;
  const lines = useMemo(() => linesOfPage(log, page.id), [log, page.id]);
  return <PageLog pageId={page.id} lines={lines} />;
}

/** „Inhalt“ einer Seite der Geschichte: ihre direkten Unterseiten mit Spielstand – abgeleitet aus dem Baum. */
function StoryContents({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const tree = ws.tree();
  const outline = useMemo(() => storyOutline(tree, page.id), [tree, page.id]);
  if (outline.items.length === 0) return null;
  const counts = summaryText(outline.summary);
  return (
    <section className="mentioned story-contents">
      <div className="mentioned-title">
        Inhalt
        {outline.branching && <span className="story-contents-note"> · freie Wahl</span>}
        {counts !== '' && <span className="story-contents-sum"> · {counts}</span>}
      </div>
      <div className="story-contents-list">
        {outline.items.map((it) => (
          <button key={it.page.id} type="button" className={`story-contents-item${it.state ? ` is-${it.state}` : ''}`} title={playStateLabel(it.state)} onClick={() => app.openPage(it.page.id)}>
            <span className="story-contents-mark">{outline.branching ? <ForkMark /> : null}<PlayMark state={it.state} /></span>
            <PageIcon name={it.page.icon} size={14} />
            <span className="story-contents-title">{displayTitle(it.page)}</span>
            {it.childCount > 0 && <span className="story-contents-count">{it.childCount}</span>}
          </button>
        ))}
      </div>
    </section>
  );
}

function MentionedIn({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const all = ws.all();
  const list = useMemo(() => mentionedIn(all, page.id), [all, page.id]);
  if (list.length === 0) return null;
  return (
    <section className="mentioned">
      <div className="mentioned-title">Wird erwähnt in</div>
      <div className="mentioned-list">
        {list.map((p) => (
          <button key={p.id} type="button" className="mentioned-item" onClick={() => app.openPage(p.id)}>
            <PageIcon name={p.icon} size={14} /> {displayTitle(p)}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Arten der Seite zum Ankreuzen: alle Vorlagen, Unterarten eingerückt; dazu „Keine Art“. */
function kindEntries(page: Page, tree: TreeIndex, toggle: (kindId: string | null) => void): MenuEntry[] {
  const options = kindOptions(tree);
  if (options.length === 0) {
    return [{ label: 'Noch keine Vorlagen – lege links unter „Vorlagen“ eine an', disabled: true, onSelect: () => undefined }];
  }
  const implied = impliedKindIds(page, (id) => tree.get(id));
  const entries: MenuEntry[] = [{ heading: 'Arten dieser Seite' }];
  for (const { kind, depth } of options) {
    const checked = page.kindIds.includes(kind.id);
    entries.push({
      label: displayTitle(kind),
      icon: <PageIcon name={kind.icon} size={14} />,
      checked,
      indent: depth,
      keepOpen: true,
      // Über eine Unterart gilt die Seite auch als deren Oberart, ohne dass sie angekreuzt ist.
      hint: !checked && implied.has(kind.id) ? 'gilt über Unterart' : undefined,
      onSelect: () => toggle(kind.id),
    });
  }
  // Nur sichtbare Arten zählen: Arten, deren Vorlage im Papierkorb liegt, ruhen und bleiben stehen.
  if (options.some((o) => page.kindIds.includes(o.kind.id))) entries.push('separator', { label: 'Keine Art', checked: false, onSelect: () => toggle(null) });
  return entries;
}
