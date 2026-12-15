/**
 * Der Tisch mit einer Ansicht (Leiten, Vorgabe; der klassische Tisch mit Flächen bleibt über das Symbol unten rechts):
 * links der Ort der Gruppe (wer und was dort ist, Szenen, Ort wechseln), in der Mitte eine Seite oder Karte, rechts
 * Mitschrift und „Im Blick“, unten die Gruppe. Gezeigt werden dieselben Seiten, Karten und Bausteine wie im Wiki
 * (`PageEditor`, `TableMap`, `Sidebar`, `HereSection`) – nichts davon ist hier noch einmal gebaut.
 *
 * - Eine Karte bleibt stehen, solange eine andere Seite vorn ist: Reise, Halt („Szene gespielt“, „Weiterreisen“),
 *   „Zurücknehmen“ und der Verlauf der Karte sind nach „Zurück“ oder „Karte der Gruppe“ wieder da.
 * - Wechselt der Ort der Gruppe, folgt die Mitte nur, wenn sie gerade dem Ort folgte (`domain/desk` followsPlace).
 * - Gruppe und „Im Blick“ stehen mit dem Tisch in der Kampagne; Spaltenbreiten und Ansicht nur auf diesem Rechner.
 * Gerechnet wird in `domain/desk`.
 */
import {
  ArrowLeft, ArrowRight, BookOpen, CalendarClock, Check, ChevronRight, CircleDashed, Dices, ListTree, Map as MapIcon, Maximize2, Minimize2, Moon,
  PanelsTopLeft, Pin, Plus, Search, Sun, Users, X,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import {
  addDeskNote, destinations, followsPlace, hitPoints, linkedPlaces, mapTabOf, mergeLegacyDesk, nextScene, pinOfPlace, placeBrief, pushHistory,
  recentPlaces, removeDeskNote, scenesHere, suggestionAt, toggleDeskNote, toggleMember, usablePage, type DeskView,
} from '../domain/desk';
import { keyLabel } from '../domain/keys';
import { setPartyAtPin } from '../domain/map';
import { displayTitle as title, makeId, validTab } from '../domain/pages';
import { presentAt } from '../domain/presence';
import { innTableIndex, parseInn } from '../domain/rooms';
import { addNote } from '../domain/sessionLog';
import { playStateLabel } from '../domain/story';
import { addClock, clockName, newClock, partyMap, type DeskData } from '../domain/table';
import type { Page } from '../domain/types';
import { entryPlainLine } from '../domain/logLine';
import { journal } from '../domain/sessions';
import { PageEditor } from '../editor/Editor';
import { flushEditors, reloadEditors } from '../editor/flush';
import { readLocal, useApp, useWorkspace, writeLocal } from './context';
import { PageTabs } from './PageTabs';
import { TitleInput } from './PageView';
import { SaveIndicator } from './SaveIndicator';
import { Sidebar } from './Sidebar';
import { changePlayState } from './storyOps';
import { PlayMark } from './StoryMarks';
import { TableClock } from './TableClock';
import { TableEvents } from './TableEvents';
import { TableLog } from './TableLog';
import { TableMap } from './TableMap';
import { changeTable, logStamp, tableNow } from './tableOps';
import { commitMapAt } from './useMapHistory';
import { HereSection } from './WhereWhen';
import './live.css';

/** Was nur auf diesem Rechner gemerkt wird (Bequemlichkeit): Ansicht, Festhalten, Spaltenbreiten, zuletzt besuchte Orte. */
interface DeskLocal {
  place: string | null;
  view: DeskView | null;
  pin: boolean;
  left: number;
  right: number;
  recent: string[];
  /** Gruppe und „Im Blick“ aus 0.1.9 sind schon in die Kampagne übernommen. */
  migrated?: boolean;
}

/** Fenster über dem Tisch. */
type DeskDialog = { kind: 'place' } | { kind: 'party' } | { kind: 'story' } | { kind: 'dice' } | { kind: 'clocks' } | { kind: 'events' } | { kind: 'member'; id: string };

const DIALOG_TITLES: Record<Exclude<DeskDialog['kind'], 'member'>, string> = {
  place: 'Ort wechseln',
  party: 'Gruppe',
  story: 'Geschichte',
  dice: 'Würfeln',
  clocks: 'Uhren',
  events: 'Anstehende Ereignisse',
};

const DICE = [4, 6, 8, 10, 12, 20, 100];
const CLOCK_SIZES = [4, 6, 8];
const DEFAULT_LEFT = 26;
const DEFAULT_RIGHT = 25;

const target = (p: Page, tab: string | null = null): DeskView => ({ id: p.id, tab });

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
  /** Seiten, die geöffnet werden sollen (Verweise, Suche, Reise auf der Karte) – der Reihe nach, jede kommt in „Zurück“. */
  requests: DeskView[];
  onRequestsTaken: () => void;
  /** Seite, die beim Vorbereiten offen war – mit ihr beginnt der Tisch, wenn noch nichts gemerkt ist. */
  initial?: string;
  /** Seite, die gerade vorn steht (für Fenstertitel und Baum). */
  onShow: (id: string | null) => void;
  classic: () => void;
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
  const nearby = scenesHere(place, all, ws.world, (id) => ws.get(id));
  const suggest = suggestionAt(place, nearby);
  const desk = tableNow(ws).desk;
  const changeDesk = (fn: (d: DeskData) => DeskData) => changeTable(ws, (t) => ({ ...t, desk: fn(t.desk) }));

  const [local, setLocal] = useState<DeskLocal>(() => {
    const prepared = get(props.initial);
    const start = prepared?.story ? prepared : (suggest ?? prepared);
    return readLocal<DeskLocal>(key, { place: at, view: start ? target(start) : null, pin: false, left: DEFAULT_LEFT, right: DEFAULT_RIGHT, recent: [] });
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

  const [dialog, setDialog] = useState<DeskDialog | null>(null);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState(false);
  const [history, setHistory] = useState<DeskView[]>([]);
  const [roll, setRoll] = useState('');
  const modal = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);

  const page = get(local.view?.id) ?? suggest;
  const tab = page && local.view?.id === page.id ? validTab(page, local.view.tab) : null;
  const view = page ? target(page, tab) : null;
  const isMap = (v: DeskView | null) => {
    const p = v ? get(v.id) : undefined;
    return p !== undefined && v !== null && p.tabs.some((t) => t.id === v.tab && t.map !== undefined);
  };
  const showingMap = isMap(view);
  // Die zuletzt gezeigte Karte bleibt stehen (ausgeblendet), solange etwas anderes vorn ist.
  const [lastMap, setLastMap] = useState<DeskView | null>(() => (isMap(view) ? view : null));
  const keptMap = showingMap ? view : isMap(lastMap) ? lastMap : null;
  const keptPage = keptMap ? get(keptMap.id) : undefined;

  const viewRef = useRef(view);
  viewRef.current = view;
  const open = (d: DeskDialog | null) => {
    flushEditors();
    setQuery('');
    setDialog(d);
  };
  function go(to: DeskView, remember = true) {
    flushEditors();
    const from = viewRef.current;
    if (remember) setHistory((h) => pushHistory(h, from, to));
    viewRef.current = to;
    if (isMap(to)) setLastMap(to);
    patch({ view: to });
    setDialog(null);
  }
  const goBack = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory(history.slice(0, -1));
    go(last, false);
  };

  useLayoutEffect(() => {
    if (dialog) modal.current?.showModal();
    else modal.current?.close();
  }, [dialog]);

  // Ortswechsel: die Mitte folgt nur, wenn sie dem alten Ort folgte – eine Karte oder eine andere Seite bleibt.
  const prevSuggestion = useRef<string | null>(suggest?.id ?? null);
  useLayoutEffect(() => {
    if (local.place === at) return;
    flushEditors();
    const follow = followsPlace({ pinned: local.pin, view: viewRef.current, oldPlaceId: local.place, oldSuggestionId: prevSuggestion.current });
    if (follow && suggest) go(target(suggest));
    patch({ place: at, recent: recentPlaces(local.recent, local.place, at) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, local.place]);
  useLayoutEffect(() => {
    prevSuggestion.current = suggest?.id ?? null;
  });

  // Anfragen der Reihe nach – so stehen nach einer Ankunft Ziel und Szene beide in „Zurück“.
  useLayoutEffect(() => {
    if (props.requests.length === 0) return;
    for (const r of props.requests) {
      const p = get(r.id);
      if (p) go(target(p, validTab(p, r.tab)));
    }
    props.onRequestsTaken();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.requests]);

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [page?.id, tab]);
  const shownId = page?.id ?? null;
  const { onShow } = props;
  useLayoutEffect(() => {
    onShow(shownId);
  }, [shownId, onShow]);

  const party = desk.party.map((id) => get(id)).filter(usablePage);
  const here = place ? presentAt(place.id, ws.world, all, ws.events) : null;
  const goals = destinations({
    place,
    linked: linkedPlaces(ws.tree(), at, (id) => ws.get(id)),
    recent: local.recent.map((id) => get(id)),
    present: here?.places ?? [],
    pages: all,
    get,
  });
  const groupMap = partyMap(ws.tree(), at);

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
    else go(target(p));
  };
  const options = (() => {
    if (dialog?.kind === 'story') {
      const story = all.filter((p) => p.story).sort((a, b) => a.order - b.order);
      return [...new Set([...nearby, ...story.filter((p) => p.storyKind === 'scene'), ...story])];
    }
    if (dialog?.kind === 'party') return [...new Set([...party, ...all.filter((p) => !p.story)])];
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

  /** Die erste passende Tabelle der Seite wird zur Unterkunft – gesucht wird im Text, wie er nach dem Speichern ist. */
  function activateInn(p: Page) {
    flushEditors();
    ws.update(
      p.id,
      (cur) => {
        const i = innTableIndex(cur.content);
        const nodes = [...(cur.content.content ?? [])];
        const inn = i >= 0 ? parseInn(nodes[i]!) : null;
        if (!inn) return cur;
        nodes[i] = { type: 'wwBlock', attrs: { data: { id: makeId(), kind: 'inn', inn } } };
        return { ...cur, content: { ...cur.content, content: nodes } };
      },
      { immediate: true },
    );
    reloadEditors(p.id);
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

  const member = dialog?.kind === 'member' ? get(dialog.id) : undefined;
  const memberHp = member ? hitPoints(member) : undefined;
  const brief = place ? placeBrief(place) : '';
  const others = here ? [...here.events, ...here.things] : [];
  const columns = focus ? '0 0 1fr 0 0' : `${local.left}% 5px minmax(0,1fr) 5px ${local.right}%`;

  return (
    <div className={`ld${focus ? ' ld-focus' : ''}`} style={{ gridTemplateColumns: columns }}>
      <aside className="ld-left" key={at}>
        {place ? (
          <>
            <div
              className={`ld-hero${place.banner ? ' has-banner' : ''}`}
              style={place.banner ? { backgroundImage: `linear-gradient(transparent 22%, var(--ld-shade)), url("${app.imageUrl(place.banner.file)}")`, backgroundPosition: `center ${place.banner.offsetY}%` } : undefined}
            >
              {mapTabOf(place) && (
                <button type="button" className="ld-btn" onClick={() => go(target(place, mapTabOf(place)!.id))}>
                  <MapIcon size={15} /> Karte
                </button>
              )}
              <button type="button" className="ld-name" title="Seite des Ortes öffnen" onClick={() => go(target(place))}>
                {get(place.parentId) && <small>{title(get(place.parentId)!)}</small>}
                {title(place)}
              </button>
            </div>
            <div className="ld-pad">
              {brief && <p>{brief}</p>}
              {here && here.people.length > 0 && (
                <>
                  <h4>Personen</h4>
                  {here.people.map((p) => (
                    <button type="button" key={p.id} className="ld-item" onClick={() => go(target(p))}>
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
                    <button type="button" key={p.id} className="ld-item" onClick={() => go(target(p))}>
                      <span>{title(p)}</span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </>
              )}
              {nearby.length > 0 && (
                <>
                  <h4>Szenen hier</h4>
                  {nearby.map((p) => (
                    <button type="button" className="ld-item" key={p.id} onClick={() => go(target(p))}>
                      <PlayMark state={p.playState} />
                      <span>{title(p)}</span>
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
      <div className="ld-split" onPointerDown={(e) => drag(e, 'left')} onDoubleClick={() => patch({ left: DEFAULT_LEFT })} />
      <div className="ld-mid">
        <div className="ld-bar">
          {history.length > 0 && (
            <button type="button" className="ld-btn" title="Zurück" onClick={goBack}>
              <ArrowLeft size={16} />
            </button>
          )}
          <button type="button" className="ld-btn" onClick={() => open({ kind: 'story' })}>
            <BookOpen size={16} /> Geschichte
          </button>
          {groupMap && (
            <button
              type="button"
              className="ld-btn"
              title="Karte, auf der die Gruppe steht"
              aria-pressed={showingMap && view?.id === groupMap.pageId && view.tab === groupMap.tabId}
              onClick={() => go({ id: groupMap.pageId, tab: groupMap.tabId })}
            >
              <MapIcon size={16} /> Karte der Gruppe
            </button>
          )}
          <span>{page && get(page.parentId) ? title(get(page.parentId)!) : ''}</span>
          <button type="button" className="ld-btn" title={keyLabel('Seite suchen (Strg K)')} onClick={app.openSearch}>
            <Search size={16} />
          </button>
          <button
            type="button"
            className="ld-btn"
            title={local.pin ? 'Die Seite bleibt bei einem Ortswechsel stehen' : 'Seite bei Ortswechsel festhalten'}
            aria-pressed={local.pin}
            onClick={() => patch({ pin: !local.pin })}
          >
            <Pin size={16} />
          </button>
          <button type="button" className="ld-btn" title={focus ? 'Seitenspalten wieder zeigen' : 'Nur die Mitte zeigen'} onClick={() => setFocus(!focus)}>
            {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
        {keptMap && keptPage && (
          <div className="ld-mapview" hidden={!showingMap}>
            {keptPage.tabs.length > 0 && <PageTabs page={keptPage} current={keptMap.tab} onSelect={(t) => go(target(keptPage, t))} />}
            <TableMap key={`${keptMap.id}:${keptMap.tab}`} pageId={keptMap.id} tabId={keptMap.tab!} hostId="desk" panel={null} oneView shown={showingMap} />
          </div>
        )}
        <div className="ld-scroll" ref={scroll} hidden={showingMap}>
          {page && !showingMap ? (
            <DeskPage page={page} tab={tab} go={(to) => go(to)} onInn={() => activateInn(page)} />
          ) : !page ? (
            <div className="ld-page">
              <h1>{ws.store.name}</h1>
              <p>Wähle links den Ort der Gruppe oder öffne eine Szene.</p>
              <button type="button" className="ld-btn" onClick={() => open({ kind: 'story' })}>
                <BookOpen size={16} /> Geschichte öffnen
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <div className="ld-split" onPointerDown={(e) => drag(e, 'right')} onDoubleClick={() => patch({ right: DEFAULT_RIGHT })} />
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
            const m = hitPoints(p);
            return (
              <button type="button" key={p.id} className="ld-item" onClick={() => open({ kind: 'member', id: p.id })} title={title(p)}>
                <Avatar p={p} />
                <span>
                  <span className="ld-member-name">{title(p)}</span>
                  {m ? (
                    <>
                      <small>
                        {m.value} / {m.max}
                      </small>
                      <i>
                        <em style={{ width: `${Math.min(100, (m.value * 100) / Math.max(1, m.max))}%` }} />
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
        <button type="button" className="ld-btn" title={props.theme === 'dark' ? 'Helle Darstellung' : 'Dunkle Darstellung'} onClick={props.onToggleTheme}>
          {props.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <button type="button" className="ld-btn" title="Zum klassischen Tisch (Flächen nebeneinander)" onClick={props.classic}>
          <PanelsTopLeft size={17} />
        </button>
      </footer>
      <dialog className="ld-dialog" ref={modal} onCancel={() => setDialog(null)}>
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
            <Avatar p={member} />
            {memberHp ? (
              <Sidebar page={member} only={memberHp.id} />
            ) : (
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
            <button type="button" className="ld-btn" onClick={() => go(target(member))}>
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
                  <button type="button" className="ld-item" key={p.id} onClick={() => choose(p)}>
                    {dialog.kind === 'party' && <input type="checkbox" readOnly tabIndex={-1} checked={desk.party.includes(p.id)} />}
                    <span>
                      {title(p)}
                      <small>{get(p.parentId) ? title(get(p.parentId)!) : ''}</small>
                    </span>
                  </button>
                ))}
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}

/** Eine Seite in der Mitte: Titel, Reiter, Text, „Hier sind“ und Bausteine – wie im Wiki, auch beschreibbar. */
function DeskPage({ page, tab, go, onInn }: { page: Page; tab: string | null; go: (to: DeskView) => void; onInn: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const next = nextScene(page, ws.all());
  const innReady = tab === null && !page.story && innTableIndex(page.content) >= 0;
  return (
    <div className="ld-page">
      <div className="ld-page-head">
        <TitleInput page={page} compact />
        {page.story && (
          <div className="ld-controls">
            {page.playState === 'played' ? (
              <span className="ld-played">
                <PlayMark state={page.playState} /> {playStateLabel(page.playState)}
              </span>
            ) : (
              <button type="button" className="ld-btn" title="Spielstand: gespielt (mit Zurücknehmen)" onClick={() => changePlayState(app, page.id, 'played')}>
                <Check size={14} /> Szene gespielt
              </button>
            )}
            {next && (
              <button type="button" className="ld-btn" onClick={() => go(target(next))}>
                Nächste: {title(next)} <ArrowRight size={14} />
              </button>
            )}
          </div>
        )}
      </div>
      {page.tabs.length > 0 && <PageTabs page={page} current={tab} onSelect={(t) => go(target(page, t))} />}
      {innReady && (
        <button type="button" className="ld-btn" title="Die erste passende Tabelle dieser Seite wird zu einem Block, in dem sich Zimmer buchen lassen" onClick={onInn}>
          Tabelle als Unterkunft aktivieren
        </button>
      )}
      <PageEditor key={`${page.id}:${tab ?? ''}`} page={page} tabId={tab} />
      {tab === null && !page.story && <HereSection page={page} />}
      {page.blocks.length > 0 && (
        <div className="ld-blocks">
          {page.blocks.map((b) => (
            <Sidebar key={b.id} page={page} only={b.id} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Uhren des Tisches (dieselben wie am klassischen Tisch) und neue Uhren. */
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
