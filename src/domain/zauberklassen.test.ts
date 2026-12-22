/** Zauberklassen am Bogen mit dem echten SRD: Tiergestalt, Vorräte über Zauberplätze, würfelbare Werte, Heilzauber. */
import { describe, expect, it } from 'vitest';
import { BEAST_DATA } from './beastData';
import { beastById } from './beasts';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { deriveCharacter, sheetDerived } from './character';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup } from './rulesPackage';
import { actionsView, castOptions, defaultCast, type PlayCtx } from './sheetActions';
import { sheetModel, stampChanges, type CharChanges } from './sheet';
import { ownSpellChanges, sheetPlay, trackerChanges, type SheetPlay, type SpellRow } from './sheetPlay';
import { isBookPath } from './duplicates';
import { castGain, gainKind } from './sheetRolls';
import { transformPlan } from './sheetResources';
import type { DocNode, Page } from './types';
import { planRuleBackfill } from './srdRules';
import { SRD_CATEGORIES, srdPageId, type SrdEntry, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const SRD = rulesLookup(reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(planSrdImport(snapshot, structure, [], [], 1000).pages, { now: 0 }).index)))!.pages);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character')!;
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const cls = (k: string) => srdPageId(`srd-5.2.1:classes:${k}`);
const spell = (k: string) => srdPageId(`srd-5.2.1:spells:${k}`);
const item = (k: string) => srdPageId(`srd-5.2.1:equipment:${k}`);
const CTX: PlayCtx = { mods: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, pb: 2, level: 1 };

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);
function hero(levels: [string, number][], more: CharChanges = {}): CharEntries {
  const ch: CharChanges = {};
  let i = 0;
  for (const [c, n] of levels) for (let k = 0; k < n; k++) ch[B.level(++i)] = { cls: cls(c), hp: i === 1 ? null : 5 };
  for (const [k, v] of Object.entries({ str: 8, dex: 14, con: 14, int: 10, wis: 18, cha: 16 })) ch[B.abilityBase(k as 'str')] = v;
  return apply({}, ch, more);
}
function sheetOf(e: CharEntries) {
  const d = deriveCharacter(SRD, e);
  const sd = sheetDerived(SET.fields, d, SRD);
  const m = sheetModel(SET, e, sd);
  return { d, m, p: sheetPlay({ model: m, entries: e, derived: sd, rules: SRD }) };
}
const rowOf = (p: SheetPlay, k: string): SpellRow => p.spells.levels.flatMap((l) => l.spells).find((x) => x.page === spell(k))!;

const action = (p: SheetPlay, page: string, title?: string) => p.combat.actions.find((a) => a.page === cls(page) && (title === undefined || a.title === title))!;
const sub = (c: string, s: string): CharChanges => ({ [B.subclass(cls(c))]: cls(`${c}/${s}`) });
const strip = (c: CharChanges): string[] => Object.keys(c).sort();

describe('Tiergestalt', () => {
  const forms = { [B.choice(cls('druid/wild-shape'), 'forms', 2)]: ['wolf', 'rat', 'riding-horse', 'spider'] };
  const druid = hero([['druid', 5]], forms);

  it('Daten: 64 Tiere bis HG 1 mit Angriffen, jede Möglichkeit der Wahl hat Werte', () => {
    expect(BEAST_DATA.length).toBe(64);
    const run = action(sheetOf(druid).p, 'druid/wild-shape').run!;
    expect(run.pick?.what).toBe('form');
    for (const f of run.forms!) expect(beastById(f.id)?.name, f.id).toBe(f.label);
    expect(run.forms!.filter((f) => f.known).map((f) => f.label).sort()).toEqual(['Ratte', 'Reitpferd', 'Spinne', 'Wolf']);
  });

  it('Verwandeln: Nutzung, temporäre TP, Werte des Tiers; eigene TP, Weisheit und Übungen bleiben; Beenden stellt her', () => {
    const before = sheetOf(druid);
    const a = action(before.p, 'druid/wild-shape');
    const plan = transformPlan(a.run!, a.uses, 'wolf', before.m.hp!.temp);
    expect(plan.hints).toEqual([]);
    const wolf = sheetOf(apply(druid, plan.changes));
    expect(wolf.m.hp).toMatchObject({ cur: before.m.hp!.cur, max: before.m.hp!.max, temp: 5 });
    expect(wolf.m.singles.ac?.text).toBe('12');
    expect(wolf.p.form?.name).toBe('Wolf');
    expect(wolf.p.combat.attacks[0]).toMatchObject({ name: 'Biss', toHit: '+4', damage: '1W6+2' });
    expect(wolf.m.abilities.map((x) => x.mod?.text)).toEqual(['+2', '+2', '+1', before.m.abilities[3]!.mod?.text, before.m.abilities[4]!.mod?.text, before.m.abilities[5]!.mod?.text]);
    expect(wolf.p.running?.map((r) => r.title)).toEqual(['Wolf']);
    expect(action(wolf.p, 'druid/wild-shape').uses?.used).toBe(1);
    // Höhere temporäre TP bleiben; ohne freie Nutzung nur ein Hinweis.
    expect(strip(transformPlan(a.run!, a.uses, 'wolf', 9).changes).some((k) => k === 'st/tempHp')).toBe(false);
    expect(transformPlan(a.run!, { ...a.uses!, used: a.uses!.max }, 'wolf', 0).hints).toHaveLength(1);
  });

  it('Erzdruide: Naturmagier wandelt Nutzungen in einen Platz, je zwei Grade; Initiative füllt eine auf', () => {
    const p = sheetOf(hero([['druid', 20]])).p;
    const conv = p.resources?.find((r) => r.kind === 'convert');
    expect(conv).toMatchObject({ kind: 'convert', oneWay: true });
    expect(p.resources?.some((r) => r.kind === 'initiative' && r.refillTo === 1)).toBe(true);
    // Steht nur als Umwandlung da, nicht als Kästchen ohne Wirkung.
    expect(conv?.kind === 'convert' && conv.uses?.max).toBe(1);
  });
});

describe('Vorräte', () => {
  it('Barde 5: Bardeninspiration über einen Zauberplatz; Zauberer 7: Intuitive Zauberei nur, wenn keine mehr frei ist', () => {
    const bard = sheetOf(hero([['bard', 5]])).p;
    expect(bard.resources?.find((r) => r.kind === 'refill' && r.title === 'Quelle der Inspiration')).toBeTruthy();
    const sorc = sheetOf(hero([['sorcerer', 7]])).p;
    expect(sorc.resources?.find((r) => r.kind === 'refill' && r.title === 'Zauberei-Inkarnat')).toMatchObject({ empty: true });
  });

  it('Schneidende Worte: Inspirationswürfel würfeln verbraucht eine Nutzung', () => {
    const p = sheetOf(hero([['bard', 5]], sub('bard', 'college-of-lore'))).p;
    const v = action(p, 'bard/college-of-lore/cutting-words').values!.find((x) => x.spend)!;
    expect(v.roll?.expr).toMatch(/^1?W8$/);
    expect(trackerChanges(v.spend!, v.spend!.used + 1)).toEqual({ [v.spend!.path]: 1 });
    expect(actionsView(p, [], CTX, 'all').sections.flatMap((g) => g.rows).find((x) => x.page === cls('bard/college-of-lore/cutting-words'))?.rolls).toHaveLength(1);
  });

  it('Natürliche Erholung: Zirkelzauber ab dem 1. Grad auch ohne Zauberplatz', () => {
    const e = hero([['druid', 6]], { ...sub('druid', 'circle-of-the-land'), [B.choice(cls('druid/circle-of-the-land/circle-of-the-land-spells'), 'land', 3)]: ['gemaessigtes-land'] });
    const p = sheetOf(e).p;
    const free = p.spells.levels.flatMap((l) => l.spells).filter((r) => castOptions(p.spells, r).some((o) => /Natürliche Erholung/.test(o.label)));
    expect(free.length).toBeGreaterThan(0);
    expect(free.every((r) => r.level >= 1)).toBe(true);
  });

  it('Klassenkombination: bei gleichem Grad zuerst die Paktmagie, solange sie frei ist', () => {
    const e = hero([['warlock', 1], ['cleric', 1]], ownSpellChanges(spell('cure-wounds'), 'prepared'));
    const p = sheetOf(e).p;
    expect(defaultCast(castOptions(p.spells, rowOf(p, 'cure-wounds')))?.key).toBe('pact');
    const used = sheetOf(apply(e, trackerChanges(p.spells.pact!, p.spells.pact!.max))).p;
    expect(defaultCast(castOptions(used.spells, rowOf(used, 'cure-wounds')))?.key).toBe('slot1');
  });
});

describe('Kleriker', () => {
  const p = sheetOf(hero([['cleric', 5]])).p;
  it('Göttlicher Funke: heilt andere, daneben Schaden mit Rettungswurf und Art zur Wahl', () => {
    const a = action(p, 'cleric/channel-divinity', 'Göttlicher Funke');
    expect(a.heal).toMatchObject({ mode: 'roll', formula: '1W8+4', others: true });
    expect(a.values?.find((v) => v.damage)).toMatchObject({ roll: { expr: '1W8+4' }, damage: { types: ['Gleißend', 'Nekrotisch'], save: 'SG 15 Kon, Erfolg halb' } });
  });
  it('Untote versengen: Weisheitsmodifikator × W8 an „Untote vertreiben“', () => {
    expect(action(p, 'cleric/channel-divinity', 'Untote vertreiben').values?.find((v) => v.label === 'Untote versengen')).toMatchObject({ roll: { expr: '4W8', type: 'Gleißend' } });
  });
});

describe('Zauber', () => {
  it('Shillelagh: Zauberangriff am Zauber, Zeile für die getragene Waffe', () => {
    const e = apply(hero([['druid', 5]]), ownSpellChanges(spell('shillelagh'), 'prepared'));
    const p = sheetOf(e).p;
    expect(rowOf(p, 'shillelagh').toHit).toBe('+7');
    expect(p.combat.attacks.some((a) => /Shillelagh/.test(a.name))).toBe(false);
    const with_ = sheetOf(apply(e, { 'inv/k/ref': item('quarterstaff'), 'inv/k/qty': 1 })).p;
    expect(with_.combat.attacks.find((a) => /Shillelagh/.test(a.name))).toMatchObject({ name: 'Kampfstab (Shillelagh)', toHit: '+7', damage: '1W10+4' });
  });
  it('Flammen erzeugen: Wurf als Aktion mit 18 m', () => {
    const p = sheetOf(apply(hero([['druid', 5]]), ownSpellChanges(spell('produce-flame'), 'prepared'))).p;
    expect(p.combat.attacks.find((a) => a.page === spell('produce-flame'))).toMatchObject({ activation: 'action', toHit: '+7', damage: '2W8' });
    expect(p.combat.attacks.find((a) => a.page === spell('produce-flame'))?.range).toContain('18 m');
  });
  it('Heilzauber und temporäre TP für die Meldung nach dem Wirken; Unholdische Vitalität ist fest 12', () => {
    expect([gainKind('Heilung'), gainKind('temporäre TP'), gainKind('Feuer')]).toEqual(['heal', 'temp', null]);
    const e = apply(hero([['cleric', 5]]), ownSpellChanges(spell('cure-wounds'), 'prepared'), ownSpellChanges(spell('fireball'), 'prepared'));
    const p = sheetOf(e).p;
    const cure = rowOf(p, 'cure-wounds');
    const opts = castOptions(p.spells, cure);
    expect(castGain(cure, opts.find((o) => o.key === 'slot1')!)).toMatchObject({ kind: 'heal', expr: '2W8+4', amount: null });
    expect(castGain(cure, opts.find((o) => o.key === 'slot2')!)?.expr).toBe('4W8+4');
    expect(castGain(rowOf(p, 'fireball'), castOptions(p.spells, rowOf(p, 'fireball'))[0]!)).toBeNull();
    const w = sheetOf(hero([['warlock', 2]], { [B.choice(cls('warlock/eldritch-invocations'), 'invocations', 1)]: ['unholdische-vitalitaet'] })).p;
    const life = rowOf(w, 'false-life');
    expect(castGain(life, castOptions(w.spells, life).find((o) => o.key !== 'pact')!)).toMatchObject({ kind: 'temp', amount: 12 });
  });
  it('Elementare Affinität: Hinweis an Zaubern ohne feste Schadensart', () => {
    const e = hero([['sorcerer', 6]], { ...sub('sorcerer', 'draconic-sorcery') });
    const affinity = cls('sorcerer/draconic-sorcery/elemental-affinity');
    const p = sheetOf(apply(e, { [B.choice(affinity, 'affinity', 6)]: ['fire'] }, ownSpellChanges(spell('chromatic-orb'), 'prepared'), ownSpellChanges(spell('fireball'), 'prepared'))).p;
    expect(rowOf(p, 'chromatic-orb').maybe?.[0]).toMatch(/^Bei Feuer \+3 \(/);
    expect(rowOf(p, 'fireball').maybe).toBeUndefined();
    expect(rowOf(p, 'fireball').effect).toContain('8W6+3');
  });
});

it('Alle SRD-Zauber: Angriff und Würfel, die der Text nennt, stehen am Zauber (Ausnahmen einzeln benannt)', () => {
  const flat = (x: unknown): string => (typeof x === 'string' ? x : Array.isArray(x) ? x.map(flat).join('') : x !== null && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').map(([, v]) => flat(v)).join(' ') : '');
  const dice: string[] = [];
  const attack: string[] = [];
  for (const e of snapshot.spells!.entries as SrdEntry[]) {
    const info = SRD.page(srdPageId(e.id))!.spell!;
    const text = flat(e.body);
    const key = e.id.split(':').pop()!;
    if (/Zauberangriff/.test(text) && !info.attack) attack.push(key);
    if (/\d+W\d+/.test(text) && !info.effect) dice.push(key);
  }
  expect(attack.sort()).toEqual([]);
  // Würfel, die keine Wirkung zum Würfeln sind: Missgeschick, Zufallstabelle, Bonus auf fremde Würfe.
  expect(dice.sort()).toEqual(['bane', 'bless', 'blink', 'confusion', 'contact-other-plane', 'control-weather', 'dimension-door', 'guidance', 'meld-into-stone', 'mirror-image', 'ray-of-enfeeblement', 'reincarnate', 'resistance', 'symbol', 'teleport', 'time-stop', 'web', 'wish']);
});

it('Beschworene Kreaturen: Angriff mit deinem Wert, Schaden mit dem Zaubergrad', () => {
  const p = sheetOf(apply(hero([['cleric', 9]]), ownSpellChanges(spell('find-steed'), 'prepared'), ownSpellChanges(spell('animate-objects'), 'prepared'))).p;
  expect(rowOf(p, 'find-steed')).toMatchObject({ toHit: '+8', effect: '1W8+2 Hieb des Reittiers', upcast: { 4: '1W8+4 Hieb des Reittiers' } });
  expect(rowOf(p, 'animate-objects').views?.[6]).toMatchObject({ dice: '2W4+3', more: [{ dice: '3W6+7' }, { dice: '3W12+7' }] });
});

it('Hervorrufungs-Experte: bei Stufe 5 stehen drei Zauber mehr im Buch', () => {
  const book = (n: number) => sheetOf(hero([['wizard', n]], sub('wizard', 'evoker'))).d.choices.filter((c) => isBookPath(c.path)).reduce((sum, c) => sum + c.count, 0);
  expect([2, 3, 5, 17].map(book)).toEqual([8, 12, 17, 47]);
});

it('Bestehende Kampagnen: „Auffrischen“ bringt die neuen Bausteine auf unberührte Seiten, geänderte bleiben', () => {
  const now = planSrdImport(snapshot, structure, [], [], 1000).pages;
  const at = (k: string) => now.find((p) => p.id === cls(k))!;
  // Eine unberührte Seite von früher: der leere Baustein des Hervorrufungs-Experten (gemerkter Stand).
  const withRule = (page: Page, change: (r: { effects?: unknown; choices?: unknown }) => void): Page => {
    const copy = JSON.parse(JSON.stringify(page)) as Page;
    const visit = (n: DocNode): void => {
      const data = n.attrs?.['data'] as { kind?: string; rule?: { effects?: unknown; choices?: unknown } } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'rule' && data.rule) change(data.rule);
      n.content?.forEach(visit);
    };
    visit(copy.content);
    return copy;
  };
  const key = 'wizard/evoker/evocation-savant';
  const old = withRule(at(key), (r) => {
    delete r.choices;
    r.effects = [];
  });
  const [it_] = planRuleBackfill([old], snapshot, structure, 5);
  expect(it_?.patched).toEqual([`${cls(key)}-rule`]);
  expect(JSON.stringify(it_!.page.content)).toContain('spellbook-2');
  const own = withRule(at('druid/wild-shape'), (r) => (r.effects = [{ t: 'note', text: 'Eigene Regel.' }]));
  expect(planRuleBackfill([own], snapshot, structure, 5)).toEqual([]);
});
