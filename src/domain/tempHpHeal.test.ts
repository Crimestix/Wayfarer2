/**
 * Temporäre TP ('tempHp') und Heilung aus Spalte, Stufe oder Trefferwürfel ('healFrom'): Regel „höherer Wert gilt“,
 * Ableitung mit dem echten SRD-Schnappschuss (Unermüdlichkeit, Segen des Dunklen Meisters, Leben erhalten, Beistand des
 * Landes, Unglaublicher Stoffwechsel, Erquickende Berührung, Adrenalinrausch), Würfel aus einer Spalte, Trefferwürfel
 * ausgeben, Text und Formular, Wiederbeleben in älteren Fassungen, Freigabepaket, Erkennung und Nachbessern. Erfundene
 * Figuren, Seiten und eigene Sätze.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { deriveCharacter, sheetDerived } from './character';
import { newPage } from './pages';
import { pasteBlocksToDoc } from './pastePages';
import { parseGain, parseGainAmount } from './pasteGain';
import { planRulesRepair } from './pasteRepair';
import type { PasteBlock } from './pasteTypes';
import type { CharacterFieldSet } from './playerProtocol';
import { effectText, emptyEffect } from './ruleForm';
import { emptyRule, reviveEffect, reviveRuleBlock, reviveRuleBlockData, type FeatureRule, type RuleBlock } from './ruleBlocks';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesLookup, type RulesPage } from './rulesPackage';
import { damageChanges, sheetModel, stampChanges, tempHpGainChanges, type CharChanges } from './sheet';
import { healActionChanges, healFixed, healPlan, healResult, PLAY, sheetPlay, type ActionRow, type SheetPlay } from './sheetPlay';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';
import type { DocNode, Page, ShelfArea } from './types';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const plan = planSrdImport(snapshot, structure, [], [], 1000);
// Wie in der Spieler-App: das Verzeichnis geht als JSON zum Dienst und wird dort wieder gelesen.
const SRD_PAGES: RulesPage[] = reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(plan.pages, { now: 0 }).index)))!.pages;
const SRD: RulesLookup = rulesLookup(SRD_PAGES);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character');
if (!spec) throw new Error('Feldliste Spielerfigur fehlt');
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const cls = (k: string) => srdPageId(`srd-5.2.1:classes:${k}`);

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);
type Scores = Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>;
function hero(c: string, n: number, scores: Partial<Scores> = {}, more: CharChanges = {}): CharEntries {
  const ch: CharChanges = {};
  for (let i = 0; i < n; i++) ch[B.level(i + 1)] = { cls: cls(c), hp: i === 0 ? null : 6 };
  for (const [k, v] of Object.entries({ str: 10, dex: 12, con: 14, int: 10, wis: 14, cha: 16, ...scores })) ch[B.abilityBase(k as keyof Scores)] = v;
  return apply({}, ch, more);
}
function play(e: CharEntries, rules: RulesLookup = SRD): SheetPlay {
  const sd = sheetDerived(SET.fields, deriveCharacter(rules, e), rules);
  return sheetPlay({ model: sheetModel(SET, e, sd), entries: e, derived: sd, rules });
}
const row = (p: SheetPlay, page: string, title?: string): ActionRow => {
  const r = p.combat.actions.find((a) => a.page === page && (title === undefined || a.title === title) && a.heal);
  if (!r) throw new Error(`Aktion ${page} fehlt: ${p.combat.actions.map((a) => `${a.title}@${a.page}`).join(', ')}`);
  return r;
};
/** SRD mit einem zusätzlichen erfundenen Baustein auf einer Seite. */
const withRule = (page: string, rule: RuleBlock): RulesLookup =>
  rulesLookup(SRD_PAGES.map((p) => (p.id === page ? { ...p, rules: [...p.rules, { id: 'probe', title: 'Probe', rule }] } : p)));
const feature = (effects: FeatureRule['effects'], levels = [1]): FeatureRule => ({ variant: 'feature', levels, choices: [], effects });

describe('Regel „höherer Wert gilt“', () => {
  it('temporäre TP addieren sich nicht und werden nie gesenkt', () => {
    expect(tempHpGainChanges(0, 7)).toEqual({ 'st/tempHp': 7 });
    expect(tempHpGainChanges(5, 8)).toEqual({ 'st/tempHp': 8 });
    expect(tempHpGainChanges(8, 5)).toEqual({});
    expect(tempHpGainChanges(6, 6)).toEqual({});
    expect(tempHpGainChanges(3, 0)).toEqual({});
  });

  it('Knopf: verbraucht die Nutzung, setzt nur temporäre TP, heilt nicht; anderes Ziel verbraucht nur', () => {
    const p = play(apply(hero('ranger', 10), damageChanges(sheetModel(SET, hero('ranger', 10), sheetDerived(SET.fields, deriveCharacter(SRD, hero('ranger', 10)), SRD)).hp!, 4)));
    const r = row(p, cls('ranger/tireless'));
    expect(r.heal).toMatchObject({ mode: 'temp', formula: '1W8+2', min: 1 });
    const uses = r.uses!;
    expect(uses.path).toBe(PLAY.uses(cls('ranger/tireless'), 'tireless'));
    const hp = { field: { id: 'hp' } as never, set: true, cur: 10, max: 30, temp: 4 };
    const plan2 = healPlan(r.heal!, uses, 1);
    expect(plan2).toEqual({ spend: 1, expr: '1W8+2', hints: [] });
    const self = healActionChanges({ hp, death: { ok: 0, fail: 0, stable: false }, uses, spend: plan2.spend, amount: 7, target: 'self', temp: true });
    expect(self).toEqual({ [uses.path]: 1, 'st/tempHp': 7 });
    // Weniger als vorhanden: nur verbraucht, die 4 temporären TP bleiben.
    expect(healActionChanges({ hp, death: { ok: 0, fail: 0, stable: false }, uses, spend: 1, amount: 3, target: 'self', temp: true })).toEqual({ [uses.path]: 1 });
    expect(healActionChanges({ hp, death: { ok: 0, fail: 0, stable: false }, uses, spend: 1, amount: 9, target: 'other', temp: true })).toEqual({ [uses.path]: 1 });
    // „mindestens 1“
    expect(healResult(r.heal!, -1)).toBe(1);
  });
});

describe('SRD-Merkmale rechnen', () => {
  it('Segen des Dunklen Meisters: Charisma-Mod. + Hexenmeisterstufe, ohne Würfel, ohne Zähler', () => {
    const e = hero('warlock', 5, { cha: 16 }, { [B.subclass(cls('warlock'))]: cls('warlock/fiend-patron') });
    const r = row(play(e), cls('warlock/fiend-patron/dark-ones-blessing'));
    expect(r.heal).toMatchObject({ mode: 'temp', dice: '', bonus: 8, formula: '8' });
    expect(healFixed(r.heal!)).toBe(8);
    expect(r.uses).toBeNull();
    expect(r.activation).toBe('other');
  });

  it('Leben erhalten: 5 × Klerikerstufe aus Göttliche Macht fokussieren (fremder Vorrat, Pfad unverändert)', () => {
    const e = hero('cleric', 6, {}, { [B.subclass(cls('cleric'))]: cls('cleric/life-domain') });
    const p = play(e);
    const r = row(p, cls('cleric/life-domain/preserve-life'));
    expect(r.heal).toMatchObject({ mode: 'roll', dice: '', formula: '30' });
    expect(r.activation).toBe('action');
    expect(r.uses?.path).toBe(PLAY.uses(cls('cleric/channel-divinity'), 'channel-divinity'));
    // Keine zweite, schlichte Aktion für dasselbe Merkmal.
    expect(p.combat.actions.filter((a) => a.page === cls('cleric/life-domain/preserve-life'))).toHaveLength(1);
  });

  it('Beistand des Landes: 2W6, ab Stufe 10 3W6, ab 14 4W6 – immer ein Knopf auf Tiergestalt', () => {
    for (const [lvl, dice] of [[3, '2W6'], [10, '3W6'], [14, '4W6']] as const) {
      const p = play(hero('druid', lvl, {}, { [B.subclass(cls('druid'))]: cls('druid/circle-of-the-land') }));
      const rows = p.combat.actions.filter((a) => a.page === cls('druid/circle-of-the-land/lands-aid'));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.heal).toMatchObject({ mode: 'roll', dice, formula: dice });
      expect(rows[0]?.uses?.path).toBe(PLAY.uses(cls('druid/wild-shape'), 'wild-shape'));
    }
  });

  it('Unglaublicher Stoffwechsel: Kampfkunst-Würfel aus der Spalte + Mönchsstufe', () => {
    expect(row(play(hero('monk', 2)), cls('monk/uncanny-metabolism')).heal).toMatchObject({ mode: 'roll', dice: '1W6', formula: '1W6+2' });
    const r = row(play(hero('monk', 5)), cls('monk/uncanny-metabolism'));
    expect(r.heal).toMatchObject({ mode: 'roll', dice: '1W8', formula: '1W8+5' });
    expect(r.uses?.path).toBe(PLAY.uses(cls('monk/uncanny-metabolism'), 'uncanny-metabolism'));
  });

  it('Erquickende Berührung: zweiter Eintrag am Vorrat von Handauflegen mit mehr Zuständen', () => {
    const p = play(hero('paladin', 14));
    const lay = row(p, cls('paladin/lay-on-hands'));
    const touch = row(p, cls('paladin/restoring-touch'));
    expect(touch.uses?.path).toBe(lay.uses?.path);
    expect(touch.heal?.mode === 'points' && touch.heal.cure?.conditions).toEqual(['poisoned', 'blinded', 'charmed', 'deafened', 'frightened', 'paralyzed', 'stunned']);
  });

  it('Ork: Adrenalinrausch gibt temporäre TP in Höhe des Übungsbonus', () => {
    const e = hero('fighter', 5, {}, { [B.species]: srdPageId('srd-5.2.1:species:orc') });
    const r = row(play(e), srdPageId('srd-5.2.1:species:orc'), 'Adrenalinrausch');
    expect(r.heal).toMatchObject({ mode: 'temp', formula: '3' });
    expect(r.activation).toBe('bonus');
    expect(r.uses?.max).toBe(3);
  });
});

describe('Würfel aus einer Spalte und Trefferwürfel', () => {
  it('zwei Würfe des Kampfkunst-Würfels + Weisheit, auf Stufe 5 und 11', () => {
    const rules = withRule(cls('monk/martial-arts'), feature([{ t: 'healFrom', column: 'srd521-c-martial-arts', rolls: 2, bonus: [{ ability: 'wis' }], activation: 'bonus', label: 'Aschenhand' }]));
    expect(row(play(hero('monk', 5), rules), cls('monk/martial-arts'), 'Aschenhand').heal).toMatchObject({ mode: 'roll', formula: '2W8+2' });
    expect(row(play(hero('monk', 11), rules), cls('monk/martial-arts'), 'Aschenhand').heal).toMatchObject({ mode: 'roll', formula: '2W10+2' });
  });

  it('Spalte fehlt: Hinweis, gerechnet wird der Rest', () => {
    const rules = withRule(cls('monk/martial-arts'), feature([{ t: 'tempHp', column: 'paste-c-gibt-es-nicht', bonus: [{ classLevel: 1 }], label: 'Leerer Würfel' }]));
    const p = play(hero('monk', 3), rules);
    expect(row(p, cls('monk/martial-arts'), 'Leerer Würfel').heal).toMatchObject({ mode: 'temp', dice: '', formula: '3' });
    expect(deriveCharacter(rules, hero('monk', 3)).hints.join(' ')).toContain('Leerer Würfel: Spalte');
  });

  it('Trefferwürfel ausgeben: verbraucht hd/<Klasse>, würfelt den Würfel der Klasse und heilt', () => {
    const rules = withRule(cls('fighter/second-wind'), feature([{ t: 'healFrom', hitDie: true, activation: 'bonus', label: 'Zähe Erholung' }]));
    const e = hero('fighter', 4);
    const p = play(e, rules);
    const r = row(p, cls('fighter/second-wind'), 'Zähe Erholung');
    expect(r.heal).toEqual({ mode: 'hitDie', bonus: 0, min: 0 });
    const hd = p.hitDice[0]!;
    expect(hd.path).toBe(PLAY.hitDice(cls('fighter')));
    const pl = healPlan(r.heal!, hd, 1, false, hd.die);
    expect(pl).toEqual({ spend: 1, expr: '1W10', hints: [] });
    const hp = { field: { id: 'hp' } as never, set: true, cur: 10, max: 30, temp: 0 };
    expect(healActionChanges({ hp, death: { ok: 0, fail: 0, stable: false }, uses: hd, spend: pl.spend, amount: 6, target: 'self' })).toMatchObject({ [hd.path]: 1 });
    // Ohne übrige Würfel nur ein Hinweis, nichts gesperrt.
    expect(healPlan(r.heal!, { ...hd, used: hd.max }, 1, false, hd.die).hints).toEqual(['Vorrat reicht nicht – 1 über.']);
  });

  it('Charakterstufe, Übungsbonus und Attribut aus der Wahl eines Talents', () => {
    const rules = withRule(cls('fighter/second-wind'), {
      variant: 'feature',
      levels: [1],
      choices: [{ id: 'ab', label: 'Attribut', count: 1, from: { from: 'abilities', only: ['wis', 'cha'], amount: 1 } }],
      effects: [{ t: 'tempHp', bonus: [{ characterLevel: 1 }, { abilityChoice: 'ab' }, { pb: true }], label: 'Mutrede' }],
    });
    const open = play(hero('fighter', 4), rules);
    expect(row(open, cls('fighter/second-wind'), 'Mutrede').heal).toMatchObject({ formula: '6' });
    expect(deriveCharacter(rules, hero('fighter', 4)).hints.join(' ')).toContain('noch nicht gewählt');
  });
});

describe('Text, Formular, Wiederbeleben, Freigabepaket', () => {
  it('Text und Formular', () => {
    expect(effectText({ t: 'tempHp', dice: '1W8', bonus: [{ ability: 'wis' }], min: 1, uses: 'tireless', activation: 'action' })).toBe('Temporäre TP: 1W8 + Wei-Mod (mindestens 1, Aktion, Nutzung Tireless)');
    expect(effectText({ t: 'healFrom', bonus: [{ classLevel: 5 }], uses: 'channel-divinity' })).toBe('Heilt: 5 × Klassenstufe (Nutzung Göttliche Macht fokussieren)');
    expect(effectText({ t: 'healFrom', hitDie: true, label: 'Zähe Erholung' })).toBe('Trefferwürfel ausgeben (Zähe Erholung): Trefferwürfel');
    expect(emptyEffect('tempHp')).toEqual({ t: 'tempHp', dice: '1W8', bonus: [{ classLevel: 1 }], activation: 'action' });
  });

  it('Wiederbeleben: bekannte Art bleibt gleich, Unbrauchbares fällt weg; ältere Fassung hebt beide Arten in rest auf', () => {
    const e = { t: 'tempHp', dice: '1W8', column: 'srd521-c-martial-arts', rolls: 2, bonus: [{ ability: 'wis' }, { classLevel: 3 }, { characterLevel: 1 }, { pb: true }, { abilityChoice: 'ab' }, 4], min: 1, uses: 'u0', cost: 2, activation: 'bonus', label: 'Reif' };
    expect(reviveEffect(e)).toEqual(e);
    expect(reviveEffect({ t: 'healFrom', hitDie: true, dice: 'viel', bonus: [{ quatsch: 1 }, 0] })).toEqual({ t: 'healFrom', hitDie: true });
    // Eine ältere App kennt die Arten nicht: sie bleiben unverändert in rest und kommen beim nächsten Lesen wieder.
    const rule = { variant: 'feature', levels: [3], choices: [], effects: [{ t: 'kuenftig', wert: 3 }, e, { t: 'healFrom', hitDie: true }] };
    const r = reviveRuleBlock(JSON.parse(JSON.stringify(rule)));
    expect(r?.effects).toEqual([e, { t: 'healFrom', hitDie: true }]);
    expect(r?.rest?.effects).toEqual([{ t: 'kuenftig', wert: 3 }]);
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it('Freigabepaket reicht beide Arten unverändert durch', () => {
    const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
    const effects: RuleBlock['effects'] = [{ t: 'tempHp', dice: '1W10', label: 'Feenschritt' }, { t: 'healFrom', hitDie: true }];
    const pages: Page[] = [
      newPage({ id: 'r', parentId: null, order: 0, now: 1, title: 'Regelwerk', area: 'rules' }),
      { ...newPage({ id: 'f', parentId: 'r', order: 1, now: 1, title: 'Feenschritt', area: 'rules' }), content: { type: 'doc', content: [ruleNode('f-rule', feature(effects))] } },
    ];
    const pack = buildRulesPackage(pages, { now: 0 });
    const revived = reviveRulesIndex(JSON.parse(JSON.stringify(pack.index)));
    expect(revived?.pages.find((p) => p.id === 'f')?.rules[0]?.rule.effects).toEqual(effects);
  });
});

describe('Erkennung im eingefügten Text', () => {
  it('Betrag: nur, wenn jeder Summand bekannt ist', () => {
    expect(parseGainAmount('1d8 plus your Wisdom modifier (minimum of 1)')).toEqual({ dice: '1W8', bonus: [{ ability: 'wis' }], min: 1 });
    expect(parseGainAmount('three times your Seer level')).toEqual({ bonus: [{ classLevel: 3 }] });
    expect(parseGainAmount('your character level plus your Proficiency Bonus')).toEqual({ bonus: [{ characterLevel: 1 }, { pb: true }] });
    expect(parseGainAmount('half your Seer level')).toBeNull();
    expect(parseGainAmount("the spell's level plus your Charisma modifier")).toBeNull();
    expect(parseGainAmount('1W8 plus deinem Weisheitsmodifikator verleihen (mindestens 1)')).toEqual({ dice: '1W8', bonus: [{ ability: 'wis' }], min: 1 });
    expect(parseGainAmount('des Fünffachen deiner Runenruferstufe')).toEqual({ bonus: [{ classLevel: 5 }] });
  });

  it('englisch und deutsch: temporäre TP, Würfel aus Spalte, Stufenvielfaches, Trefferwürfel', () => {
    expect(parseGain('When you enter your Fury, you gain a number of Temporary Hit Points equal to twice your Ember level.')).toMatchObject({ kind: 'tempHp', amount: { bonus: [{ classLevel: 2 }] } });
    expect(parseGain('Right after you blink, one creature you can see gains 1d6 Temporary Hit Points.')).toMatchObject({ kind: 'tempHp', amount: { dice: '1W6' } });
    expect(parseGain('The ally regains Hit Points equal to a roll of your Ember Song die plus your Charisma modifier.')).toMatchObject({ kind: 'healFrom', amount: { columnName: 'Ember Song', bonus: [{ ability: 'cha' }] } });
    expect(parseGain('As a Bonus Action, you may expend a Hit Point Die to regain Hit Points equal to the roll.')).toMatchObject({ kind: 'healFrom', hitDie: true, amount: { bonus: [] } });
    expect(parseGain('Wenn du einen Gegner besiegst, erhältst du temporäre Trefferpunkte in Höhe deines Weisheitsmodifikators plus deiner Runenruferstufe (mindestens 1).')).toMatchObject({ kind: 'tempHp', amount: { bonus: [{ ability: 'wis' }, { classLevel: 1 }], min: 1 } });
    expect(parseGain('Du erhältst 1W10 temporäre Trefferpunkte.')).toMatchObject({ kind: 'tempHp', amount: { dice: '1W10' } });
    // Regeneration je Zug, Beschworenes und Halbes bleiben Text.
    expect(parseGain('At the start of each of your turns, you regain Hit Points equal to your Ember level.')).toBeNull();
    expect(parseGain('When summoned, the spirit gains Temporary Hit Points equal to your Ember level.')).toBeNull();
    expect(parseGain('The creature regains Hit Points equal to half its Hit Point maximum.')).toBeNull();
    // Ein fremder Trefferwürfel („its Hit Point Dice“) ist keiner der Figur.
    expect(parseGain('The patient may expend one of its Hit Point Dice and regain Hit Points equal to the roll.')).toBeNull();
  });
});

// ---------------------------------------------------------------- Nachbessern

const P = (text: string): PasteBlock => ({ type: 'p', c: [{ text }] });
const node = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
let order = 0;
const pg = (id: string, title: string, parentId: string | null, area: ShelfArea, content: DocNode[]): Page => ({ ...newPage({ id, parentId, order: order++, now: 1, title, area }), content: { type: 'doc', content } });
const ruleOf = (p: Page): RuleBlock => {
  const d = reviveRuleBlockData((p.content.content ?? []).find((x) => x.type === 'wwBlock')?.attrs?.['data']);
  if (!d) throw new Error('Baustein fehlt');
  return d.rule;
};

describe('Nachbessern: temporäre TP ergänzt, idempotent, Eigenes bleibt', () => {
  it('ergänzt den Knopf am vorhandenen Zähler, zweiter Lauf leer, eigene Heilwirkung bleibt allein', () => {
    order = 0;
    const f = (id: string, title: string, rule: FeatureRule, body: PasteBlock[]) => pg(id, title, 'sub', 'rules', [node(`${id}-rule`, rule), ...pasteBlocksToDoc(body)]);
    const pages: Page[] = [
      pg('r', 'Regelwerk', null, 'rules', []),
      pg('cls', 'Glutsänger', 'r', 'rules', [node('cls-rule', { ...emptyRule('class'), hitDie: 8, subclassLevel: 3 } as RuleBlock)]),
      pg('sub', 'Pfad der Kohle', 'cls', 'rules', [node('sub-rule', emptyRule('subclass'))]),
      f('f-warm', 'Warm Embers', feature([{ t: 'uses', id: 'warm-embers', label: 'Warm Embers', count: { pb: true }, rest: 'long' }, { t: 'action', activation: 'bonus', uses: 'warm-embers' }], [3]), [
        P('As a Bonus Action, you gain a number of Temporary Hit Points equal to 1d6 plus your Ember level. This works a number of times equal to your Proficiency Bonus; every spent use returns after a Long Rest.'),
      ]),
      f('f-own', 'Kind Ashes', feature([{ t: 'action', activation: 'action', heal: { mode: 'roll', dice: '1W4' } }], [3]), [P('As a Magic action, a creature regains Hit Points equal to twice your Ember level.')]),
    ];
    const plan1 = planRulesRepair(pages, 9);
    const warm = plan1.find((i) => i.pageId === 'f-warm');
    expect(ruleOf(warm!.page).effects).toContainEqual({ t: 'tempHp', dice: '1W6', bonus: [{ classLevel: 1 }], uses: 'warm-embers', activation: 'bonus' });
    expect(plan1.some((i) => i.pageId === 'f-own')).toBe(false);
    const after = pages.map((p) => plan1.find((i) => i.pageId === p.id)?.page ?? p);
    expect(planRulesRepair(after, 10).filter((i) => i.pageId === 'f-warm')).toEqual([]);
  });
});
