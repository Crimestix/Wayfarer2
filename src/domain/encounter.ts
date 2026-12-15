/**
 * Baustein „Begegnung“: Wesen (meist aus dem Bestiarium) mit Anzahl, etwa 3 × Flinkzahn und 1 × Moorschleicher. Am
 * Tisch steht jedes Wesen einzeln da, mit eigenen Trefferpunkten. Bewusst klein: keine Initiative, keine Runden.
 *
 * Ein Wesen, das noch nichts abbekommen hat (`hp` null), gilt als voll – es folgt also späteren Änderungen der
 * Trefferpunkte auf der Seite des Wesens. Die Nummern (`n`) bleiben fest, auch wenn die Anzahl sinkt.
 */
import { areaFirst } from './areas';
import type { BlockData } from './blocks';
import { lifeOfPage } from './desk';
import type { IdMaker } from './pages';
import { normalize, searchPages } from './search';
import { parseAdjust, type FieldSet } from './stats';
import type { DocNode, Page } from './types';

export interface FoeGroup {
  id: string;
  /** Seite des Wesens. */
  page: string;
  count: number;
}

export interface Foe {
  id: string;
  group: string;
  /** Nummer in der Gruppe (ab 1, fest). */
  n: number;
  /** Aktuelle Trefferpunkte; null = unberührt, also voll. */
  hp: number | null;
  down?: true;
}

export interface Encounter {
  groups: FoeGroup[];
  foes: Foe[];
  /** Gruppen oder jedes Wesen einzeln; fehlt = Vorbereiten Gruppen, am Tisch einzeln. */
  view?: 'groups' | 'each';
}

const MAX_COUNT = 99;

export function emptyEncounter(): Encounter {
  return { groups: [], foes: [] };
}

const untouched = (f: Foe) => f.hp === null && !f.down;
const clampCount = (n: number) => Math.max(1, Math.min(MAX_COUNT, Math.floor(Number.isFinite(n) ? n : 1)));

/** Wesen der Gruppe in Nummernfolge. */
export function foesOf(enc: Encounter, groupId: string): Foe[] {
  return enc.foes.filter((f) => f.group === groupId).sort((a, b) => a.n - b.n);
}

/** Wesen einer Gruppe auf `count` bringen. Weniger: zuerst unberührte, jeweils die höchste Nummer zuerst. */
function fitGroup(foes: Foe[], groupId: string, count: number, mkId: IdMaker): { kept: Foe[]; removed: Foe[] } {
  let kept = [...foes].sort((a, b) => a.n - b.n);
  const removed: Foe[] = [];
  while (kept.length > count) {
    const fresh = kept.filter(untouched);
    const drop = (fresh.length ? fresh : kept).reduce((a, b) => (b.n > a.n ? b : a));
    removed.push(drop);
    kept = kept.filter((f) => f !== drop);
  }
  let next = kept.reduce((m, f) => Math.max(m, f.n), 0);
  while (kept.length < count) kept.push({ id: mkId(), group: groupId, n: ++next, hp: null });
  return { kept, removed };
}

/**
 * Anzahl einer Gruppe ändern (mindestens 1). `removed`: die dabei weggefallenen Wesen (für „Rückgängig“),
 * `removedTouched`: wie viele davon Schaden hatten oder besiegt waren.
 */
export function setCount(enc: Encounter, groupId: string, count: number, mkId: IdMaker): { enc: Encounter; removed: Foe[]; removedTouched: number } {
  const g = enc.groups.find((x) => x.id === groupId);
  if (!g) return { enc, removed: [], removedTouched: 0 };
  const c = clampCount(count);
  const { kept, removed } = fitGroup(foesOf(enc, groupId), groupId, c, mkId);
  return {
    enc: { ...enc, groups: enc.groups.map((x) => (x.id === groupId ? { ...x, count: c } : x)), foes: [...enc.foes.filter((f) => f.group !== groupId), ...kept] },
    removed,
    removedTouched: removed.filter((f) => !untouched(f)).length,
  };
}

/** Wesen hinzufügen; dieselbe Seite noch einmal erhöht die Anzahl ihrer Gruppe. */
export function addGroup(enc: Encounter, pageId: string, count: number, mkId: IdMaker): Encounter {
  const c = clampCount(count);
  const same = enc.groups.find((g) => g.page === pageId);
  if (same) return setCount(enc, same.id, same.count + c, mkId).enc;
  const id = mkId();
  const foes: Foe[] = Array.from({ length: c }, (_, i) => ({ id: mkId(), group: id, n: i + 1, hp: null }));
  return { ...enc, groups: [...enc.groups, { id, page: pageId, count: c }], foes: [...enc.foes, ...foes] };
}

export function removeGroup(enc: Encounter, groupId: string): Encounter {
  return { ...enc, groups: enc.groups.filter((g) => g.id !== groupId), foes: enc.foes.filter((f) => f.group !== groupId) };
}

/** Hat eine Gruppe schon Spielstand (ein Wesen mit Schaden oder besiegt)? */
export function groupTouched(enc: Encounter, groupId: string): boolean {
  return enc.foes.some((f) => f.group === groupId && !untouched(f));
}

/**
 * „Rückgängig“ für weggenommene Wesen, angewandt auf den **jetzigen** Stand: sie kommen in ihre Gruppe zurück (die
 * Anzahl steigt mit) – fehlt die Gruppe, kommt sie an ihre alte Stelle `index` zurück. Was seitdem eingetragen wurde,
 * bleibt; schon vorhandene Wesen werden nicht doppelt, belegte Nummern neu vergeben.
 */
export function restoreFoes(enc: Encounter, group: FoeGroup, foes: readonly Foe[], index = enc.groups.length): Encounter {
  const have = new Set(enc.foes.map((f) => f.id));
  const back = foes.filter((f) => f.group === group.id && !have.has(f.id));
  const existing = enc.groups.find((g) => g.id === group.id);
  if (back.length === 0) return enc;
  const own = enc.foes.filter((f) => f.group === group.id);
  const taken = new Set(own.map((f) => f.n));
  let top = Math.max(0, ...own.map((f) => f.n), ...back.map((f) => f.n));
  const added = back.map((f) => {
    const n = taken.has(f.n) ? ++top : f.n;
    taken.add(n);
    return n === f.n ? f : { ...f, n };
  });
  const count = clampCount(own.length + added.length);
  const groups = existing
    ? enc.groups.map((g) => (g.id === group.id ? { ...g, count } : g))
    : [...enc.groups.slice(0, index), { ...group, count }, ...enc.groups.slice(index)];
  return { ...enc, groups, foes: [...enc.foes, ...added] };
}

/**
 * „Rückgängig“ für „Zurücksetzen“, angewandt auf den jetzigen Stand: Wesen, die seitdem unberührt blieben, bekommen
 * ihren alten Stand zurück; wer inzwischen neuen Schaden hat, behält ihn.
 */
export function undoReset(enc: Encounter, before: Encounter): Encounter {
  const old = new Map(before.foes.map((f) => [f.id, f]));
  let changed = false;
  const foes = enc.foes.map((f) => {
    const was = old.get(f.id);
    if (!was || !untouched(f) || untouched(was)) return f;
    changed = true;
    const next: Foe = { ...f, hp: was.hp };
    if (was.down) next.down = true;
    return next;
  });
  return changed ? { ...enc, foes } : enc;
}

export function moveGroup(enc: Encounter, groupId: string, dir: -1 | 1): Encounter {
  const i = enc.groups.findIndex((g) => g.id === groupId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= enc.groups.length) return enc;
  const groups = [...enc.groups];
  [groups[i], groups[j]] = [groups[j]!, groups[i]!];
  return { ...enc, groups };
}

/**
 * Wesen passend zu den Gruppen machen: fehlende ergänzen, verwaiste entfernen, doppelte Nummern neu vergeben. Gibt es
 * mehr Wesen mit Schaden als die Anzahl, steigt die Anzahl – Trefferpunkte gehen nie verloren.
 */
export function syncFoes(enc: Encounter, mkId: IdMaker): Encounter {
  const foes: Foe[] = [];
  const groups = enc.groups.map((g) => {
    const seenN = new Set<number>();
    const own = enc.foes.filter((f) => f.group === g.id);
    let top = own.reduce((m, f) => Math.max(m, Number.isInteger(f.n) && f.n > 0 ? f.n : 0), 0);
    const fixed = own.map((f) => {
      const n = Number.isInteger(f.n) && f.n > 0 && !seenN.has(f.n) ? f.n : ++top;
      seenN.add(n);
      return n === f.n ? f : { ...f, n };
    });
    const touched = fixed.filter((f) => !untouched(f)).length;
    const count = Math.max(clampCount(g.count), Math.min(MAX_COUNT, touched));
    foes.push(...fitGroup(fixed, g.id, count, mkId).kept);
    return count === g.count ? g : { ...g, count };
  });
  return { ...enc, groups, foes };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Begegnung aus Datei oder Zwischenablage – Unbrauchbares fällt weg, der Rest wird passend gemacht. */
export function reviveEncounter(raw: unknown, mkId: IdMaker): Encounter {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const ids = new Set<string>();
  const groups: FoeGroup[] = (Array.isArray(r['groups']) ? r['groups'] : []).flatMap((x): FoeGroup[] => {
    if (typeof x !== 'object' || x === null) return [];
    const g = x as Record<string, unknown>;
    if (typeof g['id'] !== 'string' || g['id'] === '' || ids.has(g['id']) || typeof g['page'] !== 'string' || g['page'] === '') return [];
    ids.add(g['id']);
    return [{ id: g['id'], page: g['page'], count: clampCount(isNum(g['count']) ? g['count'] : 1) }];
  });
  const foeIds = new Set<string>();
  const foes: Foe[] = (Array.isArray(r['foes']) ? r['foes'] : []).flatMap((x): Foe[] => {
    if (typeof x !== 'object' || x === null) return [];
    const f = x as Record<string, unknown>;
    if (typeof f['id'] !== 'string' || foeIds.has(f['id']) || typeof f['group'] !== 'string' || !ids.has(f['group'])) return [];
    foeIds.add(f['id']);
    const foe: Foe = { id: f['id'], group: f['group'], n: isNum(f['n']) ? f['n'] : 0, hp: isNum(f['hp']) ? f['hp'] : null };
    if (f['down'] === true) foe.down = true;
    return [foe];
  });
  const enc: Encounter = { groups, foes };
  if (r['view'] === 'groups' || r['view'] === 'each') enc.view = r['view'];
  return syncFoes(enc, mkId);
}

// ---------------------------------------------------------------- Am Tisch

/** Trefferpunkte eines Wesens: eigene, sonst das Höchste der Seite (null, wenn die Seite keine hat). */
export function foeHp(foe: Foe, life: { max: number } | null): number | null {
  return foe.hp ?? life?.max ?? null;
}

/**
 * „-5“, „+3“ oder „12“ für ein Wesen; zwischen 0 und dem Höchsten der Seite (ohne Höchstes nach oben offen).
 * null, wenn die Eingabe nicht passt (oder eine Änderung ohne bekannten Stand).
 */
export function adjustFoe(enc: Encounter, foeId: string, input: string, life: { max: number } | null): Encounter | null {
  const foe = enc.foes.find((f) => f.id === foeId);
  if (!foe) return null;
  const cur = foeHp(foe, life);
  if (cur === null && /^\s*[-+−]/.test(input)) return null;
  const n = parseAdjust(input, cur ?? 0);
  if (n === null) return null;
  const max = life?.max ?? null;
  const hp = Math.max(0, max === null ? n : Math.min(max, n));
  return { ...enc, foes: enc.foes.map((f) => (f.id === foeId ? { ...f, hp } : f)) };
}

export function toggleDown(enc: Encounter, foeId: string): Encounter {
  return {
    ...enc,
    foes: enc.foes.map((f) => {
      if (f.id !== foeId) return f;
      if (f.down) {
        const next = { ...f };
        delete next.down;
        return next;
      }
      return { ...f, down: true };
    }),
  };
}

export type FoeState = 'full' | 'hurt' | 'down';

export function foeState(hp: number | null, max: number | null, down: boolean): FoeState {
  if (down || hp === 0) return 'down';
  return hp !== null && max !== null && hp < max ? 'hurt' : 'full';
}

/** Gilt ein Wesen als besiegt – ausdrücklich angehakt oder bei 0 Lebenspunkten? */
export function foeDown(foe: Foe, hp: number | null): boolean {
  return foe.down === true || hp === 0;
}

/** Alle wieder voll und keiner besiegt. */
export function resetEncounter(enc: Encounter): Encounter {
  return { ...enc, foes: enc.foes.map((f) => ({ id: f.id, group: f.group, n: f.n, hp: null })) };
}

/** Hat die Begegnung schon Spielstand (Schaden oder Besiegte)? */
export function encounterTouched(enc: Encounter): boolean {
  return enc.foes.some((f) => !untouched(f));
}

/** „Flinkzahn 2“ – bei nur einem Wesen der Gruppe einfach „Flinkzahn“. */
export function foeLabel(title: string, n: number, count: number): string {
  return count > 1 ? `${title} ${n}` : title;
}

/** „3 × Flinkzahn, 1 × Moorschleicher“. */
export function encounterSummary(enc: Encounter, titleOf: (pageId: string) => string): string {
  return enc.groups.map((g) => `${g.count} × ${titleOf(g.page)}`).join(', ');
}

/**
 * Blöcke eines kopierten Textes (Vorlage oder „Duplizieren“): Begegnungen ohne Spielstand (alle Wesen voll), und ein
 * Feldsatz wird zum gewöhnlichen Werte-Block – es entsteht nie still ein zweiter. Mit `sourcePageId` (der Seite, aus
 * der kopiert wird) folgt er dem Feldsatz des Originals. Unverändert = dasselbe Objekt.
 */
export function freshInlineBlocks(doc: DocNode, sourcePageId: string | null = null): DocNode {
  const visit = (n: DocNode): DocNode => {
    if (n.type === 'wwBlock') {
      const b = n.attrs?.['data'] as BlockData | null | undefined;
      if (b && b.kind === 'encounter' && b.enc && Array.isArray(b.enc.foes) && encounterTouched(b.enc)) {
        return { ...n, attrs: { ...n.attrs, data: { ...b, enc: resetEncounter(b.enc) } } };
      }
      if (b && b.kind === 'stats' && b.stats?.define) {
        const stats = { ...b.stats, def: sourcePageId ? { page: sourcePageId, key: b.id } : null };
        delete stats.define;
        return { ...n, attrs: { ...n.attrs, data: { ...b, stats } } };
      }
    }
    if (!n.content) return n;
    const content = n.content.map(visit);
    return content.some((c, i) => c !== n.content?.[i]) ? { ...n, content } : n;
  };
  return visit(doc);
}

// ---------------------------------------------------------------- Auswahl

/** Soll „… im Bestiarium anlegen“ angeboten werden? Nur mit Suchwort und ohne Treffer gleichen Titels. */
export function offerNewFoe(hits: readonly Pick<Page, 'title'>[], query: string): boolean {
  const q = normalize(query.trim());
  return q !== '' && !hits.some((p) => normalize(p.title.trim()) === q);
}

/** „3 Flinkzahn“, „3x Flinkzahn“, „3 × Flinkzahn“ – ohne Zahl ist es eines. */
export function parseCountQuery(input: string): { count: number; query: string } {
  const m = /^\s*(\d{1,3})(?:\s*[x×*]\s+|\s*×\s*|\s+|$)(.*)$/i.exec(input);
  if (!m) return { count: 1, query: input.trim() };
  return { count: clampCount(Number(m[1])), query: (m[2] ?? '').trim() };
}

/**
 * Seiten zur Auswahl: Treffer der Suche mit dem Bestiarium zuerst – Personen und andere Seiten stehen darunter.
 * Ohne Suchwort die Seiten des Bestiariums nach Titel. Seiten mit Lebenspunkten (Wesen) stehen jeweils vor Seiten ohne
 * (Gliederungsseiten wie „Aberrationen“, Zauber, Regeln) – weggelassen wird keine.
 */
export function encounterCandidates(pages: Iterable<Page>, query: string, limit = 8, sets: readonly FieldSet[] = []): Page[] {
  const pool = [...pages].filter((p) => p.deletedAt === null && !p.isTemplate);
  const lifeFirst = (list: Page[]): Page[] => {
    const alive = list.map((p) => lifeOfPage(p, sets) !== null);
    return list.map((p, i) => ({ p, i })).sort((a, b) => Number(alive[b.i]) - Number(alive[a.i]) || a.i - b.i).map((x) => x.p);
  };
  if (query.trim() === '') {
    return lifeFirst(pool.filter((p) => p.area === 'bestiary').sort((a, b) => a.title.localeCompare(b.title, 'de'))).slice(0, limit);
  }
  return lifeFirst(
    areaFirst(
      searchPages(pool, query, 200).map((h) => h.page),
      'bestiary',
    ),
  ).slice(0, limit);
}
