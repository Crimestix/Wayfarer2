/**
 * „Wartet bei …“: Szenen sind ein Vorrat vorbereiteter Momente, in die die Spieler hineinlaufen. Eine Szene wartet
 * - bei einer Seite (Ort, Person oder etwas anderes: `Page.waitsAt`),
 * - an einem Pin auf einer Karte (`Page.stage`, von der Karte aus gewählt) – oder
 * - überall (beides fehlt): immer griffbereit.
 * Immer nur eines davon. Dazu kann ein Zeitfenster kommen (`Page.window`). Reine Rechnung; nichts startet von selbst,
 * nichts verschwindet still: passt die Uhrzeit nicht, steht die Szene trotzdem da, und gibt es ihren Ort nicht mehr,
 * wartet sie überall.
 */
import type { World } from './calendar';
import { buildContainerIndex, type ContainerIndex } from './location';
import { displayTitle } from './pages';
import { formatWindow, pinLabel, resolvePin, samePin, whereIs, windowMatches } from './presence';
import { isStoryPage, outlineIds, storyKindOf, storyTree } from './story';
import { ancestors, sectionOf, type TreeIndex } from './tree';
import type { Page, PinRef, Section } from './types';

type Lookup = (id: string) => Page | undefined;

export type Wait = { kind: 'page'; pageId: string } | { kind: 'pin'; pin: PinRef };

const alive = (p: Page | undefined): p is Page => p !== undefined && p.deletedAt === null && !p.isTemplate;

/** Wo die Seite wartet; null = überall. */
export function waitOf(page: Pick<Page, 'stage' | 'waitsAt'>): Wait | null {
  if (page.waitsAt !== undefined) return { kind: 'page', pageId: page.waitsAt };
  return page.stage ? { kind: 'pin', pin: page.stage } : null;
}

export function sameWait(a: Wait | null, b: Wait | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === 'page') return b.kind === 'page' && a.pageId === b.pageId;
  return b.kind === 'pin' && samePin(a.pin, b.pin);
}

/** Setzt, wo die Seite wartet (null = überall). Gleiches gibt dieselbe Seite zurück. */
export function setWait(page: Page, wait: Wait | null, now: number): Page {
  if (sameWait(waitOf(page), wait)) return page;
  const { waitsAt: _old, ...rest } = page;
  return {
    ...rest,
    updatedAt: now,
    stage: wait?.kind === 'pin' ? { ...wait.pin } : null,
    ...(wait?.kind === 'page' ? { waitsAt: wait.pageId } : {}),
  };
}

/** Name dessen, bei dem die Seite wartet („Mühle“, bei einem Pin „Mühle (Karte)“); null, wenn es das nicht mehr gibt. */
export function waitLabel(wait: Wait, get: Lookup): string | null {
  if (wait.kind === 'pin') return pinLabel(wait.pin, get);
  const p = get(wait.pageId);
  return alive(p) ? displayTitle(p) : null;
}

/** Seite, um die es geht: die gewählte oder die, zu der der Pin führt. */
export function waitPageId(wait: Wait, get: Lookup): string | null {
  if (wait.kind === 'page') return alive(get(wait.pageId)) ? wait.pageId : null;
  const id = resolvePin(wait.pin, get)?.pin.pageId ?? null;
  return id !== null && alive(get(id)) ? id : null;
}

/** Der Satz auf der Seite einer Szene: wann sie sich am Spieltisch meldet. */
export function waitNote(page: Page, get: Lookup, sceneName: string): string {
  if (page.playState !== null) return 'Erledigt – meldet sich am Spieltisch nicht mehr.';
  const wait = waitOf(page);
  if (wait === null) {
    return storyKindOf(page) === 'scene'
      ? 'Am Spieltisch immer griffbereit unter „Jederzeit“.'
      : `Meldet sich am Spieltisch nicht. Dafür gibst du ihr die Art „${sceneName}“ – oder wählst, wo sie wartet.`;
  }
  if (waitLabel(wait, get) === null) return 'Den Ort oder die Person gibt es nicht mehr. Am Spieltisch steht die Seite deshalb unter „Jederzeit“.';
  const target = get(waitPageId(wait, get) ?? '');
  return target
    ? `Meldet sich am Spieltisch, sobald die Gruppe dort ist – oder du „${displayTitle(target)}“ öffnest.`
    : 'Meldet sich am Spieltisch, sobald die Gruppe dort ist.';
}

// ---------------------------------------------------------------- Der Vorrat am Spieltisch

export interface PoolItem {
  page: Page;
  /** Bei wem oder wo – null, wenn es der Ort der Gruppe selbst ist oder die Szene überall wartet. */
  where: string | null;
  /** Zeitfenster als Text; ohne Fenster null. */
  timeText: string | null;
  /** Passt die Uhrzeit (ohne Fenster immer)? */
  timeFits: boolean;
  /** Ort oder Person gibt es nicht mehr. */
  lost: boolean;
}

export interface ScenePool {
  /** Wartet dort, wo die Gruppe ist: am Ort, bei jemandem dort, in der Gruppe, bei der geöffneten Seite, ringsum. */
  here: PoolItem[];
  /** Wartet überall. */
  anytime: PoolItem[];
  /** Wartet anderswo. */
  elsewhere: PoolItem[];
}

export interface PoolInput {
  pages: readonly Page[];
  tree: TreeIndex;
  world: Pick<World, 'calendar' | 'now'>;
  /** Ort der Gruppe. */
  placeId: string | null;
  /** Wer und was gerade am Ort ist (`presentAt`), dazu die Gruppe. */
  closeIds: readonly string[];
  /**
   * Seite, die am Tisch vorn liegt: was bei ihr wartet, liegt nah. Ist es selbst eine Szene, zählt, wo sie wartet –
   * so bleibt die Liste stehen, während man eine Szene daraus ansieht.
   */
  frontId: string | null;
  /** Laufende Szene – sie steht nicht im Vorrat. */
  runningId: string | null;
  /** Kapitel (oder andere Elternseite), in dem zuletzt gespielt wurde: seine Szenen stehen unter „Jederzeit“ vorn. */
  chapterId: string | null;
}

/**
 * „Liegt in“ über Karten, ohne Rückwege: führt auf der Karte einer Stadt ein Pin zurück zur Region (auch über Umwege),
 * liegt die Region nicht in der Stadt. Was der Baum bestätigt, gilt; sonst zählen Pins, die im Kreis führen, nicht.
 */
function containment(raw: ContainerIndex, tree: TreeIndex): ContainerIndex {
  const reach = new Map<string, Set<string>>();
  const above = (id: string) => {
    const known = reach.get(id);
    if (known) return known;
    const found = surroundings(id, tree, raw);
    reach.set(id, found);
    return found;
  };
  const out = new Map<string, readonly string[]>();
  for (const [child, parents] of raw) {
    const inTree = new Set(ancestors(tree, child).map((p) => p.id));
    out.set(child, parents.filter((p) => inTree.has(p) || !above(p).has(child)));
  }
  return out;
}

/** Alles, worin eine Seite liegt: im Baum darüber und auf Karten, beliebig tief. */
function surroundings(id: string, tree: TreeIndex, index: ContainerIndex): Set<string> {
  const out = new Set<string>();
  const queue = [id];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const up of [...ancestors(tree, next).map((p) => p.id), ...(index.get(next) ?? [])]) {
      if (up === id || out.has(up)) continue;
      out.add(up);
      queue.push(up);
    }
  }
  return out;
}

/** Gehört die Seite in den Vorrat? Noch nicht gespielte Szenen – und jede andere offene Seite der Geschichte, die irgendwo wartet. */
export function inPool(page: Page): boolean {
  return alive(page) && isStoryPage(page) && page.playState === null && (storyKindOf(page) === 'scene' || waitOf(page) !== null);
}

/**
 * Der Vorrat an Szenen, aufgeteilt nach dem, was gerade naheliegt. „Hier“ beginnt mit dem, was genau am Ort oder bei
 * jemandem dort wartet, dann folgen Orte innerhalb und Orte ringsum. Wer umherzieht (Tagesablauf), zählt nur, wenn er
 * wirklich da ist. Szenen, deren Uhrzeit nicht passt, stehen jeweils dahinter. Sonst in der Reihenfolge der Gliederung.
 */
export function scenePool(input: PoolInput): ScenePool {
  const { pages, tree, world, placeId, runningId, chapterId } = input;
  const get: Lookup = (id) => tree.get(id);
  const open = pages.filter((p) => inPool(p) && p.id !== runningId);
  const out: ScenePool = { here: [], anytime: [], elsewhere: [] };
  if (open.length === 0) return out;

  const rankOf = new Map(outlineIds(storyTree(tree)).map((id, i) => [id, i]));
  const order = (p: Page) => rankOf.get(p.id) ?? rankOf.size;
  const close = new Set(input.closeIds);
  if (placeId !== null) close.add(placeId);
  /** Karten, an deren Pins ohne Seite die angesehene oder laufende Szene wartet. */
  const openMaps = new Set<string>();
  for (const id of [input.frontId, runningId]) {
    const page = id === null ? undefined : get(id);
    if (!page) continue;
    const wait = isStoryPage(page) ? waitOf(page) : null;
    const target = isStoryPage(page) ? (wait ? waitPageId(wait, get) : null) : page.id;
    if (target !== null) close.add(target);
    else if (wait?.kind === 'pin') openMaps.add(wait.pin.mapPageId);
  }
  const direct = buildContainerIndex(pages);
  const index = containment(direct, tree);
  const around = placeId === null ? new Set<string>() : surroundings(placeId, tree, index);

  /** Steht die Gruppenmarke an diesem Pin? Frei gesetzt trägt sie keinen Pin, liegt aber genau auf ihm. */
  const partyAt = (ref: PinRef): boolean => {
    const hit = resolvePin(ref, get);
    if (!hit) return false;
    const { party, partyPinId } = hit.tab.map;
    return partyPinId !== null ? partyPinId === ref.pinId : party !== null && party.x === hit.pin.x && party.y === hit.pin.y;
  };

  /** 0 = genau hier, 1 = innerhalb des Orts, 2 = ringsum, null = anderswo. */
  const nearness = (wait: Wait): number | null => {
    const id = waitPageId(wait, get);
    if (id !== null && close.has(id)) return 0;
    if (id === null && wait.kind === 'pin') {
      const { mapPageId } = wait.pin;
      if (partyAt(wait.pin)) {
        // Die Gruppenmarke steht hier, der Ort der Gruppe ist aber noch der vorige. Führt auf derselben Karte ein Pin zu
        // ihm, stimmt die Marke sicher; sonst kann sie von früher sein und zählt nur als „ringsum“.
        if (placeId === null || mapPageId === placeId || direct.get(placeId)?.includes(mapPageId)) return 0;
        if (around.has(mapPageId)) return 2;
      }
      if (close.has(mapPageId) || openMaps.has(mapPageId)) return 1;
    }
    if (placeId === null) return null;
    const target = id === null ? undefined : get(id);
    const moving = target?.presence?.mode === 'moving';
    // Wer umherzieht, ist dort, wo ihn sein Tagesablauf gerade hinstellt; ein fester Pin bleibt aber, wo er ist.
    if (target && moving && wait.kind === 'page') {
      const now = whereIs(target, world, pages);
      return now.kind === 'routine' ? nearness({ kind: 'pin', pin: now.pin }) : null;
    }
    if (id !== null && !moving) {
      if (direct.get(id)?.includes(placeId)) return 1;
      if (surroundings(id, tree, index).has(placeId)) return 1;
      if (around.has(id) || direct.get(placeId)?.includes(id)) return 2;
    }
    if (wait.kind === 'pin') {
      const map = wait.pin.mapPageId;
      if (map === placeId || surroundings(map, tree, index).has(placeId)) return 1;
    }
    return null;
  };

  const near = new Map<string, number>();
  for (const page of open) {
    const wait = waitOf(page);
    const label = wait ? waitLabel(wait, get) : null;
    const lost = wait !== null && label === null;
    const item: PoolItem = {
      page,
      where: wait !== null && waitPageId(wait, get) === placeId && placeId !== null ? null : label,
      timeText: page.window ? formatWindow(page.window, world.calendar) : null,
      timeFits: page.window === null || windowMatches(page.window, world),
      lost,
    };
    if (wait === null || lost) out.anytime.push(item);
    else {
      const n = nearness(wait);
      if (n === null) out.elsewhere.push(item);
      else {
        near.set(page.id, n);
        out.here.push(item);
      }
    }
  }

  const time = (i: PoolItem) => (i.timeFits ? 0 : 1);
  const beside = (i: PoolItem) => (chapterId !== null && i.page.parentId === chapterId ? 0 : 1);
  out.here.sort((a, b) => time(a) - time(b) || (near.get(a.page.id) ?? 0) - (near.get(b.page.id) ?? 0) || order(a.page) - order(b.page));
  out.anytime.sort((a, b) => time(a) - time(b) || beside(a) - beside(b) || order(a.page) - order(b.page));
  out.elsewhere.sort((a, b) => order(a.page) - order(b.page));
  return out;
}

/** Kleine Zeile unter dem Titel: wo und wann – leer, wenn es nichts zu sagen gibt. */
export function poolItemNote(item: PoolItem): string {
  const time = item.timeText === null ? null : item.timeFits ? item.timeText : `erst ${item.timeText}`;
  return [item.lost ? 'Ort oder Person gibt es nicht mehr' : item.where, time].filter((t) => t !== null).join(' · ');
}

// ---------------------------------------------------------------- Auf der Seite eines Orts oder einer Person

/**
 * Seiten der Geschichte, die bei dieser Seite warten: ausdrücklich, an einem Pin, der zu ihr führt, oder an einem
 * namenlosen Pin auf ihrer Karte. Offene zuerst, dann erledigte; sonst nach ihrer Reihenfolge.
 */
export function scenesWaitingFor(pageId: string, pages: readonly Page[], get: Lookup): Page[] {
  return pages
    .filter((p) => {
      if (!alive(p) || !isStoryPage(p)) return false;
      const wait = waitOf(p);
      if (wait === null) return false;
      const target = waitPageId(wait, get);
      return target === pageId || (target === null && wait.kind === 'pin' && wait.pin.mapPageId === pageId && resolvePin(wait.pin, get) !== null);
    })
    .sort((a, b) => Number(a.playState !== null) - Number(b.playState !== null) || a.order - b.order || displayTitle(a).localeCompare(displayTitle(b), 'de'));
}

/** Bereiche, deren Seiten ohne Suchwort angeboten werden – Regeln, Zauber und Gegenstände nur, wenn man sie sucht. */
const OFFERED: readonly Section[] = ['world', 'party', 'bestiary'];

/**
 * Seiten für „Wartet bei …“: ohne Suchwort Personen und Orte (mit Karte oder auf einer Karte) zuerst, mit Suchwort
 * alle Seiten außerhalb der Geschichte, deren Titel oder Zweitname passt – beginnt der Titel so, steht er vorn.
 */
export function waitCandidates(pages: readonly Page[], query: string, limit = 12): Page[] {
  const q = query.trim().toLocaleLowerCase('de');
  const title = (p: Page) => displayTitle(p).toLocaleLowerCase('de');
  const pool = pages.filter((p) => alive(p) && !p.story);
  if (q !== '') {
    const rank = (p: Page) => (title(p) === q ? 0 : title(p).startsWith(q) ? 1 : 2) + (OFFERED.includes(sectionOf(p)) ? 0 : 3);
    return pool
      .filter((p) => title(p).includes(q) || p.aliases.some((a) => a.toLocaleLowerCase('de').includes(q)))
      .sort((a, b) => rank(a) - rank(b) || title(a).localeCompare(title(b), 'de'))
      .slice(0, limit);
  }
  const index = buildContainerIndex(pages);
  const known = (p: Page) => p.presence !== null || p.tabs.some((t) => t.map !== undefined) || index.has(p.id);
  return pool
    .filter((p) => OFFERED.includes(sectionOf(p)))
    .sort((a, b) => Number(known(b)) - Number(known(a)) || title(a).localeCompare(title(b), 'de'))
    .slice(0, limit);
}
