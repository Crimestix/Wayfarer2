import { describe, expect, it } from 'vitest';
import { B } from './build';
import { isCharPath, mergeEntries, P, type CharEntries } from './charDoc';
import { deriveCharacter, sheetDerived } from './character';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesLookup } from './rulesPackage';
import { damageChanges, deathChanges, deathSaveRollChanges, healChanges, sheetModel, stampChanges, type CharChanges, type HpState } from './sheet';
import {
  activationOf,
  conditionChanges,
  exhaustionChanges,
  formatKg,
  itemPlayChanges,
  longRestChanges,
  trackerMaxChanges,
  restHpHint,
  ownSpellChanges,
  parseDice,
  parseWeight,
  PLAY,
  proficiencyBonus,
  rollDice,
  sheetPlay,
  shortRestChanges,
  shortRestHeal,
  sizeOf,
  slotMaxChanges,
  spellEffectText,
  spellSlots,
  splitDamage,
  trackerChanges,
  trackerToggleChanges,
  weaponTraits,
  withMod,
  type SheetPlay,
  restText,
} from './sheetPlay';
import { SRD_CATEGORIES, srdFieldId, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';
import { FULL_WORLD, STURMRUFER, WAECHTER } from './__fixtures__/rulesWorld';

describe('sheetPlay – Pfade und einfache Eingaben', () => {
  it('alle neuen Pfade bestehen die Prüfung des Dienstes', () => {
    const paths = [
      PLAY.condition('poisoned'),
      PLAY.exhaustion,
      PLAY.uses('srd521-classes-barbarian--rage', 'rage'),
      PLAY.slot(3),
      PLAY.slot('pact'),
      PLAY.slotMax(9),
      PLAY.hitDice('srd521-classes-barbarian'),
      PLAY.hitDice('_'),
      PLAY.spell('srd521-spells-fireball'),
      PLAY.note('allies'),
      PLAY.trait('eyes'),
      PLAY.itemContainer('a1b2c3'),
      PLAY.itemWeight('a1b2c3'),
      PLAY.itemCost('a1b2c3'),
      PLAY.itemAttuned('a1b2c3'),
    ];
    for (const p of paths) expect(isCharPath(p), p).toBe(true);
  });

  it('Zustände, Erschöpfung und Zähler: aus bzw. 0 wird gelöscht', () => {
    expect(conditionChanges('prone', true)).toEqual({ 'st/cond-prone': true });
    expect(conditionChanges('prone', false)).toEqual({ 'st/cond-prone': null });
    expect(exhaustionChanges(9)).toEqual({ 'st/exhaustion': 6 });
    expect(exhaustionChanges(0)).toEqual({ 'st/exhaustion': null });
    expect(trackerChanges({ path: 'slot/1' }, 2)).toEqual({ 'slot/1': 2 });
    expect(trackerChanges({ path: 'slot/1' }, -1)).toEqual({ 'slot/1': null });
  });

  it('liest Würfelausdrücke', () => {
    expect(parseDice('1W8+3')).toEqual({ dice: [{ count: 1, sides: 8 }], bonus: 3 });
    expect(parseDice('2d6 − 1')).toEqual({ dice: [{ count: 2, sides: 6 }], bonus: -1 });
    expect(parseDice('+5')).toEqual({ dice: [{ count: 1, sides: 20 }], bonus: 5 });
    expect(parseDice('W20')).toEqual({ dice: [{ count: 1, sides: 20 }], bonus: 0 });
    expect(parseDice('Hieb')).toBeNull();
    expect(parseDice('')).toBeNull();
  });

  it('würfelt rein mit vorgegebenem Zufall', () => {
    const r = rollDice({ dice: [{ count: 2, sides: 6 }], bonus: 3 }, () => 0.5);
    expect(r.rolls).toEqual([4, 4]);
    expect(r.total).toBe(11);
    expect(r.text).toBe('2W6+3: 4 + 4 + 3 = 11');
    expect(rollDice({ dice: [{ count: 1, sides: 20 }], bonus: -1 }, () => 0).text).toBe('W20−1: 1 − 1 = 0');
  });

  it('Kästchen, eigene Platzzahl, Zauber von Hand, Teile eines Gegenstands', () => {
    expect(trackerToggleChanges({ path: 'slot/1', used: 0 }, 1)).toEqual({ 'slot/1': 1 });
    expect(trackerToggleChanges({ path: 'slot/1', used: 2 }, 2)).toEqual({ 'slot/1': 1 });
    expect(trackerToggleChanges({ path: 'slot/1', used: 1 }, 1)).toEqual({ 'slot/1': null });
    expect(slotMaxChanges(3, 2)).toEqual({ 'st/slotmax-3': 2 });
    expect(slotMaxChanges(3, null)).toEqual({ 'st/slotmax-3': null });
    expect(ownSpellChanges('x', 'known')).toEqual({ 'spell/x': 'known' });
    expect(itemPlayChanges('a', { container: 'b', weight: 1.25, cost: ' 5 GM ', attuned: true })).toEqual({ 'inv/a/in': 'b', 'inv/a/eq': null, 'inv/a/wt': 1.25, 'inv/a/cost': '5 GM', 'inv/a/att': true });
    expect(itemPlayChanges('a', { container: 'a', weight: null, cost: '', attuned: false })).toEqual({ 'inv/a/in': null, 'inv/a/wt': null, 'inv/a/cost': null, 'inv/a/att': null });
  });
});

describe('Kleine Regeln', () => {
  it('Übungsbonus, Vorzeichen, Würfel mit Modifikator', () => {
    expect([1, 4, 5, 8, 9, 13, 17, 20].map(proficiencyBonus)).toEqual([2, 2, 3, 3, 4, 5, 6, 6]);
    expect(withMod('1W8', 3)).toBe('1W8+3');
    expect(withMod('1W8', 0)).toBe('1W8');
    expect(withMod('1W8', -1)).toBe('1W8−1');
    expect(splitDamage('1W8 Hieb')).toEqual({ dice: '1W8', type: 'Hieb' });
    expect(splitDamage('1 Stich')).toEqual({ dice: '1', type: 'Stich' });
    expect(splitDamage('2W10 Feuer')).toEqual({ dice: '2W10', type: 'Feuer' });
  });

  it('Eigenschaften einer Waffe wie gedruckt', () => {
    const d = weaponTraits('Finesse, Leicht, Wurfwaffe (Reichweite 6/18)');
    expect(d).toMatchObject({ finesse: true, light: true, thrown: true, range: { normal: 6, long: 18 }, versatile: null });
    expect(d.list).toEqual(['Finesse', 'Leicht', 'Wurfwaffe (Reichweite 6/18)']);
    expect(weaponTraits('Geschosse (Reichweite 24/96, Pfeil), Zweihändig')).toMatchObject({ ammunition: true, twoHanded: true, range: { normal: 24, long: 96 } });
    expect(weaponTraits('Geschosse (Reichweite 24/96, Pfeil), Zweihändig').list).toHaveLength(2);
    expect(weaponTraits('Vielseitig (1W10)').versatile).toBe('1W10');
    expect(weaponTraits('Schwer, Weitreichend, Zweihändig')).toMatchObject({ heavy: true, reach: true, twoHanded: true });
    expect(weaponTraits('')).toMatchObject({ list: [], range: null });
  });

  it('Zeitaufwand → wann', () => {
    expect(activationOf('Aktion')).toBe('action');
    expect(activationOf('Aktion oder Ritual')).toBe('action');
    expect(activationOf('Bonusaktion')).toBe('bonus');
    expect(activationOf('Reaktion, die du ausführst, wenn …')).toBe('reaction');
    expect(activationOf('1 Minute')).toBe('other');
  });

  it('Zauberwirkung: Zaubertricks wachsen auf Stufe 5, 11, 17', () => {
    const eff = { kind: 'damage' as const, dice: '1W10', damage: 'fire' as const, cantripStep: 1 };
    expect(spellEffectText(eff, 0, 1, 3)).toBe('1W10 Feuer');
    expect(spellEffectText(eff, 0, 5, 3)).toBe('2W10 Feuer');
    expect(spellEffectText(eff, 0, 11, 3)).toBe('3W10 Feuer');
    expect(spellEffectText(eff, 0, 17, 3)).toBe('4W10 Feuer');
    expect(spellEffectText({ kind: 'heal', dice: '2W8', addMod: true }, 1, 3, 3)).toBe('Heilung 2W8+3');
    expect(spellEffectText({ kind: 'damage', dice: '8W6', damage: 'fire' }, 3, 17, 3)).toBe('8W6 Feuer');
  });

  it('Zauberwirkung auf höherem Grad: Würfel je Grad über dem Grad des Zaubers', () => {
    const heal = { kind: 'heal' as const, dice: '2W8', addMod: true, slotStep: 2, slotFrom: 1 };
    expect(spellEffectText(heal, 1, 20, 2, 1)).toBe('Heilung 2W8+2');
    expect(spellEffectText(heal, 1, 20, 2, 2)).toBe('Heilung 4W8+2');
    expect(spellEffectText(heal, 1, 20, 2, 9)).toBe('Heilung 18W8+2');
    expect(spellEffectText(heal, 1, 20, 2)).toBe('Heilung 2W8+2');
    expect(spellEffectText(heal, 1, 20, 2, 0)).toBe('Heilung 2W8+2');
    const fire = { kind: 'damage' as const, dice: '8W6', damage: 'fire' as const, slotStep: 1 };
    expect(spellEffectText(fire, 3, 5, 0, 5)).toBe('10W6 Feuer');
    // „über dem 5.“ an einem Grad-3-Eintrag: zählt erst ab 5; nie unter dem Grad des Zaubers.
    expect(spellEffectText({ ...fire, slotFrom: 5 }, 3, 5, 0, 6)).toBe('9W6 Feuer');
    expect(spellEffectText({ ...fire, slotFrom: 2 }, 3, 5, 0, 3)).toBe('8W6 Feuer');
    expect(spellEffectText({ ...fire, slotFrom: 2 }, 3, 5, 0, 4)).toBe('9W6 Feuer');
    expect(spellEffectText({ kind: 'damage', dice: '1W4+1', slotStep: 1 }, 1, 5, 0, 3)).toBe('3W4+1');
  });

  it('Größe, Gewicht, Traglast-Text', () => {
    expect(sizeOf('Klein')).toBe('small');
    expect(sizeOf('Mittelgroß')).toBe('medium');
    expect(sizeOf('')).toBe('medium');
    expect(parseWeight('0,5')).toBe(0.5);
    expect(parseWeight('125 g')).toBe(0.125);
    expect(parseWeight('2 kg')).toBe(2);
    expect(parseWeight('')).toBeNull();
    expect(parseWeight('schwer')).toBeUndefined();
    expect(formatKg(1.5)).toBe('1,5 kg');
  });

  it('Kurze Rast: je Würfel Wurf + Kon, mindestens 1', () => {
    expect(shortRestHeal([6, 3], 2)).toBe(13);
    expect(shortRestHeal([1, 1], -2)).toBe(2);
    expect(shortRestHeal([], 3)).toBe(0);
  });
});

// ---------------------------------------------------------------- Rechnung mit dem echten SRD-Schnappschuss

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const plan = planSrdImport(snapshot, structure, [], [], 1000);
const srdIndex = buildRulesPackage(plan.pages, { now: 0 }).index;
// Wie in der Spieler-App: das Verzeichnis geht als JSON zum Dienst und wird dort wieder gelesen.
const revivedIndex = reviveRulesIndex(JSON.parse(JSON.stringify(srdIndex)));
const SRD: RulesLookup = rulesLookup(revivedIndex!.pages);

describe('Verzeichnis des SRD übersteht den Weg in die Spieler-App', () => {
  it('Zauber- und Gegenstandsinfos bleiben vollständig', () => {
    expect(revivedIndex?.pages).toEqual(JSON.parse(JSON.stringify(srdIndex.pages)));
  });
});
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character');
if (!spec) throw new Error('Feldliste Spielerfigur fehlt');
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const id = srdFieldId;
const cls = (k: string) => srdPageId(`srd-5.2.1:classes:${k}`);
const eq = (k: string) => srdPageId(`srd-5.2.1:equipment:${k}`);
const spell = (k: string) => srdPageId(`srd-5.2.1:spells:${k}`);
const round = (n: number) => Math.round(n * 100) / 100;

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const ch of all) e = mergeEntries(e, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged;
  return e;
}

type Scores = Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>;
const SCORES: Scores = { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 };

/** Figur mit Klassenstufen (eine Klasse je Stufe) und Grundwerten, ohne Spezies und Hintergrund. */
function hero(levels: string[], scores: Partial<Scores> = {}, more: CharChanges = {}): CharEntries {
  const ch: CharChanges = {};
  // Ab Stufe 2 ein fester Wurf (6), damit die TP feststehen.
  levels.forEach((c, i) => (ch[B.level(i + 1)] = { cls: cls(c), hp: i === 0 ? null : 6 }));
  for (const [k, v] of Object.entries({ ...SCORES, ...scores })) ch[B.abilityBase(k as keyof Scores)] = v;
  return apply({}, ch, more);
}

function play(e: CharEntries, rules: RulesLookup = SRD): { p: SheetPlay; hp: HpState | null } {
  const d = deriveCharacter(rules, e);
  const sd = sheetDerived(SET.fields, d, rules);
  const m = sheetModel(SET, e, sd);
  return { p: sheetPlay({ model: m, entries: e, derived: sd, rules }), hp: m.hp };
}

type ItemMore = Partial<{ qty: number; eq: true; att: true; in: string; wt: number; cost: string }>;
function item(iid: string, ref: string | null, name: string, more: ItemMore = {}): CharChanges {
  const out: CharChanges = { [P.item(iid, 'name')]: name, [P.item(iid, 'qty')]: 1 };
  if (ref) out[P.item(iid, 'ref')] = ref;
  if (more.qty !== undefined) out[P.item(iid, 'qty')] = more.qty;
  if (more.eq) out[P.item(iid, 'eq')] = true;
  if (more.att) out[P.item(iid, 'att')] = true;
  if (more.in) out[P.item(iid, 'in')] = more.in;
  if (more.wt !== undefined) out[P.item(iid, 'wt')] = more.wt;
  if (more.cost) out[P.item(iid, 'cost')] = more.cost;
  return out;
}

const FIVE = (c: string) => Array<string>(5).fill(c);

describe('Kämpfer (SRD): Angriffe, Nutzungen, Rasten', () => {
  const base = hero(FIVE('fighter'), {}, {
    ...item('ls', eq('longsword'), 'Langschwert', { eq: true }),
    ...item('dg', eq('dagger'), 'Dolch', { qty: 2 }),
    ...item('lb', eq('longbow'), 'Langbogen', { eq: true }),
    ...item('pk', eq('pike'), 'Pike'),
  });
  const e = apply(base, { [B.choice(cls('fighter/weapon-mastery'), 'mastery', 1)]: [eq('longsword'), eq('longbow'), eq('dagger')] });
  const { p, hp } = play(e);
  const atk = (n: string) => {
    const a = p.combat.attacks.find((x) => x.name === n);
    if (!a) throw new Error(`Angriff ${n} fehlt: ${p.combat.attacks.map((x) => x.name).join(', ')}`);
    return a;
  };

  it('Langschwert: Stä + ÜB, Vielseitig als Hinweis, Meisterschaft nur gewählt', () => {
    expect(atk('Langschwert')).toMatchObject({ kindLabel: 'Nahkampfwaffe', toHit: '+6', damage: '1W8+3', damageType: 'Hieb', range: '1,5 m', proficient: true });
    expect(atk('Langschwert').hints).toContain('zweihändig 1W10+3');
    expect(atk('Langschwert').mastery).toBe('Auslaugen');
    expect(atk('Langschwert').masteryPage).toBeTruthy();
    expect(atk('Pike').mastery).toBeNull();
  });

  it('Finesse nimmt das Bessere, Wurfwaffe zeigt beide Reichweiten, Fernkampf Ges, Weitreichend 3 m', () => {
    expect(atk('Dolch')).toMatchObject({ toHit: '+6', damage: '1W4+3', range: '1,5 m · Wurf 6/18 m' });
    expect(atk('Dolch').hints).toContain('nicht angelegt');
    expect(atk('Langbogen')).toMatchObject({ kindLabel: 'Fernkampfwaffe', toHit: '+5', damage: '1W8+2', range: '45/180 m' });
    expect(atk('Pike').range).toBe('3 m');
  });

  it('Ohne Übung kein ÜB auf den Treffer', () => {
    const wiz = play(hero(['wizard'], {}, item('ls', eq('longsword'), 'Langschwert', { eq: true }))).p;
    expect(wiz.combat.attacks.find((a) => a.itemId === 'ls')).toMatchObject({ toHit: '+3', proficient: false });
    expect(wiz.combat.attacks.find((a) => a.itemId === 'ls')?.hints).toContain('nicht geübt');
  });

  it('Angelegtes zuerst, dann der Rest; Waffenloser Angriff immer', () => {
    expect(p.combat.attacks.slice(0, 2).map((a) => a.name).sort()).toEqual(['Langbogen', 'Langschwert']);
    expect(p.combat.attacks.find((a) => a.kindLabel === 'Waffenlos')).toMatchObject({ toHit: '+6', damage: '4', damageType: 'Wucht', range: '1,5 m', page: 'srd521-rules-unarmed-strike' });
  });

  it('Zusatzangriff ab Stufe 5, mehr auf 11 und 20', () => {
    expect(p.combat.attacksPerAction).toBe(2);
    expect(play(hero(Array<string>(4).fill('fighter'))).p.combat.attacksPerAction).toBe(1);
    expect(play(hero(Array<string>(11).fill('fighter'))).p.combat.attacksPerAction).toBe(3);
    expect(play(hero(Array<string>(20).fill('fighter'))).p.combat.attacksPerAction).toBe(4);
  });

  it('Durchschnaufen (Spalte, Bonusaktion), Tatendrang (Kurze Rast), Unbeugsamkeit erst ab 9', () => {
    const sw = p.trackers.find((x) => x.label === 'Durchschnaufen');
    expect(sw).toMatchObject({ max: 3, used: 0, rest: 'long', shortRegain: 1 });
    expect(sw?.path).toBe(`use/${cls('fighter/second-wind')}/second-wind`);
    expect(p.trackers.find((x) => x.label === 'Tatendrang')).toMatchObject({ max: 1, rest: 'short' });
    expect(p.trackers.some((x) => x.label === 'Unbeugsamkeit')).toBe(false);
    const bonus = p.combat.actions.find((a) => a.title === 'Durchschnaufen');
    expect(bonus).toMatchObject({ activation: 'bonus', source: 'Kämpfer' });
    expect(bonus?.uses?.path).toBe(sw?.path);
    const f17 = play(hero(Array<string>(17).fill('fighter'))).p;
    expect(f17.trackers.find((x) => x.label === 'Tatendrang')?.max).toBe(2);
    expect(f17.trackers.find((x) => x.label === 'Unbeugsamkeit')?.max).toBe(3);
  });

  it('Merkmal-Karten tragen ihre Kästchen', () => {
    const card = p.features.find((f) => f.page === cls('fighter/second-wind'));
    expect(card).toMatchObject({ title: 'Durchschnaufen', source: 'Kämpfer', group: 'class', level: 1 });
    expect(card?.uses.map((u) => u.label)).toEqual(['Durchschnaufen']);
  });

  it('Grundaktionen mit SRD-Seite, Gelegenheitsangriff als Reaktion', () => {
    const basic = p.combat.actions.filter((a) => a.source === '');
    expect(basic.map((a) => a.title)).toContain('Spurt');
    expect(basic.every((a) => a.page !== null)).toBe(true);
    expect(basic.find((a) => a.title === 'Gelegenheitsangriff')?.activation).toBe('reaction');
  });

  it('Trefferwürfel je Klasse', () => {
    expect(p.hitDice).toEqual([{ path: `hd/${cls('fighter')}`, label: 'W10', max: 5, used: 0, rest: 'long', classPage: cls('fighter'), die: 10 }]);
  });

  it('Kurze Rast: Würfel ausgeben heilt, Zähler zurück, Teilrückgabe bei langen', () => {
    expect(hp).toMatchObject({ set: true, max: 44 });
    const max = 44;
    const hurt = apply(e, damageChanges(hp!, 20), { [`use/${cls('fighter/second-wind')}/second-wind`]: 2, [`use/${cls('fighter/action-surge')}/action-surge`]: 1 });
    const h = play(hurt);
    expect(h.hp?.cur).toBe(max - 20);
    const ch = shortRestChanges({ hp: h.hp, conMod: 2, spend: [{ classPage: cls('fighter'), rolls: [5, 1] }], play: h.p });
    expect(ch).toMatchObject({
      [`hd/${cls('fighter')}`]: 2,
      [`use/${cls('fighter/action-surge')}/action-surge`]: null,
      [`use/${cls('fighter/second-wind')}/second-wind`]: 1,
    });
    const after = play(apply(hurt, ch));
    expect(after.hp?.cur).toBe(max - 20 + 7 + 3);
    expect(after.p.hitDice[0]?.used).toBe(2);
    const many = shortRestChanges({ hp: after.hp, conMod: 2, spend: [{ classPage: cls('fighter'), rolls: [1, 1, 1, 1, 1, 1] }], play: after.p });
    expect(many[`hd/${cls('fighter')}`]).toBe(5);
  });

  it('Lange Rast: alles zurück (auch alle Trefferwürfel), Erschöpfung −1, Todesrettungswürfe weg', () => {
    const tired = apply(e, damageChanges(hp!, 30), {
      [`use/${cls('fighter/second-wind')}/second-wind`]: 3,
      [`hd/${cls('fighter')}`]: 4,
      'st/exhaustion': 2,
      'st/tempHp': 5,
      'st/deathFail': 1,
      'use/alte-seite/weg': 1,
    });
    const s = play(tired);
    const ch = longRestChanges({ hp: s.hp, play: s.p, entries: tired });
    expect(ch).toMatchObject({
      [`use/${cls('fighter/second-wind')}/second-wind`]: null,
      [`hd/${cls('fighter')}`]: null,
      'use/alte-seite/weg': null,
      'st/exhaustion': 1,
      'st/tempHp': null,
      'st/deathFail': null,
    });
    const rested = apply(tired, ch);
    const after = play(rested);
    expect(after.hp?.cur).toBe(hp!.max);
    expect(after.p.conditions.exhaustion).toBe(1);
    expect(longRestChanges({ hp: after.hp, play: after.p, entries: rested })).toEqual({ 'st/exhaustion': null });
  });

  it('Lange Rast: verringerte Höchstzahl wieder normal; Kurze Rast bei 0 TP beendet Todesrettungswürfe', () => {
    const drained = apply(e, { [`v/${hp!.field.id}`]: { cur: 10, max: hp!.max - 7 }, 'st/hpmaxmod': -7 });
    const d = play(drained);
    expect(d.hp).toMatchObject({ max: hp!.max - 7, maxMod: -7 });
    const ch = longRestChanges({ hp: d.hp, play: d.p, entries: drained });
    expect(ch).toMatchObject({ [`v/${hp!.field.id}`]: { cur: hp!.max, max: hp!.max }, 'st/hpmaxmod': null });
    // Positive Anpassung bleibt.
    const aided = apply(e, { [`v/${hp!.field.id}`]: { cur: 10, max: hp!.max + 5 }, 'st/hpmaxmod': 5 });
    const a = play(aided);
    expect(longRestChanges({ hp: a.hp, play: a.p, entries: aided })).not.toHaveProperty('st/hpmaxmod');
    // Bei 0 TP, stabil mit zwei Fehlschlägen: Trefferwürfel heilen und beenden die Todesrettungswürfe.
    const down = apply(e, { [`v/${hp!.field.id}`]: { cur: 0, max: hp!.max }, 'st/deathFail': 2, 'st/stable': true });
    const z = play(down);
    expect(restHpHint(z.hp)).not.toBe('');
    expect(restHpHint(hp)).toBe('');
    const sr = shortRestChanges({ hp: z.hp, conMod: 2, spend: [{ classPage: cls('fighter'), rolls: [5] }], play: z.p, death: { ok: 0, fail: 2, stable: true } });
    expect(sr).toMatchObject({ [`v/${hp!.field.id}`]: { cur: 7, max: hp!.max }, 'st/deathFail': null, 'st/stable': null });
  });

  it('Erschöpfung: −2 je Stufe auf W20, −1,5 m je Stufe; Zustände aus den Einträgen', () => {
    expect(play(apply(e, { 'st/exhaustion': 3, 'st/cond-prone': true })).p.conditions).toEqual({ active: ['prone'], exhaustion: 3, d20Penalty: 6, speedPenalty: 4.5 });
    expect(play(apply(e, { 'st/exhaustion': 6 })).p.hints).toContain('Erschöpfung Stufe 6: Die Figur stirbt.');
  });

  it('Inventar: Gewicht aus der Seite, eigenes geht vor, Behälter zählen mit, Traglast nach Größe × Stärke', () => {
    const bag = apply(e, item('bp', eq('backpack'), 'Rucksack'), { [P.item('dg', 'in')]: 'bp', [P.item('pk', 'wt')]: 5 });
    const s = play(bag).p;
    const inv = s.inventory;
    const row = (iid: string) => {
      const r = inv.rows.find((x) => x.item.id === iid);
      if (!r) throw new Error(iid);
      return r;
    };
    expect(row('dg')).toMatchObject({ weight: 0.5, totalWeight: 1, container: 'bp', cost: '2 GM', kindLabel: 'Waffe' });
    expect(row('pk').weight).toBe(5);
    expect(row('bp').isContainer).toBe(true);
    expect(row('bp').totalWeight).toBe(round((row('bp').weight ?? 0) + 1));
    expect(inv.carried).toBe(round(row('ls').totalWeight + row('lb').totalWeight + 5 + row('bp').totalWeight));
    expect(inv.capacity).toBe(120);
    expect(s.combat.attacks.some((a) => a.itemId === 'dg')).toBe(false);
  });

  it('Kreise von Behältern sperren nichts und zählen nicht doppelt', () => {
    const loop = apply(e, item('a', null, 'Beutel A', { wt: 1 }), item('b', null, 'Beutel B', { wt: 1 }), { [P.item('a', 'in')]: 'b', [P.item('b', 'in')]: 'a' });
    const inv = play(loop).p.inventory;
    expect(inv.rows.find((r) => r.item.id === 'a')?.container).toBeNull();
    expect(Number.isFinite(inv.carried)).toBe(true);
  });

  it('Einstimmung über 3 und zu viel Gewicht werden Hinweise', () => {
    const many = apply(
      e,
      item('r1', null, 'Ring 1', { att: true }),
      item('r2', null, 'Ring 2', { att: true }),
      item('r3', null, 'Ring 3', { att: true }),
      item('r4', null, 'Ring 4', { att: true }),
      item('stone', null, 'Steinblock', { wt: 500 }),
    );
    const inv = play(many).p.inventory;
    expect(inv.attuned).toBe(4);
    expect(inv.hints.some((h) => /höchstens 3/.test(h))).toBe(true);
    expect(inv.hints.some((h) => /Traglast/.test(h))).toBe(true);
  });
});

describe('Zauber (SRD)', () => {
  const wizard = hero(FIVE('wizard'), { int: 16 }, {
    [B.choice(cls('wizard/spellcasting'), 'cantrips', 1)]: [spell('fire-bolt'), spell('mending')],
    [B.choice(cls('wizard/spellcasting'), 'prepared', 1)]: [spell('magic-missile'), spell('shield')],
    [B.choice(cls('wizard/spellcasting'), 'prepared', 5)]: [spell('fireball')],
  });
  const { p } = play(wizard);
  const row = (k: string) => {
    const r = p.spells.levels.flatMap((l) => l.spells).find((s) => s.page === spell(k));
    if (!r) throw new Error(`Zauber ${k} fehlt`);
    return r;
  };

  it('Zauberwerte: Mod, Angriff = Mod + ÜB, SG = 8 + Mod + ÜB', () => {
    expect(p.spells.casting).toEqual([{ classPage: cls('wizard'), title: 'Magier', ability: 'int', mod: '+3', attack: '+6', dc: '14' }]);
  });

  it('Plätze nach der Stufentabelle, Verbrauch aus den Einträgen, eigene Höchstzahl geht vor', () => {
    const lv = (n: number) => p.spells.levels.find((l) => l.level === n);
    expect(lv(1)?.slots).toMatchObject({ path: 'slot/1', max: 4, used: 0, rest: 'long' });
    expect(lv(3)?.slots?.max).toBe(2);
    expect(lv(4)).toBeUndefined();
    const used = play(apply(wizard, { 'slot/1': 2, 'st/slotmax-3': 3 })).p.spells.levels;
    expect(used.find((l) => l.level === 1)?.slots?.used).toBe(2);
    expect(used.find((l) => l.level === 3)?.slots?.max).toBe(3);
  });

  it('Zauberzeilen mit Angriff, Rettungswurf, Wirkung und Zeitaufwand', () => {
    expect(row('fire-bolt')).toMatchObject({ level: 0, toHit: '+6', save: null, effect: '2W10 Feuer', activation: 'action', mode: 'known', source: 'Magier' });
    expect(row('fireball')).toMatchObject({ level: 3, toHit: null, save: 'SG 14 Ges', effect: '8W6 Feuer', mode: 'prepared' });
    expect(row('shield').activation).toBe('reaction');
    expect(row('mending')).toMatchObject({ toHit: null, save: null, effect: '' });
  });

  it('Zaubertricks mit Angriff stehen auch unter den Angriffen; Reaktionszauber unter den Aktionen', () => {
    expect(p.combat.attacks.find((a) => a.page === spell('fire-bolt'))).toMatchObject({ kindLabel: 'Zaubertrick', toHit: '+6', damage: '2W10', damageType: 'Feuer' });
    expect(p.combat.attacks.some((a) => a.page === spell('mending'))).toBe(false);
    expect(p.combat.actions.find((a) => a.page === spell('shield'))?.activation).toBe('reaction');
  });

  it('Zauber von Hand kommen dazu (Quelle „von Hand“)', () => {
    const own = play(apply(wizard, ownSpellChanges(spell('cure-wounds'), 'prepared'))).p;
    expect(own.spells.levels.flatMap((l) => l.spells).find((s) => s.page === spell('cure-wounds'))).toMatchObject({ mode: 'own', source: 'von Hand', effect: 'Heilung 2W8+3' });
  });

  it('Höherer Grad: Würfel je Grad aus dem Text, sonst Hinweis (WW-03)', () => {
    const own = play(apply(wizard, ownSpellChanges(spell('cure-wounds'), 'prepared'))).p;
    const cure = own.spells.levels.flatMap((l) => l.spells).find((s) => s.page === spell('cure-wounds'))!;
    expect(cure.effect).toBe('Heilung 2W8+3');
    expect(cure.upcast?.[2]).toBe('Heilung 4W8+3');
    expect(cure.upcast?.[9]).toBe('Heilung 18W8+3');
    expect(cure.upcast?.[1]).toBeUndefined();
    expect(row('fireball').effect).toBe('8W6 Feuer');
    expect(row('fireball').upcast?.[4]).toBe('9W6 Feuer');
    expect(row('fireball').upcast?.[9]).toBe('14W6 Feuer');
    expect(row('fire-bolt').upcast).toBeUndefined();
    expect(row('magic-missile').upcast?.[2]).toBe('1W4+1 Energie · 4 Geschosse');
    expect(row('magic-missile').upcastNote).toBeUndefined();
  });

  it('Paktmagie getrennt, kommt mit der Kurzen Rast zurück', () => {
    const w = play(hero(FIVE('warlock'), { cha: 16 })).p;
    expect(w.spells.pact).toMatchObject({ path: 'slot/pact', max: 2, rest: 'short' });
    expect(w.spells.pactLevel).toBe(3);
    expect(w.spells.levels.every((l) => l.slots === null)).toBe(true);
    const s = play(hero(FIVE('warlock'), { cha: 16 }, { 'slot/pact': 2 }));
    expect(shortRestChanges({ hp: s.hp, conMod: 2, spend: [], play: s.p })).toMatchObject({ 'slot/pact': null });
  });

  it('Klassenkombination: Zauberstufe = volle + halbe (aufgerundet)', () => {
    const hints: string[] = [];
    expect(spellSlots([{ page: cls('wizard'), level: 3 }, { page: cls('paladin'), level: 3 }], SRD, hints)).toEqual([
      { grade: 1, max: 4 },
      { grade: 2, max: 3 },
      { grade: 3, max: 2 },
    ]);
    expect(hints[0]).toMatch(/Zauberstufe 5/);
    expect(spellSlots([{ page: cls('paladin'), level: 5 }], SRD)).toEqual([{ grade: 1, max: 4 }, { grade: 2, max: 2 }]);
    expect(spellSlots([{ page: cls('fighter'), level: 5 }], SRD)).toEqual([]);
  });
});

describe('Barbar, Barde, Waldläufer (SRD)', () => {
  it('Kampfrausch nach Spalte, als Bonusaktion; Gefahrensinn als Vorteil auf Geschicklichkeit', () => {
    const e = hero(['barbarian', 'barbarian', 'barbarian']);
    const { p } = play(e);
    expect(p.trackers.find((x) => x.label === 'Kampfrausch')).toMatchObject({ max: 3, rest: 'long', shortRegain: 1 });
    expect(p.combat.actions.find((a) => a.title === 'Kampfrausch')?.activation).toBe('bonus');
    expect(sheetModel(SET, e, sheetDerived(SET.fields, deriveCharacter(SRD, e), SRD)).abilities.find((a) => a.key === 'dex')?.saveAdv).toEqual([{ source: 'Gefahrengespür', able: true }]);
  });

  it('Bardische Inspiration: Cha-Mod (mindestens 1), ab Stufe 5 Kurze Rast', () => {
    expect(play(hero(['bard'], { cha: 16 })).p.trackers.find((x) => x.label === 'Bardische Inspiration')).toMatchObject({ max: 3, rest: 'long' });
    expect(play(hero(['bard'], { cha: 8 })).p.trackers.find((x) => x.label === 'Bardische Inspiration')?.max).toBe(1);
    const b5 = play(hero(FIVE('bard'), { cha: 16 })).p;
    expect(b5.trackers.filter((x) => x.label === 'Bardische Inspiration')).toEqual([
      expect.objectContaining({ rest: 'short', path: `use/${cls('bard/bardic-inspiration')}/bardic-inspiration` }),
    ]);
  });

  it('Nutzungen folgen eigenen Werten im Bogen; eigene Höchstzahl geht vor (umax/…)', () => {
    const bard = hero(['bard'], { cha: 14 });
    const bi = (e: CharEntries) => play(e).p.trackers.find((x) => x.label === 'Bardische Inspiration')!;
    expect(bi(bard).max).toBe(2);
    // Cha von Hand auf 18 (Gegenstand): Mod +4, also 4 Kästchen.
    const boosted = apply(bard, { [P.value(id('cha'))]: 18 });
    expect(bi(boosted).max).toBe(4);
    // Eigene Höchstzahl: geht vor, die Regel steht als Hinweis daneben; gleich der Regel = wieder nach Regel.
    const t = bi(bard);
    expect(t.maxPath).toBe(`umax/${cls('bard/bardic-inspiration')}/bardic-inspiration`);
    expect(isCharPath(t.maxPath!)).toBe(true);
    const own = apply(bard, trackerMaxChanges(t, 5));
    expect(bi(own)).toMatchObject({ max: 5, ruleMax: 2 });
    expect(trackerMaxChanges(bi(own), 2)).toEqual({ [t.maxPath!]: null });
    expect(trackerMaxChanges(bi(own), null)).toEqual({ [t.maxPath!]: null });
  });

  it('eigene Stufe geht vor (Zaubertrick wächst), eigener Trefferwürfel-Text vor den Klassenstufen', () => {
    const w4 = hero(Array<string>(4).fill('wizard'), { int: 16 }, { [B.choice(cls('wizard/spellcasting'), 'cantrips', 1)]: [spell('fire-bolt')] });
    const fb = (e: CharEntries) => play(e).p.spells.levels.flatMap((l) => l.spells).find((r) => r.page === spell('fire-bolt'))?.effect;
    expect(fb(w4)).toBe('1W10 Feuer');
    expect(fb(apply(w4, { [P.value(id('level'))]: 5 }))).toBe('2W10 Feuer');
    const hd = play(apply(w4, { [P.value(id('hit-dice'))]: '5W6' })).p.hitDice;
    expect(hd).toEqual([expect.objectContaining({ max: 5, die: 6, path: 'hd/_' })]);
  });

  it('Handauflegen: Vorrat 5 × Paladinstufe, als Bonusaktion', () => {
    expect(play(hero(['paladin'])).p.trackers.find((x) => x.label === 'Heilvorrat (TP)')).toMatchObject({ max: 5, rest: 'long' });
    expect(play(hero(['paladin', 'paladin', 'paladin'])).p.trackers.find((x) => x.label === 'Heilvorrat (TP)')?.max).toBe(15);
  });

  it('Erzfeind: Zeichen des Jägers immer vorbereitet, mit eigener Nutzung', () => {
    const { p } = play(hero(['ranger'], { wis: 14 }));
    const r = p.spells.levels.flatMap((l) => l.spells).find((s) => s.page === spell('hunters-mark'));
    expect(r).toMatchObject({ mode: 'always', activation: 'bonus' });
    // Am Zähler steht, wofür er gilt.
    expect(r?.uses).toMatchObject({ label: 'Zeichen des Jägers ohne Zauberplatz', max: 2, rest: 'long' });
  });
});

describe('Fixture-Welt und Bogen von Hand', () => {
  const rules = rulesLookup(FULL_WORLD);

  it('Eigene Klasse ohne Plätze: keine Zauberplätze, Zauberwerte trotzdem', () => {
    const e = apply({}, { [B.level(1)]: { cls: STURMRUFER, hp: null }, [B.abilityBase('wis')]: 16, [B.abilityBase('str')]: 10 });
    const { p } = play(e, rules);
    expect(p.spells.casting[0]).toMatchObject({ classPage: STURMRUFER, ability: 'wis', attack: '+5', dc: '13' });
    expect(p.spells.levels.every((l) => l.slots === null)).toBe(true);
    expect(p.hitDice[0]).toMatchObject({ label: 'W8', max: 1 });
  });

  it('Speer aus der Fixture: Wurfwaffe ohne Reichweite und Vielseitig ohne Würfel – nichts geraten', () => {
    const e = apply({}, { [B.level(1)]: { cls: WAECHTER, hp: null }, [B.abilityBase('str')]: 14 }, item('sp', 'tw-speer', 'Speer', { eq: true }));
    const a = play(e, rules).p.combat.attacks.find((x) => x.itemId === 'sp');
    expect(a).toMatchObject({ damage: '1W6+2', damageType: 'Stich', range: '1,5 m', properties: ['Wurfwaffe', 'Vielseitig'], toHit: '+4' });
    expect(a?.hints.some((h) => h.startsWith('zweihändig'))).toBe(false);
  });

  it('Ohne Regelwerk und Ableitung: Trefferwürfel aus dem Text, Waffe ohne Seite, keine Seitenlinks', () => {
    const e = apply({}, { [P.value(id('hit-dice'))]: '3W8', [P.value(id('str'))]: 12, [P.value(id('level'))]: 3 }, item('x', 'nirgends', 'Rostiges Schwert'));
    const m = sheetModel(SET, e, null);
    const p = sheetPlay({ model: m, entries: e, derived: null, rules: null });
    expect(p.hitDice).toEqual([{ path: 'hd/_', label: 'W8', max: 3, used: 0, rest: 'long', classPage: '_', die: 8 }]);
    expect(p.combat.attacks.find((a) => a.itemId === 'x')).toMatchObject({ name: 'Rostiges Schwert', toHit: null });
    expect(p.combat.attacks.find((a) => a.kindLabel === 'Waffenlos')).toMatchObject({ page: null, toHit: '+3', damage: '2' });
    expect(p.combat.actions.every((a) => a.page === null)).toBe(true);
    expect(p.inventory.capacity).toBe(90);
  });
});

describe('Todesrettungswürfe und Schaden bei 0 TP (sheet)', () => {
  const field = SET.fields.find((f) => f.id === id('hp'));
  if (!field) throw new Error('Feld TP fehlt');
  const hpAt = (cur: number, max = 20, temp = 0): HpState => ({ field, set: true, cur, max, temp });
  const HP = P.value(id('hp'));

  it('Schaden: erst temporäre TP; bei 0 TP ein Fehlschlag, kritisch zwei; massiver Schaden = Tod', () => {
    expect(damageChanges(hpAt(10, 20, 5), 7)).toEqual({ 'st/tempHp': null, [HP]: { cur: 8, max: 20 } });
    expect(damageChanges(hpAt(0), 3, { ok: 1, fail: 0 })).toEqual({ 'st/deathFail': 1 });
    expect(damageChanges(hpAt(0), 3, { ok: 0, fail: 2 }, true)).toEqual({ 'st/deathFail': 3 });
    expect(damageChanges(hpAt(5), 25, { ok: 0, fail: 0 })).toMatchObject({ 'st/deathFail': 3 });
    expect(damageChanges(hpAt(5), 10, { ok: 0, fail: 0 })).toEqual({ [HP]: { cur: 0, max: 20 } });
    expect(damageChanges(hpAt(0), 3, { ok: 0, fail: 0, stable: true })).toEqual({ 'st/deathFail': 1, 'st/stable': null });
  });

  it('Heilung von 0 beendet Todesrettungswürfe und „stabil“', () => {
    expect(healChanges(hpAt(0), 4, { ok: 2, fail: 1, stable: true })).toEqual({ [HP]: { cur: 4, max: 20 }, 'st/deathOk': null, 'st/deathFail': null, 'st/stable': null });
  });

  it('Würfe: ab 10 Erfolg, 1 zählt doppelt, 20 gibt 1 TP, drei Erfolge = stabil', () => {
    expect(deathSaveRollChanges(12, { ok: 0, fail: 0 }, hpAt(0))).toEqual({ changes: { 'st/deathOk': 1 }, outcome: 'success' });
    expect(deathSaveRollChanges(9, { ok: 0, fail: 1 }, hpAt(0))).toEqual({ changes: { 'st/deathFail': 2 }, outcome: 'failure' });
    expect(deathSaveRollChanges(1, { ok: 0, fail: 1 }, hpAt(0))).toEqual({ changes: { 'st/deathFail': 3 }, outcome: 'dead' });
    expect(deathSaveRollChanges(10, { ok: 2, fail: 1 }, hpAt(0))).toEqual({ changes: { 'st/deathOk': null, 'st/deathFail': null, 'st/stable': true }, outcome: 'stable' });
    expect(deathSaveRollChanges(20, { ok: 1, fail: 2 }, hpAt(0))).toEqual({ changes: { [HP]: { cur: 1, max: 20 }, 'st/deathOk': null, 'st/deathFail': null }, outcome: 'revived' });
    // Erschöpfung 3 (−6): 13 − 6 = 7 ist ein Fehlschlag; die natürliche 20 bzw. 1 hängt am nackten Wurf.
    expect(deathSaveRollChanges(13, { ok: 0, fail: 0 }, hpAt(0), 6)).toEqual({ changes: { 'st/deathFail': 1 }, outcome: 'failure' });
    expect(deathSaveRollChanges(16, { ok: 0, fail: 0 }, hpAt(0), 6)).toEqual({ changes: { 'st/deathOk': 1 }, outcome: 'success' });
    expect(deathSaveRollChanges(20, { ok: 0, fail: 0 }, hpAt(0), 6).outcome).toBe('revived');
    expect(deathSaveRollChanges(1, { ok: 0, fail: 0 }, hpAt(0), 6)).toEqual({ changes: { 'st/deathFail': 2 }, outcome: 'failure' });
    expect(deathChanges('ok', 3)).toEqual({ 'st/deathOk': null, 'st/deathFail': null, 'st/stable': true });
  });

  it('„stabil“ steht im Modell und im Spielteil', () => {
    const e = apply({}, { 'st/stable': true });
    const m = sheetModel(SET, e, null);
    expect(m.stable).toBe(true);
    expect(sheetPlay({ model: m, entries: e, derived: null, rules: null }).stable).toBe(true);
  });
});

describe('restText', () => {
  it('nennt, was schon mit der Kurzen Rast zurückkommt', () => {
    expect(restText({ rest: 'short' })).toBe('Kurze Rast');
    expect(restText({ rest: 'long', shortRegain: 1 })).toBe('Lange Rast · 1 nach Kurzer Rast');
    expect(restText({ rest: null })).toBe('');
  });
});

describe('Wirkungen ohne Gegenstände (SRD): Wachsam, Bogenschießen, Verteidigung, Einfallsreich, Rüstungen', () => {
  const human = srdPageId('srd-5.2.1:species:human');
  const feat = (k: string) => srdPageId(`srd-5.2.1:feats:${k}`);
  const style = (k: string): CharChanges => ({ [B.choice(cls('fighter/fighting-style'), 'style', 1)]: [feat(k)] });
  const asHuman = (origin: string): CharChanges => ({ [B.species]: human, [B.choice(human, 'versatile', 1)]: [feat(origin)] });
  const initOf = (e: CharEntries) => {
    const d = deriveCharacter(SRD, e);
    const sd = sheetDerived(SET.fields, d, SRD);
    return sheetModel(SET, e, sd).singles.initiative;
  };

  it('Datenstand: Wachsam, Bogenschießen und Einfallsreich rechnen (keine Hinweise mehr)', () => {
    const rulesOf = (id: string) => SRD.page(id)?.rules.map((r) => r.rule.effects) ?? [];
    expect(rulesOf(feat('alert'))).toEqual([[{ t: 'initiative', amount: { pb: true } }]]);
    expect(rulesOf(feat('archery'))).toEqual([[{ t: 'weaponBonus', amount: 2, to: 'attack', weapons: 'ranged' }]]);
    expect(SRD.page(human)?.rules.find((r) => r.id.endsWith('-rule-einfallsreich'))?.rule.effects).toEqual([{ t: 'restGain', rest: 'long', what: 'inspiration' }]);
  });

  it('Wachsam: Übungsbonus auf die Initiative, wächst mit der Stufe; Hinweis nennt die Quelle', () => {
    const one = initOf(hero(['fighter'], {}, asHuman('alert')));
    expect(one?.text).toBe('+4'); // Ges +2, ÜB 2
    expect(one?.hint).toContain('Wachsam +2');
    expect(initOf(hero(Array<string>(20).fill('fighter'), {}, asHuman('alert')))?.text).toBe('+8');
    // Anderes Herkunftstalent: nur noch der Ges-Mod, die alte Wahl wirkt nicht mehr.
    expect(initOf(hero(['fighter'], {}, asHuman('tough')))?.text).toBe('+2');
  });

  it('Bogenschießen: +2 auf Fernkampfwaffen, nicht auf Nahkampf- oder Wurfwaffen; nach Wechsel weg', () => {
    const gear = { ...item('sb', eq('shortbow'), 'Kurzbogen', { eq: true }), ...item('jv', eq('javelin'), 'Wurfspeer'), ...item('ls', eq('longsword'), 'Langschwert', { eq: true }) };
    const e = apply(hero(Array<string>(20).fill('fighter'), {}, gear), style('archery'));
    const p = play(e).p;
    const atk = (iid: string) => p.combat.attacks.find((a) => a.itemId === iid);
    expect(atk('sb')).toMatchObject({ toHit: '+10', damage: '1W6+2' }); // Ges 2 + ÜB 6 + 2
    expect(atk('sb')?.hints).toContain('Bogenschießen +2 Angriff');
    expect(atk('jv')?.toHit).toBe('+9'); // Stä 3 + ÜB 6
    expect(atk('ls')?.toHit).toBe('+9');
    const other = play(apply(e, style('defense'))).p;
    expect(other.combat.attacks.find((a) => a.itemId === 'sb')?.toHit).toBe('+8');
  });

  it('Verteidigung auch mit später hinzugefügter Rüstung; zwei Rüstungen: die bessere zählt, mit Hinweis', () => {
    const base = apply(hero(['fighter']), style('defense'));
    const armored = (e: CharEntries) => deriveCharacter(SRD, e);
    expect(armored(base).values.ac).toBe(12); // ohne Rüstung zählt Verteidigung nicht
    const chain = apply(base, item('ch', eq('chain-mail'), 'Kettenpanzer', { eq: true }));
    expect(armored(chain).values.ac).toBe(17);
    // Plattenpanzer ist im deutschen SRD die Halbplatte (15 + Ges höchstens 2).
    const both = apply(chain, item('hp', eq('half-plate-armor'), 'Plattenpanzer', { eq: true }));
    const d = armored(both);
    expect(d.values.ac).toBe(18);
    expect(d.hints).toContain('Mehrere Rüstungen angelegt (Kettenpanzer, Plattenpanzer) – gezählt wird Plattenpanzer; getragen werden kann nur eine.');
    const plate = apply(base, item('rr', eq('plate-armor'), 'Ritterrüstung', { eq: true }));
    expect(armored(plate).values.ac).toBe(19);
    // Abgelegt: wieder wie vorher, nichts gelöscht.
    const off = apply(both, { [P.item('hp', 'eq')]: null });
    expect(armored(off).values.ac).toBe(17);
    expect(armored(off).hints.some((h) => h.startsWith('Mehrere Rüstungen'))).toBe(false);
  });

  it('zwei Schilde zählen einmal, mit Hinweis', () => {
    const e = apply(hero(['fighter']), item('s1', eq('shield'), 'Schild', { eq: true }), item('s2', eq('shield'), 'Schild', { eq: true }));
    const d = deriveCharacter(SRD, e);
    expect(d.values.ac).toBe(14);
    expect(d.hints.some((h) => h.startsWith('Mehrere Schilde angelegt'))).toBe(true);
  });

  it('Einfallsreich: Lange Rast schaltet Heldische Inspiration ein, nie aus; Kurze Rast nicht', () => {
    const e = hero(['fighter'], {}, asHuman('alert'));
    const s = play(e);
    expect(s.p.restGains).toEqual([{ rest: 'long', what: 'inspiration', source: 'Einfallsreich' }]);
    const ch = longRestChanges({ hp: s.hp, play: s.p, entries: e });
    expect(ch['st/inspiration']).toBe(true);
    const inspired = apply(e, { 'st/inspiration': true });
    expect(longRestChanges({ hp: s.hp, play: play(inspired).p, entries: inspired })).not.toHaveProperty('st/inspiration');
    expect(shortRestChanges({ hp: s.hp, conMod: 2, spend: [], play: s.p })).not.toHaveProperty('st/inspiration');
    // Ohne Mensch: nichts.
    const plain = hero(['fighter']);
    expect(longRestChanges({ hp: play(plain).hp, play: play(plain).p, entries: plain })).not.toHaveProperty('st/inspiration');
  });

  it('Lange Rast gibt bei Klassenkombination alle Trefferwürfel beider Klassen zurück', () => {
    const e = apply(hero(['fighter', 'fighter', 'wizard'], { int: 14 }), { [`hd/${cls('fighter')}`]: 2, [`hd/${cls('wizard')}`]: 1 });
    const s = play(e);
    const ch = longRestChanges({ hp: s.hp, play: s.p, entries: e });
    expect(ch[`hd/${cls('fighter')}`]).toBeNull();
    expect(ch[`hd/${cls('wizard')}`]).toBeNull();
  });
});
