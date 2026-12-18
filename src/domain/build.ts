/**
 * Charakterbau: die **Wahlen** einer Figur als Einträge in charDoc (Pfad → Wert mit Stempel). Die Zahlen des Bogens
 * stehen hier nie – sie rechnet die reine Ableitung (domain/character: deriveCharacter). Eigene Werte (`v/<Feld>`)
 * gehen der Ableitung vor; „Beide ändern alles“ (Entscheidung 2) gilt für jeden Pfad einzeln.
 *
 * Alle Pfade passen in die Gestalt, die der Dienst prüft (charDoc.isCharPath: Kleinbuchstaben vorn, höchstens drei
 * Abschnitte aus [A-Za-z0-9_-]{1,80}) – der laufende Dienst muss dafür nicht geändert werden.
 *
 * Aufstieg (Entscheidung 3) hängt nur weitere `lvl/<n>` an, frei bis 20 (seit 17. 12. 2026 ohne Freigabe; ein altes
 * `gm/lvl` bleibt gespeichert) (Vertrag „Aufstieg, Klassenkombination, Zauber“ in docs/charakterbau.md; Rechnungen in domain/levelUp).
 *
 * Diese Datei: Typen, Pfade und kleine Leser. Vertrag in docs/charakterbau.md („Vertrag Charakterbau“).
 */
import { isCharPath, type CharEntries, type Json } from './charDoc';
import type { AbilityKey } from './ruleBlocks';
import type { CharChanges } from './sheet';
import { ABILITY_KEYS, isChoiceId } from './ruleBlocks';

/** Verfahren für die Grundwerte der Attribute (Entscheidung 6). */
export type AbilityMethod = 'standard' | 'pointbuy' | 'roll' | 'free';

export const ABILITY_METHODS: readonly { key: AbilityMethod; label: string }[] = [
  { key: 'standard', label: 'Standardreihe' },
  { key: 'pointbuy', label: 'Punktekauf' },
  { key: 'roll', label: 'Würfeln (4W6)' },
  { key: 'free', label: 'Frei' },
];

/** Vorbelegtes Verfahren (Schritt „Einstellungen“): gilt, solange keins gewählt ist. */
export const DEFAULT_ABILITY_METHOD: AbilityMethod = 'standard';

/** Das geltende Verfahren: das gewählte, sonst die Vorbelegung. */
export const abilityMethodOf = (v: Pick<BuildView, 'method'>): AbilityMethod => v.method ?? DEFAULT_ABILITY_METHOD;

/** 5E 2024: Standardreihe, Punktekauf mit 27 Punkten (Kosten je Wert 8–15), Würfeln 4W6 ohne den niedrigsten. */
export const STANDARD_ARRAY: readonly number[] = [15, 14, 13, 12, 10, 8];
export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_COST: Readonly<Record<number, number>> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

/** Eine Charakterstufe: welche Klasse (Seitenkennung) und – ab Stufe 2 – das gewürfelte TP-Ergebnis (Entscheidung 7). */
export interface LevelEntry {
  cls: string;
  /** Würfelergebnis (ohne Kon-Modifikator); null auf Stufe 1 (dort gilt das Höchste des Trefferwürfels). */
  hp: number | null;
}

/** Startausrüstung einer Quelle: Kennung der Möglichkeit ('A', 'B' …) oder 'gold' (nur das Gold der letzten Möglichkeit). */
export type EquipPick = string;

/** Pseudo-Quelle für die Wahlen, die 5E jeder Figur gibt (zwei Standardsprachen …). */
export const BASE_SOURCE = '_base';

/** Kennungen der Wahlen, die die Ableitung selbst bildet (nicht im Baustein gespeichert). */
export const BUILTIN_CHOICES = {
  /** Unterklasse – gespeichert nicht als Wahl, sondern unter `sub/<Klasse>` (siehe B.subclass). */
  subclass: 'subclass',
  /** Größe der Spezies, wenn sie mehrere nennt. */
  size: 'size',
  /** Attribute des Hintergrunds (+2/+1 oder +1/+1/+1). */
  abilities: 'abilities',
  /** Zwei Standardsprachen (Quelle BASE_SOURCE). */
  languages: 'languages',
} as const;

/**
 * Die Pfade des Charakterbaus (ergänzen `P` aus domain/charDoc; beide teilen sich die Einträge einer Figur).
 *
 * | Pfad                                   | Wert                          |
 * |----------------------------------------|-------------------------------|
 * | `lvl/<n>` (n = 1, 2 …)                 | LevelEntry `{cls, hp}`        |
 * | `sub/<Klassenseite>`                   | Seitenkennung der Unterklasse |
 * | `sp`                                   | Seitenkennung der Spezies     |
 * | `bg`                                   | Seitenkennung des Hintergrunds|
 * | `abil/method`                          | AbilityMethod                 |
 * | `abil/<str…cha>`                       | Grundwert (Zahl, vor Boni)    |
 * | `abil/bonus-<str…cha>`                 | Zusatzbonus (Zahl, Rechentafel)|
 * | `abil/rolls`                           | number[] (gewürfelte Summen)  |
 * | `choice/<Quellseite>/<Wahl>/<Stufe>`   | string[] (gewählte Kennungen; bei Attributen mit Wiederholung) |
 * | `choice/<Seite>/<Wahl>/<Stufe>-<Mal>`  | dasselbe für eine **gewährte** Seite (Talent …): `<Mal>` = instanceTag(wer gewährt) |
 * | `equip/<Quellseite>`                   | EquipPick ('A', 'B' …, 'gold')|
 * | `equipgp/<Quellseite>`                 | Zahl: Gold, das die gewählte Startausrüstung gutgeschrieben hat (für einen späteren Wechsel) |
 * | `st/built`                             | true, sobald „Zum Bogen“ einmal gedrückt wurde |
 * | `hp/<n>` (n = 1 … 20)                  | Zahl ≥ 1: TP-Höchstwert insgesamt auf Stufe n, von Hand eingetragen (ersetzt die Würfe bis n; activeHpTotal); festgehalten `{max, bonus}` (bonus = TP-Anteil ohne Würfel beim Festhalten, settleHpTotalChanges) |
 * | `gm/lvl`                               | Zahl 1–20: frühere Freigabe des Aufstiegs (schreibt nur der Spielleiter; seit 17. 12. 2026 ohne Wirkung, bleibt gespeichert) |
 *
 * `<Stufe>` einer Wahl: die Stufe, auf der sie fällt – Klassenstufe bei Klasse/Unterklasse und ihren Fähigkeiten
 * (und bei dort gewährten Talenten), sonst die Charakterstufe (Spezies, Hintergrund, Herkunftstalent: 1).
 *
 * `<Mal>` trennt die Male einer gewährten Seite: dasselbe wiederholbare Talent zweimal (Eingeweihter der Magie über den
 * Hintergrund und über „Vielseitig“) hat je Mal eigene Wahlen, und ein anderer Hintergrund mit demselben Talent beginnt
 * mit leeren Wahlen (die alten bleiben gespeichert und gelten beim Zurückwechseln wieder).
 */
export const B = {
  level: (n: number): string => `lvl/${n}`,
  subclass: (classPage: string): string => `sub/${classPage}`,
  species: 'sp',
  background: 'bg',
  abilityMethod: 'abil/method',
  abilityBase: (k: AbilityKey): string => `abil/${k}`,
  abilityBonus: (k: AbilityKey): string => `abil/bonus-${k}`,
  abilityRolls: 'abil/rolls',
  choice: (sourcePage: string, choiceId: string, level: number, inst?: string): string => `choice/${sourcePage}/${choiceId}/${level}${inst ? `-${inst}` : ''}`,
  equip: (sourcePage: string): string => `equip/${sourcePage}`,
  /** Gold, das die gewählte Startausrüstung dieser Quelle auf st/gp gutgeschrieben hat (fehlt bei älteren Figuren). */
  equipGold: (sourcePage: string): string => `equipgp/${sourcePage}`,
  built: 'st/built',
  /** Frühere Freigabe des Aufstiegs (nur Spielleiter); bleibt gespeichert, begrenzt seit 17. 12. 2026 nichts mehr. */
  release: 'gm/lvl',
  /** TP-Höchstwert insgesamt auf Stufe n (Wunsch 17. 12. 2026, wie „Trefferpunkte überschreiben“ bei D&D Beyond): ersetzt
   * die Würfe der Stufen 1 … n; spätere Stufen kommen wieder mit Wurf dazu. Siehe activeHpTotal. */
  hpTotal: (n: number): string => `hp/${n}`,
} as const;

/** Vorsatz der Pfade, die nur der Spielleiter schreibt (der Dienst lehnt sie von Spielern ab: playerTable.acceptPush). */
export const GM_PREFIX = 'gm/';

/** Kurze Kennung eines Mals (FNV-1a, Basis 36) aus der Beschreibung, wer eine Seite gewährt. */
export function instanceTag(origin: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < origin.length; i++) {
    h ^= origin.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Höchste Stufe, die der Charakterbau anbietet. */
export const MAX_LEVEL = 20;

/** Ist der Pfad gültig (Gestalt beim Dienst) – z. B. vor dem Schreiben einer Wahl mit einer langen Seitenkennung. */
export const isBuildPath = (path: string): boolean => isCharPath(path);

/** Bedeutung eines Pfades des Charakterbaus; null = keiner (dann evtl. ein Pfad aus charDoc.P). */
export type BuildPath =
  | { kind: 'level'; n: number }
  | { kind: 'subclass'; classPage: string }
  | { kind: 'species' }
  | { kind: 'background' }
  | { kind: 'abilityMethod' }
  | { kind: 'abilityBase'; ability: AbilityKey }
  | { kind: 'abilityBonus'; ability: AbilityKey }
  | { kind: 'abilityRolls' }
  | { kind: 'choice'; source: string; choice: string; level: number; inst?: string }
  | { kind: 'equip'; source: string }
  | { kind: 'release' }
  | { kind: 'hpTotal'; n: number };

const isAbility = (x: string): x is AbilityKey => (ABILITY_KEYS as readonly string[]).includes(x);
const posInt = (x: string | undefined): number | null => (x && /^[1-9][0-9]{0,2}$/.test(x) ? Number(x) : null);

export function parseBuildPath(path: string): BuildPath | null {
  if (path === B.species) return { kind: 'species' };
  if (path === B.background) return { kind: 'background' };
  if (path === B.abilityMethod) return { kind: 'abilityMethod' };
  if (path === B.abilityRolls) return { kind: 'abilityRolls' };
  if (path === B.release) return { kind: 'release' };
  const p = path.split('/');
  if (p[0] === 'lvl' && p.length === 2) {
    const n = posInt(p[1]);
    return n ? { kind: 'level', n } : null;
  }
  if (p[0] === 'hp' && p.length === 2) {
    const n = posInt(p[1]);
    return n && n <= MAX_LEVEL ? { kind: 'hpTotal', n } : null;
  }
  if (p[0] === 'sub' && p.length === 2 && p[1]) return { kind: 'subclass', classPage: p[1] };
  if (p[0] === 'abil' && p.length === 2 && p[1]) {
    if (isAbility(p[1])) return { kind: 'abilityBase', ability: p[1] };
    const b = p[1].startsWith('bonus-') ? p[1].slice(6) : '';
    if (isAbility(b)) return { kind: 'abilityBonus', ability: b };
    return null;
  }
  if (p[0] === 'choice' && p.length === 4 && p[1] && p[2] && isChoiceId(p[2])) {
    const m = /^([1-9][0-9]{0,2})(?:-([0-9a-z]{1,12}))?$/.exec(p[3] ?? '');
    if (!m) return null;
    return m[2] ? { kind: 'choice', source: p[1], choice: p[2], level: Number(m[1]), inst: m[2] } : { kind: 'choice', source: p[1], choice: p[2], level: Number(m[1]) };
  }
  if (p[0] === 'equip' && p.length === 2 && p[1]) return { kind: 'equip', source: p[1] };
  return null;
}

/** Die Wahlen einer Figur, gelesen aus ihren Einträgen (Grabsteine und Falsches übergangen). */
export interface BuildView {
  /** Stufen 1 … n lückenlos ab 1; eine Lücke beendet die Liste (spätere bleiben gespeichert, gelten aber nicht). */
  levels: LevelEntry[];
  subclasses: Record<string, string>;
  species: string | null;
  background: string | null;
  method: AbilityMethod | null;
  base: Partial<Record<AbilityKey, number>>;
  bonus: Partial<Record<AbilityKey, number>>;
  rolls: number[];
  /** Pfad der Wahl → gewählte Kennungen. */
  choices: Record<string, string[]>;
  /** Quellseite → gewählte Startausrüstung. */
  equip: Record<string, EquipPick>;
  /** „Zum Bogen“ wurde einmal gedrückt (danach zeigt die App beim Öffnen den Bogen). */
  built: boolean;
  /** Frühere Freigabe des Spielleiters (`gm/lvl`), nur noch gelesen, begrenzt nichts mehr; null = keine. */
  released: number | null;
  /** Eingetragene TP-Höchstwerte insgesamt: Stufe → Zahl (`hp/<n>`; es gilt activeHpTotal). */
  hpTotals: Record<number, number>;
  /** Festgehaltener Anteil ohne Würfel je eingetragenem Wert (`hp/<n>` als `{max, bonus}`); fehlt = noch nicht festgehalten. */
  hpTotalBonus: Record<number, number>;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, Json> => typeof x === 'object' && x !== null && !Array.isArray(x);

function levelEntry(v: Json): LevelEntry | null {
  if (!isObj(v) || typeof v['cls'] !== 'string' || v['cls'] === '') return null;
  return { cls: v['cls'], hp: isNum(v['hp']) ? v['hp'] : null };
}

/** Die Wahlen aus den Einträgen. Rein; Unbekanntes bleibt in den Einträgen und wird hier nur übergangen. */
export function buildView(e: CharEntries): BuildView {
  const view: BuildView = { levels: [], subclasses: {}, species: null, background: null, method: null, base: {}, bonus: {}, rolls: [], choices: {}, equip: {}, built: e[B.built]?.v === true, released: null, hpTotals: {}, hpTotalBonus: {} };
  const levels = new Map<number, LevelEntry>();
  for (const [path, entry] of Object.entries(e)) {
    const p = parseBuildPath(path);
    if (!p) continue;
    const v = entry.v;
    switch (p.kind) {
      case 'level': {
        const l = levelEntry(v);
        if (l) levels.set(p.n, l);
        break;
      }
      case 'subclass':
        if (typeof v === 'string' && v !== '') view.subclasses[p.classPage] = v;
        // Ältere Stände schrieben eine Liste – die letzte Kennung gilt.
        else if (Array.isArray(v) && typeof v[v.length - 1] === 'string' && v[v.length - 1] !== '') view.subclasses[p.classPage] = v[v.length - 1] as string;
        break;
      case 'species':
        if (typeof v === 'string' && v !== '') view.species = v;
        break;
      case 'background':
        if (typeof v === 'string' && v !== '') view.background = v;
        break;
      case 'abilityMethod':
        if (v === 'standard' || v === 'pointbuy' || v === 'roll' || v === 'free') view.method = v;
        break;
      case 'abilityBase':
        if (isNum(v)) view.base[p.ability] = v;
        break;
      case 'abilityBonus':
        if (isNum(v)) view.bonus[p.ability] = v;
        break;
      case 'abilityRolls':
        if (Array.isArray(v)) view.rolls = v.filter(isNum);
        break;
      case 'choice':
        if (Array.isArray(v)) view.choices[path] = v.filter((x): x is string => typeof x === 'string');
        break;
      case 'equip':
        if (typeof v === 'string' && v !== '') view.equip[p.source] = v;
        break;
      case 'release':
        if (isNum(v) && v >= 1) view.released = Math.min(MAX_LEVEL, Math.floor(v));
        break;
      case 'hpTotal':
        if (isNum(v) && v >= 1) view.hpTotals[p.n] = Math.round(v);
        else if (isObj(v) && isNum(v['max']) && v['max'] >= 1) {
          view.hpTotals[p.n] = Math.round(v['max']);
          if (isNum(v['bonus'])) view.hpTotalBonus[p.n] = Math.round(v['bonus']);
        }
        break;
    }
  }
  for (let n = 1; levels.has(n); n++) view.levels.push(levels.get(n)!);
  return view;
}

/**
 * Der geltende TP-Höchstwert insgesamt: der eingetragene der höchsten Stufe, die die Figur hat (`hp/<n>` mit n ≤
 * Charakterstufe); null = keiner (dann zählen die Würfe). Er ersetzt die Würfe der Stufen 1 … upTo samt der Boni, die
 * damals galten; spätere Stufen kommen mit Wurf dazu. Solange er nicht festgehalten ist (`bonus` fehlt: Bau oder
 * Aufstieg noch nicht „Fertig“), gilt er für die Figur, wie sie jetzt dasteht; festgehalten wirken spätere
 * Änderungen an Kon (Gegenstand, Zusatzbonus, Talent …) wie gewohnt auf alle Stufen (deriveCharacter, Vertrag in
 * docs/charakterbau.md, „TP-Höchstwert insgesamt“).
 */
export function activeHpTotal(v: Pick<BuildView, 'levels' | 'hpTotals'> & Partial<Pick<BuildView, 'hpTotalBonus'>>): { max: number; upTo: number; bonus?: number } | null {
  for (let n = Math.min(v.levels.length, MAX_LEVEL); n >= 1; n--) {
    const max = v.hpTotals[n];
    if (max === undefined) continue;
    const bonus = v.hpTotalBonus?.[n];
    return bonus === undefined ? { max, upTo: n } : { max, upTo: n, bonus };
  }
  return null;
}

/** Stufe, bis zu der ein eingetragener TP-Höchstwert die Würfe ersetzt (0 = keiner). */
export const hpCoveredUpTo = (v: Pick<BuildView, 'levels' | 'hpTotals'>): number => activeHpTotal(v)?.upTo ?? 0;

/**
 * TP-Höchstwert insgesamt eintragen (für die jetzige Charakterstufe, `hp/<Stufe>`) bzw. mit null zurücknehmen (nur
 * der geltende wird Grabstein – ein früherer gilt dann wieder, sonst die Würfe; sie bleiben immer gespeichert).
 * Eingetragene Werte höherer Stufen (von einer zurückgenommenen Stufe) gehen mit weg, damit sie später nicht
 * unerwartet gelten. Ganze Zahl 1–9999; ohne Klasse nichts. `bonus` (TP-Anteil ohne Würfel der Figur jetzt,
 * Derived.hp.bonus) hält den Wert gleich fest – für den fertigen Bogen; ohne ihn hält „Fertig“ ihn fest.
 */
export function hpTotalChanges(e: CharEntries, max: number | null, bonus?: number): CharChanges {
  const v = buildView(e);
  const level = v.levels.length;
  if (level < 1) return {};
  const out: CharChanges = {};
  if (max === null || !Number.isFinite(max)) {
    const active = activeHpTotal(v);
    if (active) out[B.hpTotal(active.upTo)] = null;
    return out;
  }
  const value = Math.max(1, Math.min(9999, Math.round(max)));
  const fixed = bonus !== undefined && Number.isFinite(bonus) ? Math.round(bonus) : undefined;
  if (fixed !== undefined) {
    if (v.hpTotals[level] !== value || v.hpTotalBonus[level] !== fixed) out[B.hpTotal(level)] = { max: value, bonus: fixed };
  } else if (v.hpTotals[level] !== value) out[B.hpTotal(level)] = value;
  return { ...out, ...staleHpTotalChanges(e, level) };
}

/** Grabsteine für eingetragene TP-Höchstwerte oberhalb von Stufe `level` (nach dem Zurücknehmen von Stufen). */
export function staleHpTotalChanges(e: CharEntries, level: number): CharChanges {
  const out: CharChanges = {};
  for (const n of Object.keys(buildView(e).hpTotals).map(Number)) if (n > level) out[B.hpTotal(n)] = null;
  return out;
}

/** Einträge der Figur bis Stufe `n` (höhere `lvl/*` fallen weg; alles andere bleibt). */
export function entriesUpTo(e: CharEntries, n: number): CharEntries {
  const out: CharEntries = {};
  for (const [path, entry] of Object.entries(e)) {
    const m = /^lvl\/([1-9][0-9]{0,2})$/.exec(path);
    if (m && Number(m[1]) > n) continue;
    out[path] = entry;
  }
  return out;
}

/** Charakterstufe = Anzahl der lückenlosen Stufen (0 = noch keine Klasse gewählt). */
export const characterLevel = (v: Pick<BuildView, 'levels'>): number => v.levels.length;

/** Klassenstufen: Klassenseite → Stufe in dieser Klasse (Klassenkombination: Reihenfolge der ersten Stufe; die erste
 * Klasse gibt Rettungswürfe und Startausrüstung, weitere nur ihre Übungen „Bei Klassenkombination“). */
export function classLevels(v: Pick<BuildView, 'levels'>): { cls: string; level: number }[] {
  const out: { cls: string; level: number }[] = [];
  for (const l of v.levels) {
    const hit = out.find((x) => x.cls === l.cls);
    if (hit) hit.level++;
    else out.push({ cls: l.cls, level: 1 });
  }
  return out;
}

/**
 * Kennung eines Gegenstands aus der Startausrüstung: fest je Quelle und Stelle, damit ein Wechsel A → B genau diese
 * Gegenstände ersetzt (Grabsteine für die alten). Passt in isItemId (höchstens 40 Zeichen).
 */
export function equipItemId(sourcePage: string, index: number): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < sourcePage.length; i++) {
    h ^= sourcePage.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `eq${h.toString(36)}-${index}`;
}

/** Präfix der Gegenstands-Kennungen einer Quelle (zum Finden der alten Startausrüstung). */
export const equipItemPrefix = (sourcePage: string): string => equipItemId(sourcePage, 0).replace(/-0$/, '-');

/**
 * „Alte Wahlen verwerfen“ (nur auf ausdrücklichen Knopfdruck): verwaiste Wahlen `choice/*` (`orphaned` der Ableitung –
 * zu keiner jetzigen Quelle und Stufe passend) werden Grabsteine. Der Verlauf hält die Werte zum Zurückholen; Unterklasse
 * und Startausrüstung bleiben stehen (Wechsel zurück stellt sie wieder her). Rein.
 */
export function discardOrphanChanges(e: CharEntries, d: { orphaned: readonly { path: string }[] }): CharChanges {
  const out: CharChanges = {};
  for (const o of d.orphaned) {
    if (parseBuildPath(o.path)?.kind !== 'choice') continue;
    const entry = e[o.path];
    if (entry && entry.v !== null) out[o.path] = null;
  }
  return out;
}
