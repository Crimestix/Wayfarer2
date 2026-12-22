/**
 * Würfe (Paket P6): Bonus auf Würfe, Vorteil, Mindestwurf, Rettungswürfe + Attribut und „Übung oder Expertise“ –
 * am echten SRD-Schnappschuss (Barde, Schurke, Paladin, Kämpfer, Barbar, Kleriker) und mit erfundenen Talenten.
 * Erkennen beim Einfügen mit eigenen, erfundenen Sätzen; Nachbessern nur ergänzend; ältere Spieler-Apps bleiben heil.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { deriveCharacter, sheetDerived, type Derived } from './character';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesLookup, type RulesPage } from './rulesPackage';
import { reviveChoice, reviveEffect, reviveRuleBlock, type Effect, type RuleBlock } from './ruleBlocks';
import { effectText } from './ruleForm';
import { plainAdvantage, sheetModel, stampChanges, type CharChanges, type SheetModel } from './sheet';
import { rollD20 } from './sheetPlay';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';
import { rollEffectsOf, PROF_OR_EXPERTISE } from './pasteRolls';
import { mergeRuleAdditive } from './pasteRefresh';
import { mergeFeatureAdditive } from './pasteRepair';
import type { FeatureRule } from './ruleBlocks';
import { abilitiesIn, skillsIn } from './pasteRules';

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
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const ch of all) e = mergeEntries(e, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged;
  return e;
}
type Scores = Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>;
const SCORES: Scores = { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 };
function hero(c: string, n: number, scores: Partial<Scores> = {}, more: CharChanges = {}): CharEntries {
  const ch: CharChanges = {};
  for (let i = 0; i < n; i++) ch[B.level(i + 1)] = { cls: cls(c), hp: i === 0 ? null : 6 };
  for (const [k, v] of Object.entries({ ...SCORES, ...scores })) ch[B.abilityBase(k as keyof Scores)] = v;
  return apply({}, ch, more);
}
function model(e: CharEntries, rules: RulesLookup = SRD): { d: Derived; m: SheetModel } {
  const d = deriveCharacter(rules, e);
  const sd = sheetDerived(SET.fields, d, rules);
  return { d, m: sheetModel(SET, e, sd) };
}
/** Eine Fertigkeitswahl der Klasse beantworten (Pfad aus der Ableitung, nie geraten). */
function pickSkills(e: CharEntries, rules: RulesLookup, test: (c: Derived['choices'][number]) => boolean, skills: string[]): CharEntries {
  const c = deriveCharacter(rules, e).choices.find(test);
  if (!c) throw new Error('Wahl fehlt');
  return apply(e, { [c.path]: skills });
}
const classSkills = (c: Derived['choices'][number]) => c.step === 'class' && c.choice.from.from === 'skills' && c.choice.from.expertise !== true;
const skill = (m: SheetModel, k: string) => m.skills.find((s) => s.key === k);
const saveOf = (m: SheetModel, k: string) => m.abilities.find((a) => a.key === k)?.save?.text;

describe('Bonus auf Würfe am SRD', () => {
  it('Barde 2, Alleskönner: halber Übungsbonus nur auf ungeübte Fertigkeiten, mit Herkunft', () => {
    let e = hero('bard', 2, { cha: 16 });
    e = pickSkills(e, SRD, classSkills, ['persuasion', 'performance', 'insight']);
    const { m } = model(e);
    // Athletik ungeübt: Stä +3, halber ÜB (2) = +1.
    expect(skill(m, 'athletics')?.value?.text).toBe('+4');
    expect(skill(m, 'athletics')?.value?.hint).toContain('Alleskönner');
    // Überzeugen geübt: Cha +3 + ÜB 2 = +5, kein Zuschlag.
    expect(skill(m, 'persuasion')?.value?.text).toBe('+5');
    // Stufe 1 hat ihn noch nicht.
    let e1 = hero('bard', 1, { cha: 16 });
    e1 = pickSkills(e1, SRD, classSkills, ['persuasion', 'performance', 'insight']);
    expect(skill(model(e1).m, 'athletics')?.value?.text).toBe('+3');
  });

  it('Paladin 6, Aura des Schutzes: Cha-Mod auf alle Rettungswürfe, Paladin 5 noch nicht', () => {
    const p6 = model(hero('paladin', 6, { cha: 16 })).m;
    // Stä 16: +3, Aura +3 = +6; Cha geübt: +3 + ÜB 3 + Aura 3 = +9.
    expect(saveOf(p6, 'str')).toBe('+6');
    expect(saveOf(p6, 'cha')).toBe('+9');
    expect(p6.abilities.find((a) => a.key === 'str')?.save?.hint).toContain('Aura des Schutzes');
    const p5 = model(hero('paladin', 5, { cha: 16 })).m;
    expect(saveOf(p5, 'str')).toBe('+3');
    // Mindestens +1 bei schwachem Charisma.
    expect(saveOf(model(hero('paladin', 6, { cha: 8 })).m, 'str')).toBe('+4');
  });

  it('Kleriker, Göttliche Ordnung Thaumaturg: Wei-Mod auf Arkane Kunde und Religion (mindestens +1)', () => {
    let e = hero('cleric', 1, { wis: 16 });
    const d = deriveCharacter(SRD, e);
    const order = d.choices.find((c) => c.choice.id === 'order' && c.options.some((o) => /Thaumaturg/.test(o.label)));
    if (!order) throw new Error('Göttliche Ordnung fehlt');
    const thaum = order.options.find((o) => /Thaumaturg/.test(o.label));
    e = apply(e, { [order.path]: [thaum!.id] });
    const { m } = model(e);
    // Int 10: +0, Wei-Mod +3.
    expect(skill(m, 'religion')?.value?.text).toBe('+3');
    expect(skill(m, 'arcana')?.value?.text).toBe('+3');
    expect(skill(m, 'history')?.value?.text).toBe('+0');
  });
});

describe('Mindestwurf und Vorteil am SRD', () => {
  it('Schurke 7, Verlässliches Talent: Hinweis „W20 mindestens 10“ nur an geübten Fertigkeiten', () => {
    let e = hero('rogue', 7);
    e = pickSkills(e, SRD, classSkills, ['stealth', 'perception', 'acrobatics', 'deception']);
    const { m } = model(e);
    expect(skill(m, 'stealth')?.notes?.[0]).toMatch(/^W20 mindestens 10 · Verlässliches Talent/);
    expect(skill(m, 'athletics')?.notes).toBeUndefined();
    // Schurke 6 noch nicht.
    let e6 = hero('rogue', 6);
    e6 = pickSkills(e6, SRD, classSkills, ['stealth', 'perception', 'acrobatics', 'deception']);
    expect(skill(model(e6).m, 'stealth')?.notes).toBeUndefined();
  });

  it('Barbar 7, Wilder Instinkt: Vorteil auf Initiative; Barbar 18: Unbändige Stärke als Hinweis an Stä', () => {
    const b7 = model(hero('barbarian', 7)).m;
    expect(plainAdvantage(b7.initiativeAdv)).toBe(true);
    expect(b7.initiativeAdv?.[0]?.source).toBe('Wilder Instinkt');
    expect(plainAdvantage(model(hero('barbarian', 6)).m.initiativeAdv)).toBe(false);
    const b18 = model(hero('barbarian', 18)).m;
    const str = b18.abilities.find((a) => a.key === 'str');
    expect(str?.checkNotes?.some((n) => n.includes('Ergebnis mindestens 16'))).toBe(true);
    expect(str?.saveNotes?.some((n) => n.includes('Ergebnis mindestens 16'))).toBe(true);
  });

  it('Kämpfer 9, Unbeugsamkeit: Wiederholung mit + Kämpferstufe als Hinweis, Wert bleibt', () => {
    const f9 = model(hero('fighter', 9)).m;
    const con = f9.abilities.find((a) => a.key === 'con');
    expect(con?.saveNotes?.some((n) => n.startsWith('Wiederholung mit +9'))).toBe(true);
    expect(saveOf(f9, 'con')).toBe('+6');
  });

  it('Vorteil würfeln: zwei W20, der höhere zählt', () => {
    const seq = [0.1, 0.7];
    let i = 0;
    const r = rollD20({ dice: [{ count: 1, sides: 20 }], bonus: 3 }, 'advantage', () => seq[i++ % seq.length]!);
    expect(r.total).toBe(15 + 3);
    expect(r.text).toContain('Vorteil');
  });
});

// ---------------------------------------------------------------- erfundenes Talent „Übung oder Expertise“

const FEAT = 'tw-wacher-geist';
const BG = 'tw-sternwaerter';
const featRule: RuleBlock = {
  variant: 'feat', category: 'general', prerequisite: '', repeatable: false, effects: [],
  choices: [{ id: 'expertise', label: 'Übung oder Expertise', count: 1, from: { from: 'skills', profOrExpertise: true, only: ['history', 'perception', 'nature'] } }],
};
const bgRule: RuleBlock = { variant: 'background', abilities: [], feat: { page: FEAT }, effects: [{ t: 'prof', what: 'skill', ids: ['history'] }], choices: [], equipment: [] };
const page = (id: string, title: string, rule: RuleBlock): RulesPage => ({ id, title, icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], levels: null, rules: [{ id: `${id}-r`, rule }] });
const WORLD = rulesLookup([...SRD_PAGES, page(FEAT, 'Wacher Geist', featRule), page(BG, 'Sternwärter', bgRule)]);

describe('Übung oder Expertise (erfundenes Talent)', () => {
  const base = () => apply(hero('fighter', 1), { [B.background]: BG });
  const featChoice = (e: CharEntries) => {
    const c = deriveCharacter(WORLD, e).choices.find((x) => x.choice.id === 'expertise' && x.source === FEAT);
    if (!c) throw new Error('Wahl des Talents fehlt');
    return c;
  };

  it('Ohne Übung: die Wahl gibt Übung', () => {
    let e = base();
    e = apply(e, { [featChoice(e).path]: ['perception'] });
    const p = skill(model(e, WORLD).m, 'perception');
    expect(p?.prof?.level).toBe(1);
    expect(p?.value?.text).toBe('+3');
  });

  it('Schon geübt (Hintergrund): dieselbe Wahl gibt Expertise; die Auswahl sagt es vorher', () => {
    let e = base();
    const c = featChoice(e);
    expect(c.options.find((o) => o.id === 'history')?.note).toBe('schon geübt – wird Expertise');
    e = apply(e, { [c.path]: ['history'] });
    const h = skill(model(e, WORLD).m, 'history');
    expect(h?.prof?.level).toBe(2);
    // Int 10 +0, doppelter ÜB 4.
    expect(h?.value?.text).toBe('+4');
  });
});

// ---------------------------------------------------------------- Einfügen (erfundene Sätze)

const R = { abilitiesIn, skillsIn };
const found = (s: string, next?: string): Effect[] => rollEffectsOf(s, next, R).map((f) => f.effect);

describe('Erkennen beim Einfügen', () => {
  it('Vorteil auf Initiative und auf Fertigkeiten, englisch und deutsch', () => {
    expect(found('You have Advantage on Initiative rolls.')).toEqual([{ t: 'advantage', on: 'initiative' }]);
    expect(found('You gain Advantage on Wisdom (Perception) checks.')).toEqual([{ t: 'advantage', on: 'skill', ids: ['perception'] }]);
    expect(found('Du bist bei Initiativewürfen im Vorteil.')).toEqual([{ t: 'advantage', on: 'initiative' }]);
    expect(found('Du bist bei Stärkewürfen (Athletik) im Vorteil.')).toEqual([{ t: 'advantage', on: 'skill', ids: ['athletics'] }]);
  });

  it('Vorteil mit Bedingung behält den Satz; fremder oder einmaliger Vorteil bleibt Text', () => {
    const c = found('You have Advantage on Dexterity (Stealth) checks while you stand in fog.');
    expect(c[0]).toMatchObject({ t: 'advantage', on: 'skill', ids: ['stealth'] });
    expect((c[0] as { note?: string }).note).toContain('fog');
    expect(found('The target has Advantage on its next attack roll.')).toEqual([]);
    expect(found('You have Advantage on the next D20 Test you make.')).toEqual([]);
    expect(found('If you have Advantage on the roll, you add the die.')).toEqual([]);
    expect(found('You have Advantage on Death Saving Throws.')).toEqual([{ t: 'advantage', on: 'deathSave' }]);
  });

  it('Halber Übungsbonus, Mindestwurf, Rettungswürfe + Attribut, Wiederholung mit Stufe', () => {
    expect(found('You can add half your Proficiency Bonus to any ability check you make that uses a skill proficiency you lack.')).toEqual([
      { t: 'checkBonus', on: 'skill', amount: { halfPb: true }, onlyUnproficient: true },
    ]);
    expect(found('Whenever you make an ability check that uses one of your skill proficiencies, you can treat a d20 roll of 9 or lower as a 10.')).toEqual([
      { t: 'rollFloor', on: 'proficientSkills', min: 10 },
    ]);
    expect(found('You and each ally in the circle gain a bonus to saving throws equal to your Charisma modifier (minimum bonus of +1).')).toEqual([
      { t: 'saveBonusAbility', ability: 'cha', saves: 'all', min: 1 },
    ]);
    // Nur andere bekommen den Bonus: nichts für die eigene Figur.
    expect(found('Each ally in the circle gains a bonus to saving throws equal to your Charisma modifier.')).toEqual([]);
    expect(found('Every friend of your choice near the lantern gains a bonus to saving throws equal to your Wisdom modifier.')).toEqual([]);
    expect(found('Should a saving throw fail, you can reroll it at once with a bonus equal to your Warden level.')).toEqual([
      { t: 'checkBonus', on: 'save', amount: { classLevel: true }, hint: true },
    ]);
  });

  it('„Schon geübt, dann Expertise“ wird erkannt', () => {
    expect(PROF_OR_EXPERTISE.test('You gain proficiency in one of these skills. If you are already proficient in it, you gain Expertise instead.')).toBe(true);
    expect(PROF_OR_EXPERTISE.test('Wenn du darin bereits geübt bist, erhältst du stattdessen Expertise.')).toBe(true);
    expect(PROF_OR_EXPERTISE.test('You gain Expertise in one skill.')).toBe(false);
  });
});

// ---------------------------------------------------------------- Formular und ältere Apps

describe('Formular und Verträglichkeit', () => {
  const NEW: Effect[] = [
    { t: 'checkBonus', on: 'skill', ids: ['arcana'], amount: { ability: 'wis' }, min: 1 },
    { t: 'advantage', on: 'initiative' },
    { t: 'advantage', on: 'skill', ids: ['stealth'], note: 'im Nebel' },
    { t: 'rollFloor', on: 'ability', ids: ['str'], min: 'score' },
    { t: 'saveBonusAbility', ability: 'cha', saves: 'all', min: 1 },
  ];
  it('Neue Wirkungen überstehen das Wiederbeleben und haben einen deutschen Text', () => {
    for (const e of NEW) {
      expect(reviveEffect(JSON.parse(JSON.stringify(e)))).toEqual(e);
      expect(effectText(e).length).toBeGreaterThan(3);
    }
  });

  it('Ältere App: unbekannte Wirkungsart bleibt in rest, die Wahl behält ihre Kennung', () => {
    const raw = JSON.parse(JSON.stringify({ ...featRule, effects: [{ t: 'kuenftigeArt', x: 1 }, { t: 'note', text: 'n' }] }));
    const r = reviveRuleBlock(raw);
    expect(r?.effects).toEqual([{ t: 'note', text: 'n' }]);
    expect(r?.rest?.effects).toEqual([{ t: 'kuenftigeArt', x: 1 }]);
    // Ohne das neue Feld (so liest es eine ältere App): dieselbe Kennung, eine gewöhnliche Fertigkeitswahl.
    const old = reviveChoice({ id: 'expertise', label: 'x', count: 1, from: { from: 'skills', only: ['history'] } });
    expect(old?.id).toBe('expertise');
    expect(old?.from).toEqual({ from: 'skills', only: ['history'] });
    expect(reviveChoice(featRule.choices[0])?.from).toEqual(featRule.choices[0]!.from);
  });
});

describe('Nachbessern nur ergänzend', () => {
  it('Talent: alte Expertisewahl bekommt „Übung oder Expertise“, dieselbe Kennung; zweiter Lauf ändert nichts', () => {
    const old: RuleBlock = { ...featRule, effects: [{ t: 'note', text: 'eigener Hinweis' }], choices: [{ id: 'expertise', label: 'Expertise', count: 1, from: { from: 'skills', expertise: true, only: ['history'] } }] };
    const fresh: RuleBlock = { ...featRule, effects: [{ t: 'advantage', on: 'skill', ids: ['history'] }] };
    const m = mergeRuleAdditive(old, fresh);
    expect(m?.rule.choices.map((c) => c.id)).toEqual(['expertise']);
    expect(m?.rule.choices[0]?.from).toEqual({ from: 'skills', expertise: true, only: ['history'], profOrExpertise: true });
    expect(m?.rule.effects).toEqual([{ t: 'note', text: 'eigener Hinweis' }, { t: 'advantage', on: 'skill', ids: ['history'] }]);
    expect(mergeRuleAdditive(m!.rule, fresh)).toBeNull();
  });

  it('Merkmal: Vorteil kommt dazu, Vorhandenes bleibt; zweiter Lauf ändert nichts', () => {
    const old: FeatureRule = { variant: 'feature', levels: [7], effects: [{ t: 'note', text: 'von Hand' }], choices: [] };
    const fresh: FeatureRule = { variant: 'feature', levels: [7], effects: [{ t: 'advantage', on: 'initiative' }], choices: [] };
    const m = mergeFeatureAdditive(old, fresh, 'Wachsamkeit');
    expect(m?.rule.effects).toEqual([{ t: 'note', text: 'von Hand' }, { t: 'advantage', on: 'initiative' }]);
    expect(mergeFeatureAdditive(m!.rule as FeatureRule, fresh, 'Wachsamkeit')).toBeNull();
  });
});
