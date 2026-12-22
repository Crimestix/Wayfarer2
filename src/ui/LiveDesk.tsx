/**
 * Der Spieltisch (Leiten): links der Ort der Gruppe (wer und was dort ist, Szenen, Ort wechseln), in der Mitte die
 * Flächen des Tisches (`PanelArea`: mehrere Seiten, Karten und Bausteine nebeneinander, als Reiter, als Hälften oder
 * Viertel, Vollbild), rechts Mitschrift und „Im Blick“, unten die Gruppe. Gezeigt werden dieselben Seiten, Karten und
 * Bausteine wie im Wiki – nichts davon ist hier noch einmal gebaut.
 *
 * Drei Dinge sind voneinander unabhängig:
 * - der Ort der Gruppe (`World.placeId`) – ändert sich nur durch Ankommen auf der Karte, „Gruppe hierher stellen“
 *   und „Ort wechseln“; er öffnet, ersetzt oder holt nie eine Fläche nach vorn;
 * - die aktive Szene (`DeskData.scene`) – ändert sich nur durch „Spielen“, „Gespielt“ und „Beenden“; die neue Szene kommt
 *   dorthin, wo die alte lag. Links steht der Vorrat: „Läuft“, „Hier“, „Jederzeit“ (domain/waits);
 * - was der Spielleiter ansieht (die Flächen) – jedes Öffnen (Baum, Suche, Verweis, Personen …) ist nur Ansehen, über
 *   `app.openPage` in die Vorschau des Tisches. „Szene: …“ oben führt mit einem Klick zurück.
 * Für den neuen Ort gemerkte Aufstellungen werden angeboten, nie von allein geladen. Flächen, Szene, Gruppe und
 * „Im Blick“ stehen mit dem Tisch in der Kampagne; Spaltenbreiten nur auf diesem Rechner.
 * Gerechnet wird in `domain/desk` und `domain/table`.
 */
import {
  ArrowRight, CalendarClock, Check, ChevronDown, ChevronRight, CircleDashed, Dices, LayoutGrid, ListTree, Map as MapIcon, Maximize2, Minimize2, Moon, PanelLeftClose, PanelLeftOpen, Play, Plus,
  Search, Square, Sun, UserPlus, Users, X,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import {
  activeScene, addDeskNote, defaultSideWidths, destinations, lifeOfPage, linkedPlaces, mapTabOf, mergeLegacyDesk, pinOfPlace, placeBrief, recentPlaces,
  removeDeskNote, storedDeskView, toggleDeskNote, toggleMember, usablePage,
} from '../domain/desk';
import { areaFirst } from '../domain/areas';
import { inlineBlock } from '../domain/blocks';
import { freshOffers, ownCharBlock } from '../domain/charLink';
import { isGroupPageId } from '../domain/groupPage';
import { keyLabel } from '../domain/keys';
import { setPartyAtPin } from '../domain/map';
import { displayTitle as title, makeId, validTab } from '../domain/pages';
import { presentAt } from '../domain/presence';
import { addNote } from '../domain/sessionLog';
import { activePanel, addClock, clockName, isEmptyTable, newClock, openRefFor, partyMap, type DeskData } from '../domain/table';
import type { Page } from '../domain/types';
import { poolItemNote, scenePool, type PoolItem } from '../domain/waits';
import { entryPlainLine } from '../domain/logLine';
import { journal } from '../domain/sessions';
import { writeInlineBlock } from '../editor/inlineWrite';
import { flushEditors } from '../editor/flush';
import { fieldSetsOf } from '../editor/fieldSets';
import { CharacterBlockView } from '../editor/CharacterBlock';
import { StatsBlock } from '../editor/StatsBlock';
import { readLocal, useApp, useWorkspace, writeLocal } from './context';
import { SaveIndicator } from './SaveIndicator';
import { Sidebar } from './Sidebar';
import { PlayMark } from './StoryMarks';
import { changePlayState, stopScene } from './storyOps';
import { TableClock } from './TableClock';
import { TableEvents } from './TableEvents';
import { TableLog } from './TableLog';
import { SetupList, SetupOffer, SetupsDialog } from './TableSetups';
import { PanelArea } from './PanelArea';
import { changeTable, logStamp, openOnTable, playScene, tableNow } from './tableOps';
import { commitMapAt } from './useMapHistory';
import './live.css';

/** Was nur auf diesem Rechner gemerkt wird (Bequemlichkeit): Spaltenbreiten, zuletzt besuchte Orte. */
interface DeskLocal {
  place: string | null;
  left: number;
  right: number;
  recent: string[];
  /** Gruppe und „Im Blick“ aus 0.1.9 sind schon in die Kampagne übernommen. */
  migrated?: boolean;
  /** Die Ansicht des Tisches aus 0.1.9 liegt schon als Fläche auf dem Tisch. */
  panels?: boolean;
  /** Spalte des Aufenthaltsorts eingeklappt – der Ort steht dann nur als Zeile oben über dem Tisch. */
  placeShut?: boolean;
  /** Figuren aus der Spieler-App, deren Angebot „zur Gruppe nehmen?“ weggeklickt wurde. */
  offersSeen?: string[];
}

/** Fenster über dem Tisch. */
type DeskDialog = { kind: 'place' } | { kind: 'party' } | { kind: 'story' } | { kind: 'dice' } | { kind: 'clocks' } | { kind: 'events' } | { kind: 'member'; id: string };

const DIALOG_TITLES: Record<Exclude<DeskDialog['kind'], 'member'>, string> = {
  place: 'Ort wechseln',
  party: 'Gruppe',
  story: 'Szene wählen',
  dice: 'Würfeln',
  clocks: 'Uhren',
  events: 'Anstehende Ereignisse',
};

const DICE = [4, 6, 8, 10, 12, 20, 100];
const CLOCK_SIZES = [4, 6, 8];

function picture(p: Page): string | null {
  const b = p.blocks.find((x) => x.kind === 'image');
  return (b?.kind === 'image' ? b.file : null) ?? p.banner?.file ?? null;
}

function Avatar({ p }: { p: Page }) {
  const app = useApp();
  const file = picture(p);
  return file ? <img loading="lazy" className="ld-av" src={app.imageUrl(file)} alt="" /> : <span className="ld-av">{title(p)[0]}</span>;
}

interface Props {
  /** Seite, die beim Vorbereiten offen war – mit ihr beginnt ein Tisch, auf dem noch nie etwas lag. */
  initial?: string;
  /** Aufstellung, die der Tisch nach einem Ortswechsel anbietet (nie von allein geladen). */
  setupOffer: string | null;
  onSetupOfferDone: () => void;
  treeOpen: boolean;
  onToggleTree: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

export function LiveDesk(props: Props) {
  const ws = useWorkspace();
  const app = useApp();
  const key = `wf2:desk:${ws.store.location}`;
  const all = ws.all().filter(usablePage);
  const get = (id?: string | null) => {
    const p = ws.get(id);
    return usablePage(p) ? p : undefined;
  };
  const place = get(ws.world.placeId);
  const at = place?.id ?? null;
  const table = tableNow(ws);
  const desk = table.desk;
  const front = activePanel(table);
  const scene = activeScene(desk, (id) => ws.get(id));
  const sceneShown = scene !== undefined && front?.kind === 'page' && front.pageId === scene.id;
  const here = place ? presentAt(place.id, ws.world, all, ws.events) : null;
  const pool = scenePool({
    pages: all,
    tree: ws.tree(),
    world: ws.world,
    placeId: at,
    closeIds: [...(here ? [...here.people, ...here.events, ...here.things].map((p) => p.id) : []), ...desk.party],
    frontId: front?.kind === 'page' || front?.kind === 'map' ? front.pageId : null,
    runningId: scene?.id ?? null,
    chapterId: desk.chapter ?? null,
  });
  const suggest = pool.here.find((i) => i.timeFits)?.page ?? place;
  const changeDesk = (fn: (d: DeskData) => DeskData) => changeTable(ws, (t) => ({ ...t, desk: fn(t.desk) }));

  // Was 0.1.9 zuletzt in der einzigen Ansicht zeigte – für den ersten Tisch mit Flächen.
  const [legacyView] = useState(() => storedDeskView(readLocal<{ view?: unknown } | null>(key, null)?.view));
  const [local, setLocal] = useState<DeskLocal>(() => {
    const sides = defaultSideWidths(window.innerWidth);
    const stored = readLocal<Partial<DeskLocal> | null>(key, null);
    return {
      place: stored?.place !== undefined ? stored.place : at,
      left: typeof stored?.left === 'number' ? stored.left : sides.left,
      right: typeof stored?.right === 'number' ? stored.right : sides.right,
      recent: Array.isArray(stored?.recent) ? stored.recent : [],
      ...(stored?.migrated ? { migrated: true } : {}),
      ...(stored?.panels ? { panels: true } : {}),
      ...(stored?.placeShut ? { placeShut: true } : {}),
      ...(Array.isArray(stored?.offersSeen) ? { offersSeen: stored.offersSeen.filter((id): id is string => typeof id === 'string') } : {}),
    };
  });
  const patch = (d: Partial<DeskLocal>) => setLocal((old) => ({ ...old, ...d }));
  useLayoutEffect(() => {
    writeLocal(key, local);
  }, [key, local]);

  // Einmal: was 0.1.9 nur auf diesem Rechner hielt (Gruppe, „Im Blick“), kommt in die Kampagne.
  useLayoutEffect(() => {
    if (local.migrated) return;
    const legacy = readLocal<unknown>(`desk:1:${ws.store.location}`, null);
    if (legacy !== null) changeDesk((d) => mergeLegacyDesk(d, legacy));
    patch({ migrated: true });
    // Nur beim ersten Zeigen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Einmal: liegt noch nichts auf dem Tisch, kommt die Seite darauf, die 0.1.9 zuletzt zeigte (sonst die beim
  // Vorbereiten offene, sonst der Vorschlag am Ort). Ein Tisch, auf dem schon Flächen liegen, bleibt, wie er ist.
  useLayoutEffect(() => {
    if (local.panels) return;
    if (isEmptyTable(tableNow(ws))) {
      const old = get(legacyView?.id);
      const start = old ?? get(props.initial) ?? suggest;
      if (start) openOnTable(ws, openRefFor(start, old && legacyView ? validTab(old, legacyView.tab) : null), { activate: true });
    }
    patch({ panels: true });
    // Nur beim ersten Zeigen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [dialog, setDialog] = useState<DeskDialog | null>(null);
  const [setupsOpen, setSetupsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState(false);
  const [roll, setRoll] = useState('');
  const modal = useRef<HTMLDialogElement>(null);

  const open = (d: DeskDialog | null) => {
    flushEditors();
    setQuery('');
    setDialog(d);
  };
  /**
   * Eine Seite (oder ihre Karte) ansehen – derselbe Weg wie Baum, Suche und Verweise (`app.openPage`): in die Vorschau
   * des Tisches oder nach vorn. Ort und Szene bleiben.
   */
  function show(p: Page, tab?: string) {
    setDialog(null);
    app.openPage(p.id, tab === undefined ? {} : { tabId: tab });
  }
  /** „Szene spielen“: aktive Szene wird diese, an der Stelle der vorigen. Der Ort bleibt. */
  function play(p: Page) {
    setDialog(null);
    playScene(ws, p.id);
  }

  useLayoutEffect(() => {
    if (dialog) modal.current?.showModal();
    else modal.current?.close();
  }, [dialog]);

  // Ortswechsel: nur die zuletzt besuchten Orte rücken nach. Was offen ist und welche Szene läuft, bleibt, wie es ist.
  useLayoutEffect(() => {
    if (local.place === at) return;
    patch({ place: at, recent: recentPlaces(local.recent, local.place, at) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, local.place]);

  const party = desk.party.map((id) => get(id)).filter(usablePage);
  // Neue Figuren aus der Spieler-App werden nur angeboten – aufgenommen werden sie erst auf Wunsch.
  const offers = freshOffers(desk.party, all, local.offersSeen ?? []);
  const goals = destinations({
    place,
    linked: linkedPlaces(ws.tree(), at, (id) => ws.get(id)),
    recent: local.recent.map((id) => get(id)),
    present: here?.places ?? [],
    pages: all,
    get,
  });
  const groupMap = partyMap(ws.tree(), at);
  const groupMapShown = groupMap !== null && front?.kind === 'map' && front.pageId === groupMap.pageId && front.tabId === groupMap.tabId;
  const frontPage = front && 'pageId' in front ? get(front.pageId) : undefined;

  /** „Ort wechseln“ ohne Zeit (wie „Gruppe hierher stellen“): die Gruppenmarke geht mit, wenn ein Pin zum Ort führt. */
  const arrive = (p: Page) => {
    flushEditors();
    ws.setWorld({ ...ws.world, placeId: p.id });
    const pin = pinOfPlace(ws.tree(), p.id);
    if (pin && pin.map.partyPinId !== pin.pinId) commitMapAt(ws, pin.pageId, pin.tabId, (m) => setPartyAtPin(m, pin.pinId));
    setDialog(null);
  };
  const choose = (p: Page) => {
    if (dialog?.kind === 'place') arrive(p);
    else if (dialog?.kind === 'party') changeDesk((d) => toggleMember(d, p.id));
    else play(p);
  };
  const options = (() => {
    if (dialog?.kind === 'story') {
      const story = all.filter((p) => p.story).sort((a, b) => a.order - b.order);
      return [...new Set([...(scene ? [scene] : []), ...[...pool.here, ...pool.anytime, ...pool.elsewhere].map((i) => i.page), ...story.filter((p) => p.storyKind === 'scene'), ...story])];
    }
    // Seiten der Gruppe zuerst – nur ein Hinweis, alle anderen bleiben wählbar.
    if (dialog?.kind === 'party') return [...new Set([...party, ...offers, ...areaFirst(all.filter((p) => !p.story && !isGroupPageId(p.id)), 'party')])];
    if (dialog?.kind === 'place') return [...new Set([...goals, ...all.filter((p) => !p.story && mapTabOf(p)), ...all.filter((p) => !p.story)])];
    return [];
  })();

  function drag(e: PointerEvent<HTMLDivElement>, side: 'left' | 'right') {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (ev) => {
      if (ev.buttons !== 1) return;
      const pos = (100 * ev.clientX) / window.innerWidth;
      patch({ [side]: Math.max(18, Math.min(33, side === 'left' ? pos : 100 - pos)) });
    };
    el.onlostpointercapture = () => {
      el.onpointermove = null;
    };
  }

  const exportLog = async () => {
    const entries = journal(ws.log, ws.log.entries.length).entries.reverse();
    try {
      await navigator.clipboard.writeText(entries.map((e) => entryPlainLine(e, (id) => get(id)?.title ?? null)).join('\n'));
      app.notify({ text: 'Mitschrift kopiert.' });
    } catch {
      app.notify({ text: 'Kopieren nicht möglich. Die Einträge stehen in der Chronik.' });
    }
  };

  const sets = fieldSetsOf(ws);
  const member = dialog?.kind === 'member' ? get(dialog.id) : undefined;
  const memberChar = member ? ownCharBlock(member) : undefined;
  const memberLife = member ? lifeOfPage(member, sets) : null;
  const memberStats = member && memberLife?.write.kind === 'stats' ? inlineBlock(member, memberLife.write.blockId) : undefined;
  const brief = place ? placeBrief(place) : '';
  const others = here ? [...here.events, ...here.things] : [];
  // Die Seitenspalten werden nie so schmal, dass Mitschrift und Ort umbrechen – auch nicht neben dem Baum.
  const shut = local.placeShut === true;
  const columns = focus ? '0 0 1fr 0 0' : `${shut ? '0px 0px' : `max(190px, ${local.left}%) 5px`} minmax(0,1fr) 5px max(230px, ${local.right}%)`;

  const scenes = <DeskScenes running={scene} pool={pool} onShow={show} onPlay={play} />;
  const notes = new Map([...pool.here, ...pool.anytime, ...pool.elsewhere].map((i) => [i.page.id, poolItemNote(i)]));

  return (
    <div className={`ld${focus ? ' ld-focus' : ''}${shut ? ' ld-shut' : ''}`} style={{ gridTemplateColumns: columns }}>
      <aside className="ld-left" key={at}>
        {place ? (
          <>
            <div
              className={`ld-hero${place.banner ? ' has-banner' : ''}`}
              style={place.banner ? { backgroundImage: `linear-gradient(transparent 22%, var(--ld-shade)), url("${app.imageUrl(place.banner.file)}")`, backgroundPosition: `center ${place.banner.offsetY}%` } : undefined}
            >
              {mapTabOf(place) && (
                <button type="button" className="ld-btn" title="Karte des Ortes ansehen" onClick={() => show(place, mapTabOf(place)!.id)}>
                  <MapIcon size={15} /> Karte
                </button>
              )}
              <button type="button" className="ld-name" title="Seite des Ortes öffnen" onClick={() => show(place)}>
                {get(place.parentId) && <small>{title(get(place.parentId)!)}</small>}
                {title(place)}
              </button>
            </div>
            <div className="ld-pad">
              {brief && <p>{brief}</p>}
              {scenes}
              {here && here.people.length > 0 && (
                <>
                  <h4>Personen</h4>
                  {here.people.map((p) => (
                    <button type="button" key={p.id} className="ld-item" onClick={() => show(p)}>
                      <Avatar p={p} />
                      <span>{title(p)}</span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </>
              )}
              {others.length > 0 && (
                <>
                  <h4>Außerdem hier</h4>
                  {others.map((p) => (
                    <button type="button" key={p.id} className="ld-item" onClick={() => show(p)}>
                      <span>{title(p)}</span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </>
              )}
            </div>
          </>
        ) : (
          <div className="ld-pad">
            <h4>Aufenthaltsort</h4>
            <p>Wo ist die Gruppe gerade?</p>
            {scenes}
          </div>
        )}
        <div className="ld-pad">
          <h4>Ort wechseln</h4>
          {goals.slice(0, 5).map((p) => (
            <button type="button" className="ld-item" key={p.id} title="Die Gruppe ist dann dort – ohne dass Zeit vergeht (Reisen mit Zeit: auf der Karte)" onClick={() => arrive(p)}>
              {p.banner && <img loading="lazy" src={app.imageUrl(p.banner.file)} alt="" />}
              <span>{title(p)}</span>
              <ArrowRight size={15} />
            </button>
          ))}
          <button type="button" className="ld-btn" onClick={() => open({ kind: 'place' })}>
            <Search size={15} /> Ort wählen
          </button>
        </div>
      </aside>
      <div className="ld-split ld-split-left" onPointerDown={(e) => drag(e, 'left')} onDoubleClick={() => patch({ left: defaultSideWidths(window.innerWidth).left })} />
      <div className="ld-mid">
        <div className="ld-bar">
          {shut && !focus && (
            <button type="button" className="ld-btn ld-place-line" title="Spalte des Aufenthaltsorts wieder zeigen" onClick={() => patch({ placeShut: false })}>
              <PanelLeftOpen size={16} />
              {place && <span>{title(place)}</span>}
            </button>
          )}
          <div className="ld-scene-anchor">
            <button
              type="button"
              className="ld-scene"
              aria-pressed={sceneShown}
              title={scene ? 'Zurück zur aktuellen Szene' : 'Eine Szene der Geschichte spielen'}
              onClick={() => (scene ? playScene(ws, scene.id) : open({ kind: 'story' }))}
            >
              <Play size={14} />
              {scene ? (
                <>
                  <span className="ld-scene-label">Szene:</span> <span className="ld-scene-title">{title(scene)}</span>
                </>
              ) : (
                'Szene wählen'
              )}
            </button>
            {scene && (
              <button type="button" className="ld-scene ld-scene-more" title="Andere Szene wählen" onClick={() => open({ kind: 'story' })}>
                <ChevronDown size={14} />
              </button>
            )}
          </div>
          {groupMap && (
            <button
              type="button"
              className="ld-btn"
              title="Karte, auf der die Gruppe steht"
              aria-pressed={groupMapShown}
              onClick={() => {
                const p = get(groupMap.pageId);
                if (p) show(p, groupMap.tabId);
              }}
            >
              <MapIcon size={16} /> <span className="ld-wide-label">Karte der Gruppe</span>
            </button>
          )}
          <span className="ld-path">{frontPage && get(frontPage.parentId) ? title(get(frontPage.parentId)!) : ''}</span>
          <button type="button" className="ld-btn" title={keyLabel('Seite suchen und auf den Tisch legen (Strg K)')} onClick={app.openSearch}>
            <Search size={16} />
          </button>
          <button
            type="button"
            className="ld-btn"
            title="Aufstellungen: den Tisch, wie er jetzt steht, merken – oder einen gemerkten laden"
            onClick={() => {
              flushEditors();
              setSetupsOpen(true);
            }}
          >
            <LayoutGrid size={16} />
          </button>
          <button type="button" className="ld-btn" title={focus ? 'Seitenspalten wieder zeigen' : 'Nur die Mitte zeigen'} onClick={() => setFocus(!focus)}>
            {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
        {props.setupOffer !== null && <SetupOffer setupId={props.setupOffer} onDone={props.onSetupOfferDone} />}
        <div className="ld-table">
          <PanelArea
            empty={
              <>
                <p className="table-empty-title">Der Tisch ist leer.</p>
                <p className="table-empty-text">Klick eine Seite im Baum an, such mit {keyLabel('Strg K')}, spiel links eine Szene – oder zieh eine Seite aus dem Baum hierher.</p>
                <SetupList />
              </>
            }
          />
        </div>
      </div>
      <div className="ld-split" onPointerDown={(e) => drag(e, 'right')} onDoubleClick={() => patch({ right: defaultSideWidths(window.innerWidth).right })} />
      <aside className="ld-right">
        <div className="ld-log">
          <TableLog copy={exportLog} />
        </div>
        <div className="ld-tasks">
          <div className="ld-bar">
            <b>Im Blick</b>
          </div>
          {desk.notes.map((n, i) => (
            <div className="ld-task" key={i}>
              <label>
                <input type="checkbox" checked={n.done} onChange={() => changeDesk((d) => toggleDeskNote(d, i))} />
                {n.text}
              </label>
              <button type="button" className="ld-btn" title="Punkt entfernen" onClick={() => changeDesk((d) => removeDeskNote(d, i))}>
                <X size={14} />
              </button>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const input = e.currentTarget.elements.namedItem('note');
              if (!(input instanceof HTMLInputElement)) return;
              changeDesk((d) => addDeskNote(d, input.value));
              input.value = '';
            }}
          >
            <input name="note" placeholder="Punkt hinzufügen …" />
            <button type="submit" className="ld-btn" title="Hinzufügen">
              <Plus size={16} />
            </button>
          </form>
        </div>
      </aside>
      <footer className="ld-party">
        <div className="ld-members">
          {party.map((p) => {
            const m = lifeOfPage(p, sets);
            return (
              <button type="button" key={p.id} className="ld-item" onClick={() => open({ kind: 'member', id: p.id })} title={title(p)}>
                <Avatar p={p} />
                <span>
                  <span className="ld-member-name">{title(p)}</span>
                  {m ? (
                    <>
                      <small>
                        {m.cur} / {m.max}
                      </small>
                      <i>
                        <em style={{ width: `${Math.min(100, (m.cur * 100) / Math.max(1, m.max))}%` }} />
                      </i>
                    </>
                  ) : (
                    <small>Figur öffnen</small>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {offers.length > 0 && (
          <span className="ld-offer">
            <button
              type="button"
              className="ld-btn"
              title={offers.length === 1 ? 'Neue Figur aus der Spieler-App – zur Gruppe nehmen' : 'Neue Figuren aus der Spieler-App – Gruppe zusammenstellen'}
              onClick={() => {
                const only = offers.length === 1 ? offers[0] : undefined;
                if (only) changeDesk((d) => toggleMember(d, only.id));
                else open({ kind: 'party' });
              }}
            >
              <UserPlus size={16} /> {offers.length === 1 && offers[0] ? `${title(offers[0])} zur Gruppe?` : `${offers.length} neue Figuren`}
            </button>
            <button
              type="button"
              className="ld-btn"
              title="Nicht mehr anbieten"
              aria-label="Nicht mehr anbieten"
              onClick={() => patch({ offersSeen: [...new Set([...(local.offersSeen ?? []), ...offers.map((p) => p.id)])] })}
            >
              <X size={14} />
            </button>
          </span>
        )}
        <button type="button" className="ld-btn" title="Gruppe zusammenstellen" onClick={() => open({ kind: 'party' })}>
          <Users size={17} />
          {!party.length && 'Gruppe'}
        </button>
        <button type="button" className="ld-btn" title="Uhren" onClick={() => open({ kind: 'clocks' })}>
          <CircleDashed size={17} />
        </button>
        <button type="button" className="ld-btn" title="Anstehende Ereignisse" onClick={() => open({ kind: 'events' })}>
          <CalendarClock size={17} />
        </button>
        <button
          type="button"
          className="ld-btn"
          title="Würfeln"
          onClick={() => {
            setRoll('');
            open({ kind: 'dice' });
          }}
        >
          <Dices size={18} />
        </button>
        <span className="ld-foot-sep" />
        <SaveIndicator />
        <button type="button" className="ld-btn" title={props.treeOpen ? 'Seitenbaum ausblenden' : 'Seitenbaum, Papierkorb und mehr zeigen'} aria-pressed={props.treeOpen} onClick={props.onToggleTree}>
          <ListTree size={17} />
        </button>
        <button
          type="button"
          className="ld-btn"
          title={shut ? 'Spalte des Aufenthaltsorts zeigen' : 'Spalte des Aufenthaltsorts einklappen – mehr Platz für den Tisch'}
          aria-pressed={!shut}
          onClick={() => patch({ placeShut: !shut })}
        >
          {shut ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
        <button type="button" className="ld-btn" title={props.theme === 'dark' ? 'Helle Darstellung' : 'Dunkle Darstellung'} onClick={props.onToggleTheme}>
          {props.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </footer>
      <dialog className={`ld-dialog${memberChar ? ' ld-dialog-char' : ''}`} ref={modal} onCancel={() => setDialog(null)}>
        <div className="ld-bar">
          <b>{member ? title(member) : dialog && dialog.kind !== 'member' ? DIALOG_TITLES[dialog.kind] : ''}</b>
          <span />
          <button type="button" className="ld-btn" title="Schließen" onClick={() => open(null)}>
            <X size={17} />
          </button>
        </div>
        {dialog?.kind === 'dice' && (
          <>
            <div className="ld-controls">
              {DICE.map((n) => (
                <button
                  type="button"
                  className="ld-btn"
                  key={n}
                  onClick={() => {
                    const s = `W${n} → ${1 + Math.floor(Math.random() * n)}`;
                    setRoll(s);
                    ws.setLog(addNote(ws.log, logStamp(ws), s));
                  }}
                >
                  W{n}
                </button>
              ))}
            </div>
            <h2>{roll}</h2>
          </>
        )}
        {dialog?.kind === 'clocks' && <DeskClocks />}
        {dialog?.kind === 'events' && <TableEvents />}
        {member && (
          <>
            {!memberChar && <Avatar p={member} />}
            {memberChar && (
              // Der Kopf ihres Bogens: TP, RK, Zustände und was läuft – dieselben Teile wie auf ihrer Seite.
              <div className="ww-block">
                <CharacterBlockView block={memberChar} pageId={member.id} head />
              </div>
            )}
            {memberLife?.write.kind === 'meter' ? (
              <Sidebar page={member} only={memberLife.write.blockId} />
            ) : memberStats?.kind === 'stats' ? (
              // Die Werte der Figur, Lebenspunkte vorn – derselbe Block wie auf ihrer Seite.
              <div className="ww-block">
                <StatsBlock
                  stats={memberStats.stats}
                  set={(stats) => writeInlineBlock(ws, member.id, memberStats.id, { ...memberStats, stats })}
                  pageId={member.id}
                  blockId={memberStats.id}
                />
              </div>
            ) : memberChar ? null : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const input = e.currentTarget.elements.namedItem('max');
                  const max = input instanceof HTMLInputElement ? Number(input.value) : 0;
                  if (max > 0) ws.update(member.id, (p) => ({ ...p, blocks: [...p.blocks, { id: makeId(), kind: 'meter', style: 'bar', label: 'TP', value: max, max }] }), { immediate: true });
                }}
              >
                <input name="max" required type="number" placeholder="Max. TP" min={1} max={9999} />
                <button type="submit" className="ld-btn">
                  TP auf Figurenseite anlegen
                </button>
              </form>
            )}
            <button type="button" className="ld-btn" onClick={() => show(member)}>
              Figur öffnen <ArrowRight size={15} />
            </button>
          </>
        )}
        {(dialog?.kind === 'place' || dialog?.kind === 'party' || dialog?.kind === 'story') && (
          <>
            <input autoFocus placeholder={dialog.kind === 'party' ? 'Figur suchen und umschalten …' : 'Suchen …'} value={query} onChange={(e) => setQuery(e.target.value)} />
            {dialog.kind === 'place' && <p className="ld-hint">Die Gruppe ist dann dort, ohne dass Zeit vergeht. Reisen mit Zeit geht über die Karte.</p>}
            <div className="ld-options">
              {options
                .filter((p) => title(p).toLowerCase().includes(query.toLowerCase()))
                .map((p) => (
                  <button type="button" className="ld-item" key={p.id} aria-current={dialog.kind === 'story' && p.id === scene?.id ? 'true' : undefined} onClick={() => choose(p)}>
                    {dialog.kind === 'party' && <input type="checkbox" readOnly tabIndex={-1} checked={desk.party.includes(p.id)} />}
                    {dialog.kind === 'story' && (p.id === scene?.id ? <Play size={14} className="ld-scene-mark" aria-label="Läuft gerade" /> : <PlayMark state={p.playState} />)}
                    <span>
                      {title(p)}
                      <small>{(dialog.kind === 'story' ? notes.get(p.id) : undefined) || (get(p.parentId) ? title(get(p.parentId)!) : '')}</small>
                    </span>
                  </button>
                ))}
            </div>
          </>
        )}
      </dialog>
      {setupsOpen && <SetupsDialog onClose={() => setSetupsOpen(false)} />}
    </div>
  );
}

/** So viele Szenen stehen unter „Jederzeit“, bevor „weitere zeigen“ kommt. */
const ANYTIME_SHOWN = 6;

/**
 * Der Vorrat an Szenen: „Läuft“ (die gespielte), „Hier“ (wartet am Ort der Gruppe, bei jemandem dort oder bei der
 * geöffneten Seite) und „Jederzeit“ (wartet überall). Ein Klick sieht an, das Dreieck spielt. Nichts startet von selbst.
 */
function DeskScenes({ running, pool, onShow, onPlay }: { running: Page | undefined; pool: ReturnType<typeof scenePool>; onShow: (p: Page) => void; onPlay: (p: Page) => void }) {
  const app = useApp();
  const [all, setAll] = useState(false);
  const [away, setAway] = useState(false);
  const row = (item: PoolItem) => {
    const note = poolItemNote(item);
    return (
      <div className={`ld-scene-row${item.timeFits ? '' : ' is-later'}`} key={item.page.id}>
        <button type="button" className="ld-item" title={item.timeFits ? 'Ansehen' : 'Ansehen – die Uhrzeit passt gerade nicht'} onClick={() => onShow(item.page)}>
          <span>
            {title(item.page)}
            {note !== '' && <small>{note}</small>}
          </span>
        </button>
        <button type="button" className="ld-btn ld-play" title="Diese Szene spielen" onClick={() => onPlay(item.page)}>
          <Play size={14} />
        </button>
      </div>
    );
  };
  const anytime = all ? pool.anytime : pool.anytime.slice(0, ANYTIME_SHOWN);
  const hidden = pool.anytime.length - anytime.length;
  return (
    <div className="ld-scenes">
      {running && (
        <>
          <h4>Läuft</h4>
          <div className="ld-scene-row is-scene">
            <button type="button" className="ld-item" title="Zurück zur laufenden Szene" aria-current="true" onClick={() => onPlay(running)}>
              <Play size={13} className="ld-scene-mark" />
              <span>{title(running)}</span>
            </button>
            <button type="button" className="ld-btn ld-play" title="Gespielt – die Szene ist zu Ende (mit Zurücknehmen)" onClick={() => changePlayState(app, running.id, 'played')}>
              <Check size={15} />
            </button>
            <button type="button" className="ld-btn ld-play" title="Beenden, ohne am Spielstand etwas zu ändern" onClick={() => stopScene(app, running.id)}>
              <Square size={13} />
            </button>
          </div>
        </>
      )}
      {pool.here.length > 0 && (
        <>
          <h4>Hier</h4>
          {pool.here.map(row)}
        </>
      )}
      {anytime.length > 0 && (
        <>
          <h4>Jederzeit</h4>
          {anytime.map(row)}
          {(hidden > 0 || all) && pool.anytime.length > ANYTIME_SHOWN && (
            <button type="button" className="ld-more" onClick={() => setAll(!all)}>
              {all ? 'Weniger zeigen' : `${hidden} weitere zeigen`}
            </button>
          )}
        </>
      )}
      {pool.elsewhere.length > 0 && (
        <>
          {away && <h4>Woanders</h4>}
          {away && pool.elsewhere.map(row)}
          <button type="button" className="ld-more" title="Szenen, die an anderen Orten oder bei anderen Personen warten" aria-expanded={away} onClick={() => setAway(!away)}>
            {away ? 'Woanders ausblenden' : pool.elsewhere.length === 1 ? '1 Szene wartet woanders' : `${pool.elsewhere.length} Szenen warten woanders`}
          </button>
        </>
      )}
    </div>
  );
}

/** Uhren des Tisches und neue Uhren. */
function DeskClocks() {
  const ws = useWorkspace();
  const clocks = tableNow(ws).clocks;
  return (
    <div className="ld-clocks">
      {clocks.length === 0 && <p className="ld-hint">Noch keine Uhr. Eine Uhr zählt Felder, etwa für einen Alarm.</p>}
      {clocks.map((c) => (
        <section key={c.id} aria-label={clockName(c)}>
          <TableClock clockId={c.id} />
        </section>
      ))}
      <div className="ld-controls">
        Neue Uhr:
        {CLOCK_SIZES.map((n) => (
          <button type="button" key={n} className="ld-btn" onClick={() => changeTable(ws, (t) => addClock(t, newClock({ id: makeId(), size: n })))}>
            {n} Felder
          </button>
        ))}
      </div>
    </div>
  );
}
