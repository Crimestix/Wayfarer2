/**
 * Beim Nachspielen Gefundenes, mit dem echten SRD-Schnappschuss: Zauberfokus ist kein Geschoss, Laufendes in Tiergestalt,
 * Shillelagh überall gleich, Höchste Heilung am Göttlichen Funken, Geduldige Verteidigung in einer Zeile, beschworene
 * Paktwaffe, Vorteil unter einer Bedingung – und dass bestehende Kampagnen die Bausteine beim Auffrischen bekommen.
 */
import { describe, expect, it } from 'vitest';
import type { DocNode, Page } from './types';
import { ammoOf, itemAmmo } from './ammo';
import { B } from './build';
import { mergeEntries, P, type CharEntries } from './charDoc';
import { choiceChanges, deriveCharacter, equipChanges, sheetDerived } from './character';
import { choiceDuplicates, slotOptions } from './duplicates';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesPage } from './rulesPackage';
import { sheetModel, sheetResults, stampChanges, type CharChanges } from './sheet';
import { healFixed, healPlan, sheetPlay } from './sheetPlay';
import { halfDamage, resistanceText } from './sheetTop';
import { optionUsePlan } from './sheetResources';
import { formulaResults, shownValue } from './formula';
import { defaultParts } from './group';
import { SRD_CATEGORIES, srdColumnId, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';
import { planRuleBackfill } from './srdRules';
import { SRD_SUPERSEDED } from './srdSuperseded';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const plan = planSrdImport(snapshot, structure, [], [], 1000);
const PAGES: RulesPage[] = reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(plan.pages, { now: 0 }).index)))!.pages;
const SRD = rulesLookup(PAGES);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character')!;
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const id = (area: string) => (k: string) => srdPageId(`srd-5.2.1:${area}:${k}`);
const cls = id('classes');
const spell = id('spells');
const gear = id('equipment');

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);
/** Figur einer Klasse mit Attributen und Wahlen (Kennung der Wahl → gewählt). */
function hero(cl: string, level: number, scores: Record<string, number>, picks: Record<string, string[]> = {}, more: CharChanges = {}): CharEntries {
  const [k, sub] = cl.split('/');
  const ch: CharChanges = {};
  for (let i = 1; i <= level; i++) ch[B.level(i)] = { cls: cls(k!), hp: i === 1 ? null : 5 };
  if (sub) ch[B.subclass(cls(k!))] = cls(cl);
  for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) ch[B.abilityBase(a)] = scores[a] ?? 10;
  let e = apply({}, ch, more);
  const left = Object.fromEntries(Object.entries(picks).map(([a, v]) => [a, [...v]]));
  for (let round = 0; round < 4; round++)
    for (const c of deriveCharacter(SRD, e).choices) {
      const want = left[c.choice.id];
      if (want?.length && !c.picked.length) e = apply(e, choiceChanges(c.path, want.splice(0, c.count)));
    }
  if (Object.values(left).some((v) => v.length)) throw new Error(`nicht gewählt: ${JSON.stringify(left)}`);
  return e;
}
const give = (ref: string, key: string, name = SRD.page(ref)?.title ?? ''): CharChanges => ({ [P.item(key, 'ref')]: ref, [P.item(key, 'name')]: name, [P.item(key, 'qty')]: 1, [P.item(key, 'eq')]: true });
function sheet(e: CharEntries) {
  const d = deriveCharacter(SRD, e);
  const sd = sheetDerived(SET.fields, d, SRD);
  const m = sheetModel(SET, e, sd);
  return { ...sheetPlay({ model: m, entries: e, derived: sd, rules: SRD }), d, m };
}

describe('Zauberfokus ist kein Geschoss', () => {
  it('nach dem Namen und nach der Art der Seite', () => {
    expect(['Arkaner Fokus (Kugel)', 'Kugel der Auslöschung', 'Kugel der Drachen'].map(ammoOf)).toEqual([null, null, null]);
    expect(['Kugel', 'Schleuderkugeln', 'Kugeln (Feuerwaffe)'].map(ammoOf)).toEqual(['bullet', 'sling', 'bullet']);
    expect(itemAmmo('Kugel', { kind: 'magic', isAmmo: false })).toBeNull();
    expect(itemAmmo('Pfeile +1', { kind: 'magic', isAmmo: true })).toBe('arrow');
    expect(itemAmmo('Pfeile', null)).toBe('arrow');
  });
  it('Startausrüstung des Hexenmeisters: die Schleuder verschießt den Fokus nicht', () => {
    const e0 = hero('warlock', 1, { cha: 16 });
    const p = sheet(apply(e0, equipChanges(SRD, e0, cls('warlock'), 'A'), give(gear('sling'), 'schleuder')));
    const focus = p.inventory.rows.find((r) => /Fokus/.test(r.name))!;
    expect(focus.cost).not.toMatch(/je 10/);
    const sling = p.combat.attacks.find((a) => a.itemId === 'schleuder')!;
    expect(sling.ammo).toBeUndefined();
    expect(sling.hints.join()).not.toMatch(/Schleuderkugel/);
  });
});

describe('Tiergestalt', () => {
  const druid = (level: number, more: Record<string, string[]> = {}) => hero('druid', level, { wis: 18 }, more);
  it('Lange Schritte und Fliegen laufen weiter, andere Zuschläge nicht', () => {
    const forms = deriveCharacter(SRD, druid(5)).choices.find((c) => c.choice.id === 'forms')!.options;
    const eber = forms.find((o) => o.label === 'Eber')!.id;
    const form = { [`run/${cls('druid/wild-shape')}/wild-shape`]: { pick: eber } };
    const speeds = (...x: CharChanges[]) => sheet(apply(druid(5), form, ...x)).d.speed;
    expect(speeds()).toEqual({ walk: 12 });
    expect(speeds({ [`run/${spell('longstrider')}/spell`]: { g: 1 } })).toEqual({ walk: 15 });
    expect(speeds({ [`run/${spell('fly')}/spell`]: { g: 3 }, 'st/conc': spell('fly') })).toEqual({ walk: 12, fly: 18 });
    expect(speeds({ [`run/${spell('longstrider')}/spell`]: { g: 1, me: false } })).toEqual({ walk: 12 });
  });
  it('Bekannte Gestalten (weitere): schon gewählte Tiere stehen als „schon gewählt“ da', () => {
    const e0 = druid(5);
    const first = deriveCharacter(SRD, e0).choices.find((c) => c.choice.id === 'forms')!;
    const two = first.options.slice(0, 2).map((o) => o.id);
    const e = apply(e0, choiceChanges(first.path, two));
    const d = deriveCharacter(SRD, e);
    const more = d.choices.find((c) => c.choice.id === 'forms-2')!;
    const off = slotOptions(d, more, 0, SRD).filter((o) => o.disabled);
    expect(off.map((o) => o.option.id).sort()).toEqual([...two].sort());
    expect(off[0]!.reason).toMatch(/^schon gewählt/);
    const twice = deriveCharacter(SRD, apply(e, choiceChanges(more.path, [two[0]!])));
    expect(choiceDuplicates(twice, twice.choices.find((c) => c.path === more.path)!, SRD).map((x) => x.id)).toEqual([two[0]]);
  });
});

describe('Shillelagh', () => {
  it('Verstärkte Zaubertricks zählen nicht: Zauber und Angriff zeigen denselben Schaden', () => {
    for (const [level, dice] of [[11, '1W12+4'], [20, '2W6+4']] as const) {
      const p = sheet(apply(hero('druid', level, { wis: 18 }, { 'elemental-fury': ['potent-spellcasting'], cantrips: [spell('shillelagh'), spell('poison-spray')] }), give(gear('quarterstaff'), 'stab')));
      const rows = p.spells.levels.flatMap((l) => l.spells);
      const row = rows.find((r) => r.page === spell('shillelagh'))!;
      expect(row.views?.[0]?.dice).toBe(dice);
      expect(row.bonuses).toBeUndefined();
      expect(p.combat.attacks.find((a) => /Shillelagh/.test(a.name))!.damage).toBe(dice);
      expect(rows.find((r) => r.page === spell('poison-spray'))!.bonuses).toEqual(['Elementare Wut +4']);
    }
  });
});

describe('Höchste Heilung', () => {
  const spark = (level: number) => sheet(hero('cleric/life-domain', level, { wis: 18 })).combat.actions.find((a) => a.title === 'Göttlicher Funke')!;
  it('gilt auch für den Göttlichen Funken; der Schaden bleibt gewürfelt', () => {
    const a = spark(20);
    expect(healFixed(a.heal!)).toBe(36);
    expect(a.heal).toMatchObject({ mode: 'roll', formula: '36', others: true, maxed: 'Höchste Heilung' });
    expect(healPlan(a.heal!, a.uses, 1)).toMatchObject({ expr: null, spend: 1 });
    expect(a.values?.find((v) => v.damage)?.roll?.expr).toBe('4W8+4');
    expect(spark(16).heal).toMatchObject({ formula: '3W8+4', dice: '3W8' });
  });
});

describe('Mönch ab Stufe 10', () => {
  const rows = (level: number, title: string) => sheet(hero('monk', level, { dex: 16, wis: 14 })).combat.actions.filter((a) => a.title === title);
  it('Geduldige Verteidigung ist eine Zeile und kostet einmal', () => {
    const [a, ...rest] = rows(11, 'Geduldige Verteidigung');
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ cost: 1, heal: { mode: 'temp', dice: '2W10', cost: 1 } });
    expect(a!.text).toMatch(/Ausweichen/);
    expect(rows(9, 'Geduldige Verteidigung')).toHaveLength(1);
    expect(rows(9, 'Geduldige Verteidigung')[0]!.heal).toBeUndefined();
  });
  it('Schlaghagel nennt drei Angriffe', () => {
    expect(rows(9, 'Schlaghagel').map((a) => a.text)).toEqual(['zwei waffenlose Angriffe']);
    expect(rows(10, 'Schlaghagel').map((a) => a.text)).toEqual(['drei waffenlose Angriffe']);
  });
});

describe('Paktwaffe', () => {
  const e = hero('warlock', 1, { cha: 16 }, { invocations: ['pakt-der-klinge'], 'pact-weapon': [gear('trident')] });
  const tridents = (x: CharEntries) => sheet(x).combat.attacks.filter((a) => a.page === gear('trident'));
  it('steht beschworen bei den Angriffen, mit Charisma und Übung', () => {
    expect(tridents(e)).toHaveLength(1);
    expect(tridents(e)[0]).toMatchObject({ itemId: null, name: 'Dreizack (beschworen)', toHit: '+5', damage: '1W8+3', ability: 'cha', proficient: true });
  });
  it('liegt sie im Inventar, gilt nur diese', () => {
    expect(tridents(apply(e, give(gear('trident'), 'drei')))).toMatchObject([{ itemId: 'drei', toHit: '+5', damage: '1W8+3' }]);
  });
});

describe('Kräftiger Körperbau', () => {
  it('ein Hinweis, kein Vorteil an Attributen und Initiative', () => {
    const m = sheet(hero('barbarian', 5, { str: 16 }, {}, { [B.species]: id('species')('goliath') })).m;
    expect(m.abilities.every((a) => !a.checkAdv?.some((x) => x.note))).toBe(true);
    expect(m.initiativeAdv).toBeUndefined();
  });
});

describe('Auffrischen', () => {
  const pageById = new Map(plan.pages.map((p) => [p.id, p]));
  /** Dieselbe Seite mit einem anderen Stand ihres Bausteins (Wirkungen). */
  const withEffects = (p: Page, slug: string | null, change: (json: string) => string): Page => {
    let n = 0;
    const visit = (x: DocNode): DocNode => {
      const data = x.attrs?.['data'] as { kind?: string; id?: string } | undefined;
      if (x.type === 'wwBlock' && data?.kind === 'rule' && (slug === null || data.id?.includes(slug))) {
        n++;
        return { ...x, attrs: { ...x.attrs, data: JSON.parse(change(JSON.stringify(data))) as typeof data } };
      }
      return x.content ? { ...x, content: x.content.map(visit) } : x;
    };
    const out = { ...p, content: visit(p.content) };
    if (n !== 1) throw new Error(`${p.id}: ${n} Bausteine`);
    return out;
  };
  const setEffects = (key: string, at: number) => (json: string): string => {
    const data = JSON.parse(json) as { rule: { effects: unknown[] } };
    // Spalten heißen auf den Seiten srd521-c-…
    data.rule.effects = (JSON.parse(JSON.stringify(SRD_SUPERSEDED[key]!.at(at)!.effects)) as Record<string, unknown>[]).map((x) => (typeof x['column'] === 'string' ? { ...x, column: srdColumnId(x['column']) } : x));
    return JSON.stringify(data);
  };
  const cases: [string, string, string][] = [
    ['srd-5.2.1:classes:cleric/life-domain/supreme-healing', cls('cleric/life-domain/supreme-healing'), 'channel-divinity'],
    ['srd-5.2.1:classes:monk/heightened-focus', cls('monk/heightened-focus'), 'drei waffenlose Angriffe'],
  ];
  it.each(cases)('%s: der ausgelieferte Stand wird ergänzt, ein bearbeiteter bleibt', (key, page, now) => {
    const was = withEffects(pageById.get(page)!, null, setEffects(key, -1));
    const [it] = planRuleBackfill([was], snapshot, structure, 5);
    expect(JSON.stringify(it?.page.content)).toContain(now);
    const mine = withEffects(was, null, (json) => json.replace('"effects":[', '"effects":[{"t":"note","text":"Eigene Hausregel."},'));
    expect(planRuleBackfill([mine], snapshot, structure, 5)).toEqual([]);
  });
});

describe('Resistenz neben „Schaden“', () => {
  it('nennt Art und Quelle, nur solange es eine gibt; die Hälfte wird abgerundet', () => {
    const e = hero('barbarian', 1, { str: 16, con: 14 });
    expect(resistanceText(sheet(e), '')).toBeNull();
    const row = sheet(e).combat.actions.find((a) => a.title === 'Kampfrausch')!;
    const text = resistanceText(sheet(apply(e, optionUsePlan(row).changes)), '');
    expect(text).toMatch(/^Resistenz: .*Hieb.*\(Kampfrausch\)$/);
    expect(resistanceText(sheet(e), 'Resistenz Feuer (Ring), Immunität Gift')).toBe('Resistenz: Feuer (Ring)');
    expect([13, 1, 0].map(halfDamage)).toEqual([6, 0, 0]);
  });
});

describe('„Alle Werte einzeln“', () => {
  it('zeigt Rettungswürfe und Fertigkeiten wie der Bogen, ohne einen Eintrag', () => {
    const cloak = PAGES.find((p) => p.title === 'Umhang des Schutzes')!;
    const base = hero('fighter', 1, { str: 16, wis: 14 });
    const e = apply(base, give(cloak.id, 'umhang'), { [P.item('umhang', 'att')]: true });
    const { m } = sheet(e);
    const stats = { title: '', def: null, fields: [...SET.fields], values: { ...sheetDerived(SET.fields, deriveCharacter(SRD, e), SRD).values } };
    const plain = formulaResults(stats, SET.fields);
    const shown = sheetResults(plain, m);
    for (const a of m.abilities) {
      const id = a.save!.field.id;
      expect((shown[id] as { value: number }).value).toBe((plain[id] as { value: number }).value + 1);
      expect(shownValue(a.save!.field, undefined, shown[id]).text).toBe(a.save!.text);
    }
    for (const k of m.skills) if (k.value) expect(shownValue(k.value.field, undefined, shown[k.value.field.id]).text).toBe(k.value.text);
  });
});

describe('Gleich aufteilen', () => {
  it('schlägt nie „durch 1“ vor', () => {
    expect(defaultParts(undefined, null, 4)).toBe(4);
    expect(defaultParts(undefined, null, 1)).toBe(4);
    expect(defaultParts(undefined, null, null)).toBe(4);
    expect(defaultParts(undefined, null, 3)).toBe(3);
    expect(defaultParts(undefined, 5, 3)).toBe(5);
    expect(defaultParts(2, 5, 3)).toBe(2);
  });
});
