/**
 * Ausrüstungspakete auspacken (SRD 5.2.1, „Abenteuerausrüstung“): aus „Entdeckerausrüstung“ werden Rucksack, Fackeln,
 * Rationen … als einzelne Gegenstände; Rucksack oder Truhe ist der Behälter, der Rest liegt darin. Rein.
 */
import { P, viewOf, type CharEntries } from './charDoc';
import type { RulesLookup } from './rulesPackage';
import { addItemChanges, isItemId, itemChanges, removeItemChanges, type CharChanges } from './sheet';
import { addFromRulesChanges, itemPlayChanges } from './sheetPlay';
import { normalize } from './search';
import { srdPageId } from './srdFormat';

/** Seite (Kurzkennung), Menge, Name – der Name gilt, wenn das freigegebene Regelwerk die Seite nicht (mehr) hat. */
type Part = readonly [slug: string, qty: number, name: string];

const BACKPACK: Part = ['backpack', 1, 'Rucksack'];
const TINDERBOX: Part = ['tinderbox', 1, 'Zunderkästchen'];
const WATERSKIN: Part = ['waterskin', 1, 'Trinkschlauch'];
const ROPE: Part = ['rope', 1, 'Seil'];
const LAMP: Part = ['lamp', 1, 'Lampe'];
const INK: Part = ['ink', 1, 'Tinte'];
const BEDROLL: Part = ['bedroll', 1, 'Schlafsack'];
const CROWBAR: Part = ['crowbar', 1, 'Brechstange'];
const BELL: Part = ['bell', 1, 'Glocke'];
const oil = (n: number): Part => ['oil', n, 'Öl'];
const rations = (n: number): Part => ['rations', n, 'Rationen'];
const torches = (n: number): Part => ['torch', n, 'Fackel'];

/** Inhalt der Pakete; das erste Stück ist der Behälter für alles andere. */
const PACKS: Readonly<Record<string, { name: string; parts: readonly Part[] }>> = {
  'diplomats-pack': {
    name: 'Diplomatenausrüstung',
    parts: [['chest', 1, 'Truhe'], ['case-map-or-scroll', 2, 'Behälter (Karte oder Schriftrolle)'], ['clothes-fine', 1, 'Kleidung, fein'], LAMP, oil(4), ['paper', 5, 'Papier'], ['parchment', 5, 'Pergament'], ['perfume', 1, 'Parfüm'], INK, ['ink-pen', 5, 'Tintenfüller'], TINDERBOX],
  },
  'burglars-pack': {
    name: 'Einbrecherausrüstung',
    parts: [BACKPACK, ['lantern-hooded', 1, 'Abdeckbare Laterne'], CROWBAR, BELL, ['candle', 10, 'Kerze'], ['ball-bearings', 1, 'Metallkügelchen'], oil(7), ROPE, rations(5), WATERSKIN, TINDERBOX],
  },
  'explorers-pack': {
    name: 'Entdeckerausrüstung',
    parts: [BACKPACK, torches(10), oil(2), BEDROLL, ROPE, rations(10), WATERSKIN, TINDERBOX],
  },
  'scholars-pack': {
    name: 'Gelehrtenausrüstung',
    parts: [BACKPACK, ['book', 1, 'Buch'], LAMP, oil(10), ['parchment', 10, 'Pergament'], INK, ['ink-pen', 1, 'Tintenfüller'], TINDERBOX],
  },
  'dungeoneers-pack': {
    name: 'Gewölbeforscherausrüstung',
    parts: [BACKPACK, CROWBAR, torches(10), ['caltrops', 1, 'Krähenfüße'], oil(2), ROPE, rations(10), WATERSKIN, TINDERBOX],
  },
  'priests-pack': {
    name: 'Priesterausrüstung',
    parts: [BACKPACK, ['blanket', 1, 'Decke'], LAMP, ['robe', 1, 'Robe'], rations(7), ['holy-water', 1, 'Weihwasser'], TINDERBOX],
  },
  'entertainers-pack': {
    name: 'Unterhaltungskünstler-Ausrüstung',
    parts: [BACKPACK, ['lantern-bullseye', 1, 'Blendlaterne'], BELL, ['costume', 3, 'Kostüm'], oil(8), BEDROLL, ['mirror', 1, 'Spiegel'], rations(9), WATERSKIN, TINDERBOX],
  },
};

const pageOf = (slug: string): string => srdPageId(`srd-5.2.1:equipment:${slug}`);
const BY_PAGE = new Map(Object.entries(PACKS).map(([slug, p]) => [pageOf(slug), p]));
const BY_NAME = new Map(Object.values(PACKS).map((p) => [normalize(p.name), p]));

/** Alle Pakete: Seite und Inhalt mit Seiten (für Prüfungen am Regelwerk). */
export const PACK_CONTENTS: readonly { page: string; parts: { page: string; qty: number; name: string }[] }[] = Object.entries(PACKS).map(([slug, p]) => ({
  page: pageOf(slug),
  parts: p.parts.map(([s, qty, name]) => ({ page: pageOf(s), qty, name })),
}));

/** Ist das ein Paket, dessen Inhalt bekannt ist? Nach der Seite, ohne Seite nach dem Namen. */
export const isPack = (it: { ref: string | null; name: string }): boolean => packOf(it) !== undefined;
const packOf = (it: { ref: string | null; name: string }) => (it.ref !== null ? BY_PAGE.get(it.ref) : BY_NAME.get(normalize(it.name.trim())));

/**
 * Ein Paket auspacken: ein Stück weniger (das letzte verschwindet), Behälter und Inhalt kommen dazu. Der Behälter liegt,
 * wo das Paket lag, und übernimmt beim letzten Stück Notiz und was schon darin lag. Die Kennungen folgen aus der des
 * Pakets, soweit frei – packen zwei Geräte dasselbe aus, liegt alles nur einmal da. null = kein bekanntes Paket.
 */
export function unpackChanges(rules: RulesLookup | null, e: CharEntries, itemId: string, newId: () => string): { changes: CharChanges; box: string; boxName: string } | null {
  const inv = viewOf(e).inventory;
  const it = inv.find((x) => x.id === itemId);
  const pack = it && packOf(it);
  if (!it || !pack || it.qty < 1) return null;
  const taken = new Set(inv.map((x) => x.id));
  const ids = pack.parts.map((_, i) => {
    const id = `${it.id}-${i + 1}`;
    return isItemId(id) && !taken.has(id) ? id : newId();
  });
  const box = ids[0]!;
  const last = it.qty === 1;
  const changes: CharChanges = last ? removeItemChanges(e, it.id) : itemChanges(it.id, { qty: it.qty - 1 });
  let boxName = '';
  pack.parts.forEach(([slug, qty, name], i) => {
    const id = ids[i]!;
    const page = rules?.page(pageOf(slug));
    if (i === 0) boxName = page?.title ?? name;
    Object.assign(changes, page ? addFromRulesChanges(id, page) : addItemChanges(id, name), { [P.item(id, 'qty')]: qty });
    const place = i === 0 ? it.container : box;
    if (place !== null) Object.assign(changes, itemPlayChanges(id, { container: place }));
  });
  if (last) {
    if (it.note.trim() !== '') Object.assign(changes, itemChanges(box, { note: it.note }));
    for (const kid of inv) if (kid.container === it.id) Object.assign(changes, itemPlayChanges(kid.id, { container: box }));
  }
  return { changes, box, boxName };
}
