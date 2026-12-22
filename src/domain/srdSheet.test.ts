/**
 * Rechnungen am fertigen Bogen mit dem echten SRD-Schnappschuss (eigene Figuren): Rüstung im Behälter, Schildregel,
 * Obergrenzen, Zauberstäbe mit steigendem Grad, Zauber aus zwei Klassen, Anrufungen, Pakt des Buches, Heilgrenze.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { choiceChanges, deriveCharacter, equipChanges, sheetDerived, type Derived } from './character';
import { mergeEntries, P, type CharEntries } from './charDoc';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesLookup, type RulesPage } from './rulesPackage';
import type { Effect, RuleBlock } from './ruleBlocks';
import { hpSetChanges, itemChanges, sheetModel, stableChanges, stampChanges, type CharChanges, type SheetModel } from './sheet';
import { castChanges, castOptions, lineCast, rowForCast } from './sheetActions';
import { healFixedFor, healHalfText, healResult, sheetPlay, type SheetPlay, type SpellRow } from './sheetPlay';
import { duplicateHints } from './duplicates';
import { withHpFollow } from './levelUp';
import { openSpellCount, quotaText, spellGroups, spellToggleChanges, type SpellGroup } from './spellPick';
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
/** Eigener Baustein auf einer Merkmalsseite (Klassenstufe 1). */
const withFeature = (page: string, effects: Effect[]): RulesLookup => {
  const rule: RuleBlock = { variant: 'feature', levels: [1], choices: [], effects };
  return rulesLookup(PAGES.map((p) => (p.id === page ? { ...p, rules: [...p.rules, { id: 'probe', title: 'Probe', rule }] } : p)));
};
const groups = (e: CharEntries): SpellGroup[] => spellGroups(deriveCharacter(SRD, e), SRD);

describe('Rüstungsklasse', () => {
  it('angelegte Rüstung im Behälter zählt nicht (mit Hinweis); neu angelegt liegt sie nicht mehr darin', () => {
    const base = apply(hero({ fighter: 1 }, { dex: 12 }), give(gear('chain-mail'), {}, 'ruestung'), { [P.item('sack', 'name')]: 'Sack', [P.item('sack', 'qty')]: 1 });
    expect(sheet(base).d.values.ac).toBe(16);
    const stowed = apply(base, { [P.item('ruestung', 'in')]: 'sack' });
    expect(sheet(stowed).d.values.ac).toBe(11);
    expect(sheet(stowed).d.hints.some((h) => h.includes('liegt aber in einem Behälter'))).toBe(true);
    expect(sheet(apply(stowed, itemChanges('ruestung', { equipped: true }))).d.values.ac).toBe(16);
  });
  it('Ungerüstete Verteidigung: Mönch nicht mit Schild (Hinweis), Barbar schon', () => {
    const scores = { dex: 16, con: 14, wis: 16 };
    expect(sheet(hero({ monk: 1 }, scores)).d.values.ac).toBe(16);
    const monk = sheet(apply(hero({ monk: 1 }, scores), give(gear('shield')))).d;
    // Der Mönch ist mit Schilden nicht geübt: auch der Schild zählt nicht.
    expect(monk.values.ac).toBe(13);
    expect(monk.hints.some((h) => h.includes('gilt nicht mit Schild'))).toBe(true);
    expect(sheet(apply(hero({ barbarian: 1 }, scores), give(gear('shield')))).d.values.ac).toBe(17);
  });
});

describe('Attribute und Trefferpunkte aus Gegenständen', () => {
  it('Bonus mit eigener Obergrenze hebt nur bis dahin', () => {
    const rules = withFeature(cls('fighter--second-wind'), [{ t: 'ability', ability: 'con', amount: 2, max: 20 }]);
    const con = (n: number) => sheet(hero({ fighter: 1 }, { con: n }, {}, {}, rules), rules).d.abilities.con.total;
    expect([14, 18, 19, 20].map(con)).toEqual([16, 20, 20, 20]);
  });
  it('Amulett der Gesundheit ab und wieder an: schwer Verletzte bekommen keine TP geschenkt', () => {
    let e = apply(hero({ fighter: 5 }, { con: 10 }), give(magic('amulet-of-health'), { att: true }, 'amulett'));
    const { m, d } = sheet(e);
    const field = m.hp!.field.id;
    const max = d.hp.max;
    e = apply(e, { [P.value(field)]: { cur: 6, max } });
    const wear = (x: CharEntries, on: boolean): CharEntries => apply(x, withHpFollow(SRD, SET.fields, x, { [P.item('amulett', 'eq')]: on ? true : null }));
    const off = wear(e, false);
    expect(off[P.value(field)]?.v).toEqual({ cur: 1, max: max - 20 });
    expect(wear(off, true)[P.value(field)]?.v).toEqual({ cur: 6, max });
  });
  it('Berserkeraxt: 1 TP mehr je Stufe', () => {
    const e = hero({ fighter: 5 }, { con: 10 });
    expect(sheet(apply(e, give(magic('berserker-axe'), { att: true }))).d.hp.max).toBe(sheet(e).d.hp.max + 5);
  });
});

describe('0 TP', () => {
  it('Stabilisieren leert die Todesrettungswürfe; TP von Hand über 0 beendet sie', () => {
    expect(stableChanges(true)).toEqual({ 'st/deathOk': null, 'st/deathFail': null, 'st/stable': true });
    const e = hero({ fighter: 1 }, {});
    const field = sheet(e).m.hp!.field.id;
    const hp = sheet(apply(e, { [P.value(field)]: { cur: 0, max: 10 } })).m.hp!;
    expect(hpSetChanges(hp, { cur: 4 }, { ok: 1, fail: 2 })).toEqual({ [P.value(field)]: { cur: 4, max: 10 }, 'st/deathOk': null, 'st/deathFail': null });
    expect(hpSetChanges(hp, { max: 12 }, { ok: 1, fail: 2 })).toEqual({ [P.value(field)]: { cur: 0, max: 12 } });
  });
});

describe('Aktionen und Heilen', () => {
  it('Kleriker 2: „Untote vertreiben“ steht mit Kosten neben dem Göttlichen Funken', () => {
    const list = sheet(hero({ cleric: 2 }, { wis: 16 })).combat.actions.filter((a) => a.page === cls('cleric--channel-divinity') || a.uses?.label === 'Göttliche Macht fokussieren');
    expect(list.map((a) => a.title).sort()).toEqual(['Göttlicher Funke', 'Untote vertreiben']);
  });
  it('Leben erhalten: höchstens bis zur halben Höchst-TP', () => {
    const heal = sheet(hero({ 'cleric/life-domain': 3 }, { wis: 16 })).combat.actions.find((a) => a.title === 'Leben erhalten')!.heal!;
    expect(heal).toMatchObject({ mode: 'roll', half: true });
    expect(healFixedFor(heal, { cur: 4, max: 25 })).toBe(8);
    expect(healFixedFor(heal, { cur: 12, max: 25 })).toBe(0);
    expect(healFixedFor(heal, { cur: 1, max: 90 })).toBe(15);
    expect(healResult(heal, 15, { cur: 4, max: 25 })).toBe(8);
    expect(healHalfText(heal, { cur: 4, max: 25 }, 15)).toContain('(12)');
  });
});

describe('Zauber', () => {
  it('Zauberstab der Feuerbälle: 1 bis 3 Ladungen, 3. bis 5. Grad', () => {
    const e = apply(hero({ wizard: 5 }, { int: 16 }), give(magic('wand-of-fireballs'), { att: true }, 'stab'));
    const p = sheet(e);
    const row = spellRow(p, 'fireball');
    const own = castOptions(p.spells, row).filter((o) => o.key.startsWith('uses'));
    expect(own.map((o) => [o.cost ?? 1, o.level, o.free])).toEqual([[1, 3, 7], [2, 4, 3], [3, 5, 2]]);
    expect(new Set(own.map((o) => o.key)).size).toBe(3);
    expect(own[2]!.label).toContain('5. Grad, kostet 3');
    const after = sheet(apply(e, castChanges(own[2]!)));
    expect(castOptions(after.spells, spellRow(after, 'fireball')).find((o) => o.key === 'uses')?.free).toBe(4);
    expect(row.upcast?.[5]).toContain('10W6');
  });
  it('Diadem des Versengens: Angriff +5; Stab der Bezauberung: alle drei Zauber', () => {
    const p = sheet(apply(hero({ fighter: 1 }, {}), give(magic('circlet-of-blasting'), {}, 'diadem'), give(magic('staff-of-charming'), { att: true }, 'stab')));
    expect(spellRow(p, 'scorching-ray').toHit).toBe('+5');
    for (const k of ['command', 'charm-person', 'comprehend-languages']) expect(spellRow(p, k).uses?.label, k).toBe('Ladungen');
  });
  it('von Hand eingetragen: Jünger des Lebens rechnet auch hier', () => {
    const e = hero({ 'cleric/life-domain': 3 }, { wis: 16 }, {}, { [`spell/${spell('healing-word')}`]: 'known' });
    const row = spellRow(sheet(e), 'healing-word');
    expect(row.bonuses?.[0]).toContain('Jünger des Lebens');
    expect(row.effect).toBe('Heilung 2W4+6');
  });
  it('Jünger des Lebens nur mit Zauberplatz: aus Ladungen ohne, mit Platz mit; Höchste Heilung gilt immer', () => {
    const staff = give(magic('staff-of-healing'), { att: true }, 'stab');
    const at = (level: number) => {
      const p = sheet(apply(hero({ 'cleric/life-domain': level }, { wis: 16 }), staff));
      const row = spellRow(p, 'cure-wounds');
      const options = castOptions(p.spells, row);
      return { p, row, options, charge: options.find((o) => o.key === 'uses')!, slot: options.find((o) => o.key === 'slot1')! };
    };
    const c = at(3);
    expect(c.charge.label).toContain('ohne Jünger des Lebens');
    expect(c.slot.label).not.toContain('Jünger');
    expect(rowForCast(c.row, c.slot)).toMatchObject({ effect: 'Heilung 2W8+6', bonuses: ['Jünger des Lebens +2 + Grad'] });
    const free = rowForCast(c.row, c.charge);
    expect(free.effect).toBe('Heilung 2W8+3');
    expect(free.bonuses).toBeUndefined();
    expect(free.views?.[2]?.dice).toBe('4W8+3');
    // Die Liste zeigt, was ihr Knopf tut.
    expect(lineCast(c.p.spells, c.row)).toMatchObject({ cast: { key: 'uses' }, effect: 'Heilung 2W8+3' });
    // Höchste Heilung (17.) verlangt keinen Platz.
    const high = at(17);
    expect(rowForCast(high.row, high.charge)).toMatchObject({ effect: 'Heilung 19', bonuses: ['Höchste Heilung: Heilwürfel zählen ihr Höchstes'] });
    expect(rowForCast(high.row, high.slot).effect).toBe('Heilung 22');
    // Ohne Bonus, der einen Platz verlangt: kein Zusatz.
    const plain = sheet(apply(hero({ cleric: 3 }, { wis: 16 }), staff));
    expect(castOptions(plain.spells, spellRow(plain, 'cure-wounds'))[0]!.label).not.toContain('ohne');
  });
  it('in zwei Klassen vorbereitet: der höhere Zauberbonus rechnet, die andere Klasse steht dabei', () => {
    const make = (int: number) => {
      let e = hero({ cleric: 1, wizard: 1 }, { wis: 14, int });
      for (const c of deriveCharacter(SRD, e).choices) if (c.choice.id === 'prepared' && c.options.some((o) => o.id === spell('detect-magic'))) e = apply(e, choiceChanges(c.path, [spell('detect-magic'), ...(c.options.some((o) => o.id === spell('protection-from-evil-and-good')) ? [spell('protection-from-evil-and-good')] : [])]));
      return spellRow(sheet(e), 'detect-magic');
    };
    const smart = make(18);
    expect(smart.source).toBe('Kleriker, Magier');
    expect(smart.otherSources).toEqual(['Kleriker (Wei): Bonus +2']);
    const wise = make(8);
    expect(wise.otherSources).toEqual(['Magier (Int): Bonus −1']);
  });
});

describe('Hexenmeister', () => {
  const inv = (level: number, picks: string[]) => hero({ warlock: level }, { cha: 16 }, { invocations: picks });
  it('Anrufungen: unerfüllte ausgeblendet, doppelte gemeldet, wiederholbare nicht', () => {
    const first = deriveCharacter(SRD, inv(1, [])).choices.find((c) => c.choice.id === 'invocations')!;
    expect(first.options.some((o) => o.id === 'pakt-des-buches')).toBe(true);
    expect(first.options.some((o) => o.id === 'lebenstrinker')).toBe(false);
    const twice = duplicateHints(deriveCharacter(SRD, inv(2, ['pakt-des-buches', 'pakt-des-buches', 'schattenruestung'])), SRD);
    expect(twice.filter((h) => h.includes('Pakt des Buches ist schon gewählt'))).toHaveLength(1);
    const again = duplicateHints(deriveCharacter(SRD, inv(5, ['pakt-des-buches', 'qualvoller-strahl', 'lektionen-der-aeltesten', 'qualvoller-strahl', 'pakt-der-kette'])), SRD);
    expect(again.filter((h) => h.includes('Qualvoller Strahl'))).toEqual([]);
  });
  it('Pakt des Buches zählt für sich: Zauber der Klasse füllen seine Plätze nicht', () => {
    let e = inv(1, ['pakt-des-buches']);
    const [own, book] = groups(e);
    expect(own!.title).toBe('Hexenmeister');
    expect([own!, book!].map((g) => [quotaText(g.cantrips!), quotaText(g.spells!)])).toEqual([['0/2 gewählt', '0/2 gewählt'], ['0/3 gewählt', '0/2 gewählt']]);
    expect(book).toMatchObject({ key: `${cls('warlock')}|pakt-des-buches`, title: 'Pakt des Buches', ability: 'cha' });
    for (const k of ['guidance', 'light', 'fire-bolt']) e = apply(e, spellToggleChanges(groups(e)[1]!.cantrips!, spell(k)));
    for (const k of ['identify', 'alarm']) e = apply(e, spellToggleChanges(groups(e)[1]!.spells!, spell(k)));
    const after = groups(e);
    expect(openSpellCount([after[1]!])).toBe(0);
    expect(openSpellCount([after[0]!])).toBe(4);
    expect(after[0]!.always).toEqual([]);
  });
});

describe('Mönch', () => {
  it('Startausrüstung A: das gewählte Werkzeug statt „Handwerkszeug oder Musikinstrument“', () => {
    const base = hero({ monk: 1 }, {});
    const c = deriveCharacter(SRD, base).choices.find((x) => x.choice.id === 'tools')!;
    const tool = c.options.find((o) => o.label === 'Brauereizubehör')!;
    const names = (e: CharEntries): unknown[] => Object.entries(apply(e, equipChanges(SRD, e, cls('monk'), 'A'))).filter(([k]) => /^inv\/.*\/name$/.test(k)).map(([, v]) => v.v);
    expect(names(base)).toContain('Handwerkszeug oder Musikinstrument');
    const chosen = names(apply(base, choiceChanges(c.path, [tool.id])));
    expect(chosen).toContain('Brauereizubehör');
    expect(chosen).not.toContain('Handwerkszeug oder Musikinstrument');
  });
});
