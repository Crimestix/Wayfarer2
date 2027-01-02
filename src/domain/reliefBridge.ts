/**
 * Was RELIEF (die 3D-Karte der Welt) aus Weltwerk erfährt – reine Rechnung, nichts hier ändert eine Seite.
 *
 * RELIEF bekommt jede Seite nur in Kurzform: Titel, Zweitnamen, Arten, Kurzfassung, Banner und wer gerade wo ist. Der
 * Text einer Seite geht nie hinaus, denn dort stehen auch die Geheimnisse. Vorlagen, Papierkorb und die Bereiche
 * Gegenstände, Zauber und Regelwerk bleiben weg – auf der Karte haben sie keinen Platz.
 *
 * Zuerst geht ein vollständiger Stand hinaus (`stand`), danach nur, was sich geändert hat (`seiten`, `welt`).
 */
import { dayIndexOf, formatClock, formatLongDate, moonFraction, moonPhaseIndex, MINUTES_PER_DAY, MOON_PHASES, type World } from './calendar';
import { buildContainerIndex } from './location';
import { displayTitle, kindsOf } from './pages';
import { eventOwnPageIds, pageKind } from './pinKind';
import type { PinKind } from './map';
import { currentEntry, entryPin, resolvePin } from './presence';
import { sectionOf } from './tree';
import type { Page, Section } from './types';

/** Fassung der Nachrichten. RELIEF lehnt eine höhere ab, statt sie falsch zu verstehen. */
export const RELIEF_VERSION = 1;

const SENT_SECTIONS: readonly Section[] = ['world', 'story', 'party', 'bestiary'];

/** Kurzform einer Seite. Leeres fehlt, damit der Stand klein bleibt. */
export interface PageBrief {
  id: string;
  titel: string;
  bereich: Section;
  /** Ort, Person, Ereignis oder Sache (wie bei Pins). */
  sorte: PinKind;
  eltern?: string;
  zweitnamen?: string[];
  /** Namen der Arten (Vorlagen). */
  arten?: string[];
  kurz?: string;
  banner?: string;
  /** Seiten, auf deren Karten diese Seite liegt. */
  liegtIn?: string[];
  /** Personen: Seiten der Orte, an denen sie jetzt sind. Fehlt bei Personen = unterwegs oder unbekannt. */
  istBei?: string[];
}

export interface WorldBrief {
  /** Weltzeit in Minuten. */
  zeit: number;
  /** Minuten seit Mitternacht. */
  minute: number;
  uhr: string;
  /** Ausgeschriebenes Datum – null ohne Kalender. */
  datum: string | null;
  monde: { name: string; farbe: string; phase: string; anteil: number }[];
  /** Aufenthaltsort der Gruppe (Seite). */
  gruppeBei: string | null;
}

export interface ReliefState {
  pages: ReadonlyMap<string, PageBrief>;
  world: WorldBrief;
}

export type ReliefMessage =
  | { v: number; art: 'stand'; kampagne: string; seiten: PageBrief[]; welt: WorldBrief }
  | { v: number; art: 'seiten'; neu: PageBrief[]; weg: string[] }
  | { v: number; art: 'welt'; welt: WorldBrief }
  | { v: number; art: 'antwort'; befehl: string; ok: boolean; grund?: string };

/** Wünsche von RELIEF. Bisher nur solche, die nichts ändern. */
export interface ReliefCommand {
  id: string;
  art: 'seite.oeffnen';
  seite: string;
}

export function worldBrief(world: World): WorldBrief {
  const cal = world.calendar;
  const now = Math.max(0, Math.floor(world.now));
  return {
    zeit: now,
    minute: now % MINUTES_PER_DAY,
    uhr: formatClock(now),
    datum: cal ? formatLongDate(cal, dayIndexOf(now)) : null,
    monde: (cal?.moons ?? []).map((m) => ({
      name: m.name,
      farbe: m.color,
      phase: MOON_PHASES[moonPhaseIndex(m, now)] ?? '',
      anteil: Math.round(moonFraction(m, now) * 1000) / 1000,
    })),
    gruppeBei: world.placeId,
  };
}

/** Der Stand für RELIEF, aus allen Seiten und der Weltzeit. */
export function reliefState(pages: readonly Page[], world: World, events: readonly { title: string; pageId: string | null }[] = []): ReliefState {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const get = (id: string) => byId.get(id);
  const sent = (p: Page | undefined): p is Page => p !== undefined && p.deletedAt === null && SENT_SECTIONS.includes(sectionOf(p));
  const eventPageIds = eventOwnPageIds(pages, events);
  const containers = buildContainerIndex(pages);
  const list = (ids: readonly string[]) => [...new Set(ids)].filter((id) => sent(get(id)));

  /** Wo eine Person jetzt ist: laut Tagesablauf am Ort des Pins, sonst auf den Karten, auf denen sie steht. */
  const personAt = (p: Page): string[] => {
    if (p.presence?.mode !== 'moving') return list(containers.get(p.id) ?? []);
    const entry = currentEntry(p.presence.routine, world, get);
    const hit = entry ? resolvePin(entryPin(entry), get) : null;
    if (!hit) return [];
    return list([hit.pin.pageId !== null && hit.pin.pageId !== p.id && sent(get(hit.pin.pageId)) ? hit.pin.pageId : hit.page.id]);
  };

  const out = new Map<string, PageBrief>();
  for (const p of pages) {
    if (!sent(p)) continue;
    const brief: PageBrief = { id: p.id, titel: displayTitle(p), bereich: sectionOf(p), sorte: pageKind(p, eventPageIds) };
    if (sent(p.parentId !== null ? get(p.parentId) : undefined)) brief.eltern = p.parentId as string;
    if (p.aliases.length > 0) brief.zweitnamen = [...p.aliases];
    const kinds = kindsOf(p, get).map(displayTitle);
    if (kinds.length > 0) brief.arten = kinds;
    const summary = p.summary.trim();
    if (summary !== '') brief.kurz = summary;
    if (p.banner) brief.banner = p.banner.file;
    if (brief.sorte === 'person') {
      const at = personAt(p);
      if (at.length > 0) brief.istBei = at;
    } else {
      const inside = list(containers.get(p.id) ?? []);
      if (inside.length > 0) brief.liegtIn = inside;
    }
    out.set(p.id, brief);
  }
  return { pages: out, world: worldBrief(world) };
}

export function fullMessage(campaign: string, s: ReliefState): ReliefMessage {
  return { v: RELIEF_VERSION, art: 'stand', kampagne: campaign, seiten: [...s.pages.values()], welt: s.world };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Was sich zwischen zwei Ständen geändert hat – leer, wenn nichts. */
export function changeMessages(before: ReliefState, after: ReliefState): ReliefMessage[] {
  const out: ReliefMessage[] = [];
  const neu = [...after.pages.values()].filter((p) => !same(before.pages.get(p.id), p));
  const weg = [...before.pages.keys()].filter((id) => !after.pages.has(id));
  if (neu.length > 0 || weg.length > 0) out.push({ v: RELIEF_VERSION, art: 'seiten', neu, weg });
  if (!same(before.world, after.world)) out.push({ v: RELIEF_VERSION, art: 'welt', welt: after.world });
  return out;
}

/** Wunsch von RELIEF lesen – null, wenn er unbekannt oder unvollständig ist. */
export function readCommand(text: string): ReliefCommand | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const { id, art, seite } = r;
  if (typeof id !== 'string' || id === '' || id.length > 80 || art !== 'seite.oeffnen' || typeof seite !== 'string') return null;
  return { id, art, seite };
}
