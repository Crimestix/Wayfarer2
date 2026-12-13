import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronRight,
  Dices,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Pin,
  Plus,
  Search,
  Users,
  X,
  PanelsTopLeft,
  ChevronLeft,
} from 'lucide-react';
import { useApp, useWorkspace, readLocal, writeLocal } from './context';
import { displayTitle as title, makeId, validTab } from '../domain/pages';
import { sceneTimeMatches } from '../domain/scenes';
import { presentAt } from '../domain/presence';
import { addNote } from '../domain/sessionLog';
import { entryPlainLine } from '../domain/logLine';
import { journal } from '../domain/sessions';
import { parseInn } from '../domain/rooms';
import { logStamp } from './tableOps';
import { flushEditors, reloadEditors } from '../editor/flush';
import { PageEditor } from '../editor/Editor';
import { Sidebar } from './Sidebar';
import { TableMap } from './TableMap';
import { TableLog } from './TableLog';
import { PageTabs } from './PageTabs';
import type { DocNode, Page } from '../domain/types';
import './live.css';

type Target = { id: string; tab: string | null };
type Desk = {
  place: string | null;
  view: Target | null;
  pin: boolean;
  party: string[];
  tasks: { text: string; done: boolean }[];
  left: number;
  right: number;
  steps: Record<string, number>;
  recent: string[];
};
const text = (n: DocNode): string => n.text ?? String(n.attrs?.label ?? n.content?.map(text).join('') ?? '');
const ok = (p: Page | undefined): p is Page => !!p && p.deletedAt === null && !p.isTemplate;
const mapTab = (p: Page) => p.tabs.find((t) => t.map);
const target = (p: Page, tab: string | null = null) => ({ id: p.id, tab });
const hpOf = (p: Page) =>
  p.blocks.find((b) => b.kind === 'meter' && /^(tp|hp|lp|leben|lebenspunkte|trefferpunkte)$/i.test(b.label.trim()));
function picture(p: Page) {
  const b = p.blocks.find((b) => b.kind === 'image');
  return (b?.kind === 'image' && b.file) || p.banner?.file;
}
function Avatar({ p }: { p: Page }) {
  const app = useApp(),
    file = picture(p);
  return file ? (
    <img loading="lazy" className="ld-av" src={app.imageUrl(file)} alt="" />
  ) : (
    <span className="ld-av">{title(p)[0]}</span>
  );
}
function staged(p: Page, at: Page, get: (id: string) => Page | undefined) {
  const s = p.stage;
  if (!s) return false;
  return (
    s.mapPageId === at.id ||
    get(s.mapPageId)
      ?.tabs.find((t) => t.id === s.mapTabId)
      ?.map?.pins.some((k) => k.id === s.pinId && k.pageId === at.id)
  );
}
function sceneParts(p: Page) {
  if (!p.story) return [];
  const nodes = p.content.content?.filter((n) => n.type !== 'paragraph' || n.content?.length) ?? [];
  const simple = (n: DocNode): boolean =>
    ['text', 'paragraph', 'blockquote', 'hardBreak'].includes(n.type) &&
    (!n.marks || n.marks.every((m) => m.type === 'bold')) &&
    (!n.content || n.content.every(simple));
  if (!nodes.every(simple) || !nodes.some((n) => n.type === 'blockquote')) return [];
  const parts: DocNode[][] = [];
  for (const n of nodes) {
    if (n.type !== 'blockquote' || !parts.length) parts.push([]);
    parts[parts.length - 1]!.push(n);
  }
  return parts;
}
function line(n: DocNode, i: number) {
  return (
    <p key={i}>
      {n.content?.map((t, j) =>
        t.type === 'hardBreak' ? (
          <br key={j} />
        ) : t.marks?.some((m) => m.type === 'bold') ? (
          <strong key={j}>{text(t)}</strong>
        ) : (
          text(t)
        ),
      )}
    </p>
  );
}
export function LiveDesk({
  request,
  initial,
  classic,
}: {
  request: Target | null;
  initial?: string;
  classic: () => void;
}) {
  const ws = useWorkspace(),
    app = useApp(),
    key = 'desk:1:' + ws.store.location;
  const all = ws.all().filter(ok),
    get = (id?: string | null) => {
      const p = ws.get(id);
      return ok(p) ? p : undefined;
    };
  const place = get(ws.world.placeId),
    at = place?.id ?? null;
  const scenes = all.filter((p) => p.story).sort((a, b) => a.order - b.order);
  const nearby = place ? scenes.filter((p) => staged(p, place, get) && sceneTimeMatches(p, ws.world)) : [],
    suggest = nearby.find((p) => p.playState === null) ?? place;
  const [state, set] = useState<Desk>(() => {
    const folder = all.find((p) => /^die gruppe der spieler$/i.test(p.title));
    const prepared = get(initial);
    const start = prepared?.story ? prepared : (suggest ?? prepared);
    return readLocal<Desk>(key, {
      place: at,
      view: start ? target(start) : null,
      pin: false,
      left: 26,
      right: 25,
      party: folder ? all.filter((p) => p.parentId === folder.id && picture(p) && !p.story).map((p) => p.id) : [],
      tasks: [],
      steps: {},
      recent: [],
    });
  });
  const patch = (d: Partial<Desk>) => set((old) => ({ ...old, ...d }));
  const [dialog, open] = useState(''),
    [query, search] = useState(''),
    [focus, zoom] = useState(false),
    [history, back] = useState<Target[]>([]),
    [full, edit] = useState(false),
    [result, roll] = useState('');
  const modal = useRef<HTMLDialogElement>(null),
    scroll = useRef<HTMLDivElement>(null);
  const show = (s: string) => {
    flushEditors();
    search('');
    open(s);
  };
  useLayoutEffect(() => {
    if (dialog) modal.current?.showModal();
    else modal.current?.close();
  }, [dialog]);
  useLayoutEffect(() => {
    writeLocal(key, state);
  }, [key, state]);
  const page = get(state.view?.id) ?? suggest,
    tab = page && state.view?.id === page.id ? validTab(page, state.view.tab) : null;
  const map = page?.tabs.find((t) => t.id === tab && t.map);
  const view = page ? target(page, tab) : null;
  function go(to: Target, remember = true) {
    flushEditors();
    if (remember && view && (view.id !== to.id || view.tab !== to.tab)) back((prev) => [...prev.slice(-29), view]);
    patch({ view: to });
    show('');
    edit(false);
  }
  useLayoutEffect(() => {
    if (state.place !== at) {
      flushEditors();
      patch({
        place: at,
        recent: [...new Set([state.place, ...state.recent].filter((a): a is string => !!a && a !== at))].slice(0, 6),
        ...(!state.pin && suggest ? { view: target(suggest) } : {}),
      });
      back([]);
      edit(false);
    }
  }, [at, state.place]);
  useLayoutEffect(() => {
    if (request) go(request);
  }, [request]);
  const parts = page && !tab && !full ? sceneParts(page) : [],
    step = page ? Math.min(state.steps[page.id] ?? 0, Math.max(0, parts.length - 1)) : 0;
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [page?.id, tab, step]);
  const party = state.party.map(get).filter(ok);
  const here = place ? presentAt(place.id, ws.world, all) : null;
  const destinations = [
    ...new Set([
      ...state.recent.map(get),
      ...(here?.places ?? []),
      ...all.filter((p) => place && p.parentId === place.parentId && mapTab(p)),
      get(place?.parentId),
    ]),
  ]
    .filter(ok)
    .filter((p) => p !== place && !p.story);
  const arrival = (p: Page) => {
    flushEditors();
    ws.setWorld({ ...ws.world, placeId: p.id });
    show('');
  };
  const choose = (p: Page) => {
    if (dialog === 'Ort wechseln') arrival(p);
    else if (dialog === 'Gruppe')
      patch({ party: state.party.includes(p.id) ? state.party.filter((a) => a !== p.id) : [...state.party, p.id] });
    else go(target(p));
  };
  const options =
    dialog === 'Geschichte'
      ? [...new Set([...nearby, ...scenes.filter((p) => p.storyKind === 'scene'), ...scenes])]
      : dialog === 'Gruppe'
        ? [...new Set([...party, ...all.filter((p) => !p.story)])]
        : [...new Set([...destinations, ...all.filter((p) => !p.story && mapTab(p)), ...all.filter((p) => !p.story)])];
  function drag(e: PointerEvent<HTMLDivElement>, side: 'left' | 'right') {
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.onpointermove = (ev) => {
      if (ev.buttons === 1) {
        const pos = (100 * ev.clientX) / window.innerWidth;
        patch({ [side]: Math.max(20, Math.min(33, side === 'left' ? pos : 100 - pos)) });
      }
    };
    e.currentTarget.onlostpointercapture = function () {
      (this as HTMLDivElement).onpointermove = null;
    };
  }
  const active = get(dialog),
    meter = active ? hpOf(active) : null;
  const eligible =
    page && !tab && !page.story ? (page.content.content?.findIndex((n) => parseInn(n) !== null) ?? -1) : -1;
  function activate(p: Page) {
    flushEditors();
    ws.update(
      p.id,
      (cur) => {
        const nodes = [...(cur.content.content ?? [])],
          inn = nodes[eligible] && parseInn(nodes[eligible]);
        if (!inn) return cur;
        nodes[eligible] = { type: 'wwBlock', attrs: { data: { id: makeId(), kind: 'inn', inn } } };
        return { ...cur, content: { ...cur.content, content: nodes } };
      },
      { immediate: true },
    );
    reloadEditors(p.id);
  }
  function moveStep(delta: number) {
    if (page) patch({ steps: { ...state.steps, [page.id]: step + delta } });
  }
  const siblings = page ? scenes.filter((p) => p.parentId === page.parentId) : [],
    index = page ? siblings.indexOf(page) : -1,
    next = siblings[index + 1];
  const intro = place?.summary || place?.content.content?.find((n) => n.type === 'paragraph' && text(n).trim());
  const brief = typeof intro === 'string' ? intro : intro ? text(intro) : '';
  const exportLog = async () => {
    const entries = journal(ws.log, ws.log.entries.length).entries.reverse();
    try {
      await navigator.clipboard.writeText(
        entries.map((e) => entryPlainLine(e, (id) => get(id)?.title ?? null)).join('\n'),
      );
      app.notify({ text: 'Mitschrift kopiert.' });
    } catch {
      app.notify({ text: 'Kopieren nicht möglich. Die Einträge stehen in der Chronik.' });
    }
  };
  return (
    <div
      className={'ld' + (focus ? ' ld-focus' : '')}
      style={{
        gridTemplateColumns: focus ? '0 0 1fr 0 0' : state.left + '% 5px minmax(0,1fr) 5px ' + state.right + '%',
      }}
    >
      <aside className="ld-left" key={at}>
        {place ? (
          <>
            <div
              className="ld-hero"
              style={
                place.banner
                  ? {
                      backgroundImage:
                        'linear-gradient(transparent 22%,#090a0eee),url("' + app.imageUrl(place.banner.file) + '")',
                      backgroundPosition: 'center ' + place.banner.offsetY + '%',
                    }
                  : {}
              }
            >
              {mapTab(place) && (
                <button className="ld-btn" onClick={() => go(target(place, mapTab(place)!.id))}>
                  <MapIcon size={15} /> Karte
                </button>
              )}
              <button className="ld-name" onClick={() => go(target(place))}>
                <small>{get(place.parentId)?.title}</small>
                {title(place)}
              </button>
            </div>
            <div className="ld-pad">
              {brief && (
                <p>
                  {brief.slice(0, 230)}
                  {brief.length > 230 ? '…' : ''}
                </p>
              )}
              <button className="ld-btn" onClick={() => go(target(place))}>
                <ChevronRight size={14} /> Ortsdetails
              </button>
              {!!here?.people.length && (
                <>
                  <h4>Personen</h4>
                  {here.people.map((p) => (
                    <button key={p.id} className="ld-item" onClick={() => go(target(p))}>
                      <Avatar p={p} />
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
                    <button className="ld-item" key={p.id} onClick={() => go(target(p))}>
                      {title(p)}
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
          {destinations.slice(0, 5).map((p) => (
            <button className="ld-item" key={p.id} onClick={() => arrival(p)}>
              {p.banner && <img loading="lazy" src={app.imageUrl(p.banner.file)} alt="" />}
              <span>{title(p)}</span>
              <ArrowRight size={15} />
            </button>
          ))}
          <button className="ld-btn" onClick={() => show('Ort wechseln')}>
            <Search size={15} /> Ort wählen
          </button>
        </div>
      </aside>
      <div className="ld-split" onPointerDown={(e) => drag(e, 'left')} onDoubleClick={() => patch({ left: 26 })} />
      <div className="ld-mid">
        <div className="ld-bar">
          {history.length > 0 && (
            <button
              className="ld-btn"
              title="Zurück"
              onClick={() => {
                go(history[history.length - 1]!, false);
                back(history.slice(0, -1));
              }}
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <button className="ld-btn" onClick={() => show('Geschichte')}>
            <BookOpen size={16} /> Geschichte
          </button>
          <span>{get(page?.parentId)?.title}</span>
          <button className="ld-btn" title="Seite suchen · Strg+K" onClick={app.openSearch}>
            <Search size={16} />
          </button>
          <button
            className="ld-btn"
            title="Seite bei Ortswechsel festhalten"
            aria-pressed={state.pin}
            onClick={() => patch({ pin: !state.pin, ...(state.pin && suggest ? { view: target(suggest) } : {}) })}
          >
            <Pin size={16} />
          </button>
          <button className="ld-btn" title="Fokus" onClick={() => zoom(!focus)}>
            {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
        <div className={'ld-scroll' + (map ? ' ld-map' : '')} ref={scroll}>
          {page ? (
            <div className="ld-page">
              {!map && (
                <>
                  <h4>
                    {page.story
                      ? index >= 0
                        ? 'Geschichte · ' + (index + 1) + ' / ' + siblings.length
                        : 'Geschichte'
                      : page === place
                        ? 'Ortsseite'
                        : 'Seite'}
                  </h4>
                  {!(
                    page.content.content?.[0]?.type === 'heading' &&
                    text(page.content.content[0]) === title(page) &&
                    !tab
                  ) && <h1>{page.story ? title(page).split(' - ').at(-1) : title(page)}</h1>}
                </>
              )}
              {page.tabs.length > 0 && <PageTabs page={page} current={tab} onSelect={(t) => go(target(page, t))} />}
              {map ? (
                <TableMap key={page.id + map.id} pageId={page.id} tabId={map.id} hostId="live" panel={null} />
              ) : (
                <>
                  {parts.length > 0 ? (
                    <div className="ld-story">
                      {parts[step]!.map((n, i) =>
                        n.type === 'blockquote' ? <blockquote key={i}>{n.content?.map(line)}</blockquote> : line(n, i),
                      )}
                      <div className="ld-controls">
                        <button className="ld-btn" disabled={!step} onClick={() => moveStep(-1)}>
                          <ChevronLeft size={15} />
                        </button>
                        {step + 1} / {parts.length}
                        <button className="ld-btn" onClick={() => edit(true)}>
                          Ganze Seite
                        </button>
                        <button
                          className="ld-next"
                          onClick={() =>
                            step + 1 < parts.length ? moveStep(1) : next ? go(target(next)) : show('Geschichte')
                          }
                        >
                          {step + 1 < parts.length ? 'Weiter' : next ? 'Nächste Szene' : 'Geschichte'}{' '}
                          <ArrowRight size={16} />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {full && (
                        <button
                          className="ld-btn"
                          onClick={() => {
                            flushEditors();
                            edit(false);
                          }}
                        >
                          Zur Leseansicht
                        </button>
                      )}
                      {eligible >= 0 && (
                        <button
                          className="ld-btn"
                          title="Erste passende Tabelle in einen Buchungsblock umwandeln"
                          onClick={() => activate(page)}
                        >
                          Tabelle als Unterkunft aktivieren
                        </button>
                      )}
                      <PageEditor key={page.id + ':' + tab} page={page} tabId={tab} />
                    </>
                  )}
                  {page.blocks.length > 0 && (
                    <div className="ld-blocks">
                      {page.blocks.map((b) => (
                        <Sidebar key={b.id} page={page} only={b.id} />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="ld-page">
              <h4>Spielleitertisch</h4>
              <h1>{ws.store.name}</h1>
              <p>Wähle links den Ort der Gruppe oder öffne eine Szene.</p>
              <button className="ld-next" onClick={() => show('Geschichte')}>
                Geschichte öffnen <ArrowRight size={16} />
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="ld-split" onPointerDown={(e) => drag(e, 'right')} onDoubleClick={() => patch({ right: 25 })} />
      <aside className="ld-right">
        <div className="ld-log">
          <TableLog copy={exportLog} />
        </div>
        <div className="ld-tasks">
          <div className="ld-bar">
            <b>Im Blick</b>
            <span />
          </div>
          {state.tasks.map((t, i) => (
            <div className="ld-task" key={i}>
              <label>
                <input
                  type="checkbox"
                  checked={t.done}
                  onChange={() => patch({ tasks: state.tasks.map((a, j) => (j === i ? { ...a, done: !a.done } : a)) })}
                />
                {t.text}
              </label>
              <button className="ld-btn" onClick={() => patch({ tasks: state.tasks.filter((_, j) => i !== j) })}>
                <X size={14} />
              </button>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const input = e.currentTarget.querySelector('input')!;
              if (input.value.trim()) patch({ tasks: [...state.tasks, { text: input.value.trim(), done: false }] });
              input.value = '';
            }}
          >
            <input placeholder="Punkt hinzufügen …" />
            <button className="ld-btn">
              <Plus size={16} />
            </button>
          </form>
        </div>
      </aside>
      <footer className="ld-party">
        {ws.saveState === 'error' && (
          <button
            className="ld-btn"
            style={{ color: 'var(--red)' }}
            title={ws.lastError ?? ''}
            onClick={() => void ws.flush()}
          >
            Speichern fehlgeschlagen · Erneut versuchen
          </button>
        )}
        <div className="ld-members">
          {party.map((p) => {
            const m = hpOf(p);
            return (
              <button key={p.id} className="ld-item" onClick={() => show(p.id)} title={title(p)}>
                <Avatar p={p} />
                <span>
                  {title(p).split(' ')[0]}
                  {m?.kind === 'meter' ? (
                    <>
                      <small>
                        {m.value} / {m.max}
                      </small>
                      <i>
                        <em style={{ width: Math.min(100, (m.value * 100) / Math.max(1, m.max)) + '%' }} />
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
        <button className="ld-btn" title="Gruppe zusammenstellen" onClick={() => show('Gruppe')}>
          <Users size={17} />
          {!party.length && 'Gruppe'}
        </button>
        <button
          className="ld-btn"
          title="Würfeln"
          onClick={() => {
            roll('');
            show('Würfeln');
          }}
        >
          <Dices size={19} />
        </button>
        <button className="ld-btn" title="Zum klassischen Tisch" onClick={classic}>
          <PanelsTopLeft size={18} />
        </button>
      </footer>
      <dialog className="ld-dialog" ref={modal} onCancel={() => open('')}>
        <div className="ld-bar">
          <b>{active ? title(active) : dialog}</b>
          <span />
          <button className="ld-btn" onClick={() => show('')}>
            <X size={17} />
          </button>
        </div>
        {dialog === 'Würfeln' ? (
          <>
            <div className="ld-controls">
              {[4, 6, 8, 10, 12, 20, 100].map((n) => (
                <button
                  className="ld-btn"
                  key={n}
                  onClick={() => {
                    const s = 'W' + n + ' → ' + (1 + Math.floor(Math.random() * n));
                    roll(s);
                    ws.setLog(addNote(ws.log, logStamp(ws), s));
                  }}
                >
                  W{n}
                </button>
              ))}
            </div>
            <h2>{result}</h2>
          </>
        ) : active ? (
          <>
            <Avatar p={active} />
            {meter?.kind === 'meter' ? (
              <Sidebar page={active} only={meter.id} />
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const max = Number(e.currentTarget.querySelector('input')!.value);
                  if (max > 0)
                    ws.update(
                      active.id,
                      (p) => ({
                        ...p,
                        blocks: [
                          ...p.blocks,
                          { id: makeId(), kind: 'meter', style: 'bar', label: 'TP', value: max, max },
                        ],
                      }),
                      { immediate: true },
                    );
                }}
              >
                <input required type="number" placeholder="Max. TP" min={1} max={9999} />
                <button className="ld-btn">TP auf Figurenseite anlegen</button>
              </form>
            )}
            <button className="ld-btn" onClick={() => go(target(active))}>
              Figur öffnen <ArrowRight size={15} />
            </button>
          </>
        ) : (
          dialog && (
            <>
              <input
                autoFocus
                placeholder={dialog === 'Gruppe' ? 'Figur suchen und umschalten …' : 'Suchen …'}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <div className="ld-options">
                {options
                  .filter((p) => title(p).toLowerCase().includes(query.toLowerCase()))
                  .map((p) => (
                    <button className="ld-item" key={p.id} onClick={() => choose(p)}>
                      {dialog === 'Gruppe' && <input type="checkbox" readOnly checked={state.party.includes(p.id)} />}
                      <span>
                        {title(p)}
                        <small>{get(p.parentId)?.title}</small>
                      </span>
                    </button>
                  ))}
              </div>
            </>
          )
        )}
      </dialog>
    </div>
  );
}
