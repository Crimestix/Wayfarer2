/**
 * Heilen über eine Aktion (Durchschnaufen, Handauflegen, Vorrat aus Würfeln): Rechnung in sheetPlay (healModel,
 * healPlan, healActionChanges), Daten aus dem SRD bzw. einer erfundenen Welt.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { deriveCharacter, sheetDerived } from './character';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesLookup } from './rulesPackage';
import { damageChanges, sheetModel, stampChanges, type CharChanges, type HpState } from './sheet';
import { healActionChanges, healDefaultCount, healModel, healPlan, longRestChanges, PLAY, sheetPlay, shortRestChanges, trackerLeftChanges, type HealModel, type SheetPlay } from './sheetPlay';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const plan = planSrdImport(snapshot, structure, [], [], 1000);
// Wie in der Spieler-App: das Verzeichnis geht als JSON zum Dienst und wird dort wieder gelesen.
const SRD: RulesLookup = rulesLookup(reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(plan.pages, { now: 0 }).index)))!.pages);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character');
if (!spec) throw new Error('Feldliste Spielerfigur fehlt');
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const cls = (k: string) => srdPageId(`srd-5.2.1:classes:${k}`);

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const ch of all) e = mergeEntries(e, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged;
  return e;
}
function hero(c: string, n: number, cha = 8): CharEntries {
  const ch: CharChanges = {};
  for (let i = 1; i <= n; i++) ch[B.level(i)] = { cls: cls(c), hp: i === 1 ? null : 6 };
  for (const [k, v] of Object.entries({ str: 16, dex: 12, con: 14, int: 10, wis: 12, cha })) ch[B.abilityBase(k as 'str')] = v;
  return apply({}, ch);
}
function play(e: CharEntries): { p: SheetPlay; hp: HpState } {
  const sd = sheetDerived(SET.fields, deriveCharacter(SRD, e), SRD);
  const m = sheetModel(SET, e, sd);
  if (!m.hp) throw new Error('TP fehlen');
  return { p: sheetPlay({ model: m, entries: e, derived: sd, rules: SRD }), hp: m.hp };
}
const action = (p: SheetPlay, title: string) => {
  const a = p.combat.actions.find((x) => x.title === title);
  if (!a) throw new Error(`Aktion ${title} fehlt: ${p.combat.actions.map((x) => x.title).join(', ')}`);
  return a;
};
const NO_DEATH = { ok: 0, fail: 0 };

describe('Durchschnaufen (Kämpfer, SRD): 1W10 + Kämpferstufe', () => {
  const e = hero('fighter', 3);
  const full = play(e);
  const hurt = apply(e, damageChanges(full.hp, 10));
  const { p, hp } = play(hurt);
  const sw = action(p, 'Durchschnaufen');

  it('die Aktion kennt die Formel mit der Stufe und den Zähler', () => {
    expect(sw.heal).toEqual({ mode: 'roll', dice: '1W10', bonus: 3, formula: '1W10+3', cost: 1 });
    expect(sw.uses).toMatchObject({ max: 2, used: 0 });
  });

  it('auf mich: Wurf 6 + 3 heilt 9 und verbraucht eine Nutzung', () => {
    const pl = healPlan(sw.heal!, sw.uses, 1);
    expect(pl).toEqual({ spend: 1, expr: '1W10+3', hints: [] });
    const ch = healActionChanges({ hp, death: NO_DEATH, uses: sw.uses, spend: pl.spend, amount: 9, target: 'self' });
    const after = play(apply(hurt, ch));
    expect(after.hp.cur).toBe(hp.cur + 9);
    expect(action(after.p, 'Durchschnaufen').uses?.used).toBe(1);
  });

  it('anderes Ziel: nur verbraucht, die eigenen TP bleiben', () => {
    const ch = healActionChanges({ hp, death: NO_DEATH, uses: sw.uses, spend: 1, amount: 9, target: 'other' });
    expect(ch).toEqual({ [sw.uses!.path]: 1 });
  });

  it('Kurze Rast gibt eine zurück, Lange Rast alle; die Kästchen bleiben von Hand umschaltbar', () => {
    const used = apply(hurt, { [sw.uses!.path]: 2 });
    const u = play(used);
    expect(shortRestChanges({ hp: u.hp, conMod: 2, spend: [], play: u.p })).toMatchObject({ [sw.uses!.path]: 1 });
    expect(longRestChanges({ hp: u.hp, play: u.p, entries: used })).toMatchObject({ [sw.uses!.path]: null });
  });

  it('Klassenstufe auf 10: Formel 1W10+10', () => {
    expect(action(play(hero('fighter', 10)).p, 'Durchschnaufen').heal).toMatchObject({ formula: '1W10+10' });
  });
});

describe('Handauflegen (Paladin, SRD): Vorrat 5 × Stufe, Menge frei, Vergiftet für 5', () => {
  const e = hero('paladin', 20);
  const full = play(e);
  const hurt = apply(e, damageChanges(full.hp, 22));
  const { p, hp } = play(hurt);
  const loh = action(p, 'Handauflegen');

  it('Vorrat 100, Heilwirkung mit Zustand', () => {
    expect(loh.uses).toMatchObject({ max: 100, used: 0 });
    expect(loh.heal).toEqual({ mode: 'points', cure: { conditions: ['poisoned'], cost: 5 } });
    expect(healDefaultCount(loh.heal!, loh.uses, hp)).toBe(22);
    // Volle TP (oder keine bekannt): 0 statt des ganzen Vorrats – „Vergiftet entfernen“ kostet dann nur seine 5.
    expect(healDefaultCount(loh.heal!, loh.uses, full.hp)).toBe(0);
    expect(healDefaultCount(loh.heal!, loh.uses, null)).toBe(0);
    expect(healPlan(loh.heal!, loh.uses, healDefaultCount(loh.heal!, loh.uses, full.hp), true).spend).toBe(5);
  });

  it('22 auf mich: volle TP, 22 verbraucht (78 / 100)', () => {
    const pl = healPlan(loh.heal!, loh.uses, 22);
    const after = play(apply(hurt, healActionChanges({ hp, death: NO_DEATH, uses: loh.uses, spend: pl.spend, amount: 22, target: 'self' })));
    expect(after.hp.cur).toBe(full.hp.max);
    expect(action(after.p, 'Handauflegen').uses?.used).toBe(22);
  });

  it('Überheilung wird gekappt, verbraucht wird trotzdem die gewählte Menge', () => {
    const ch = healActionChanges({ hp, death: NO_DEATH, uses: loh.uses, spend: 30, amount: 30, target: 'self' });
    const after = play(apply(hurt, ch));
    expect(after.hp.cur).toBe(full.hp.max);
    expect(action(after.p, 'Handauflegen').uses?.used).toBe(30);
  });

  it('anderes Ziel: keine automatische Selbstheilung', () => {
    const ch = healActionChanges({ hp, death: NO_DEATH, uses: loh.uses, spend: 22, amount: 22, target: 'other' });
    expect(ch).toEqual({ [loh.uses!.path]: 22 });
    expect(play(apply(hurt, ch)).hp.cur).toBe(hp.cur);
  });

  it('Vergiftet entfernen kostet 5 und heilt keine TP', () => {
    const poisoned = apply(hurt, { [PLAY.condition('poisoned')]: true });
    const pl = healPlan(loh.heal!, loh.uses, 0, true);
    expect(pl.spend).toBe(5);
    const ch = healActionChanges({ hp, death: NO_DEATH, uses: loh.uses, spend: pl.spend, amount: 0, target: 'self', cure: 'poisoned' });
    expect(ch).toEqual({ [loh.uses!.path]: 5, [PLAY.condition('poisoned')]: null });
    const after = play(apply(poisoned, ch));
    expect(after.p.conditions.active).not.toContain('poisoned');
    expect(after.hp.cur).toBe(hp.cur);
  });

  it('mehr als übrig: ruhiger Hinweis, nichts gesperrt', () => {
    const low = { ...loh.uses!, used: 95 };
    expect(healPlan(loh.heal!, low, 22)).toEqual({ spend: 22, expr: null, hints: ['Vorrat reicht nicht – 17 über.'] });
    expect(healActionChanges({ hp, death: NO_DEATH, uses: low, spend: 22, amount: 22, target: 'other' })).toEqual({ [low.path]: 117 });
  });

  it('Vorrat über 20: übrige Zahl eintragen (78 → 22 verbraucht), Grenzen 0 und max', () => {
    expect(trackerLeftChanges(loh.uses!, 78)).toEqual({ [loh.uses!.path]: 22 });
    expect(trackerLeftChanges(loh.uses!, 100)).toEqual({ [loh.uses!.path]: null });
    expect(trackerLeftChanges(loh.uses!, 140)).toEqual({ [loh.uses!.path]: null });
    expect(trackerLeftChanges(loh.uses!, -3)).toEqual({ [loh.uses!.path]: 100 });
    expect(trackerLeftChanges(loh.uses!, Number.NaN)).toEqual({});
  });

  it('Lange Rast füllt den Vorrat', () => {
    const used = apply(hurt, { [loh.uses!.path]: 40 });
    const u = play(used);
    expect(longRestChanges({ hp: u.hp, play: u.p, entries: used })).toMatchObject({ [loh.uses!.path]: null });
  });
});

describe('Rechnung ohne Regelwerk', () => {
  const mods = { str: 0, dex: 0, con: 0, int: 0, wis: 1, cha: 2 };
  const hp = (cur: number, max: number): HpState => ({ ...play(hero('fighter', 1)).hp, cur, max });

  it('Würfel-Vorrat: höchstens Cha-Mod je Einsatz, darüber nur ein Hinweis', () => {
    const h = healModel({ mode: 'dice', sides: 6, perUse: { ability: 'cha' } }, mods, 5);
    expect(h).toEqual({ mode: 'dice', sides: 6, perUse: 2 });
    const uses = { path: 'use/x/licht', max: 6, used: 0 };
    expect(healDefaultCount(h, uses, null)).toBe(2);
    expect(healPlan(h, uses, 2)).toEqual({ spend: 2, expr: '2W6', hints: [] });
    expect(healPlan(h, uses, 3)).toEqual({ spend: 3, expr: '3W6', hints: ['Je Einsatz höchstens 2 Würfel – 3 gewählt.'] });
    expect(healActionChanges({ hp: null, death: NO_DEATH, uses, spend: 3, amount: 11, target: 'other' })).toEqual({ 'use/x/licht': 3 });
  });

  it('Attributsmod. unter 1 zählt als 1 Würfel; Bonus aus Attribut oder Zahl', () => {
    expect(healModel({ mode: 'dice', sides: 8, perUse: { ability: 'str' } }, mods, 1)).toEqual({ mode: 'dice', sides: 8, perUse: 1 });
    expect(healModel({ mode: 'roll', dice: '2W8', bonus: { ability: 'wis' } }, mods, 1)).toMatchObject({ formula: '2W8+1' });
    expect(healModel({ mode: 'roll', dice: '1W4' }, mods, 1)).toMatchObject({ formula: '1W4', bonus: 0 });
  });

  it('Heilung von 0 TP beendet die Todesrettungswürfe', () => {
    const h: HealModel = { mode: 'roll', dice: '1W10', bonus: 1, formula: '1W10+1', cost: 1 };
    const ch = healActionChanges({ hp: hp(0, 12), death: { ok: 1, fail: 2 }, uses: null, spend: healPlan(h, null, 1).spend, amount: 5, target: 'self' });
    expect(ch).toMatchObject({ 'st/deathOk': null, 'st/deathFail': null });
  });
});
