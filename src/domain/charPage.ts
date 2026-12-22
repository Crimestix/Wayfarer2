/**
 * Spielerfigur ↔ Weltwerk-Seite. Jede Figur aus der Spieler-App ist eine normale Seite `pc-<charId>` im Bereich
 * „Gruppe“ mit zwei Blöcken im Text:
 * - Werte-Block `<pageId>-stats`, gebunden an die Feldliste „Spielerfigur“ der Kampagne – so laufen Werte-Block,
 *   Rechnungen, TP am Spieltisch (`lifeOfPage`) und Begegnung ohne neuen Code;
 * - Baustein `character` `<pageId>-char` mit den Einträgen samt Stempeln, dem Verlauf und dem Ausgang.
 *
 * Alles andere auf der Seite – der Text des Spielleiters – wird hier nie berührt und geht nie hinaus. Gespeichert
 * werden nur eigene Werte; Rechnungsergebnisse nie (Rechnungsfelder werden übergangen, `dropDerived`).
 */
import { inlineBlock, replaceInlineBlockInPage, type BlockData } from './blocks';
import {
  canonicalJson,
  compareStamp,
  mergeEntries,
  parseCharPath,
  P,
  reviveCharDoc,
  reviveEntries,
  reviveLost,
  sheetValue,
  type CharDoc,
  type CharEntries,
  type Json,
  type LostValue,
  type Stamp,
} from './charDoc';
import { dropDerived } from './formula';
import { newPage } from './pages';
import type { CharacterFieldSet } from './playerProtocol';
import { normalize } from './search';
import { boundDef, fieldsOf, type FieldSet, type StatField, type Stats, type StatValue } from './stats';
import type { DocNode, Page } from './types';

export type CharacterBlock = Extract<BlockData, { kind: 'character' }>;

export const CHAR_PAGE_PREFIX = 'pc-';
export const charPageId = (charId: string): string => `${CHAR_PAGE_PREFIX}${charId}`;
export const statsBlockId = (pageId: string): string => `${pageId}-stats`;
export const charBlockId = (pageId: string): string => `${pageId}-char`;

/** Höchstens so viele verdrängte Werte merkt sich der Verlauf einer Figur (ohne das Laufende beim Spielen). */
export const HISTORY_MAX = 200;

/** Laufendes beim Spielen (TP, Kästchen, Zustände …) hat einen eigenen, kürzeren Verlauf – es verdrängt keine Texte. */
export const HISTORY_RUNNING_MAX = 100;

const RUNNING_PATH = /^(use|slot|hd|umax)\/|^st\/(cond-[a-z-]+|exhaustion|tempHp|deathOk|deathFail|stable|inspiration|hpmaxmod|hpowed|slotmax-[a-z0-9]+)$/;

/** Gehört ein verdrängter Wert zum Laufenden beim Spielen (Nutzungen, Plätze, Trefferwürfel, Zustände, TP-Vorrat)? */
export function isRunningLost(l: Pick<LostValue, 'path' | 'v'>): boolean {
  if (RUNNING_PATH.test(l.path)) return true;
  const v = l.v;
  return l.path.startsWith('v/') && v !== null && typeof v === 'object' && !Array.isArray(v) && 'cur' in v && 'max' in v;
}

/** Kennung der Feldliste „Spielerfigur“ aus der SRD-Übernahme (srdImport: `srd521-fs-<id>`). */
export const CHARACTER_SET_KEY = 'srd521-fs-character';

/** Ehrlicher Hinweis, wenn die Kampagne keine Feldliste „Spielerfigur“ hat. */
export const NO_CHARACTER_SET_HINT =
  'Die Feldliste „Spielerfigur“ fehlt. Die Werte der Figur stehen ohne Felder auf der Seite – übernimm das Regelwerk (SRD) oder lege eine Feldliste „Spielerfigur“ an.';

// ---------------------------------------------------------------- Feldliste „Spielerfigur“

/**
 * Die Feldliste „Spielerfigur“ der Kampagne: die aus der SRD-Übernahme (feste Kennung), sonst eine, deren Titel (oder
 * Seitentitel) mit „Spielerfigur“ beginnt – das Regelwerk zuerst (Reihenfolge von findFieldSets). null = keine.
 */
export function characterFieldSet(sets: readonly FieldSet[]): FieldSet | null {
  const byKey = sets.find((s) => s.ref.key === CHARACTER_SET_KEY);
  if (byKey) return byKey;
  const named = (t: string) => normalize(t.trim()).startsWith(normalize('Spielerfigur'));
  return sets.find((s) => named(s.title)) ?? sets.find((s) => s.title.trim() === '' && named(s.pageTitle)) ?? null;
}

/** Der Bogen für die Spieler-App (bei hello): Felder und Anordnung der Feldliste – sonst nichts von der Seite. */
export function sheetFieldSet(set: FieldSet | null): CharacterFieldSet | null {
  if (!set) return null;
  return { title: set.title.trim() || set.pageTitle, fields: set.fields, layout: set.layout ?? null };
}

/** Hinweis für Weltwerk, wenn die Feldliste fehlt; sonst null. */
export const characterSetHint = (sets: readonly FieldSet[]): string | null => (characterFieldSet(sets) ? null : NO_CHARACTER_SET_HINT);

// ---------------------------------------------------------------- Seite finden und anlegen

export const isCharPageId = (id: string): boolean => id.startsWith(CHAR_PAGE_PREFIX);

/** Der Baustein der Figur auf einer Seite (genau einer, sonst undefined). */
export function characterBlock(page: Pick<Page, 'content' | 'tabs'>): CharacterBlock | undefined {
  const found: CharacterBlock[] = [];
  const visit = (n: DocNode) => {
    const d = n.type === 'wwBlock' ? (n.attrs?.['data'] as BlockData | null | undefined) : undefined;
    if (d && d.kind === 'character') found.push(d);
    n.content?.forEach(visit);
  };
  visit(page.content);
  page.tabs.forEach((t) => visit(t.content));
  return found.length === 1 ? found[0] : undefined;
}

/** Die Figur einer Seite – null, wenn die Seite keine trägt. */
export const charOfPage = (page: Pick<Page, 'content' | 'tabs'>): CharDoc | null => characterBlock(page)?.char ?? null;

/** Der Werte-Block der Figur auf der Seite. */
function statsBlockOf(page: Page): Extract<BlockData, { kind: 'stats' }> | undefined {
  const b = inlineBlock(page, statsBlockId(page.id));
  return b?.kind === 'stats' ? b : undefined;
}

const blockNode = (data: BlockData): DocNode => ({ type: 'wwBlock', attrs: { data } });

function emptyStats(set: FieldSet | null): Stats {
  return set ? { title: '', def: { page: set.ref.page, key: set.ref.key }, fields: set.fields, values: {} } : { title: '', def: null, fields: [], values: {} };
}

/**
 * Neue Seite für eine Figur: `pc-<id>` im Bereich „Gruppe“, Werte-Block (gebunden an „Spielerfigur“, wenn es sie
 * gibt) und Baustein der Figur, darunter ein leerer Absatz für den Spielleiter. Die Einträge kommen über
 * `applyCharToPage` hinein, damit Anlegen und Abgleich dieselbe Regel nutzen.
 */
export function newCharPage(input: { doc: CharDoc; ownerName: string; sets: readonly FieldSet[]; order: number; now: number; parentId?: string | null; full?: boolean }): Page {
  const id = charPageId(input.doc.id);
  const set = characterFieldSet(input.sets);
  const stats: BlockData = { kind: 'stats', id: statsBlockId(id), stats: emptyStats(set) };
  // Nur ein Teil der Einträge (full: false): Stand 0, damit der nächste Abgleich alles holt.
  const rev = input.full === false ? 0 : input.doc.rev;
  const char: BlockData = { kind: 'character', id: charBlockId(id), char: { ...input.doc, rev, e: {} }, owner: input.ownerName, history: [] };
  const base: Page = {
    ...newPage({ id, parentId: input.parentId ?? null, order: input.order, now: input.now, title: '', area: 'party', icon: 'user' }),
    content: { type: 'doc', content: [blockNode(stats), blockNode(char), { type: 'paragraph' }] },
  };
  return applyCharToPage(base, { e: input.doc.e, owner: input.doc.owner, rev }, input.sets).page;
}

/**
 * Die Seite einer Figur genau einmal: gibt es `pc-<id>` schon (auch im Papierkorb), bleibt sie – sonst eine neue.
 * Eine vorhandene Seite wird hier nicht verändert (dafür `applyCharToPage`).
 */
export function ensureCharPage(
  pages: readonly Page[],
  input: { doc: CharDoc; ownerName: string; sets: readonly FieldSet[]; order: number; now: number; parentId?: string | null; full?: boolean },
): { page: Page; created: boolean } {
  const existing = pages.find((p) => p.id === charPageId(input.doc.id));
  return existing ? { page: existing, created: false } : { page: newCharPage(input), created: true };
}

/** Figuren-Seiten, die noch nicht in der Gruppe am Tisch stehen – sie werden nur angeboten, nie selbst aufgenommen. */
export function partyOffers(party: readonly string[], pages: readonly Page[]): Page[] {
  const inParty = new Set(party);
  return pages.filter((p) => isCharPageId(p.id) && p.deletedAt === null && !p.isTemplate && !inParty.has(p.id) && charOfPage(p) !== null);
}

// ---------------------------------------------------------------- Verlauf

const lostKey = (l: LostValue): string => `${l.path}\u0000${l.s.at}\u0000${l.s.n}\u0000${l.s.by}`;

/**
 * Verdrängtes in den Verlauf: neuestes zuerst, jedes nur einmal (gleicher Pfad und Stempel). Laufendes beim Spielen
 * höchstens HISTORY_RUNNING_MAX, alles andere (Texte, Werte, Inventar, Wahlen) höchstens HISTORY_MAX – so schieben
 * viele TP-Änderungen und Rasten keinen versehentlich geleerten Text aus dem Verlauf.
 */
export function addHistory(history: readonly LostValue[], lost: readonly LostValue[]): LostValue[] {
  const seen = new Set<string>();
  let running = 0;
  let other = 0;
  return [...lost, ...history]
    .filter((l) => (seen.has(lostKey(l)) ? false : (seen.add(lostKey(l)), true)))
    .sort((a, b) => b.replacedAt - a.replacedAt)
    .filter((l) => (isRunningLost(l) ? ++running <= HISTORY_RUNNING_MAX : ++other <= HISTORY_MAX));
}

/** „Zurückholen“: der verdrängte Wert mit neuem Stempel – er gewinnt damit wieder. */
export function restoreEntries(lost: LostValue, s: Stamp, ctx?: { history: readonly LostValue[]; entries: CharEntries }): CharEntries {
  const out: CharEntries = { [lost.path]: { v: lost.v, s } };
  // Ein eigener Eintrag (own/<id>/…) lebt nur mit seiner Art: fehlt sie, kommt die zuletzt verdrängte Art mit zurück.
  const m = /^own\/([^/]+)\/(.+)$/.exec(lost.path);
  if (ctx && m && m[2] !== 'kind' && lost.v !== null) {
    const kindPath = `own/${m[1]}/kind`;
    const live = ctx.entries[kindPath];
    if (live === undefined || live.v === null) {
      const kind = ctx.history.find((l) => l.path === kindPath && l.v !== null);
      if (kind) out[kindPath] = { v: kind.v, s };
    }
  }
  return out;
}

// ---------------------------------------------------------------- Einträge → Seite

export interface ApplyResult {
  page: Page;
  /** Verdrängte Werte (stehen schon im Verlauf des Bausteins). */
  lost: LostValue[];
  /** Pfade, die sich auf der Seite geändert haben. */
  changed: string[];
  /** Neues Bild (Prüfsumme beim Dienst; null = entfernt) – undefined = unverändert. Das Holen ist Sache der Oberfläche. */
  image?: string | null;
  /** false = die Blöcke der Figur ließen sich nicht eindeutig finden; die Seite blieb unverändert. */
  ok: boolean;
  /**
   * true = der Baustein der Figur fehlte und kam nur mit einem Teil der Einträge zurück (`full: false`): sein Stand
   * bleibt darum 0, und der ganze Stand muss beim Dienst geholt werden (`sync`).
   */
  needsFull?: boolean;
}

/** Was vom Dienst ankommt: Einträge, Stand, Besitzer – `full: false` = nur die geänderten Pfade. */
export type IncomingChar = Pick<CharDoc, 'e'> & Partial<Pick<CharDoc, 'rev' | 'owner'>> & { full?: boolean };

/** Felder, nach denen der Werte-Block der Figur rechnet (die der gebundenen Feldliste, sonst die eigenen). */
const fieldsFor = (stats: Stats, sets: readonly FieldSet[]): StatField[] => fieldsOf(stats, boundDef(stats, sets));

/**
 * Eigene Werte nach den Einträgen `paths` setzen bzw. (Grabstein, falsche Art) entfernen. Rechnungsfelder nie. Der
 * Werte-Block spiegelt die Einträge genau – auch ein eigener Wert, der gerade seiner Vorgabe-Rechnung gleicht, bleibt
 * (sonst zeigten Weltwerk und Handy auf Dauer Verschiedenes). Weg fällt so ein Wert nur über einen Grabstein, den die
 * Eingabe auf einer der Seiten erzeugt (`statsToEntries`, `valueChanges`).
 */
function projectValues(stats: Stats, e: CharEntries, paths: readonly string[], fields: readonly StatField[]): Stats {
  const formula = new Set(fields.filter((f) => f.type === 'formula').map((f) => f.id));
  let values: Record<string, StatValue> | null = null;
  for (const path of paths) {
    const p = parseCharPath(path);
    if (p?.kind !== 'value' || formula.has(p.field)) continue;
    values ??= { ...stats.values };
    const v = e[path] ? sheetValue(e[path].v) : undefined;
    if (v === undefined) delete values[p.field];
    else values[p.field] = v;
  }
  return values ? { ...stats, values } : stats;
}

/**
 * Was der Charakterbau zu den Feldern beiträgt (Feldkennung → Wert, siehe campaignRules.characterDerived) – null für
 * eine Figur ohne Wahlen. Von außen hereingereicht, damit diese Datei das Regelwerk nicht kennen muss.
 */
export type DeriveValues = (e: CharEntries, fields: readonly StatField[]) => Record<string, StatValue> | null;

/**
 * Werte-Block einer gebauten Figur: je Feld (ohne Rechnungsfelder) der eigene Wert, sonst der aus dem Charakterbau –
 * so zeigt Weltwerk (Werte-Block, Spieltisch, Begegnung) dieselben Zahlen wie der Bogen. Gespeichert als Eintrag wird
 * davon nichts; ändert der Spielleiter ein Feld im Werte-Block, wird erst das ein eigener Wert (statsToEntries).
 */
function mirrorValues(stats: Stats, e: CharEntries, fields: readonly StatField[], derived: Record<string, StatValue>): Stats {
  const values: Record<string, StatValue> = { ...stats.values };
  for (const f of fields) {
    if (f.type === 'formula') continue;
    const entry = e[P.value(f.id)];
    const own = entry ? sheetValue(entry.v) : undefined;
    const v = own ?? derived[f.id];
    if (v === undefined) delete values[f.id];
    else values[f.id] = v;
  }
  return canonicalJson(values as unknown as Json) === canonicalJson(stats.values as unknown as Json) ? stats : { ...stats, values };
}

/** Fehlende Blöcke der Figur am Ende der Hauptseite ergänzen (nie Daten verlieren) – der Text davor bleibt. */
function withBlocks(page: Page, doc: CharDoc, sets: readonly FieldSet[]): Page {
  const add: DocNode[] = [];
  if (!inlineBlock(page, statsBlockId(page.id))) add.push(blockNode({ kind: 'stats', id: statsBlockId(page.id), stats: emptyStats(characterFieldSet(sets)) }));
  if (!characterBlock(page)) add.push(blockNode({ kind: 'character', id: charBlockId(page.id), char: { ...doc, e: {} }, owner: '', history: [] }));
  if (!add.length) return page;
  return { ...page, content: { ...page.content, content: [...(page.content.content ?? []), ...add] } };
}

/**
 * Den Stand und die Einträge einer Figur in das Gerüst übernehmen: verschmelzen, Verdrängtes in den Verlauf, Werte in
 * den Werte-Block, Name in den Titel. Die Blöcke selbst werden nur mit replaceInlineBlockInPage ersetzt.
 */
function absorb(page: Page, incoming: IncomingChar, sets: readonly FieldSet[], outbox: boolean, derive?: DeriveValues): ApplyResult {
  const first = characterBlock(page);
  const statsBefore = statsBlockOf(page);
  const prepared = withBlocks(page, first?.char ?? { id: page.id.slice(CHAR_PAGE_PREFIX.length), owner: incoming.owner ?? '', rev: 0, e: {} }, sets);
  const block = characterBlock(prepared);
  const statsBlock = statsBlockOf(prepared);
  if (!block || !statsBlock) return { page, lost: [], changed: [], ok: false };

  // Ein neu angelegter Baustein mit nur einem Teil der Einträge kennt den Stand des Dienstes nicht.
  const partial = !first && incoming.full === false;
  const { merged, lost, changed } = mergeEntries(block.char.e, incoming.e);
  const char: CharDoc = {
    ...block.char,
    owner: incoming.owner ?? block.char.owner,
    rev: partial ? block.char.rev : Math.max(block.char.rev, incoming.rev ?? 0),
    e: merged,
  };
  const nextBlock: CharacterBlock = { ...block, char, history: addHistory(block.history, lost) };
  if (outbox) nextBlock.outbox = mergeEntries(block.outbox ?? {}, incoming.e).merged;
  // Ein neu angelegter Werte-Block bekommt alle Werte, nicht nur die gerade geänderten.
  const fields = fieldsFor(statsBlock.stats, sets);
  const derived = derive?.(merged, fields) ?? null;
  const stats = derived
    ? mirrorValues(statsBlock.stats, merged, fields, derived)
    : projectValues(statsBlock.stats, merged, statsBefore ? changed : Object.keys(merged), fields);

  let next: Page | null = replaceInlineBlockInPage(prepared, block.id, nextBlock);
  if (next && stats !== statsBlock.stats) next = replaceInlineBlockInPage(next, statsBlock.id, { ...statsBlock, stats });
  if (!next) return { page, lost: [], changed: [], ok: false };

  const result: ApplyResult = { page: next, lost, changed, ok: true };
  if (partial) result.needsFull = true;
  if (changed.includes(P.name)) {
    const name = merged[P.name]?.v;
    if (typeof name === 'string' && name.trim() !== '') result.page = { ...result.page, title: name.trim() };
  }
  if (changed.includes(P.image)) {
    const img = merged[P.image]?.v;
    result.image = typeof img === 'string' && img !== '' ? img : null;
  }
  return result;
}

/**
 * Einträge vom Dienst (char, auch ganz bei sync) auf die Seite der Figur anwenden. Der Seitentext bleibt unberührt;
 * fehlen die Blöcke der Figur, kommen sie ans Ende. Rechnungsergebnisse werden nie gespeichert.
 */
export function applyCharToPage(page: Page, incoming: IncomingChar, sets: readonly FieldSet[], derive?: DeriveValues): ApplyResult {
  return absorb(page, incoming, sets, false, derive);
}

/**
 * Änderungen des Spielleiters (z. B. aus `pageChangeEntries`) übernehmen: wie applyCharToPage, zusätzlich in den
 * Ausgang, bis der Dienst sie bestätigt (`ackOutbox`).
 */
export function commitLocalEntries(page: Page, entries: CharEntries, sets: readonly FieldSet[], derive?: DeriveValues): ApplyResult {
  return absorb(page, { e: entries }, sets, true, derive);
}

/**
 * Werte-Block einer gebauten Figur neu spiegeln, wenn sich nur das Regelwerk geändert hat (Einträge gleich). Die neue
 * Seite, oder null, wenn nichts zu tun ist (Figur ohne Wahlen, Blöcke fehlen, Werte schon gleich).
 */
export function refreshDerivedStats(page: Page, sets: readonly FieldSet[], derive: DeriveValues): Page | null {
  const block = characterBlock(page);
  const statsBlock = statsBlockOf(page);
  if (!block || !statsBlock) return null;
  const fields = fieldsFor(statsBlock.stats, sets);
  const derived = derive(block.char.e, fields);
  if (!derived) return null;
  const stats = mirrorValues(statsBlock.stats, block.char.e, fields, derived);
  if (stats === statsBlock.stats) return null;
  return replaceInlineBlockInPage(page, statsBlock.id, { ...statsBlock, stats });
}

/** Bestätigung des Dienstes: bestätigte Einträge verlassen den Ausgang; rev steigt mit. */
export function ackOutbox(page: Page, ack: { rev: number; acked: Record<string, Stamp> }): Page {
  const block = characterBlock(page);
  if (!block) return page;
  const left: CharEntries = {};
  for (const [path, entry] of Object.entries(block.outbox ?? {})) {
    const a = ack.acked[path];
    if (!a || compareStamp(a, entry.s) < 0) left[path] = entry;
  }
  const next: CharacterBlock = { ...block, char: { ...block.char, rev: Math.max(block.char.rev, ack.rev) } };
  if (Object.keys(left).length) next.outbox = left;
  else delete next.outbox;
  return replaceInlineBlockInPage(page, block.id, next) ?? page;
}

// ---------------------------------------------------------------- Seite → Einträge

const statJson = (v: StatValue): Json => (typeof v === 'object' ? { cur: v.cur, max: v.max } : v);

/**
 * Was sich im Werte-Block geändert hat, als Einträge – nur Geändertes, je Feld ein Eintrag `v/<feld>`. Entfernte
 * eigene Werte werden Grabsteine. Rechnungsfelder zählen nie; ein Wert, der genau seiner Vorgabe-Rechnung gleicht,
 * gilt als entfernt (dropDerived) – so folgt er wieder den anderen Werten.
 */
export function statsToEntries(old: Stats, next: Stats, fields: readonly StatField[], s: Stamp): CharEntries {
  const formula = new Set(fields.filter((f) => f.type === 'formula').map((f) => f.id));
  const a = dropDerived(old, fields).values;
  const b = dropDerived(next, fields).values;
  const out: CharEntries = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (formula.has(id)) continue;
    const va = a[id];
    const vb = b[id];
    if (vb === undefined) {
      if (va !== undefined) out[P.value(id)] = { v: null, s };
    } else if (va === undefined || canonicalJson(statJson(va)) !== canonicalJson(statJson(vb))) {
      out[P.value(id)] = { v: statJson(vb), s };
    }
  }
  return out;
}

/**
 * Was der Spielleiter auf der Seite einer Figur geändert hat, als Einträge: Titel → Name, Werte-Block → Werte. Der
 * übrige Text zählt nie (er geht nie hinaus). Leer, wenn nichts davon geändert ist.
 */
export function pageChangeEntries(old: Page, next: Page, sets: readonly FieldSet[], s: Stamp, derive?: DeriveValues): CharEntries {
  const out: CharEntries = {};
  if (next.title.trim() !== old.title.trim() && next.title.trim() !== '') {
    const known = characterBlock(next)?.char.e[P.name]?.v;
    if (known !== next.title.trim()) out[P.name] = { v: next.title.trim(), s };
  }
  const a = statsBlockOf(old);
  const b = statsBlockOf(next);
  if (a && b && a.stats !== b.stats) {
    const fields = fieldsFor(b.stats, sets);
    const stats = statsToEntries(a.stats, b.stats, fields, s);
    // Gebaute Figur: ein Wert gleich dem aus dem Charakterbau ist kein eigener Wert (wie valueChanges im Bogen).
    const e = characterBlock(next)?.char.e ?? {};
    const derived = derive?.(e, fields) ?? null;
    for (const [path, entry] of Object.entries(stats)) {
      const p = parseCharPath(path);
      const rule = p?.kind === 'value' && derived ? derived[p.field] : undefined;
      if (rule !== undefined && entry.v !== null && canonicalJson(entry.v) === canonicalJson(statJson(rule))) {
        if (e[path] && e[path].v !== null) out[path] = { v: null, s };
      } else out[path] = entry;
    }
  }
  return out;
}

// ---------------------------------------------------------------- Laden

/** Baustein der Figur aus der Datei oder der Zwischenablage; null, wenn die Figur selbst unbrauchbar ist. */
export function reviveCharacterBlock(raw: unknown): CharacterBlock | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const char = reviveCharDoc(r['char']);
  if (typeof r['id'] !== 'string' || r['id'] === '' || !char) return null;
  const history = Array.isArray(r['history']) ? addHistory([], r['history'].map(reviveLost).filter((l): l is LostValue => l !== null)) : [];
  const block: CharacterBlock = { kind: 'character', id: r['id'], char, owner: typeof r['owner'] === 'string' ? r['owner'] : '', history };
  const outbox = reviveEntries(r['outbox']);
  if (outbox && Object.keys(outbox).length) block.outbox = outbox;
  return block;
}
