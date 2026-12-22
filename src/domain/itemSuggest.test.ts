import { describe, expect, it } from 'vitest';
import { P } from './charDoc';
import { countedName, itemSuggestions, ownItemMatches, submitItemChanges } from './itemSuggest';
import { rulesLookup, type RulesPage } from './rulesPackage';
import { reviveRuleBlock } from './ruleBlocks';
import { nameScore, searchWords } from './wordSearch';

const page = (id: string, title: string, item: RulesPage['item'], aliases: string[] = [], rule?: unknown): RulesPage => ({
  id,
  title,
  icon: '',
  parentId: null,
  order: 0,
  area: 'items',
  kindIds: [],
  aliases,
  rules: rule ? [{ id: `${id}-r`, rule: reviveRuleBlock(rule)! }] : [],
  levels: null,
  ...(item ? { item } : {}),
});
const weapon = { category: 'martial' as const, ranged: false, mastery: '', damage: '1W8 Hieb', properties: '' };
const plus = (base: unknown) => ({
  variant: 'item',
  needs: 'equipped',
  base,
  effects: [],
  choices: [{ id: 'bonus', label: 'Bonus', count: 1, from: { from: 'list', options: [1, 2].map((n) => ({ id: `plus${n}`, label: `+${n}`, effects: [] })) } }],
});
const rules = rulesLookup([
  page('klinge', 'Langklinge', { kind: 'weapon', weapon, weight: 1.5, cost: '15 GM' }, ['Longblade']),
  page('kurz', 'Kurzklinge', { kind: 'weapon', weapon }),
  page('schild', 'Schild', { kind: 'armor', armor: { type: 'shield', base: 0, dexMax: null, bonus: 2 } }),
  page('mg', 'Geschoss +1, +2 oder +3', { kind: 'magic' }, [], plus({ pick: 'weapon' })),
  page('mw', 'Waffe +1, +2 oder +3', { kind: 'magic' }, ['Weapon, +1, +2, or +3'], plus({ pick: 'weapon' })),
  page('ms', 'Schild +1, +2 oder +3', { kind: 'magic' }, [], plus({ page: 'schild' })),
  page('ring', 'Ring des Schutzes', { kind: 'magic' }),
  page('trank', 'Heiltrank', { kind: 'gear', cost: '50 GM' }, ['Potion of Healing']),
  page('traenke', 'Heiltränke', { kind: 'magic' }, [], { variant: 'item', needs: 'worn', base: null, effects: [], choices: [{ id: 'kind', label: 'Art', count: 1, from: { from: 'list', options: ['Heiltrank', 'Starker Heiltrank', 'Trank der Großen Heilung'].map((label, i) => ({ id: `v${i + 1}`, label, effects: [] })) } }] }),
  page('gurt', 'Gürtel der Kraft', { kind: 'magic' }, [], { variant: 'item', needs: 'worn', base: null, effects: [], choices: [{ id: 'art', label: 'Art', count: 1, from: { from: 'list', options: [{ id: 'v1', label: 'Hügel (21)', effects: [] }] } }] }),
]);
const titles = (q: string) => itemSuggestions(rules, q).map((s) => s.title);

describe('Wortsuche', () => {
  it('jedes Wort, beliebige Reihenfolge, Bindestrich egal, Füllwörter zählen nicht', () => {
    expect(nameScore(['Ring des Schutzes'], searchWords('schutzes ring'))).toBe(3);
    expect(nameScore(['Kurzklinge'], searchWords('Kurz-klinge'))).toBe(5);
    expect(nameScore(['Ring des Schutzes'], searchWords('ring feuer'))).toBe(0);
  });
});

describe('Vorschläge fürs Inventar', () => {
  it('zusammengesetzte Wörter in beiden Richtungen', () => {
    expect(titles('Schutzring')).toEqual(['Ring des Schutzes']);
    expect(titles('Trank der Heilung')).toEqual(['Heiltrank', 'Trank der Großen Heilung']);
    expect(titles('potion healing')).toEqual(['Heiltrank']);
  });

  it('Sammelseite „Heiltränke“: zur Wahl stehen die Tränke, nicht die Seite', () => {
    expect(titles('Heiltrank')).toEqual(['Heiltrank', 'Starker Heiltrank', 'Trank der Großen Heilung']);
    expect(titles('Heiltränke')).toEqual(['Heiltrank', 'Starker Heiltrank', 'Trank der Großen Heilung']);
    const big = itemSuggestions(rules, 'große Heilung')[0]!;
    expect(big.add('x')).toEqual({ [P.item('x', 'name')]: 'Trank der Großen Heilung', [P.item('x', 'qty')]: 1, [P.item('x', 'ref')]: 'traenke', [P.itemPick('x', 'kind')]: ['v3'] });
  });

  it('Grundwaffe +1 wird erkannt: magische Seite, Grundwaffe und Bonus eingesetzt', () => {
    const [first] = itemSuggestions(rules, 'Langklinge +1');
    expect(first).toMatchObject({ title: 'Langklinge +1', exact: true });
    expect(first!.add('x')).toEqual({ [P.item('x', 'name')]: 'Langklinge +1', [P.item('x', 'qty')]: 1, [P.item('x', 'ref')]: 'mw', [P.item('x', 'base')]: 'klinge', [P.itemPick('x', 'bonus')]: ['plus1'] });
    expect(titles('+2 klinge').slice(0, 2)).toEqual(['Kurzklinge +2', 'Langklinge +2']);
    // Der Schild nennt seinen Grundgegenstand fest: keine Wahl nötig.
    expect(itemSuggestions(rules, 'Schild +1')[0]!.add('x')).toEqual({ [P.item('x', 'name')]: 'Schild +1', [P.item('x', 'qty')]: 1, [P.item('x', 'ref')]: 'ms', [P.itemPick('x', 'bonus')]: ['plus1'] });
  });

  it('Fassung mitgenannt: gleich mitgewählt', () => {
    expect(itemSuggestions(rules, 'Gürtel Hügel')[0]!.add('x')).toMatchObject({ [P.item('x', 'ref')]: 'gurt', [P.itemPick('x', 'art')]: ['v1'] });
  });

  it('Enter: genauer Name nimmt die Seite, Unbekanntes wird ein eigener Gegenstand, Ähnliches nichts', () => {
    const add = (q: string) => submitItemChanges(itemSuggestions(rules, q), q, 'x');
    expect(add('heiltrank')).toMatchObject({ [P.item('x', 'ref')]: 'trank' });
    expect(add('Heil')).toEqual({});
    expect(add('Glücksbringer')).toEqual({ [P.item('x', 'name')]: 'Glücksbringer', [P.item('x', 'qty')]: 1 });
    expect(itemSuggestions(null, 'heiltrank')).toEqual([]);
    expect(titles('h')).toEqual([]);
  });

  it('eigene Sachen: auch der angezeigte Name (Titel der Seite) zählt', () => {
    const row = { name: 'Heiltrank', kindLabel: 'Trank', item: { name: 'Rotes Fläschchen', note: '' } } as Parameters<typeof ownItemMatches>[0];
    expect(['heiltrank', 'rotes', 'Fackel'].map((q) => ownItemMatches(row, q))).toEqual([true, true, false]);
  });

  it('führende Zahl ist die Menge, ein Maß nicht', () => {
    expect(['20 Fackeln', '3x Heiltrank', '2 × Seil', '12 x Pfeil', '50 Fuß Seil', '5 kg Mehl', '10-Fuß-Stange', 'Ring 2', '0 Seile', '20', 'Xylophon'].map(countedName).map((c) => [c.qty, c.name])).toEqual([
      [20, 'Fackeln'], [3, 'Heiltrank'], [2, 'Seil'], [12, 'Pfeil'], [1, '50 Fuß Seil'], [1, '5 kg Mehl'], [1, '10-Fuß-Stange'], [1, 'Ring 2'], [1, '0 Seile'], [1, '20'], [1, 'Xylophon'],
    ]);
    expect(countedName('5 Xylophone')).toEqual({ qty: 5, name: 'Xylophone' });
  });
});
