/**
 * Wirkungen, die Angriffe, Zauber und Gegenstände rechnen: Kampfkünste, zusätzlicher Schaden, kritisch ab n, Boni auf
 * Zauber, Zauber ohne Platz und mit Ladungskosten, Bewegung je Rüstung, Sinne, Einstimmungen, Tränke. Mit dem echten
 * SRD-Schnappschuss; eigene Figuren.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { choiceChanges, deriveCharacter, sheetDerived, type Derived } from './character';
import { mergeEntries, P, type CharEntries } from './charDoc';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesLookup, type RulesPage } from './rulesPackage';
import type { Effect, RuleBlock } from './ruleBlocks';
import { sheetModel, stampChanges, type CharChanges, type SheetModel } from './sheet';
import { castChanges, castDoneText, castOptions, quickCast } from './sheetActions';
import { healActionChanges, parseDice, PLAY, rollDice, sheetPlay, type AttackRow, type SheetPlay, type SpellRow } from './sheetPlay';
import { classLines, hasSpellChoices, stepCards } from './buildWizard';
import { choiceDuplicates, slotOptions } from './duplicates';
import { levelJumpPlan } from './levelJump';
import { spellGroups } from './spellPick';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const PAGES: RulesPage[] = reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(planSrdImport(snapshot, structure, [], [], 1000).pages, { now: 0 }).index)))!.pages;
const SRD = rulesLookup(PAGES);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character')!;
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const id = (area: string) => (k: string) => srdPageId(`srd-5.2.1:${area}:${k}`);
const cls = id('classes');
const spell = id('spells');
const gear = id('equipment');
const magic = id('magicItems');
const feat = id('feats');
const species = id('species');

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);

type Scores = Partial<Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>>;
/** Figur aus Klassen („monk: 5“), Attributen und Wahlen (Kennung der Wahl → gewählt, der Reihe nach verteilt). */
function hero(classes: Record<string, number>, scores: Scores, picks: Record<string, string[]> = {}, more: CharChanges = {}, rules: RulesLookup = SRD): CharEntries {
  const ch: CharChanges = {};
  let n = 0;
  for (const [c, lv] of Object.entries(classes)) {
    const [k, sub] = c.split('/');
    for (let i = 0; i < lv; i++) ch[B.level(++n)] = { cls: cls(k!), hp: n === 1 ? null : 5 };
    if (sub) ch[B.subclass(cls(k!))] = cls(c);
  }
  for (const k of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) ch[B.abilityBase(k)] = scores[k] ?? 10;
  let e = apply({}, ch, more);
  const left = Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, [...v]]));
  for (let round = 0; round < 4; round++) {
    for (const c of deriveCharacter(rules, e).choices) {
      const want = left[c.choice.id];
      if (!want?.length || c.picked.length) continue;
      e = apply(e, choiceChanges(c.path, want.splice(0, c.count)));
    }
  }
  const open = Object.entries(left).filter(([, v]) => v.length);
  if (open.length) throw new Error(`nicht gewählt: ${JSON.stringify(open)}`);
  return e;
}
const give = (ref: string, more: Record<string, string | number | boolean> = {}, key = ref.slice(-24).replace(/[^a-z0-9]/g, '')): CharChanges => ({
  [P.item(key, 'ref')]: ref, [P.item(key, 'name')]: 'Ding', [P.item(key, 'qty')]: 1, [P.item(key, 'eq')]: true,
  ...Object.fromEntries(Object.entries(more).map(([k, v]) => [`inv/${key}/${k}`, v])),
});
function sheet(e: CharEntries, rules: RulesLookup = SRD): SheetPlay & { d: Derived; m: SheetModel } {
  const d = deriveCharacter(rules, e);
  const sd = sheetDerived(SET.fields, d, rules);
  const m = sheetModel(SET, e, sd);
  return { ...sheetPlay({ model: m, entries: e, derived: sd, rules }), d, m };
}
const spellRow = (p: SheetPlay, k: string): SpellRow => {
  const r = p.spells.levels.flatMap((l) => l.spells).find((x) => x.page === spell(k));
  if (!r) throw new Error(`Zauber ${k} fehlt`);
  return r;
};
const attack = (p: SheetPlay, page: string): AttackRow => {
  const r = p.combat.attacks.find((x) => x.page === page && !x.rider);
  if (!r) throw new Error(`Angriff ${page} fehlt: ${p.combat.attacks.map((x) => `${x.name} ${x.page}`).join(', ')}`);
  return r;
};
const unarmed = (p: SheetPlay): AttackRow => p.combat.attacks.find((x) => x.itemId === null && !x.rider && x.damageType.startsWith('Wucht'))!;
const rider = (p: SheetPlay, name: string): AttackRow | undefined => p.combat.attacks.find((x) => x.rider && x.name === name);
const hit = (a: AttackRow): string => `${a.toHit} · ${a.damage} ${a.damageType}`;
/** Eigener Baustein auf einer Merkmalsseite (Klassenstufe 1). */
const withFeature = (page: string, effects: Effect[]): RulesLookup => {
  const rule: RuleBlock = { variant: 'feature', levels: [1], choices: [], effects };
  return rulesLookup(PAGES.map((p) => (p.id === page ? { ...p, rules: [...p.rules, { id: 'probe', title: 'Probe', rule }] } : p)));
};

describe('Kampfkünste', () => {
  const gearOf = ['quarterstaff', 'spear', 'shortsword', 'dagger', 'mace', 'longsword'].map((k) => give(gear(k)));
  it('Mönch 5: waffenlos und Mönchswaffen mit Ges und W8, andere Waffen nicht', () => {
    const p = sheet(apply(hero({ monk: 5 }, { dex: 18 }), ...gearOf));
    expect(hit(unarmed(p))).toBe('+7 · 1W8+4 Wucht');
    for (const k of ['quarterstaff', 'spear', 'shortsword', 'dagger', 'mace']) expect(attack(p, gear(k)).damage, k).toBe('1W8+4');
    expect(attack(p, gear('quarterstaff')).toHit).toBe('+7');
    expect(attack(p, gear('longsword')).damage).toBe('1W8');
  });
  it('Waffenloser Bonusangriff: Bonusaktion mit denselben Werten, kein zweiter Eintrag bei den Aktionen', () => {
    const p = sheet(hero({ monk: 5 }, { dex: 18 }));
    const bonus = p.combat.attacks.filter((a) => a.activation === 'bonus');
    expect(bonus.map((a) => `${a.name}: ${hit(a)}`)).toEqual(['Waffenloser Bonusangriff: +7 · 1W8+4 Wucht']);
    expect(p.combat.actions.some((a) => a.title === 'Waffenloser Bonusangriff')).toBe(false);
    expect(sheet(hero({ fighter: 1 }, {})).combat.attacks.some((a) => a.activation === 'bonus')).toBe(false);
  });
  it('der Würfel wächst mit der Stufe; mit Rüstung oder Schild gilt nichts davon', () => {
    const at = (n: number) => unarmed(sheet(hero({ monk: n }, { dex: 18 }))).damage;
    expect([1, 5, 11, 17].map(at)).toEqual(['1W6+4', '1W8+4', '1W10+4', '1W12+4']);
    const p = sheet(apply(hero({ monk: 5 }, { dex: 18 }), give(gear('shield')), give(gear('quarterstaff'))));
    expect(unarmed(p).damage).toBe('1');
    expect(attack(p, gear('quarterstaff')).damage).toBe('1W6');
  });
});

describe('Bewegung je Rüstung', () => {
  const walk = (e: CharEntries) => sheet(e).d.values.speed;
  it('Mönch nur ohne Rüstung und Schild, Barbar nur ohne schwere', () => {
    const monk = hero({ monk: 6 }, { str: 16 }, {}, { [B.species]: species('human') });
    expect(walk(monk)).toBe('13,5 m');
    expect(walk(apply(monk, give(gear('shield'))))).toBe('9 m');
    const barb = hero({ barbarian: 5 }, { str: 10 }, {}, { [B.species]: species('human') });
    expect(walk(barb)).toBe('12 m');
    expect(walk(apply(barb, give(gear('chain-shirt'))))).toBe('12 m');
    expect(walk(apply(barb, give(gear('plate-armor'))))).toBe('6 m');
  });
});

describe('Zusätzlicher Schaden', () => {
  it('Hinterhältiger Angriff: eigene Zeile zum Würfeln', () => {
    const p = sheet(apply(hero({ rogue: 5 }, { dex: 16 }), give(gear('dagger'))));
    expect(rider(p, 'Hinterhältiger Angriff')).toMatchObject({ damage: '3W6', toHit: null, kindLabel: 'Zusätzlicher Schaden' });
    expect(attack(p, gear('dagger')).damage).toBe('1W4+3');
  });
  it('Gleißende Schläge (Paladin 11) stecken in der Zeile, auch waffenlos, nicht bei Fernkampfwaffen', () => {
    const p = sheet(apply(hero({ paladin: 11 }, { str: 16 }), give(gear('longsword')), give(gear('longbow'))));
    expect(attack(p, gear('longsword'))).toMatchObject({ damage: '1W8+1W8+3', damageType: 'Hieb + Gleißend', hints: expect.arrayContaining(['Gleißende Schläge +1W8 Gleißend']) });
    expect(unarmed(p)).toMatchObject({ damage: '1W8+4', damageType: 'Wucht + Gleißend' });
    expect(attack(p, gear('longbow')).damage).toBe('1W8');
  });
  it('Kampfrausch: fester Bonus nur, solange er läuft, und nur bei Stärke-Angriffen', () => {
    const e = apply(hero({ 'barbarian/path-of-the-berserker': 9 }, { str: 16 }), give(gear('greataxe')), give(gear('longbow')));
    expect(attack(sheet(e), gear('greataxe')).damage).toBe('1W12+3');
    const p = sheet(apply(e, { [`run/${cls('barbarian/rage')}/rage`]: true }));
    expect(attack(p, gear('greataxe')).damage).toBe('1W12+6');
    expect(attack(p, gear('longbow')).damage).toBe('1W8');
    expect(attack(p, gear('longbow')).hints.join()).not.toMatch(/Kampfrausch/);
    expect(rider(p, 'Raserei')?.damage).toBe('3W6');
    expect(rider(p, 'Brutaler Hieb')?.damage).toBe('1W10');
  });
  it('Göttlicher Schlag wächst mit Stufe 14', () => {
    const at = (n: number) => rider(sheet(hero({ cleric: n }, { wis: 16 }, { 'blessed-strikes': ['divine-strike'] })), 'Göttlicher Schlag');
    expect(at(7)).toMatchObject({ damage: '1W8', damageType: 'Gleißend oder Nekrotisch' });
    expect(at(14)?.damage).toBe('2W8');
  });
  it('Odemwaffe nach Charakterstufe', () => {
    const at = (n: number) => rider(sheet(hero({ fighter: n }, {}, {}, { [B.species]: species('dragonborn') })), 'Odemwaffe')?.damage;
    expect([1, 5, 11, 17].map(at)).toEqual(['1W10', '2W10', '3W10', '4W10']);
  });
});

describe('Kritisch ab n und Mindestwurf', () => {
  it('Champion 3: ab 19, 15: ab 18', () => {
    const at = (n: number) => attack(sheet(apply(hero({ 'fighter/champion': n }, { str: 16 }), give(gear('longsword')))), gear('longsword')).critFrom;
    expect([3, 15].map(at)).toEqual([19, 18]);
  });
  it('Kampf mit großen Waffen: Würfel zählen mindestens 3', () => {
    const e = hero({ fighter: 1 }, { str: 16 }, { style: [feat('great-weapon-fighting')] });
    const p = sheet(apply(e, give(gear('greatsword')), give(gear('longsword'))));
    expect(attack(p, gear('greatsword')).dieMin).toBe(3);
    expect(attack(p, gear('longsword')).dieMin).toBeUndefined();
    expect(attack(p, gear('longsword')).hints.join()).toMatch(/zweihändig 1W10\+3 \(.*mindestens 3\)/);
    expect(rollDice(parseDice('2W6+3')!, () => 0, 3).total).toBe(9);
    expect(rollDice(parseDice('2W6+3')!, () => 0).total).toBe(5);
  });
});

describe('Boni auf Zauber', () => {
  it('Jünger des Lebens: +2 und der Grad des Platzes', () => {
    const p = sheet(hero({ 'cleric/life-domain': 3 }, { wis: 16 }, { prepared: [spell('healing-word')] }));
    expect(spellRow(p, 'cure-wounds')).toMatchObject({ effect: 'Heilung 2W8+6', upcast: { 2: 'Heilung 4W8+7' } });
    expect(spellRow(p, 'healing-word').effect).toBe('Heilung 2W4+6');
  });
  it('Höchste Heilung: Würfel zählen ihr Höchstes', () => {
    expect(spellRow(sheet(hero({ 'cleric/life-domain': 17 }, { wis: 16 })), 'cure-wounds').effect).toBe('Heilung 22');
  });
  it('Verstärkte Zaubertricks: nur Zaubertricks dieser Klasse', () => {
    const p = sheet(hero({ cleric: 8 }, { wis: 18 }, { 'blessed-strikes': ['potent-spellcasting'], cantrips: [spell('sacred-flame')], prepared: [spell('guiding-bolt')] }));
    expect(spellRow(p, 'sacred-flame')).toMatchObject({ effect: '2W8+4 Gleißend', bonuses: ['Gesegnete Schläge +4'] });
    expect(spellRow(p, 'guiding-bolt').effect).toBe('4W6 Gleißend');
  });
  it('Mächtige Hervorrufung und Elementare Affinität', () => {
    const w = sheet(hero({ 'wizard/evoker': 10 }, { int: 18 }, { cantrips: [spell('fire-bolt')], prepared: [spell('fireball'), spell('magic-missile')] }));
    expect(spellRow(w, 'fireball').effect).toBe('8W6+4 Feuer');
    expect(spellRow(w, 'fire-bolt').effect).toBe('2W10+4 Feuer');
    // Mehrere Geschosse: einmal dazu, nicht je Geschoss.
    expect(spellRow(w, 'magic-missile').effect).toBe('1W4+1 Energie · 3 Geschosse · dazu 4 Energie');
    const s = sheet(hero({ 'sorcerer/draconic-sorcery': 6 }, { cha: 18 }, { affinity: ['fire'], prepared: [spell('fireball'), spell('lightning-bolt')] }));
    expect(spellRow(s, 'fireball').effect).toBe('8W6+4 Feuer');
    expect(spellRow(s, 'lightning-bolt').effect).toBe('8W6 Blitz');
    // Intuitive Zauberei rechnet erst, wenn sie läuft (running.test.ts).
    expect(s.spells.casting[0]?.dc).toBe('15');
  });
});

describe('Zauberattribut der Quelle', () => {
  it('Eingeweihter der Magie beim Kämpfer mit Cha 16: +5, SG 13', () => {
    const e = hero({ fighter: 1 }, { cha: 16 }, { versatile: [feat('magic-initiate')], ability: ['cha'], spell: [spell('burning-hands')] }, { [B.species]: species('human') });
    const c = deriveCharacter(SRD, e).choices.find((x) => x.card === feat('magic-initiate') && x.choice.id === 'cantrips')!;
    // Kopf der Zauberwahl: schon vor dem ersten Zaubertrick das gewählte Attribut.
    expect(spellGroups(deriveCharacter(SRD, e), SRD).find((g) => g.cantrips)).toMatchObject({ ability: 'cha', attack: 5, dc: 13 });
    const p = sheet(apply(e, choiceChanges(c.path, [spell('fire-bolt'), spell('light')])));
    expect(p.spells.casting).toHaveLength(1);
    expect(p.spells.casting[0]).toMatchObject({ ability: 'cha', attack: '+5', dc: '13' });
    expect(spellRow(p, 'fire-bolt').toHit).toBe('+5');
    expect(spellRow(p, 'burning-hands').save).toBe('SG 13 Ges');
  });
  it('Tiefling, Kämpfer 5 mit Cha 16: alle Zauber des Erbes +6 / SG 14', () => {
    const p = sheet(hero({ fighter: 5 }, { cha: 16 }, { legacy: ['infernalisch'], 'infernalisch-ability': ['cha'] }, { [B.species]: species('tiefling') }));
    expect(p.spells.casting.map((c) => `${c.attack}/${c.dc}`)).toEqual(['+6/14']);
    expect(spellRow(p, 'fire-bolt').toHit).toBe('+6');
    expect(spellRow(p, 'hellish-rebuke').save).toBe('SG 14 Ges');
  });
});

describe('Anrufungen des Hexenmeisters', () => {
  it('Pakt der Klinge: Charisma, mehr Angriffe, Lebenstrinker', () => {
    const e = hero({ warlock: 12 }, { cha: 18 }, { invocations: ['pakt-der-klinge', 'duerstende-klinge', 'lebenstrinker', 'verschlingende-klinge'], 'pact-weapon': [gear('longsword')] });
    const p = sheet(apply(e, give(gear('longsword')), give(gear('dagger'))));
    expect(hit(attack(p, gear('longsword')))).toBe('+8 · 1W8+4 Hieb');
    expect(attack(p, gear('dagger')).damage).toBe('1W4');
    expect(p.combat.attacksPerAction).toBe(3);
    expect(rider(p, 'Lebenstrinker')?.damage).toBe('1W6');
  });
  it('Zauber beliebig oft ohne Platz; mit Platz geht es weiter', () => {
    const p = sheet(hero({ warlock: 5 }, { cha: 18 }, { invocations: ['schattenruestung', 'pakt-der-kette'] }));
    const r = spellRow(p, 'mage-armor');
    expect(r.atWill).toEqual({ note: 'nur auf dich' });
    const opt = castOptions(p.spells, r)[0]!;
    expect(opt).toMatchObject({ key: 'atwill', label: 'Ohne Zauberplatz (nur auf dich)', tracker: null, level: 1 });
    expect(castChanges(opt)).toEqual({});
    expect(quickCast(p.spells, r)).toEqual(opt);
    expect(spellRow(p, 'find-familiar').atWill).toBeDefined();
  });
  it('Qualvoller Strahl: Charisma auf den gewählten Zaubertrick, je Strahl', () => {
    const e = hero({ warlock: 5 }, { cha: 18 }, { cantrips: [spell('eldritch-blast'), spell('poison-spray')], invocations: ['qualvoller-strahl'], agonizing: [spell('eldritch-blast')] });
    const p = sheet(e);
    expect(spellRow(p, 'eldritch-blast').effect).toBe('1W10+4 Energie · 2 Strahlen');
    expect(attack(p, spell('eldritch-blast')).damage).toBe('1W10+4');
    expect(spellRow(p, 'poison-spray').effect).toBe('2W12 Gift');
    const c = p.d.choices.find((x) => x.choice.id === 'agonizing')!;
    expect(c.options.map((o) => o.id).sort()).toEqual([spell('eldritch-blast'), spell('poison-spray')].sort());
  });
  it('Qualvoller Strahl: das Feld steht auf der Karte der Anrufung, nicht im Schritt Zauber', () => {
    const cantrips = [spell('eldritch-blast'), spell('poison-spray')];
    let e = hero({ warlock: 2 }, { cha: 18 }, { cantrips, invocations: ['pakt-der-kette', 'qualvoller-strahl', 'schattenruestung'] });
    const d = deriveCharacter(SRD, e);
    const card = stepCards(d, 'class', SRD).find((c) => c.choices.some((x) => x.choice.id === 'agonizing'))!;
    expect(card.open).toBe(1);
    const c = card.choices.find((x) => x.choice.id === 'agonizing')!;
    expect(slotOptions(d, c, 0, SRD).filter((o) => !o.disabled).map((o) => o.option.id).sort()).toEqual([...cantrips].sort());
    const quotas = spellGroups(d, SRD).flatMap((g) => (g.cantrips ? [g.cantrips] : []));
    expect(quotas.map((q) => `${q.picked}/${q.total}`)).toEqual(['2/2']);
    // Im Aufstieg ebenso: Karte, nicht Zauberschritt.
    const jump = levelJumpPlan(SRD, e, 2, 2);
    expect(jump.spells.some((x) => x.choice.id === 'agonizing')).toBe(false);
    expect(jump.levels.flatMap((l) => l.plan.cards).flatMap((k) => k.choices).some((x) => x.choice.id === 'agonizing')).toBe(true);
    e = apply(e, choiceChanges(c.path, [spell('eldritch-blast')]));
    const after = deriveCharacter(SRD, e);
    expect(choiceDuplicates(after, after.choices.find((x) => x.path === c.path)!, SRD)).toEqual([]);
    expect(attack(sheet(e), spell('eldritch-blast')).damage).toBe('1W10+4');
    expect(hasSpellChoices({ ...d, choices: [c] })).toBe(false);
  });
  it('ohne bekannten Zaubertrick sagt das Feld, was zuerst kommt', () => {
    const d = deriveCharacter(SRD, hero({ warlock: 2 }, { cha: 18 }, { invocations: ['qualvoller-strahl'] }));
    expect(d.choices.find((x) => x.choice.id === 'agonizing')!.hiddenNote).toContain('erst Zauber wählen');
  });
  it('Karte einer weiteren Klasse nennt nur, was die Klassenkombination gibt', () => {
    const d = deriveCharacter(SRD, hero({ monk: 5, rogue: 1 }, {}));
    const of = (k: string) => classLines(d, SRD, cls(k), SRD.page(cls(k))!.rules.map((r) => r.rule).find((r) => r.variant === 'class')!).join(' | ');
    expect(of('monk')).toContain('Rettungswürfe: ');
    expect(of('rogue')).toMatch(/^Als weitere Klasse: .*Leichte Rüstung.*Diebeswerkzeug/);
    expect(of('rogue')).not.toMatch(/Rettungswürfe|Rapier/);
  });
  it('Pakt des Buches: drei Zaubertricks und zwei Rituale', () => {
    const p = sheet(hero({ warlock: 2 }, { cha: 16 }, { invocations: ['pakt-des-buches'], 'tome-cantrips': [spell('guidance'), spell('light'), spell('fire-bolt')], 'tome-rituals': [spell('identify'), spell('alarm')] }));
    expect(spellRow(p, 'fire-bolt').toHit).toBe('+5');
    expect(spellRow(p, 'identify').level).toBe(1);
  });
});

describe('Vorräte je Klasse', () => {
  it('Kleriker 6 / Paladin 3: jede Klasse zählt ihre Göttliche Macht, die Pfade bleiben', () => {
    const e = hero({ cleric: 6, paladin: 3 }, { wis: 16, cha: 16 });
    const p = sheet(e);
    const rows = p.combat.actions.filter((a) => a.uses?.label === 'Göttliche Macht fokussieren');
    const by = (page: string) => rows.filter((a) => a.page === page).map((a) => a.uses!);
    expect(new Set(by(cls('cleric/channel-divinity')).map((u) => u.max))).toEqual(new Set([3]));
    expect(new Set(by(cls('paladin/channel-divinity')).map((u) => u.max))).toEqual(new Set([2]));
    expect(by(cls('paladin/channel-divinity'))[0]!.path).toBe(PLAY.uses(cls('paladin/channel-divinity'), 'channel-divinity'));
    const one = sheet(apply(e, { [PLAY.uses(cls('cleric/channel-divinity'), 'channel-divinity')]: 2 }));
    const used = (page: string) => one.combat.actions.find((a) => a.page === page && a.uses)!.uses!.used;
    expect([used(cls('cleric/channel-divinity')), used(cls('paladin/channel-divinity'))]).toEqual([2, 0]);
  });
});

describe('Barde und Magier', () => {
  it('Magische Entdeckungen und Magische Geheimnisse öffnen die Listen', () => {
    const d6 = sheet(hero({ 'bard/college-of-lore': 6 }, { cha: 16 }, { discoveries: [spell('fireball'), spell('guidance')] }));
    expect(spellRow(d6, 'fireball').save).toBe('SG 14 Ges');
    const list = (n: number) => deriveCharacter(SRD, hero({ bard: n }, { cha: 16 })).choices.find((c) => c.choice.id === 'prepared')!.options.map((o) => o.id);
    expect(list(9)).not.toContain(spell('fireball'));
    expect(list(10)).toContain(spell('fireball'));
  });
  it('Zaubermeisterschaft: je einer des 1. und 2. Grades beliebig oft, höher mit Platz', () => {
    const p = sheet(hero({ wizard: 18 }, { int: 18 }, { 'mastery-1': [spell('magic-missile')], 'mastery-2': [spell('scorching-ray')] }));
    const r = spellRow(p, 'magic-missile');
    expect(r.atWill).toEqual({});
    expect(castOptions(p.spells, r).map((o) => o.key).slice(0, 2)).toEqual(['atwill', 'slot1']);
    expect(spellRow(p, 'scorching-ray').atWill).toEqual({});
  });
});

describe('Mönch: Preise und Heilung', () => {
  it('Überlegene Verteidigung 3, Vibrierende Handfläche 4 Fokuspunkte; Unversehrtheit heilt den Würfel + Wei', () => {
    const p = sheet(hero({ 'monk/warrior-of-the-open-hand': 18 }, { wis: 16 }));
    const act = (title: string) => p.combat.actions.find((a) => a.title === title)!;
    expect(act('Überlegene Verteidigung')).toMatchObject({ cost: 3, option: true });
    expect(act('Vibrierende Handfläche')).toMatchObject({ cost: 4 });
    expect(rider(p, 'Vibrierende Handfläche')?.damage).toBe('10W12');
    expect(act('Unversehrtheit des Körpers').heal).toMatchObject({ dice: '1W12', bonus: 3 });
  });
});

describe('Sinne und Einstimmung', () => {
  const rules = withFeature(cls('fighter/second-wind'), [{ t: 'sense', sense: 'darkvision', meters: 18 }, { t: 'senseAdd', sense: 'darkvision', meters: 18 }]);
  const dark = (s: string) => deriveCharacter(rules, hero({ fighter: 1 }, {}, {}, { [B.species]: species(s) })).senses.find((x) => x.sense === 'darkvision')?.meters;
  it('„sonst + 18“: Zwerg 36 + 18, Mensch 18', () => {
    expect(dark('dwarf')).toBe(54);
    expect(dark('human')).toBe(18);
  });
  it('Dieb 13 darf vier Gegenstände einstimmen', () => {
    const four = ['ring-of-protection', 'cloak-of-protection', 'stone-of-good-luck-luckstone', 'robe-of-the-archmagi'].map((k) => give(magic(k), { att: true }));
    const thief = sheet(apply(hero({ 'rogue/thief': 13 }, {}), ...four)).inventory;
    expect(thief).toMatchObject({ attuned: 4, attuneMax: 4 });
    expect(thief.hints.join()).not.toMatch(/höchstens/);
    expect(sheet(apply(hero({ fighter: 13 }, {}), ...four)).inventory.hints.join()).toMatch(/höchstens 3/);
  });
});

describe('Magische Gegenstände', () => {
  const fighter = hero({ fighter: 5 }, { str: 8, dex: 15 });
  it('Sonnenklinge: Finesse und gleißend; gegen Untote eigene Zeile', () => {
    const p = sheet(apply(fighter, give(magic('sun-blade'), { att: true })));
    const a = p.combat.attacks.find((x) => x.itemId !== null && !x.rider)!;
    expect(hit(a)).toBe('+7 · 1W8+4 Gleißend');
    expect(p.combat.attacks.find((x) => x.rider)).toMatchObject({ damage: '1W8', damageType: 'Gleißend', hints: ['gegen Untote'] });
  });
  it('Bösartige Waffe, Frostbrand und Flammenzunge', () => {
    const w = (k: string, att = true) => sheet(apply(fighter, give(magic(k), { att, base: gear('shortsword') }))).combat.attacks.filter((x) => x.itemId !== null);
    expect(w('vicious-weapon')[0]).toMatchObject({ damage: '1W6+2W6+2', damageType: 'Stich' });
    expect(w('frost-brand')[0]).toMatchObject({ damage: '1W6+1W6+2', damageType: 'Stich + Kälte' });
    const flame = w('flame-tongue');
    expect(flame[0]!.damage).toBe('1W6+2');
    expect(flame[1]).toMatchObject({ rider: true, damage: '2W6', damageType: 'Feuer', hints: ['solange die Waffe brennt'] });
    expect(w('flame-tongue', false)).toHaveLength(1);
  });
  it('Armschienen des Bogenschützen nur für Lang- und Kurzbogen, Glücksstein überall', () => {
    const p = sheet(apply(fighter, give(magic('bracers-of-archery'), { att: true }), give(gear('longbow')), give(gear('light-crossbow'))));
    expect(attack(p, gear('longbow')).damage).toBe('1W8+4');
    expect(attack(p, gear('light-crossbow')).damage).toBe('1W8+2');
    const luck = (on: boolean) => sheet(apply(fighter, give(magic('stone-of-good-luck-luckstone'), { att: on }))).m;
    const at = (on: boolean) => { const m = luck(on); return [m.skills.find((x) => x.key === 'arcana')!.value!.text, m.singles.initiative!.text]; };
    expect([at(false), at(true)]).toEqual([['+0', '+2'], ['+1', '+3']]);
  });
  it('Robe der Erzmagier: SG und Zauberangriff +2', () => {
    const wiz = hero({ wizard: 5 }, { int: 16 });
    const cast = (e: CharEntries) => sheet(e).spells.casting[0]!;
    expect(cast(wiz)).toMatchObject({ attack: '+6', dc: '14' });
    expect(cast(apply(wiz, give(magic('robe-of-the-archmagi'), { att: true })))).toMatchObject({ attack: '+8', dc: '16' });
  });
  it('Stab des Feuers: Feuerball kostet 3 Ladungen', () => {
    const e = apply(hero({ wizard: 5 }, { int: 16 }), give(magic('staff-of-fire'), { att: true }));
    const p = sheet(e);
    const r = spellRow(p, 'fireball');
    const opt = castOptions(p.spells, r)[0]!;
    expect(opt).toMatchObject({ cost: 3, free: 3, level: 3 });
    expect(Object.values(castChanges(opt))).toEqual([3]);
    expect(castDoneText(opt, 'Feuerball')).toMatch(/7 /);
    const after = sheet(apply(e, castChanges(opt), castChanges(opt)));
    expect(castOptions(after.spells, spellRow(after, 'burning-hands'))[0]!.free).toBe(10 - 3);
  });
  it('Heiltrank: heilen und ein Stück weniger; die Art wählt der Trank', () => {
    const e = apply(hero({ fighter: 3 }, {}), give(gear('potion-of-healing'), { qty: 2 }, 'trank'));
    const a = sheet(e).combat.actions.find((x) => x.consume)!;
    expect(a).toMatchObject({ activation: 'bonus', heal: { dice: '2W4', bonus: 2 }, consume: { id: 'trank', qty: 2 }, text: 'noch 2' });
    const ch = healActionChanges({ hp: null, amount: 7, target: 'other', uses: a.uses, spend: 0, death: { ok: 0, fail: 0 }, consume: a.consume! });
    expect(ch).toEqual({ [P.item('trank', 'qty')]: 1 });
    expect(sheet(apply(e, { [P.item('trank', 'qty')]: 0 })).combat.actions.some((x) => x.consume)).toBe(false);
    const big = apply(e, give(magic('potions-of-healing'), {}, 'gross'), choiceChanges(P.itemPick('gross', 'kind'), ['v2']));
    expect(sheet(big).combat.actions.filter((x) => x.consume).map((x) => x.heal)).toMatchObject([{ dice: '2W4', bonus: 2 }, { dice: '4W4', bonus: 4 }]);
  });
});
