/** Zauber am Bogen mit dem echten SRD: Wirkung je Grad, Rituale aus dem Buch, mehrere Quellen, Konzentration, Zauberwahl. */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { isCharPath, mergeEntries, P, type CharEntries } from './charDoc';
import { deriveCharacter, sheetDerived } from './character';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRuleBlock } from './ruleBlocks';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesLookup, type RulesPage } from './rulesPackage';
import { actionsView, castChanges, castDoneText, castOptions, concentrationHint, effectViewAt, lineCast, quickCast, spellsView, upcastHint, type PlayCtx } from './sheetActions';
import { damageChanges, sheetModel, stampChanges, type CharChanges } from './sheet';
import { concentrationDc, conditionChanges, endConcentrationChanges, longRestChanges, ownSpellChanges, sheetPlay, shortRestChanges, splitDamage, withConcentrationEnd, type SheetPlay, type SpellRow } from './sheetPlay';
import { fixedSpell } from './spellFixes';
import { spellGroups, spellOptionMatches, spellToggleChanges } from './spellPick';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const pages = reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(planSrdImport(snapshot, structure, [], [], 1000).pages, { now: 0 }).index)))!.pages;
const SRD = rulesLookup(pages);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character')!;
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const cls = (k: string) => srdPageId(`srd-5.2.1:classes:${k}`);
const spell = (k: string) => srdPageId(`srd-5.2.1:spells:${k}`);
const CTX: PlayCtx = { mods: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, pb: 2, level: 1 };

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const ch of all) e = mergeEntries(e, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged;
  return e;
}
function hero(c: string, level: number, more: CharChanges = {}): CharEntries {
  const ch: CharChanges = {};
  for (let i = 1; i <= level; i++) ch[B.level(i)] = { cls: cls(c), hp: i === 1 ? null : 5 };
  for (const k of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) ch[B.abilityBase(k)] = 16;
  return apply({}, ch, more);
}
function sheetOf(e: CharEntries, rules: RulesLookup = SRD) {
  const d = deriveCharacter(rules, e);
  const sd = sheetDerived(SET.fields, d, rules);
  const m = sheetModel(SET, e, sd);
  return { d, p: sheetPlay({ model: m, entries: e, derived: sd, rules }), hp: m.hp };
}
const rowOf = (p: SheetPlay, k: string): SpellRow => {
  const r = p.spells.levels.flatMap((l) => l.spells).find((x) => x.page === spell(k));
  if (!r) throw new Error(`Zauber ${k} fehlt`);
  return r;
};
/** Zauber von Hand auf dem Bogen eines Magiers. */
const withSpell = (level: number, ...ks: string[]) => sheetOf(apply(hero('wizard', level), ...ks.map((k) => ownSpellChanges(spell(k), 'prepared')))).p;
const info = (k: string) => SRD.page(spell(k))!.spell!;

describe('Wirkung der SRD-Zauber', () => {
  it('Zaubertricks: Strahlen, wechselnde Würfel, Zusatzschaden erst ab Stufe 5', () => {
    const ray = (lv: number) => withSpell(lv, 'eldritch-blast');
    expect(rowOf(ray(1), 'eldritch-blast').effect).toBe('1W10 Energie');
    const p = ray(11);
    expect(rowOf(p, 'eldritch-blast').effect).toBe('1W10 Energie · 3 Strahlen');
    expect(p.combat.attacks.find((a) => a.page === spell('eldritch-blast'))).toMatchObject({ damage: '1W10', damageType: 'Energie', shots: 3, hints: ['3 Strahlen, je ein Angriffswurf'] });
    expect([1, 5, 11, 17].map((lv) => rowOf(withSpell(lv, 'shillelagh'), 'shillelagh').effect)).toEqual(['1W8+3 Waffenschaden', '1W10+3 Waffenschaden', '1W12+3 Waffenschaden', '2W6+3 Waffenschaden']);
    expect([1, 5].map((lv) => rowOf(withSpell(lv, 'true-strike'), 'true-strike').effect)).toEqual(['', '1W6 Gleißend zusätzlich']);
  });

  it('Geschosse und Strahlen je Grad', () => {
    const p = withSpell(5, 'magic-missile', 'scorching-ray');
    expect(rowOf(p, 'magic-missile')).toMatchObject({ effect: '1W4+1 Energie · 3 Geschosse', upcast: { 3: '1W4+1 Energie · 5 Geschosse' } });
    expect(effectViewAt(rowOf(p, 'scorching-ray'), 4)).toEqual({ text: '2W6 Feuer · 5 Strahlen', dice: '2W6', type: 'Feuer', shots: { count: 5, label: '5 Strahlen' }, more: [] });
  });

  it('zwei Schadensarten zugleich sind ein Wurf, spätere und bedingte Teile stehen getrennt', () => {
    const p = withSpell(5, 'ice-storm', 'flame-strike', 'acid-arrow', 'vitriolic-sphere', 'ice-knife', 'arcane-hand');
    expect(rowOf(p, 'ice-storm')).toMatchObject({ effect: '2W10+4W6 Wucht + Kälte', upcast: { 5: '3W10+4W6 Wucht + Kälte' } });
    expect(rowOf(p, 'flame-strike')).toMatchObject({ effect: '5W6+5W6 Feuer + Gleißend', upcast: { 6: '6W6+6W6 Feuer + Gleißend' } });
    expect(effectViewAt(rowOf(p, 'acid-arrow'), 3)).toMatchObject({ dice: '5W4', more: [{ dice: '3W4', type: 'Säure', note: 'am Ende des nächsten Zugs' }] });
    expect(effectViewAt(rowOf(p, 'vitriolic-sphere'), 5)).toMatchObject({ dice: '12W4', more: [{ dice: '5W4' }] });
    expect(effectViewAt(rowOf(p, 'ice-knife'), 2)).toMatchObject({ dice: '1W10', more: [{ dice: '3W6', type: 'Kälte', note: 'Ges-Rettungswurf' }] });
    expect(effectViewAt(rowOf(p, 'arcane-hand'), 5)).toMatchObject({ dice: '5W8', more: [{ dice: '4W6+3', note: 'Greifende Hand' }] });
    expect(splitDamage('2W10+4W6 Wucht + Kälte')).toEqual({ dice: '2W10+4W6', type: 'Wucht + Kälte' });
  });

  it('feste Beträge und temporäre TP', () => {
    const p = withSpell(5, 'heal', 'false-life', 'mass-heal');
    expect(rowOf(p, 'heal')).toMatchObject({ effect: 'Heilung 70', upcast: { 8: 'Heilung 90' } });
    expect(rowOf(p, 'false-life')).toMatchObject({ effect: '2W4+4 temporäre TP', upcast: { 2: '2W4+9 temporäre TP' } });
    expect(rowOf(p, 'mass-heal').effect).toBe('Heilung 700');
  });

  it('nichts Falsches: Schaden durch Missgeschicke steht nicht als Wirkung da', () => {
    for (const k of ['dimension-door', 'meld-into-stone', 'teleport', 'wish', 'contact-other-plane', 'web', 'symbol']) expect(info(k).effect, k).toBeUndefined();
    expect(info('contact-other-plane').save).toBeUndefined();
    expect(info('web').save).toBe('dex');
  });

  it('feste Einträge gelten nur, solange der Text passt', () => {
    expect(fixedSpell('srd-5.2.1:spells:wish', 'kostet 1W10 je Grad')?.effect).toBeNull();
    expect(fixedSpell(spell('wish'), 'kostet 1W10 je Grad')).not.toBeNull();
    expect(fixedSpell(spell('wish'), 'umgeschrieben')).toBeNull();
    expect(fixedSpell('eigene-seite', '1W10')).toBeNull();
  });

  it('Hinweis auf den Regeltext, wo nichts zu rechnen ist – beim Zaubertrick erst ab Stufe 5', () => {
    expect(upcastHint(rowOf(withSpell(5, 'hold-person'), 'hold-person'), 3)).toBe(true);
    expect(upcastHint(rowOf(withSpell(1, 'spare-the-dying'), 'spare-the-dying'), 0)).toBe(false);
    expect(upcastHint(rowOf(withSpell(5, 'spare-the-dying'), 'spare-the-dying'), 0)).toBe(true);
  });
});

describe('Zauberbuch und mehrere Quellen', () => {
  const book = B.choice(cls('wizard/spellcasting'), 'spellbook', 1);
  const prep = B.choice(cls('wizard/spellcasting'), 'prepared', 1);

  it('ein Ritual im Buch lässt sich unvorbereitet nur als Ritual wirken; vorbereitet wie gewohnt', () => {
    const e = hero('wizard', 1, { [book]: [spell('detect-magic'), spell('magic-missile')] });
    const { p, d } = sheetOf(e);
    const r = rowOf(p, 'detect-magic');
    expect(r).toMatchObject({ mode: 'ritual', source: 'Magier' });
    expect(castOptions(p.spells, r).map((o) => o.key)).toEqual(['ritual']);
    expect(quickCast(p.spells, r)).toMatchObject({ key: 'ritual', tracker: null });
    expect(p.spells.levels.flatMap((l) => l.spells).some((x) => x.page === spell('magic-missile'))).toBe(false);
    // Es zählt nicht als „schon bekannt“.
    expect(d.spells).toEqual([]);
    const both = sheetOf(apply(e, { [prep]: [spell('detect-magic')] })).p;
    expect(rowOf(both, 'detect-magic').mode).toBe('prepared');
    expect(castOptions(both.spells, rowOf(both, 'detect-magic')).map((o) => o.key)).toEqual(['slot1', 'ritual']);
  });

  it('gewählt und dazu immer vorbereitet: eine Zeile, die eigene Nutzung bleibt', () => {
    const e = hero('ranger', 2, { [B.choice(cls('ranger/spellcasting'), 'prepared', 1)]: [spell('hunters-mark')] });
    const { p, d } = sheetOf(e);
    expect(d.spells.filter((s) => s.page === spell('hunters-mark'))).toHaveLength(2);
    const rows = p.spells.levels.flatMap((l) => l.spells).filter((r) => r.page === spell('hunters-mark'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ mode: 'always', uses: { max: 2 } });
    expect(castOptions(p.spells, rows[0]!).map((o) => o.label)).toEqual(['Ohne Zauberplatz', '1. Grad']);
    const o = spellGroups(d, SRD)[0]!.spells!.options.find((x) => x.id === spell('hunters-mark'));
    expect(o).toMatchObject({ picked: true });
    expect(o?.hint).toMatch(/^immer vorbereitet \(.+\) – hier abwählen, der Platz wird frei$/);
  });

  it('englischer Zweitname in Liste und Wahl', () => {
    const p = withSpell(5, 'fireball');
    const v = (query: string) => spellsView(p.spells, [], CTX, { query, level: 'all' }).shown;
    expect(v('fireball')).toBe(1);
    expect(v('feuerb')).toBe(1);
    const o = spellGroups(sheetOf(hero('wizard', 5)).d, SRD)[0]!.spells!.options.find((x) => x.id === spell('fireball'))!;
    expect(spellOptionMatches(o, 'FIRE')).toBe(true);
    expect(spellOptionMatches(o, 'eisig')).toBe(false);
  });
});

describe('Zeile der Zauberliste', () => {
  it('zeigt die Wirkung des Platzes, den der Knopf verbraucht – auch bei Paktmagie ohne freien Platz', () => {
    const e = apply(hero('warlock', 5), ownSpellChanges(spell('hellish-rebuke'), 'prepared'));
    const { p } = sheetOf(e);
    const r = rowOf(p, 'hellish-rebuke');
    expect(r.effect).toBe('2W10 Feuer');
    const line = lineCast(p.spells, r);
    expect(line).toMatchObject({ level: 3, effect: '4W10 Feuer', label: 'Wirken · 3.', cast: { key: 'pact' } });
    expect(castDoneText(line.cast!, r.title)).toBe(`${r.title} gewirkt – Paktmagie (3. Grad), noch 1 Platz.`);
    const empty = sheetOf(apply(e, { 'slot/pact': 2 })).p;
    expect(lineCast(empty.spells, rowOf(empty, 'hellish-rebuke'))).toMatchObject({ cast: null, level: 3, effect: '4W10 Feuer' });
  });
});

describe('Konzentration', () => {
  const e0 = apply(hero('wizard', 9), ...['bless', 'fly', 'bestow-curse', 'fireball', 'hex'].map((k) => ownSpellChanges(spell(k), 'prepared')));
  const cast = (e: CharEntries, k: string, key: string): CharEntries => {
    const { p } = sheetOf(e);
    const row = rowOf(p, k);
    return apply(e, castChanges(castOptions(p.spells, row).find((o) => o.key === key)!, { row, ownId: null }));
  };

  it('setzt beim Wirken, ersetzt die frühere, endet von Hand', () => {
    const e1 = cast(e0, 'bless', 'slot1');
    expect(isCharPath('st/conc')).toBe(true);
    const s1 = sheetOf(e1).p;
    expect(s1.concentration).toMatchObject({ page: spell('bless'), title: rowOf(s1, 'bless').title, long: false });
    expect(concentrationHint(s1, { row: rowOf(s1, 'fly'), ownId: null }, 3)).toBe(`Beendet die Konzentration auf ${rowOf(s1, 'bless').title}`);
    expect(concentrationHint(s1, { row: rowOf(s1, 'fireball'), ownId: null }, 3)).toBeNull();
    expect(sheetOf(cast(e1, 'fireball', 'slot3')).p.concentration?.page).toBe(spell('bless'));
    const e2 = cast(e1, 'fly', 'slot3');
    expect(sheetOf(e2).p.concentration?.page).toBe(spell('fly'));
    expect(sheetOf(apply(e2, endConcentrationChanges())).p.concentration).toBeNull();
  });

  it('Fluch: ab dem 5. Grad ohne Konzentration', () => {
    expect(sheetOf(cast(e0, 'bestow-curse', 'slot4')).p.concentration?.page).toBe(spell('bestow-curse'));
    expect(sheetOf(cast(e0, 'bestow-curse', 'slot5')).p.concentration).toBeNull();
  });

  it('eigener Zauber mit Name', () => {
    const e = apply(e0, { 'own/ab1/kind': 'spell', 'own/ab1/name': 'Nebelruf', 'own/ab1/dur': 'bis zu 8 Stunden', 'st/conc': 'own:ab1' });
    expect(sheetOf(e).p.concentration).toEqual({ id: 'own:ab1', title: 'Nebelruf', page: null, ownId: 'ab1', duration: 'bis zu 8 Stunden', long: true, checks: [] });
  });

  it('SG bei Schaden: 10 oder der halbe Schaden, höchstens 30', () => {
    expect([1, 21, 23, 200].map(concentrationDc)).toEqual([10, 10, 11, 30]);
  });

  it('endet bei 0 TP und bei Kampfunfähigkeit, nicht bei weniger Schaden oder anderen Zuständen', () => {
    const { p, hp } = sheetOf(cast(e0, 'bless', 'slot1'));
    const dmg = (n: number) => withConcentrationEnd(damageChanges(hp!, n), p, hp);
    expect(dmg(3)).not.toHaveProperty('st/conc');
    expect(dmg(hp!.max)).toMatchObject({ 'st/conc': null });
    expect(withConcentrationEnd(conditionChanges('stunned', true), p, hp)).toMatchObject({ 'st/conc': null });
    expect(withConcentrationEnd(conditionChanges('prone', true), p, hp)).not.toHaveProperty('st/conc');
    expect(withConcentrationEnd(conditionChanges('stunned', false), p, hp)).not.toHaveProperty('st/conc');
    expect(withConcentrationEnd(conditionChanges('stunned', true), { concentration: null }, hp)).not.toHaveProperty('st/conc');
  });

  it('Rast: die Lange beendet sie immer, die Kurze nur bei höchstens einer Stunde Dauer', () => {
    const e = cast(e0, 'bless', 'slot1');
    const { p, hp } = sheetOf(e);
    expect(longRestChanges({ hp, play: p, entries: e })).toMatchObject({ 'st/conc': null });
    expect(shortRestChanges({ hp, conMod: 0, spend: [], play: p })).toMatchObject({ 'st/conc': null });
    const long: SheetPlay = { ...p, concentration: { ...p.concentration!, long: true } };
    expect(shortRestChanges({ hp, conMod: 0, spend: [], play: long })).not.toHaveProperty('st/conc');
  });
});

describe('Zaubereipunkte am Bogen', () => {
  it('die Wiederherstellung hat ihre eigene Zeile mit einem Kästchen; Möglichkeiten mit Preis nennen den Rest', () => {
    const { p } = sheetOf(hero('sorcerer', 11));
    const rows = actionsView(p, [], CTX, 'all').sections.flatMap((s) => s.rows);
    const refill = rows.filter((r) => r.res?.some((x) => x.kind === 'refill' && x.target.label === 'Zaubereipunkte'));
    expect(refill).toHaveLength(1);
    expect(refill[0]!.page).toBe(cls('sorcerer/sorcerous-restoration'));
    expect(refill[0]!.uses?.max).toBe(1);
    expect(rows.find((r) => r.res?.some((x) => x.kind === 'convert'))).toBeDefined();
    // Die eigene Nutzung steht nur einmal da.
    expect(rows.filter((r) => r.uses?.path === refill[0]!.uses!.path)).toHaveLength(1);
  });
});

describe('Zauberwahl über mehrere Klassenlisten', () => {
  const casting = cls('bard/spellcasting');
  const patched = (from: Record<string, unknown>, id = 'prepared'): RulesLookup =>
    rulesLookup(
      pages.map((p): RulesPage => {
        if (p.id !== casting) return p;
        return {
          ...p,
          rules: p.rules.map((r) => {
            if (r.rule.variant !== 'feature') return r;
            const base = r.rule.choices.find((c) => c.id === 'prepared')!;
            const next = { ...base, id, ...(id === 'prepared' ? {} : { label: 'Fremde Lieder', count: 2 }), from: { ...base.from, ...from } };
            const choices = id === 'prepared' ? r.rule.choices.map((c) => (c.id === id ? next : c)) : [...r.rule.choices, next];
            // Durch das Lesen wie aus einem gespeicherten Paket.
            return { ...r, rule: reviveRuleBlock(JSON.parse(JSON.stringify({ ...r.rule, choices })))! };
          }),
        };
      }),
    );
  const ids = (rules: RulesLookup, level: number, key = cls('bard')) => spellGroups(sheetOf(hero('bard', level), rules).d, rules).find((g) => g.key === key)!.spells!;

  it('weitere Listen gelten ab ihrer Stufe', () => {
    const rules = patched({ alsoClasses: [cls('cleric'), cls('wizard')], alsoFrom: 10 });
    const has = (lv: number) => ids(rules, lv).options.some((o) => o.id === spell('fireball'));
    expect(has(9)).toBe(false);
    expect(has(10)).toBe(true);
  });

  it('immer vorbereitete Wahl: eigene Gruppe, zählt nicht zum Kontingent, Attribut der Klasse', () => {
    const rules = patched({ classPage: cls('cleric'), alsoClasses: [cls('wizard')], alsoFrom: undefined, always: true, minLevel: 0 }, 'extra');
    const e = hero('bard', 6);
    const g = spellGroups(sheetOf(e, rules).d, rules).find((x) => x.key === `${cls('bard')}|extra`)!;
    expect(g).toMatchObject({ title: 'Fremde Lieder', maxGrade: 3, always: [], ability: 'cha' });
    expect(g.spells).toMatchObject({ total: 2, picked: 0 });
    expect(g.spells!.options.find((o) => o.id === spell('fireball'))?.reachable).toBe(true);
    expect(g.spells!.options.find((o) => o.id === spell('wish'))?.reachable).toBe(false);
    const picked = sheetOf(apply(e, spellToggleChanges(g.spells!, spell('fireball'))), rules);
    expect(rowOf(picked.p, 'fireball')).toMatchObject({ mode: 'always', save: 'SG 14 Cha'.replace('Cha', 'Ges') });
    expect(spellGroups(picked.d, rules).find((x) => x.key === cls('bard'))!.spells!.picked).toBe(0);
  });

  it('Antippen nimmt die Wahl, die den Zauber anbietet', () => {
    const q = ids(SRD, 1);
    const c = q.choices[0]!;
    const other = { ...c, path: 'choice/x/y/1', level: 0, missing: 1, picked: [], options: [] };
    expect(Object.keys(spellToggleChanges({ choices: [other, c] }, q.options[0]!.id))).toEqual([c.path]);
  });
});

it('die Pfade der TP stimmen mit dem Feld des Bogens überein', () => {
  const { hp } = sheetOf(hero('wizard', 1));
  expect(Object.keys(damageChanges(hp!, 99))).toContain(P.value(hp!.field.id));
});
