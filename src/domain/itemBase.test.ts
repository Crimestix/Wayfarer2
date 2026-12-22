/**
 * Gegenstände am Bogen mit den echten SRD-Seiten: passende Grundgegenstände, angenommene Rüstung, eigene Waffen und
 * Rüstungen, Namen nach der Wahl, Geschosse, Rüstung ohne Übung bzw. Stärke, Ladungen und Gewicht.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, P, type CharEntries } from './charDoc';
import { chooseClassChanges, deriveCharacter, sheetDerived } from './character';
import { duplicateHints, slotOptions } from './duplicates';
import { itemShownName, pickedBonus } from './itemBase';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, fixedWeightKg, rulesLookup } from './rulesPackage';
import { sheetModel, stampChanges, type CharChanges } from './sheet';
import { itemBaseCandidates, itemBaseChanges, itemPlayChanges, longRestChanges, ownItemChanges, playRollMode, rollRegains, sheetPlay, shortRestChanges } from './sheetPlay';
import { SRD_CATEGORIES, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';
import { longRestPreview } from './sheetTop';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (n: string): unknown => Object.entries(files).find(([k]) => k.endsWith(`/${n}.json`))?.[1];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as unknown as SrdSnapshot;
const index = buildRulesPackage(planSrdImport(snapshot, structure, [], [], 1000).pages, { now: 0, texts: false }).index;
// Über die Leitung: was die Spieler-App wirklich liest.
const revived = reviveRulesIndex(JSON.parse(JSON.stringify(index)))!;
const rules = rulesLookup(revived.pages);
const idOf = (title: string, area = 'items'): string => {
  const p = revived.pages.find((x) => x.title === title && x.area === area && (x.item !== undefined || area !== 'items'));
  if (!p) throw new Error(`Seite „${title}“ fehlt`);
  return p.id;
};
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character')!;
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce<CharEntries>((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);
const scores = (str: number, dex: number): CharChanges => ({ [B.abilityBase('str')]: str, [B.abilityBase('dex')]: dex, [B.abilityBase('con')]: 12, [B.abilityBase('int')]: 10, [B.abilityBase('wis')]: 10, [B.abilityBase('cha')]: 10 });
const hero = (cls = 'fighter', str = 16, dex = 14): CharEntries => apply({}, chooseClassChanges({}, `srd521-classes-${cls}`), scores(str, dex));
const give = (id: string, title: string, more: CharChanges = {}): CharChanges => ({ [P.item(id, 'ref')]: idOf(title), [P.item(id, 'name')]: title, [P.item(id, 'qty')]: 1, [P.item(id, 'eq')]: true, ...more });
const sheet = (e: CharEntries) => {
  const d = deriveCharacter(rules, e);
  const sd = sheetDerived(SET.fields, d, rules);
  const m = sheetModel(SET, e, sd);
  return { d, m, p: sheetPlay({ model: m, entries: e, derived: sd, rules }) };
};
const fits = (kind: 'weapon' | 'armor', title: string) => itemBaseCandidates(rules, kind, rules.page(idOf(title))?.item?.category).filter((x) => x.fits).map((x) => x.title);

describe('Grundgegenstand', () => {
  it('Kategorie sagt, was passt; der Rest steht dahinter', () => {
    expect(fits('armor', 'Zwergische Ritterrüstung')).toEqual(['Plattenpanzer', 'Ritterrüstung']);
    expect(fits('armor', 'Elfenrüstung')).toEqual(['Kettenhemd', 'Kettenpanzer']);
    expect(fits('weapon', 'Schwurbogen')).toEqual(['Kurzbogen', 'Langbogen']);
    expect(fits('armor', 'Adamantrüstung')).not.toContain('Fellrüstung');
    expect(fits('armor', 'Adamantrüstung')).not.toContain('Lederrüstung');
    expect(fits('armor', 'Adamantrüstung')).toContain('Ritterrüstung');
    const all = itemBaseCandidates(rules, 'armor');
    expect(all.every((x) => x.fits)).toBe(true);
    expect(itemBaseCandidates(rules, 'armor', 'Rüstung (Kettenhemd oder Kettenpanzer)')).toHaveLength(all.length);
  });

  it('bis zur Wahl gilt der im Namen genannte bzw. der erste; die Wahl bleibt offen', () => {
    const s = sheet(apply(hero(), give('a', 'Zwergische Ritterrüstung')));
    expect(s.d.values.ac).toBe(20);
    expect(s.d.items[0]).toMatchObject({ assumed: true, hint: 'Grundrüstung wählen – bis dahin gilt Ritterrüstung' });
    expect(s.p.inventory.rows[0]).toMatchObject({ weight: 32.5, effect: { base: null, assumedBase: idOf('Ritterrüstung') } });
    const chosen = sheet(apply(hero(), give('a', 'Zwergische Ritterrüstung', itemBaseChanges('a', idOf('Plattenpanzer')))));
    expect(chosen.d.items[0]?.assumed).toBeUndefined();
    expect(chosen.d.items[0]?.hint).toBeNull();
  });

  it('Name nach der Wahl und ein kurzer Bonushinweis', () => {
    const s = sheet(apply(hero(), give('w', 'Waffe +1, +2 oder +3', { ...itemBaseChanges('w', idOf('Langschwert')), [P.itemPick('w', 'bonus')]: ['plus2'] })));
    expect(s.p.combat.attacks[0]).toMatchObject({ name: 'Langschwert +2', toHit: '+7', damage: '1W8+5', hints: ['zweihändig 1W10+5', 'magisch +2'] });
    expect(s.p.inventory.rows[0]).toMatchObject({ name: 'Langschwert +2', weight: 1.5 });
    expect(itemShownName('Mondzahn', 'Waffe +1, +2 oder +3', 'Dolch', 1)).toBe('Mondzahn');
    expect(itemShownName('', 'Waffe +1, +2 oder +3', null, 1)).toBe('Waffe +1');
  });

  it('Geschoss +1: keine eigene Waffe, Hinweis am Bogen', () => {
    const s = sheet(apply(hero(), give('b', 'Langbogen'), give('g', 'Geschoss +1, +2 oder +3', { [P.itemPick('g', 'bonus')]: ['plus1'] })));
    expect(s.p.combat.attacks.filter((a) => a.itemId !== null).map((a) => a.name)).toEqual(['Langbogen']);
    expect(s.p.combat.attacks[0]?.hints).toContain('mit Geschoss +1: +1 Angriff, +1 Schaden');
    expect(s.d.items[0]?.hint).toBeNull();
  });
});

describe('Eigene Waffe, Rüstung, Schild', () => {
  const own = (id: string, name: string, base: string, bonus: number): CharChanges => ({ [P.item(id, 'name')]: name, [P.item(id, 'qty')]: 1, [P.item(id, 'eq')]: true, ...ownItemChanges(id, { base: idOf(base), bonus }) });
  it('zählt mit Grundgegenstand und Bonus bei Angriff, RK und Gewicht', () => {
    const s = sheet(apply(hero(), own('w', 'Mondzahn', 'Langschwert', 1), own('r', 'Alte Platte', 'Ritterrüstung', 2), own('s', 'Türblatt', 'Schild', 1)));
    expect(s.p.combat.attacks[0]).toMatchObject({ name: 'Mondzahn', toHit: '+6', damage: '1W8+4' });
    expect(s.d.values.ac).toBe(18 + 2 + 2 + 1);
    expect(s.p.inventory.rows.map((r) => [r.name, r.kindLabel, r.weight])).toEqual([['Mondzahn', 'Waffe', 1.5], ['Alte Platte', 'Rüstung', 32.5], ['Türblatt', 'Schild', 3]]);
  });
  it('ohne Grundgegenstand wie bisher; zurücknehmen räumt auch den Bonus auf', () => {
    const plain = sheet(apply(hero(), { [P.item('w', 'name')]: 'Mondzahn', [P.item('w', 'qty')]: 1, [P.item('w', 'eq')]: true }));
    expect(plain.d.items).toEqual([]);
    expect(plain.p.combat.attacks[0]?.kindLabel).toBe('Waffenlos');
    expect(ownItemChanges('w', { base: null })).toEqual({ [P.item('w', 'base')]: null, [P.itemPick('w', 'bonus')]: null });
    expect(pickedBonus({ bonus: ['plus3'] })).toBe(3);
  });
  it('gleiche Waffen stehen einmal bei den Angriffen, im Inventar getrennt', () => {
    const s = sheet(apply(hero(), give('a', 'Dolch'), give('b', 'Dolch', { [P.item('b', 'eq')]: false })));
    expect(s.p.combat.attacks.filter((x) => x.name === 'Dolch')).toHaveLength(1);
    expect(s.p.combat.attacks[0]?.hints).not.toContain('nicht angelegt');
    expect(s.p.inventory.rows).toHaveLength(2);
  });
});

describe('Rüstung und Würfe', () => {
  it('ohne Übung: Nachteil, kein Schildbonus, Hinweis; Heimlichkeit; zu wenig Stärke −3 m', () => {
    const mage = apply(hero('wizard', 10, 14), { [B.species]: idOf('Mensch', 'rules') });
    expect(sheet(mage).d.speed.walk).toBe(9);
    const s = sheet(apply(mage, give('r', 'Ritterrüstung'), give('s', 'Schild')));
    expect(s.d.values.ac).toBe(18);
    expect(s.d.speed.walk).toBe(6);
    expect(playRollMode(s.p, { kind: 'check', ability: 'dex', skill: 'stealth' }).disadvantage).toEqual(['Ritterrüstung ohne Übung', 'Ritterrüstung']);
    expect(s.p.combat.attacks.find((a) => a.kindLabel === 'Waffenlos')?.roll?.way).toBe('disadvantage');
    expect(playRollMode(s.p, { kind: 'save', ability: 'wis' }).way).toBe('normal');
    expect(s.d.hints.some((h) => h.startsWith('Schild: ohne Übung') && h.includes('RK-Bonus'))).toBe(true);
  });
  it('geübt und stark genug: nur Heimlichkeit; Mithral hebt beides auf', () => {
    const s = sheet(apply(hero(), give('r', 'Ritterrüstung')));
    expect(playRollMode(s.p, { kind: 'check', ability: 'dex', skill: 'stealth' }).way).toBe('disadvantage');
    expect(playRollMode(s.p, { kind: 'check', ability: 'dex', skill: 'acrobatics' }).way).toBe('normal');
    const mithral = sheet(apply(hero('fighter', 10), give('m', 'Mithralrüstung', itemBaseChanges('m', idOf('Ritterrüstung')))));
    expect(mithral.p.penalties).toBeUndefined();
    expect(mithral.d.hints.some((h) => h.includes('braucht Stärke'))).toBe(false);
  });
  it('Zustände wirken auf Angriff und Bewegung; schwere Waffe unter 13', () => {
    const s = sheet(apply(hero(), give('w', 'Langschwert'), { 'st/cond-poisoned': true, 'st/cond-grappled': true }));
    expect(s.p.combat.attacks[0]?.roll).toMatchObject({ way: 'disadvantage', disadvantage: ['Vergiftet'] });
    expect(s.p.conditions.speedZero).toEqual(['Gepackt']);
    const weak = sheet(apply(hero('fighter', 12), give('w', 'Zweihandschwert')));
    expect(weak.p.combat.attacks[0]?.roll?.hint).toBe('Nachteil: schwere Waffe (Stärke unter 13)');
    expect(sheet(apply(hero(), give('w', 'Zweihandschwert'))).p.combat.attacks[0]?.roll?.way).toBe('normal');
  });
});

describe('Ladungen und Gewicht', () => {
  const WAND = 'Zauberstab der Magischen Geschosse';
  const wand = (more: CharChanges = {}) => apply(hero(), give('z', WAND, more), { [`use/${idOf(WAND)}/charges`]: 6 });
  it('Lange Rast gibt nur den Rückgewinn zurück – auch im Rucksack', () => {
    for (const e of [wand(), wand({ [P.item('z', 'eq')]: false })]) {
      const s = sheet(e);
      const rolls = rollRegains(s.p, 'long', () => 0.5);
      expect(rolls).toEqual([{ path: `use/${idOf(WAND)}/charges`, label: WAND, regain: '1W6+1', used: 6, amount: 5, text: 'W6+1: 4 + 1 = 5' }]);
      const ch = longRestChanges({ hp: s.m.hp, play: s.p, entries: e, regained: { [rolls[0]!.path]: 5 } });
      expect(ch[rolls[0]!.path]).toBe(1);
      expect(longRestPreview(ch, s.m.hp, s.p)).toContain(`${WAND} – Ladungen: 5 zurück`);
      // Ohne Wurf der Durchschnitt (1W6+1 → 4).
      expect(longRestChanges({ hp: s.m.hp, play: s.p, entries: e })[rolls[0]!.path]).toBe(2);
      expect(shortRestChanges({ hp: s.m.hp, conMod: 0, spend: [], play: s.p })).toEqual({});
    }
  });
  it('ohne Rückgewinn bleibt verbraucht, was verbraucht ist', () => {
    const id = idOf('Edelstein der Helligkeit');
    for (const eq of [true, false]) {
      const e = apply(hero(), give('g', 'Edelstein der Helligkeit', { [P.item('g', 'eq')]: eq }), { [`use/${id}/charges`]: 30 });
      const s = sheet(e);
      expect(longRestChanges({ hp: s.m.hp, play: s.p, entries: e })).not.toHaveProperty(`use/${id}/charges`);
      if (eq) expect(s.p.trackers.find((x) => x.path === `use/${id}/charges`)?.rest).toBeNull();
    }
  });
  it('Nimmervoller Beutel wiegt 2,5 kg, gleich was darin liegt', () => {
    const e = apply(hero(), give('n', 'Nimmervoller Beutel'), give('r', 'Ritterrüstung', { [P.item('r', 'eq')]: false }), itemPlayChanges('r', { container: 'n' }));
    const s = sheet(e);
    expect(s.p.inventory.rows.find((r) => r.item.id === 'n')).toMatchObject({ totalWeight: 2.5, fixedWeight: true });
    expect(s.p.inventory.carried).toBe(2.5);
    expect(fixedWeightKg('Der Korb fasst viel, ohne jemals mehr als ein Kilogramm zu wiegen.')).toBe(1);
    expect(fixedWeightKg('This sack weighs 15 pounds, regardless of its contents.')).toBe(7.5);
    expect(fixedWeightKg('Er wiegt 3 kg.')).toBeNull();
  });
});

describe('Waffenmeisterschaft doppelt', () => {
  it('Kämpfer und Barbar: dieselbe Waffe ist in der zweiten Wahl „schon gewählt“', () => {
    let e = apply(hero(), { [B.level(2)]: { cls: 'srd521-classes-barbarian', hp: 7 } });
    const of = (x: CharEntries) => deriveCharacter(rules, x).choices.filter((c) => c.choice.from.from === 'weapons' && c.choice.from.mastery);
    const [first, second] = of(e);
    e = apply(e, { [first!.path]: [idOf('Dolch')] });
    const d = deriveCharacter(rules, e);
    expect(slotOptions(d, of(e).find((c) => c.path === second!.path)!, 0, rules).find((s) => s.option.id === idOf('Dolch'))).toMatchObject({ disabled: true, reason: 'schon gewählt' });
    e = apply(e, { [second!.path]: [idOf('Dolch')] });
    expect(duplicateHints(deriveCharacter(rules, e), rules).some((h) => h.startsWith('Dolch ist schon gewählt'))).toBe(true);
  });
});
