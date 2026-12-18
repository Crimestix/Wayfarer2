/**
 * Wirkungen ohne Gegenstände (Fundgruppe A2): Initiative-Bonus, Waffenbonus, Rast-Wirkung – Wiederbeleben, Formular,
 * Ableitung mit erfundener Testwelt (auch inaktive frühere Wahlen), Bogen mit eigenem Wert und Einfüge-Import.
 * Alles erfunden (öffentliches Repository): keine Buchtexte, nur Sätze derselben Bauart.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, P, type CharEntries, type InventoryItem } from './charDoc';
import { chooseClassChanges, deriveCharacter, sheetDerived } from './character';
import { inferRules } from './pasteRules';
import type { PasteBlock, PasteEntry, PasteInline, PastePart } from './pasteTypes';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveEffect, type Effect, type RuleBlock } from './ruleBlocks';
import { effectText, emptyEffect } from './ruleForm';
import { rulesLookup, type RulesPage } from './rulesPackage';
import { sheetModel, stampChanges, type CharChanges } from './sheet';
import { armorText, longRestChanges, sheetPlay, shortRestChanges, weaponAttack, weaponBonusFor } from './sheetPlay';
import { longRestPreview, shortRestPreview } from './sheetTop';
import { srdFieldId, type SrdStructure } from './srdFormat';
import { srdStatField } from './srdImport';
import { FULL_WORLD, WAECHTER } from './__fixtures__/rulesWorld';

// ---------------------------------------------------------------- Erfundene Seiten

const page = (p: Partial<RulesPage> & Pick<RulesPage, 'id' | 'title'>): RulesPage => ({ icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], rules: [], levels: null, ...p });
const rule = (id: string, r: RuleBlock): { id: string; rule: RuleBlock } => ({ id: `${id}-rule`, rule: r });
const feat = (id: string, title: string, category: 'origin' | 'fighting-style', effects: Effect[]): RulesPage =>
  page({ id, title, parentId: category === 'origin' ? 'tw-talente' : 'tw-srd-kampfstile', rules: [rule(id, { variant: 'feat', category, prerequisite: '', repeatable: false, choices: [], effects })] });

const FLINKBLICK = 'tw-flinkblick';
const FERNAUGE = 'tw-fernauge';
const WANDERVOLK = 'tw-wandervolk';
const EXTRA: RulesPage[] = [
  feat(FLINKBLICK, 'Flinkblick', 'origin', [{ t: 'initiative', amount: { pb: true } }]),
  feat(FERNAUGE, 'Fernauge', 'fighting-style', [{ t: 'weaponBonus', amount: 2, to: 'attack', weapons: 'ranged' }]),
  page({
    id: WANDERVOLK,
    title: 'Wandervolk',
    parentId: 'tw-spezies',
    rules: [
      rule(WANDERVOLK, { variant: 'species', size: ['medium'], speed: 9, creatureType: 'Humanoide', choices: [{ id: 'gabe', label: 'Gabe', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'origin' } }], effects: [] }),
      { id: `${WANDERVOLK}-rule-unruhig`, title: 'Unruhig', rule: { variant: 'feature', levels: [1], choices: [], effects: [{ t: 'restGain', rest: 'long', what: 'inspiration' }] } },
    ],
  }),
  page({ id: 'tw-schuppenhemd', title: 'Schuppenhemd', area: 'items', item: { kind: 'armor', armor: { type: 'medium', base: 15, dexMax: 2 } } }),
  page({ id: 'tw-kurzbogen', title: 'Kurzbogen', area: 'items', item: { kind: 'weapon', weapon: { category: 'simple', ranged: true, mastery: 'Plagen', damage: '1W6 Stich', properties: 'Reichweite 24/96' } } }),
];
const rules = rulesLookup([...FULL_WORLD, ...EXTRA]);

const structure = Object.values(import.meta.glob('../../content/srd-5.2.1/de/structure.json', { eager: true, import: 'default' }))[0] as SrdStructure;
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character');
if (!spec) throw new Error('Feldliste Spielerfigur fehlt');
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const ch of all) e = mergeEntries(e, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged;
  return e;
}
const scores = (dex: number): CharChanges => ({ [B.abilityBase('str')]: 12, [B.abilityBase('dex')]: dex, [B.abilityBase('con')]: 12, [B.abilityBase('int')]: 10, [B.abilityBase('wis')]: 10, [B.abilityBase('cha')]: 10 });
/** Wächter auf `level` Stufen (TP fest), Wandervolk mit Gabe `gift`. */
function guard(level: number, gift: string, dex = 14): CharEntries {
  let e = apply({}, chooseClassChanges({}, WAECHTER), scores(dex), { [B.species]: WANDERVOLK, [B.choice(WANDERVOLK, 'gabe', 1)]: [gift] });
  const ch: CharChanges = {};
  for (let l = 2; l <= level; l++) ch[B.level(l)] = { cls: WAECHTER, hp: 6 };
  e = apply(e, ch);
  return e;
}
const sheetOf = (e: CharEntries) => {
  const d = deriveCharacter(rules, e);
  const sd = sheetDerived(SET.fields, d, rules);
  const m = sheetModel(SET, e, sd);
  return { d, sd, m, p: sheetPlay({ model: m, entries: e, derived: sd, rules }) };
};

// ---------------------------------------------------------------- Wiederbeleben und Formular

describe('neue Wirkungen: Wiederbeleben und Formular', () => {
  it('Initiative (Zahl, ÜB, Attribut), Waffenbonus und Rast-Wirkung überstehen das Wiederbeleben', () => {
    const all: Effect[] = [
      { t: 'initiative', amount: 3 },
      { t: 'initiative', amount: { pb: true } },
      { t: 'initiative', amount: { ability: 'wis' }, level: 3 },
      { t: 'weaponBonus', amount: 2, to: 'attack', weapons: 'ranged' },
      { t: 'weaponBonus', amount: 1, to: 'damage', weapons: 'melee' },
      { t: 'restGain', rest: 'long', what: 'inspiration' },
    ];
    for (const e of all) expect(reviveEffect(JSON.parse(JSON.stringify(e)))).toEqual(e);
  });

  it('kaputte Formen werden null (der Aufrufer hebt sie unverändert auf)', () => {
    expect(reviveEffect({ t: 'initiative' })).toBeNull();
    expect(reviveEffect({ t: 'initiative', amount: { ability: 'luck' } })).toBeNull();
    expect(reviveEffect({ t: 'weaponBonus', amount: 2, to: 'attack', weapons: 'thrown' })).toBeNull();
    expect(reviveEffect({ t: 'restGain', rest: 'long', what: 'gold' })).toBeNull();
  });

  it('Kurzfassung und Vorgaben', () => {
    expect(effectText({ t: 'initiative', amount: { pb: true } })).toBe('Initiative +ÜB');
    expect(effectText({ t: 'initiative', amount: { ability: 'wis' } })).toBe('Initiative +Wei-Mod');
    expect(effectText({ t: 'weaponBonus', amount: 2, to: 'attack', weapons: 'ranged' })).toBe('+2 auf Angriffswürfe mit Fernkampfwaffen');
    expect(effectText({ t: 'restGain', rest: 'long', what: 'inspiration' })).toBe('Heldische Inspiration nach Langer Rast');
    for (const k of ['initiative', 'weaponBonus', 'restGain'] as const) expect(reviveEffect(emptyEffect(k))).toEqual(emptyEffect(k));
  });
});

// ---------------------------------------------------------------- Ableitung

describe('Ableitung mit erfundener Testwelt', () => {
  it('Flinkblick: Initiative + ÜB, wächst mit der Stufe; gewechselte Wahl wirkt nicht mehr, bleibt gespeichert', () => {
    expect(sheetOf(guard(1, FLINKBLICK)).d.play.initiative).toEqual([{ amount: 2, source: 'Flinkblick', by: { pb: true } }]);
    expect(sheetOf(guard(17, FLINKBLICK)).d.play.initiative[0]?.amount).toBe(6);
    const switched = apply(guard(1, FLINKBLICK), { [B.choice(WANDERVOLK, 'gabe', 1)]: ['tw-wachsam-im-sturm'] });
    expect(sheetOf(switched).d.play.initiative).toEqual([]);
    expect(sheetOf(switched).m.singles.initiative?.text).toBe('+2');
  });

  it('Bogen: Initiative-Rechnung + Bonus, Hinweis mit Titel; eigener Wert geht vor und zeigt die Regel', () => {
    const e = guard(1, FLINKBLICK);
    const cell = sheetOf(e).m.singles.initiative;
    expect(cell?.text).toBe('+4');
    expect(cell?.hint).toBe('Flinkblick +2');
    // Feldliste mit Initiative als Zahl (Vorgabe-Rechnung): ohne eigenen Wert dasselbe, eigener Wert geht vor.
    const own: CharacterFieldSet = { ...SET, fields: SET.fields.map((f) => (f.id === srdFieldId('initiative') ? { id: f.id, name: f.name, type: 'number' as const, sign: true, auto: '[Ges-Mod]' } : f)) };
    const ownSheet = (x: CharEntries) => sheetModel(own, x, sheetDerived(own.fields, deriveCharacter(rules, x), rules)).singles.initiative;
    expect(ownSheet(e)?.text).toBe('+4');
    const mine = ownSheet(apply(e, { [P.value(srdFieldId('initiative'))]: 3 }));
    expect(mine?.text).toBe('+3');
    expect(mine?.rule).toBe('+4');
  });

  it('Fernauge (Kampfstil): +2 nur auf Fernkampfwaffen; nach Wechsel auf Verteidigung weg, Wahl bleibt in den Einträgen', () => {
    const gear: CharChanges = { [P.item('kb', 'name')]: 'Kurzbogen', [P.item('kb', 'ref')]: 'tw-kurzbogen', [P.item('kb', 'eq')]: true, [P.item('lk', 'name')]: 'Langklinge', [P.item('lk', 'ref')]: 'tw-srd-langklinge' };
    const e = apply(guard(1, FLINKBLICK), gear, { [B.choice('tw-srd-kampfstil', 'stil', 1)]: [FERNAUGE] });
    const s = sheetOf(e);
    expect(s.d.play.weaponBonuses).toEqual([{ amount: 2, to: 'attack', weapons: 'ranged', source: 'Fernauge' }]);
    expect(s.p.combat.attacks.find((a) => a.itemId === 'kb')?.toHit).toBe('+6'); // Ges 2 + ÜB 2 + 2
    expect(s.p.combat.attacks.find((a) => a.itemId === 'lk')?.toHit).toBe('+3'); // Stä 1 + ÜB 2
    const def = apply(e, { [B.choice('tw-srd-kampfstil', 'stil', 1)]: ['tw-srd-verteidigung'] });
    expect(sheetOf(def).d.play.weaponBonuses).toEqual([]);
    expect(sheetOf(def).p.combat.attacks.find((a) => a.itemId === 'kb')?.toHit).toBe('+4');
  });

  it('zwei Körperrüstungen: die bessere RK zählt (nicht der höhere Grundwert), Hinweis nennt beide', () => {
    const chain: CharChanges = { [P.item('k', 'name')]: 'Kettenpanzer', [P.item('k', 'ref')]: 'tw-srd-kettenpanzer', [P.item('k', 'eq')]: true };
    const scale: CharChanges = { [P.item('s', 'name')]: 'Schuppenhemd', [P.item('s', 'ref')]: 'tw-schuppenhemd', [P.item('s', 'eq')]: true };
    const e = apply(guard(1, FLINKBLICK, 18), chain, scale, { [B.choice('tw-srd-kampfstil', 'stil', 1)]: ['tw-srd-verteidigung'] });
    const d = deriveCharacter(rules, e);
    expect(d.values.ac).toBe(18); // 15 + Ges (höchstens 2) + Verteidigung 1
    expect(d.hints).toContain('Mehrere Rüstungen angelegt (Kettenpanzer, Schuppenhemd) – gezählt wird Schuppenhemd; getragen werden kann nur eine.');
    // Gleichstand: die erste im Inventar (Ges 12: beide 16).
    const tie = apply(guard(1, FLINKBLICK, 12), chain, scale);
    expect(deriveCharacter(rules, tie).hints.find((h) => h.startsWith('Mehrere'))).toContain('gezählt wird Kettenpanzer');
  });

  it('Unruhig (Wandervolk): Lange Rast schaltet Heldische Inspiration ein; Vorschau nennt die Quelle', () => {
    const e = guard(1, FLINKBLICK);
    const s = sheetOf(e);
    expect(s.p.restGains).toEqual([{ rest: 'long', what: 'inspiration', source: 'Unruhig' }]);
    const ch = longRestChanges({ hp: s.m.hp, play: s.p, entries: e });
    expect(ch['st/inspiration']).toBe(true);
    expect(longRestPreview(ch, s.m.hp, s.p)).toContain('Heldische Inspiration (Unruhig)');
    expect(shortRestPreview(s.p)).toEqual([]);
    expect(shortRestChanges({ hp: s.m.hp, conMod: 1, spend: [], play: s.p })).toEqual({});
  });

  it('Rast-Wirkung „nach Kurzer Rast“ gilt auch nach der Langen; schon an → nichts', () => {
    const play = { ...sheetOf(guard(1, FLINKBLICK)).p, restGains: [{ rest: 'short' as const, what: 'inspiration' as const, source: 'Funke' }] };
    expect(shortRestChanges({ hp: null, conMod: 0, spend: [], play })).toEqual({ 'st/inspiration': true });
    expect(shortRestChanges({ hp: null, conMod: 0, spend: [], play, inspired: true })).toEqual({});
    expect(shortRestPreview(play)).toEqual(['Heldische Inspiration (Funke)']);
    expect(longRestChanges({ hp: null, play, entries: {} })).toEqual({ 'st/inspiration': true });
    expect(longRestChanges({ hp: null, play, entries: apply({}, { 'st/inspiration': true }) })).toEqual({});
  });
});

describe('Rüstung im Inventar mit RK-Angabe', () => {
  it('Körperrüstung mit und ohne Ges-Grenze, schwere ohne Ges, Schild', () => {
    expect(armorText({ type: 'medium', base: 15, dexMax: 2 })).toBe('RK 15 + Ges (höchstens 2)');
    expect(armorText({ type: 'light', base: 11, dexMax: null })).toBe('RK 11 + Ges');
    expect(armorText({ type: 'heavy', base: 18, dexMax: 0 })).toBe('RK 18');
    expect(armorText({ type: 'shield', base: 0, dexMax: 0, bonus: 2 })).toBe('RK +2');
    const e = apply(guard(1, FLINKBLICK), { [P.item('s', 'name')]: 'Schuppenhemd', [P.item('s', 'ref')]: 'tw-schuppenhemd' });
    expect(sheetOf(e).p.inventory.rows.find((r) => r.item.id === 's')?.armorText).toBe('RK 15 + Ges (höchstens 2)');
  });
});

describe('weaponAttack mit Waffenboni', () => {
  const mods = { str: 3, dex: 2, con: 0, int: 0, wis: 0, cha: 0 };
  const it0: InventoryItem = { id: 'x', name: '', qty: 1, ref: null, equipped: true, attuned: false, note: '', container: null, weight: null, cost: '' };
  const bow = rules.page('tw-kurzbogen')!;
  const blade = rules.page('tw-srd-langklinge')!;
  const dagger = rules.page('tw-srd-dolch')!;

  it('Fernkampf-Angriff +2; Nahkampf-Schaden +2; Wurf-/Finessewaffe ist Nahkampf', () => {
    const bonuses = [
      { amount: 2, to: 'attack' as const, weapons: 'ranged' as const, source: 'Fernauge' },
      { amount: 2, to: 'damage' as const, weapons: 'melee' as const, source: 'Klingenhand' },
    ];
    const c = { mods, pb: 6, profs: null, masteries: new Set<string>(), bonuses };
    expect(weaponAttack(it0, bow, bow.item!.weapon!, c)).toMatchObject({ toHit: '+10', damage: '1W6+2' });
    expect(weaponAttack(it0, blade, blade.item!.weapon!, c)).toMatchObject({ toHit: '+9', damage: '1W8+5' });
    expect(weaponAttack(it0, dagger, dagger.item!.weapon!, c)).toMatchObject({ toHit: '+9', damage: '1W4+5' });
    expect(weaponBonusFor(bonuses, 'ranged')).toEqual({ attack: 2, damage: 0, hints: ['Fernauge +2 Angriff'] });
  });

  it('Vielseitig: zweihändiger Schaden rechnet den Schadensbonus mit (Stä −1, +2 → 1W10+1)', () => {
    const weak = { ...mods, str: -1, dex: -1 };
    const bonuses = [{ amount: 2, to: 'damage' as const, weapons: 'melee' as const, source: 'Probeklinge' }];
    const c = { mods: weak, pb: 2, profs: null, masteries: new Set<string>(), bonuses };
    const row = weaponAttack(it0, blade, { ...blade.item!.weapon!, properties: 'Vielseitig (1W10)' }, c);
    expect(row.damage).toBe('1W8+1');
    expect(row.hints).toContain('zweihändig 1W10+1');
  });
});

// ---------------------------------------------------------------- Einfüge-Import

type Piece = string | PasteInline;
const Pp = (...c: Piece[]): PasteBlock => ({ type: 'p', c: c.map((x) => (typeof x === 'string' ? { text: x } : x)) });
const I = (text: string): PasteInline => ({ text, i: true });
const part = (name: string, blocks: PasteBlock[]): PastePart => ({ name, level: null, style: 'lead', blocks });
function featEntry(title: string, lang: 'en' | 'de', line0: string, parts: PastePart[]): PasteEntry {
  const intro = [Pp(I(line0))];
  return { key: 'e0', kind: 'feat', kindSure: 'sure', lang, parentName: null, hints: [], title, intro, parts, blocks: [...intro, ...parts.flatMap((p) => p.blocks)] };
}
const effectsOf = (e: PasteEntry): Effect[] => inferRules(e).head?.rule.effects ?? [];

describe('Einfüge-Import erkennt Initiative, Waffenbonus und Rast-Wirkung', () => {
  it('englisch: Übungsbonus auf Initiative (sicher), doppelter als Hinweis', () => {
    expect(effectsOf(featEntry('Quick Glance', 'en', 'Origin Feat', [part('Ready', [Pp(' When you roll Initiative, you can add your Proficiency Bonus to the roll.')])]))).toContainEqual({ t: 'initiative', amount: { pb: true } });
    expect(effectsOf(featEntry('Quick Glance', 'en', 'Origin Feat', [part('Ready', [Pp(' You add your Proficiency Bonus to Initiative rolls.')])]))).toContainEqual({ t: 'initiative', amount: { pb: true } });
    const twice = inferRules(featEntry('Twin Glance', 'en', 'Origin Feat', [part('Ready', [Pp(' When you roll Initiative, you can add twice your Proficiency Bonus to the roll.')])]));
    expect(twice.head?.rule.effects.some((e) => e.t === 'initiative')).toBe(false);
    expect(twice.head?.rule.effects.some((e) => e.t === 'note')).toBe(true);
  });

  it('englisch: Attributsmod und feste Zahl auf Initiative', () => {
    expect(effectsOf(featEntry('Owl Sense', 'en', 'General Feat', [part('Wary', [Pp(' You gain a bonus to Initiative equal to your Wisdom modifier.')])]))).toContainEqual({ t: 'initiative', amount: { ability: 'wis' } });
    expect(effectsOf(featEntry('Owl Sense', 'en', 'General Feat', [part('Wary', [Pp(' You gain a +5 bonus to Initiative.')])]))).toContainEqual({ t: 'initiative', amount: 5 });
  });

  it('deutsch: Übungsbonus auf die Initiative', () => {
    expect(effectsOf(featEntry('Flinkblick', 'de', 'Herkunftstalent', [part('Bereit', [Pp(' Wenn du die Initiative auswürfelst, kannst du dem Ergebnis deinen Übungsbonus hinzufügen.')])]))).toContainEqual({ t: 'initiative', amount: { pb: true } });
  });

  it('Waffenbonus englisch und deutsch (Fernkampf Angriff, Nahkampf Schaden)', () => {
    expect(effectsOf(featEntry('Far Eye', 'en', 'Fighting Style Feat', [part('Far Eye', [Pp(' You gain a +2 bonus to attack rolls you make with Ranged weapons.')])]))).toContainEqual({ t: 'weaponBonus', amount: 2, to: 'attack', weapons: 'ranged' });
    expect(effectsOf(featEntry('Heavy Hand', 'en', 'Fighting Style Feat', [part('Heavy Hand', [Pp(' You gain a +1 bonus to damage rolls with Melee weapons.')])]))).toContainEqual({ t: 'weaponBonus', amount: 1, to: 'damage', weapons: 'melee' });
    expect(effectsOf(featEntry('Fernauge', 'de', 'Kampfstiltalent', [part('Fernauge', [Pp(' Du erhältst einen Bonus von +2 auf Angriffswürfe, die du mit Fernkampfwaffen ausführst.')])]))).toContainEqual({ t: 'weaponBonus', amount: 2, to: 'attack', weapons: 'ranged' });
    // „mit dieser Waffe“ (Gegenstand) ist keine Waffenart – keine Wirkung für alle Waffen.
    expect(effectsOf(featEntry('Odd Blade', 'en', 'General Feat', [part('Odd', [Pp(' You gain a +1 bonus to attack rolls made with this weapon.')])])).some((e) => e.t === 'weaponBonus')).toBe(false);
  });

  it('Heldische Inspiration nach Langer Rast (englisch und deutsch)', () => {
    expect(effectsOf(featEntry('Restless', 'en', 'Origin Feat', [part('Restless', [Pp(' You gain Heroic Inspiration whenever you finish a Long Rest.')])]))).toContainEqual({ t: 'restGain', rest: 'long', what: 'inspiration' });
    expect(effectsOf(featEntry('Unruhig', 'de', 'Herkunftstalent', [part('Unruhig', [Pp(' Du erhältst Heldische Inspiration, wenn du eine Lange Rast beendest.')])]))).toContainEqual({ t: 'restGain', rest: 'long', what: 'inspiration' });
  });
});
