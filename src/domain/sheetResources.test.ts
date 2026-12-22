/**
 * Vorräte am Bogen: Nutzung zurückholen ('refill'), Zauberplätze zurückholen ('slotRecovery'), Punkte und Plätze
 * umwandeln ('convert'), bei der Initiative auffüllen ('onInitiative') und Möglichkeiten mit Preis ('optionAction').
 * Mit dem echten SRD-Schnappschuss (Arkane Erholung, Magische Raffinesse, Quelle der Magie, Metamagie, Mönchsfokus,
 * Überlegene Inspiration) und erfundenen Bausteinen; Erkennung nur an eigenen, erfundenen Sätzen.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { deriveCharacter, sheetDerived } from './character';
import { actionsView } from './sheetActions';
import { mergeRuleAdditive } from './pasteRefresh';
import { convertTable, parseOnInitiative, parseOptionCost, parsePoolToSlot, parseRefill, parseSlotRecovery } from './pasteResources';
import { effectText, emptyEffect } from './ruleForm';
import { EFFECT_NAMES, reviveEffect, type Effect, type EffectType, type FeatureRule, type RuleBlock } from './ruleBlocks';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesLookup, type RulesPage } from './rulesPackage';
import { sheetModel, stampChanges, type CharChanges } from './sheet';
import { PLAY, sheetPlay, type ResourceRow, type SheetPlay } from './sheetPlay';
import {
  convertSteps, convertToPointsPlan, convertToSlotPlan, initiativePlan, optionUsePlan, recoverDefault, recoverPlan, refillPlan, refillSlots, undoChanges,
} from './sheetResources';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';
import type { CharacterFieldSet } from './playerProtocol';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const plan = planSrdImport(snapshot, structure, [], [], 1000);
const SRD_PAGES: RulesPage[] = reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(plan.pages, { now: 0 }).index)))!.pages;
const SRD: RulesLookup = rulesLookup(SRD_PAGES);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character');
if (!spec) throw new Error('Feldliste Spielerfigur fehlt');
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const cls = (k: string) => srdPageId(`srd-5.2.1:classes:${k}`);

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);
function hero(c: string, n: number, more: CharChanges = {}): CharEntries {
  const ch: CharChanges = {};
  for (let i = 0; i < n; i++) ch[B.level(i + 1)] = { cls: cls(c), hp: i === 0 ? null : 6 };
  for (const [k, v] of Object.entries({ str: 10, dex: 14, con: 14, int: 16, wis: 14, cha: 16 })) ch[B.abilityBase(k as 'str')] = v;
  return apply({}, ch, more);
}
function play(e: CharEntries, rules: RulesLookup = SRD): SheetPlay {
  const sd = sheetDerived(SET.fields, deriveCharacter(rules, e), rules);
  return sheetPlay({ model: sheetModel(SET, e, sd), entries: e, derived: sd, rules });
}
const res = <K extends ResourceRow['kind']>(p: SheetPlay, kind: K, page?: string): Extract<ResourceRow, { kind: K }> => {
  const r = (p.resources ?? []).find((x): x is Extract<ResourceRow, { kind: K }> => x.kind === kind && (page === undefined || x.page === page));
  if (!r) throw new Error(`${kind} fehlt: ${(p.resources ?? []).map((x) => `${x.kind}@${x.page}`).join(', ')}`);
  return r;
};
const withRule = (page: string, rule: RuleBlock): RulesLookup =>
  rulesLookup(SRD_PAGES.map((p) => (p.id === page ? { ...p, rules: [...p.rules, { id: 'probe', title: 'Probe', rule }] } : p)));
const feature = (effects: FeatureRule['effects'], levels = [1]): FeatureRule => ({ variant: 'feature', levels, choices: [], effects });

describe('Zauberplätze zurückholen', () => {
  it('Magier 6, Arkane Erholung: Summe 3, keiner über dem 5. Grad, verbraucht die Nutzung', () => {
    const base = hero('wizard', 6, { [PLAY.slot(1)]: 2, [PLAY.slot(2)]: 1, [PLAY.slot(3)]: 2 });
    const p = play(base);
    const r = res(p, 'recover', cls('wizard/arcane-recovery'));
    expect(r).toMatchObject({ budget: 3, maxLevel: 5, rest: 'short' });
    expect(r.uses?.path).toBe(PLAY.uses(cls('wizard/arcane-recovery'), 'arcane-recovery'));
    // Vorschlag: höchster Grad zuerst.
    expect(recoverDefault(r, p)).toEqual({ 3: 1 });
    const plan1 = recoverPlan(r, p, { 3: 1 });
    expect(plan1.total).toBe(3);
    expect(plan1.hints).toEqual([]);
    expect(plan1.changes).toEqual({ [PLAY.slot(3)]: 1, [r.uses!.path]: 1 });
    // Zu viel: geht trotzdem, nur ein Hinweis.
    const plan2 = recoverPlan(r, p, { 3: 1, 2: 1 });
    expect(plan2.total).toBe(5);
    expect(plan2.hints.join(' ')).toMatch(/Mehr als erlaubt/);
    // Rückgängig stellt den Stand von vorher her (die Nutzung war leer → gelöscht).
    const after = apply(base, plan1.changes);
    expect(apply(after, undoChanges(base, plan1.changes))[PLAY.slot(3)]?.v).toBe(2);
    expect(undoChanges(base, plan1.changes)).toEqual({ [PLAY.slot(3)]: 2, [r.uses!.path]: null });
  });

  it('Hexenmeister: Magische Raffinesse holt die Hälfte der Paktplätze, mit Mystischem Meister alle', () => {
    const p5 = play(hero('warlock', 5, { [PLAY.slot('pact')]: 2 }));
    const r5 = res(p5, 'recover');
    expect(r5).toMatchObject({ pact: true, budget: 1 });
    expect(recoverPlan(r5, p5, { pact: 1 }).changes[PLAY.slot('pact')]).toBe(1);
    expect(recoverPlan(r5, p5, { 1: 1 }).hints).toContain('Keine Plätze gewählt.');
    const p20 = play(hero('warlock', 20, { [PLAY.slot('pact')]: 4 }));
    const r20 = (p20.resources ?? []).filter((x) => x.kind === 'recover');
    // Mystischer Meister ersetzt die Hälfte (gleiche Nutzung): eine Zeile, alle vier Plätze.
    expect(r20).toHaveLength(1);
    expect(r20[0]).toMatchObject({ budget: 4, pact: true });
  });
});

describe('Punkte und Plätze umwandeln (Quelle der Magie)', () => {
  it('Zauberer 5: Platz → Punkte und Punkte → Platz, zusätzlicher Platz verschwindet mit der Langen Rast', () => {
    const base = hero('sorcerer', 5, { [PLAY.slot(2)]: 1 });
    const p = play(base);
    const r = res(p, 'convert');
    expect(r.pool?.max).toBe(5);
    expect(convertSteps(r).map((x) => `${x.level}:${x.cost}${x.hint ? '!' : ''}`)).toEqual(['1:2', '2:3', '3:5', '4:6!', '5:7!']);
    // Platz des 3. Grades → 3 Punkte; der Vorrat ist voll, also verfallen sie (Hinweis).
    const toPoints = convertToPointsPlan(r, p, 3);
    expect(toPoints.changes[PLAY.slot(3)]).toBe(1);
    expect(toPoints.hints.join(' ')).toMatch(/verfallen/);
    // 3 Punkte → der verbrauchte Platz des 2. Grades kommt zurück.
    const back = convertToSlotPlan(r, p, 2);
    expect(back.changes).toEqual({ [PLAY.slot(2)]: null, [r.pool!.path]: 3 });
    // 2 Punkte → zusätzlicher Platz des 1. Grades.
    const extra = convertToSlotPlan(r, p, 1);
    expect(extra.changes[PLAY.slotExtra(1)]).toBe(1);
    const q = play(apply(base, extra.changes));
    const lv1 = q.spells.levels.find((x) => x.level === 1)!.slots!;
    expect(lv1.max).toBe(p.spells.levels.find((x) => x.level === 1)!.slots!.max + 1);
    expect(q.slotExtra).toEqual({ 1: 1 });
    // Grad 4 erst ab Stufe 7: geht trotzdem, mit Hinweis.
    expect(convertToSlotPlan(r, p, 4).hints.join(' ')).toMatch(/ab Stufe 7/);
  });
});

describe('Möglichkeiten mit Preis', () => {
  it('Metamagie: gewählte Möglichkeiten erscheinen als eigene Aktion mit Preis in Zaubereipunkten', () => {
    const e = hero('sorcerer', 3, { [B.choice(cls('sorcerer/metamagic'), 'metamagic', 2)]: ['beschleunigter-zauber', 'subtiler-zauber'] });
    const p = play(e);
    const opts = p.combat.actions.filter((a) => a.option);
    const quick = opts.find((a) => a.title === 'Beschleunigter Zauber');
    const subtle = opts.find((a) => a.title === 'Subtiler Zauber');
    expect(quick?.cost).toBe(2);
    expect(subtle?.cost).toBe(1);
    expect(quick?.uses?.path).toBe(PLAY.uses(cls('sorcerer/font-of-magic'), 'sorcery-points'));
    // Nicht gewählte Metamagie erscheint nicht.
    expect(opts.some((a) => a.title === 'Zielsuchzauber')).toBe(false);
    const plan1 = optionUsePlan(quick!);
    expect(plan1.changes).toEqual({ [quick!.uses!.path]: 2 });
    const view = actionsView(p, [], { classLevel: () => 3 } as never, 'all');
    const item = view.sections.flatMap((g) => g.rows).find((x) => x.title === 'Beschleunigter Zauber');
    expect(item?.cost).toBe(2);
    expect(item?.meta).toMatch(/2 × Zaubereipunkte/);
  });

  it('Mönchsfokus und Göttliche Macht fokussieren: Optionen kosten aus dem gemeinsamen Vorrat', () => {
    const monk = play(hero('monk', 2));
    const flurry = monk.combat.actions.find((a) => a.title === 'Schlaghagel');
    expect(flurry).toMatchObject({ option: true, cost: 1, activation: 'bonus' });
    const cleric = play(hero('cleric', 2));
    const spark = cleric.combat.actions.find((a) => a.title === 'Göttlicher Funke');
    expect(spark?.uses?.label).toBe('Göttliche Macht fokussieren');
    expect(spark?.heal).toMatchObject({ mode: 'roll', dice: '1W8', bonus: 2, cost: 1 });
  });
});

describe('Nutzung zurückholen und bei Initiative auffüllen', () => {
  it('Zurückholen mit einem Platz ab dem 3. Grad (erfundenes Merkmal)', () => {
    const page = cls('wizard/arcane-recovery');
    const rules = withRule(page, feature([{ t: 'uses', id: 'u1', label: 'Sternenmantel', count: 1, rest: 'long' }, { t: 'action', activation: 'bonus', uses: 'u1' }, { t: 'refill', target: 'u1', by: { slotMin: 3 } }]));
    const base = hero('wizard', 6, { [PLAY.uses(page, 'u1')]: 1 });
    const p = play(base, rules);
    const r = res(p, 'refill', page);
    expect(r.target.path).toBe(PLAY.uses(page, 'u1'));
    expect(r.slotMin).toBe(3);
    expect(refillSlots(r, p).map((o) => o.grade)).toEqual([3]);
    const plan1 = refillPlan(r, p, 3);
    expect(plan1.changes).toEqual({ [r.target.path]: null, [PLAY.slot(3)]: 1 });
    // Zu niedriger Platz: geht, mit Hinweis.
    expect(refillPlan(r, p, 1).hints.join(' ')).toMatch(/3\. Grad/);
    // Knopf an der Zeile des Zählers.
    const item = actionsView(p, [], { classLevel: () => 6 } as never, 'all').sections.flatMap((g) => g.rows).find((x) => x.uses?.path === r.target.path);
    expect(item?.res?.map((x) => x.kind)).toEqual(['refill']);
  });

  it('Überlegene Inspiration: bei der Initiative bis zwei auffüllen', () => {
    const base = hero('bard', 18, { [PLAY.uses(cls('bard/bardic-inspiration'), 'bardic-inspiration')]: 5 });
    const p = play(base);
    const r = res(p, 'initiative');
    expect(r.refillTo).toBe(2);
    expect(initiativePlan(r).changes[r.target.path]).toBe(r.target.max - 2);
    const full = play(hero('bard', 18));
    expect(initiativePlan(res(full, 'initiative')).changes).toEqual({});
  });
});

describe('Wiederbeleben, Text und Formular', () => {
  const samples: Effect[] = [
    { t: 'refill', target: 'u1', by: { slotMin: 5 } },
    { t: 'refill', target: 'u1', by: { uses: 'rage', cost: 1 } },
    { t: 'slotRecovery', upTo: 'halfClassLevel', maxLevel: 5, rest: 'short', uses: 'u0' },
    { t: 'convert', from: 'sorcery-points', to: 'slots', table: [{ level: 1, cost: 2, minLevel: 2 }] },
    { t: 'onInitiative', target: 'focus', refillTo: 4 },
    { t: 'optionAction', name: 'Probe', activation: 'bonus', cost: { uses: 'focus', n: 1 } },
  ];
  it('überlebt JSON, Formular-Leerwerte sind gültig', () => {
    for (const e of samples) {
      expect(reviveEffect(JSON.parse(JSON.stringify(e)))).toEqual(e);
      expect(effectText(e)).not.toBe('');
    }
    for (const k of ['refill', 'slotRecovery', 'convert', 'onInitiative', 'optionAction'] as EffectType[]) {
      expect(EFFECT_NAMES[k]).toBeTruthy();
      expect(reviveEffect(JSON.parse(JSON.stringify(emptyEffect(k))))).not.toBeNull();
    }
    expect(reviveEffect({ t: 'refill', target: 'u1', by: {} })).toBeNull();
  });
});

describe('Erkennung (erfundene Sätze)', () => {
  it('Zurückholen gegen Platz oder Vorrat', () => {
    expect(parseRefill('You can use this once per Long Rest, unless you expend a spell slot of level 3+ (no action required).')?.by).toEqual({ slotMin: 3 });
    expect(parseRefill('You can also restore your use of it by expending a Pact Magic spell slot.')?.by).toEqual({ slotMin: 1, pact: true });
    // Psionische Energiewürfel hat kein Baustein als benannten Zähler: kein Verweis ins Leere, der Satz bleibt Text.
    expect(parseRefill('Once used, you need a Long Rest unless you expend two Psionic Energy Dice to restore it.')).toBeNull();
    expect(parseRefill('Danach erst nach einer langen Rast, es sei denn, du verbrauchst 4 Zaubereipunkte, um die Anwendung wiederherzustellen.')?.by).toEqual({ uses: 'sorcery-points', cost: 4 });
    expect(parseRefill('Erst nach einer langen Rast wieder, sofern du nicht eine Anwendung deines Kampfrauschs zum Wiederherstellen verbrauchst.')?.by).toEqual({ uses: 'rage', cost: 1 });
    expect(parseRefill('Du kannst dies erst nach einer langen Rast erneut tun.')).toBeNull();
  });
  it('Plätze, Initiative, Preise, Tabelle', () => {
    expect(parseSlotRecovery('After a Short Rest you regain spent spell slots with a combined level no more than half your Seer level (round up), and none of the slots can be level 6 or higher.')).toMatchObject({ upTo: 'halfClassLevel', maxLevel: 5, rest: 'short' });
    expect(parseSlotRecovery('Danach erhältst du verbrauchte Paktmagie-Zauberplätze zurück, höchstens die Hälfte deines Maximums (aufgerundet).')).toMatchObject({ upTo: 'halfMax', pact: true });
    expect(parseOnInitiative('When you roll Initiative, you regain expended uses of Bardic Inspiration until you have three.')).toMatchObject({ target: 'bardic-inspiration', refillTo: 3 });
    expect(parseOptionCost('Cost: 2 Sorcery Points')).toEqual({ uses: 'sorcery-points', n: 2 });
    expect(parseOptionCost('As a Bonus Action, you can expend 1 Focus Point to glow faintly.')).toEqual({ uses: 'focus', n: 1 });
    expect(parsePoolToSlot('You can expend a use of Wild Shape to give yourself a level 1 spell slot.')).toEqual({ pool: 'wild-shape', level: 1 });
    expect(convertTable(['Spell Slot Level', 'Sorcery Point Cost', 'Min. Sorcerer Level'], [['1', '2', '2'], ['2', '3', '3']])).toEqual({ pool: 'sorcery-points', table: [{ level: 1, cost: 2, minLevel: 2 }, { level: 2, cost: 3, minLevel: 3 }] });
  });
  it('Nachbessern ergänzt nur und ist wiederholbar', () => {
    const old: RuleBlock = feature([{ t: 'uses', id: 'u0', label: 'Probe', count: 1, rest: 'long' }]);
    const fresh: RuleBlock = feature([{ t: 'uses', id: 'u0', label: 'Probe', count: 1, rest: 'long' }, { t: 'refill', target: 'u0', by: { slotMin: 5 } }]);
    const m = mergeRuleAdditive(old, fresh);
    expect(m?.added.effects).toEqual([{ t: 'refill', target: 'u0', by: { slotMin: 5 } }]);
    expect(mergeRuleAdditive(m!.rule, fresh)).toBeNull();
  });
});
