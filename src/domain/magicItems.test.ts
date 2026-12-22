/**
 * Magische Gegenstände (Fundgruppe D1): Baustein 'item' am Gegenstand – wirkt nur angelegt bzw. angelegt und
 * eingestimmt, RK, Rettungswürfe, Attribut auf Wert, magische Waffe mit Grundwaffe und Wahl +1/+2/+3, magische Rüstung
 * mit Grundrüstung, Ladungen. Alles erfunden (öffentliches Repository): keine Buchtexte.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, P, removeItemEntries, reviveEntries, viewOf, type CharEntries } from './charDoc';
import { chooseClassChanges, choiceChanges, deriveCharacter, openChoices, sheetDerived } from './character';
import type { CharacterFieldSet } from './playerProtocol';
import { emptyRule, reviveRuleBlock, type RuleBlock } from './ruleBlocks';
import { effectText, emptyEffect, ruleSummary } from './ruleForm';
import { rulesLookup, type RulesPage } from './rulesPackage';
import { sheetModel, stampChanges, type CharChanges } from './sheet';
import { addFromRulesChanges, itemBaseCandidates, itemBaseChanges, sheetPlay } from './sheetPlay';
import type { SrdStructure } from './srdFormat';
import { srdStatField } from './srdImport';
import { FULL_WORLD, WAECHTER } from './__fixtures__/rulesWorld';

const page = (p: Partial<RulesPage> & Pick<RulesPage, 'id' | 'title'>): RulesPage => ({ icon: 'file', parentId: null, order: 0, area: 'items', kindIds: [], rules: [], levels: null, ...p });
const item = (id: string, title: string, r: Omit<Extract<RuleBlock, { variant: 'item' }>, 'variant'>, extra: Partial<RulesPage> = {}): RulesPage =>
  page({ id, title, item: { kind: 'magic', attunement: r.needs === 'attuned' }, rules: [{ id: `${id}-rule`, rule: { variant: 'item', ...r } }], ...extra });

const REIF = 'tw-reif-der-wacht';
const HALSBAND = 'tw-halsband-der-zaehigkeit';
const KLINGE = 'tw-klinge-der-probe';
const PANZER = 'tw-panzer-der-probe';
const STAB = 'tw-stab-der-funken';
const RUTE = 'tw-rute-der-glut';
const PANZER3 = 'tw-panzer-der-probe-3';
const PLATTE = 'tw-platte-der-probe';
const SCHILD1 = 'tw-schild-der-probe-1';
const SCHILD2 = 'tw-schild-der-probe-2';
const UMHANG = 'tw-umhang-der-wacht';
const WICKEL = 'tw-wickel-der-ruhe';
const GURT = 'tw-gurt-der-ruhe';
const ZEPTER = 'tw-zepter-des-frosts';
const bonusChoice = {
  id: 'bonus',
  label: 'Bonus',
  count: 1,
  from: { from: 'list' as const, options: [1, 2, 3].map((n) => ({ id: `p${n}`, label: `+${n}`, effects: [{ t: 'itemWeapon' as const, attack: n, damage: n }] })) },
};
const EXTRA: RulesPage[] = [
  item(REIF, 'Reif der Wacht', { needs: 'attuned', base: null, choices: [], effects: [{ t: 'acBonus', amount: 1 }, { t: 'saveBonus', abilities: 'all', amount: 1 }] }),
  item(HALSBAND, 'Halsband der Zähigkeit', { needs: 'attuned', base: null, choices: [], effects: [{ t: 'abilitySet', ability: 'con', score: 19 }] }),
  item(KLINGE, 'Klinge der Probe', { needs: 'equipped', base: { pick: 'weapon' }, choices: [bonusChoice], effects: [] }),
  item(PANZER, 'Panzer der Probe', { needs: 'equipped', base: { page: 'tw-srd-kettenpanzer' }, choices: [], effects: [{ t: 'acBonus', amount: 1 }] }),
  item(STAB, 'Stab der Funken', { needs: 'carried', base: null, choices: [], effects: [{ t: 'uses', id: 'charges', label: 'Ladungen', count: 7, rest: 'long', regain: '1W6+1' }, { t: 'spell', spell: 'tw-funkenwurf', mode: 'known', uses: 'charges' }] }),
  item(RUTE, 'Rute der Glut', { needs: 'carried', base: null, choices: [], effects: [{ t: 'uses', id: 'charges', label: 'Ladungen', count: 3, rest: 'long' }] }),
  item(PANZER3, 'Kette +3', { needs: 'equipped', base: { page: 'tw-srd-kettenpanzer' }, choices: [], effects: [{ t: 'acBonus', amount: 3 }] }),
  page({ id: PLATTE, title: 'Platte der Probe', item: { kind: 'armor', armor: { type: 'heavy', base: 18, dexMax: 0 } } }),
  item(SCHILD1, 'Schild +1', { needs: 'equipped', base: { page: 'tw-srd-schild' }, choices: [], effects: [{ t: 'acBonus', amount: 1 }] }),
  item(SCHILD2, 'Schild +2', { needs: 'equipped', base: { page: 'tw-srd-schild' }, choices: [], effects: [{ t: 'acBonus', amount: 2 }] }),
  item(UMHANG, 'Umhang der Wacht', { needs: 'attuned', base: null, choices: [], effects: [{ t: 'acBonus', amount: 1 }] }),
  item(WICKEL, 'Wickel der Ruhe', { needs: 'attuned', base: null, choices: [], effects: [{ t: 'acBonusUnarmored', amount: 2 }] }),
  item(GURT, 'Gurt der Ruhe', { needs: 'equipped', base: null, choices: [], effects: [{ t: 'acBonusUnarmored', amount: 1, shieldOk: true }] }),
  page({ id: 'tw-frostlicht', title: 'Frostlicht', area: 'spells', spell: { level: 2, classes: [], save: 'dex' } }),
  page({ id: 'tw-glutpfeil', title: 'Glutpfeil', area: 'spells', spell: { level: 1, classes: [], attack: 'ranged' } }),
  item(ZEPTER, 'Zepter des Frosts', { needs: 'carried', base: null, choices: [], effects: [
    { t: 'spell', spell: 'tw-frostlicht', mode: 'known' }, { t: 'spellDc', spell: 'tw-frostlicht', dc: 15 },
    { t: 'spell', spell: 'tw-glutpfeil', mode: 'known' }, { t: 'spellDc', spell: 'tw-glutpfeil', attack: 7 },
  ] }),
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
const scores: CharChanges = { [B.abilityBase('str')]: 14, [B.abilityBase('dex')]: 12, [B.abilityBase('con')]: 12, [B.abilityBase('int')]: 10, [B.abilityBase('wis')]: 10, [B.abilityBase('cha')]: 10 };
const guard = (): CharEntries => apply({}, chooseClassChanges({}, WAECHTER), scores);
const give = (id: string, ref: string, name: string, more: CharChanges = {}): CharChanges => ({ [P.item(id, 'ref')]: ref, [P.item(id, 'name')]: name, [P.item(id, 'qty')]: 1, ...more });
const sheetOf = (e: CharEntries) => {
  const d = deriveCharacter(rules, e);
  const sd = sheetDerived(SET.fields, d, rules);
  const m = sheetModel(SET, e, sd);
  return { d, sd, m, p: sheetPlay({ model: m, entries: e, derived: sd, rules }) };
};
const save = (s: ReturnType<typeof sheetOf>, k: string) => s.m.abilities.find((a) => a.key === k)?.save;

describe('Baustein „Gegenstand“', () => {
  it('hin und zurück; unbekannte Felder bleiben unter rest.extra; leere Vorgabe', () => {
    const r: RuleBlock = { variant: 'item', needs: 'attuned', base: { pick: 'armor' }, choices: [bonusChoice], effects: [{ t: 'saveBonus', abilities: ['str', 'con'], amount: 2 }, { t: 'abilitySet', ability: 'str', score: 21 }, { t: 'itemWeapon', attack: 1, damage: 2 }] };
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(r)))).toEqual(r);
    const later = reviveRuleBlock({ ...r, glow: 'blau' });
    expect(later?.rest?.extra).toEqual({ glow: 'blau' });
    expect(reviveRuleBlock({ variant: 'item' })).toEqual(emptyRule('item'));
    expect(reviveRuleBlock({ variant: 'item', needs: 'gefühlt', base: { pick: 'hut' } })).toEqual(emptyRule('item'));
    // Unlesbare neue Wirkung bleibt unter rest.effects.
    expect(reviveRuleBlock({ variant: 'item', effects: [{ t: 'abilitySet', ability: 'con' }] })?.rest?.effects).toEqual([{ t: 'abilitySet', ability: 'con' }]);
    for (const k of ['saveBonus', 'abilitySet', 'itemWeapon'] as const) expect(reviveRuleBlock({ variant: 'feature', effects: [emptyEffect(k)] })?.effects).toEqual([emptyEffect(k)]);
  });

  it('Kurzzeilen im Formular', () => {
    expect(effectText({ t: 'saveBonus', abilities: 'all', amount: 1 })).toBe('Rettungswürfe +1');
    expect(effectText({ t: 'abilitySet', ability: 'con', score: 19 })).toBe('Kon wird 19');
    expect(effectText({ t: 'itemWeapon', attack: 2, damage: 2 })).toBe('Waffe +2');
    expect(effectText({ t: 'uses', id: 'c', label: 'Ladungen', count: 7, rest: 'long', regain: '1W6+1' })).toBe('Ladungen: 7 / Lange Rast (1W6+1 zurück)');
    const reif = rules.page(REIF)!.rules[0]!.rule;
    expect(ruleSummary(reif)).toBe('Gegenstand · angelegt und eingestimmt · RK +1 · Rettungswürfe +1');
    expect(ruleSummary(rules.page(KLINGE)!.rules[0]!.rule)).toBe('Gegenstand · angelegt · Waffe wählbar · 1 Wahl');
  });
});

describe('Ableitung: Gegenstände wirken', () => {
  it('Reif: nicht angelegt nichts; angelegt ohne Einstimmung nur ein Hinweis; angelegt und eingestimmt RK +1 und alle Rettungswürfe +1', () => {
    const base = sheetOf(guard());
    const ac0 = base.d.values.ac as number;
    const str0 = save(base, 'str')?.text;
    let e = apply(guard(), give('r', REIF, 'Reif der Wacht'));
    let s = sheetOf(e);
    expect(s.d.values.ac).toBe(ac0);
    expect(s.d.items[0]).toMatchObject({ item: 'r', active: false, summary: 'RK +1 · Rettungswürfe +1', hint: null });
    e = apply(e, { [P.item('r', 'eq')]: true });
    s = sheetOf(e);
    expect(s.d.values.ac).toBe(ac0);
    expect(s.d.items[0]?.hint).toBe('angelegt, wirkt erst eingestimmt');
    expect(s.p.inventory.rows[0]?.effect).toMatchObject({ active: false, hint: 'angelegt, wirkt erst eingestimmt' });
    e = apply(e, { [P.item('r', 'att')]: true });
    s = sheetOf(e);
    expect(s.d.values.ac).toBe(ac0 + 1);
    expect(s.d.items[0]?.active).toBe(true);
    const n = (x: string | undefined) => Number((x ?? '').replace('−', '-').replace('+', ''));
    expect(n(save(s, 'str')?.text)).toBe(n(str0) + 1);
    expect(save(s, 'str')?.hint).toContain('Reif der Wacht +1');
    expect(n(save(s, 'cha')?.text)).toBe(n(save(base, 'cha')?.text) + 1);
    // Eingestimmt, aber abgelegt: wirkt nicht, Hinweis.
    const off = sheetOf(apply(e, { [P.item('r', 'eq')]: null }));
    expect(off.d.values.ac).toBe(ac0);
    expect(off.d.items[0]?.hint).toBe('eingestimmt, aber nicht angelegt – wirkt erst angelegt');
    // Entfernt (Grabsteine): wie vorher.
    const gone = mergeEntries(e, removeItemEntries(e, 'r', { at: ++t, n: 0, by: 'g' })).merged;
    expect(sheetOf(gone).d.values.ac).toBe(ac0);
    expect(sheetOf(gone).d.items).toEqual([]);
    // Neu geladen (JSON): gleiches Ergebnis.
    expect(sheetOf(reviveEntries(JSON.parse(JSON.stringify(e)))!).d.values.ac).toBe(ac0 + 1);
  });

  it('Halsband: Konstitution wird 19 (zählt für TP), höhere Werte bleiben', () => {
    const e = apply(guard(), give('h', HALSBAND, 'Halsband', { [P.item('h', 'eq')]: true, [P.item('h', 'att')]: true }));
    const before = deriveCharacter(rules, guard());
    const d = deriveCharacter(rules, e);
    expect(d.abilities.con.total).toBe(19);
    expect(d.abilities.con.set).toEqual({ score: 19, title: 'Halsband' });
    expect(d.values.con).toBe(19);
    expect(d.hp.max).toBe(before.hp.max + 3); // Mod +1 → +4 auf Stufe 1
    const strong = apply(e, { [B.abilityBase('con')]: 20 });
    expect(deriveCharacter(rules, strong).abilities.con.total).toBe(20);
    expect(deriveCharacter(rules, strong).abilities.con.set).toBeUndefined();
  });

  it('vier eingestimmte Gegenstände wirken alle, das Inventar nennt die Grenze', () => {
    let e = guard();
    for (const [id, ref] of [['a', REIF], ['b', UMHANG], ['c', HALSBAND], ['d', STAB]] as const) e = apply(e, give(id, ref, `Ding ${id}`, { [P.item(id, 'eq')]: true, [P.item(id, 'att')]: true }));
    const s = sheetOf(e);
    expect(s.d.values.ac).toBe((sheetOf(guard()).d.values.ac as number) + 2);
    expect(s.d.abilities.con.total).toBe(19);
    expect(s.p.inventory.hints).toContain('Eingestimmt auf 4 Gegenstände – höchstens 3.');
  });

  it('Klinge: ohne Grundwaffe ein Hinweis; mit Grundwaffe Werte der Waffe und +2 auf Treffer und Schaden; Wahl zählt nicht im Bau', () => {
    let e = apply(guard(), give('k', KLINGE, 'Klinge der Probe', { [P.item('k', 'eq')]: true }));
    let s = sheetOf(e);
    expect(s.d.items[0]?.hint).toBe('Grundwaffe wählen');
    expect(s.p.combat.attacks.find((a) => a.itemId === 'k')?.hints).toEqual(['Grundwaffe wählen']);
    expect(s.d.items[0]?.choices.map((c) => c.path)).toEqual([P.itemPick('k', 'bonus')]);
    expect(openChoices(s.d).some((c) => c.path.startsWith('inv/'))).toBe(false);
    const plain = sheetOf(apply(guard(), give('x', 'tw-srd-langklinge', 'Langklinge', { [P.item('x', 'eq')]: true }))).p.combat.attacks.find((a) => a.itemId === 'x')!;
    e = apply(e, { [P.item('k', 'base')]: 'tw-srd-langklinge' }, choiceChanges(P.itemPick('k', 'bonus'), ['p2']));
    s = sheetOf(e);
    const row = s.p.combat.attacks.find((a) => a.itemId === 'k')!;
    expect(row.name).toBe('Klinge der Probe');
    expect(row.page).toBe(KLINGE);
    const n = (x: string | null) => Number((x ?? '').replace('−', '-').replace('+', ''));
    expect(n(row.toHit)).toBe(n(plain.toHit) + 2);
    expect(row.damage).not.toBe(plain.damage);
    expect(s.d.items[0]).toMatchObject({ base: 'tw-srd-langklinge', weapon: { attack: 2, damage: 2 }, summary: 'Waffe +2', hint: null });
    expect(viewOf(e).inventory[0]?.picks).toEqual({ bonus: ['p2'] });
  });

  it('Grundwaffe im Inventar wählen: nur Waffen zur Auswahl, Zurücksetzen macht sie wieder offen', () => {
    const weapons = itemBaseCandidates(rules, 'weapon');
    expect(weapons.map((w) => w.id)).toContain('tw-srd-langklinge');
    expect(weapons.every((w) => rules.page(w.id)?.item?.weapon !== undefined)).toBe(true);
    expect(itemBaseCandidates(rules, 'armor').every((w) => rules.page(w.id)?.item?.armor !== undefined && rules.page(w.id)?.item?.armor?.type !== 'shield')).toBe(true);
    expect(itemBaseCandidates(null, 'weapon')).toEqual([]);
    let e = apply(guard(), give('k', KLINGE, 'Klinge der Probe', { [P.item('k', 'eq')]: true }), itemBaseChanges('k', 'tw-srd-langklinge'));
    expect(sheetOf(e).d.items[0]?.base).toBe('tw-srd-langklinge');
    e = apply(e, itemBaseChanges('k', null));
    expect(sheetOf(e).d.items[0]?.hint).toBe('Grundwaffe wählen');
  });

  it('Waffenbonus ohne Grundwaffe im Baustein: die Grundwaffe bleibt wählbar statt ohne Angriff', () => {
    const RUTE2 = 'tw-rute-der-schlaege';
    const more = rulesLookup([...FULL_WORLD, item(RUTE2, 'Rute der Schläge', { needs: 'equipped', base: null, choices: [], effects: [{ t: 'itemWeapon', attack: 1, damage: 1 }] })]);
    const e = apply(guard(), give('r', RUTE2, 'Rute der Schläge', { [P.item('r', 'eq')]: true }));
    expect(deriveCharacter(more, e).items[0]).toMatchObject({ baseKind: 'weapon', base: null, hint: 'Grundwaffe wählen' });
    expect(deriveCharacter(more, apply(e, itemBaseChanges('r', 'tw-srd-langklinge'))).items[0]).toMatchObject({ base: 'tw-srd-langklinge', hint: null });
  });

  it('Panzer: RK seiner Grundrüstung + 1, im Inventar mit RK-Angabe', () => {
    const e = apply(guard(), give('p', PANZER, 'Panzer der Probe', { [P.item('p', 'eq')]: true }));
    const s = sheetOf(e);
    expect(s.d.values.ac).toBe(17); // Kettenpanzer 16 + 1
    expect(s.p.inventory.rows[0]?.armorText).toBe('RK 16');
  });

  it('RK-Bonus ohne Rüstung: zählt ohne Rüstung und Schild, mit Schild nur wenn erlaubt, mit Rüstung nie', () => {
    const ac0 = sheetOf(guard()).d.values.ac as number;
    const on = { [P.item('w', 'eq')]: true, [P.item('w', 'att')]: true };
    expect(sheetOf(apply(guard(), give('w', WICKEL, 'Wickel', on))).d.values.ac).toBe(ac0 + 2);
    const shield = give('s', 'tw-srd-schild', 'Schild', { [P.item('s', 'eq')]: true });
    expect(sheetOf(apply(guard(), give('w', WICKEL, 'Wickel', on), shield)).d.values.ac).toBe(ac0 + 2);
    expect(sheetOf(apply(guard(), give('g', GURT, 'Gurt', { [P.item('g', 'eq')]: true }), shield)).d.values.ac).toBe(ac0 + 2 + 1);
    expect(sheetOf(apply(guard(), give('w', WICKEL, 'Wickel', on), give('k', 'tw-srd-kettenpanzer', 'Kette', { [P.item('k', 'eq')]: true }))).d.values.ac).toBe(16);
  });

  it('Feste SG und fester Angriff eines Gegenstands gehen vor den Werten der Figur', () => {
    const s = sheetOf(apply(guard(), give('z', ZEPTER, 'Zepter')));
    expect(s.d.spells.find((x) => x.page === 'tw-frostlicht')).toMatchObject({ dc: 15 });
    const rows = s.p.spells.levels.flatMap((l) => l.spells);
    expect(rows.find((x) => x.page === 'tw-frostlicht')?.save).toBe('SG 15 Ges');
    expect(rows.find((x) => x.page === 'tw-glutpfeil')?.toHit).toBe('+7');
  });

  it('Stab: Ladungen als Nutzung, im Besitz genügt', () => {
    const e = apply(guard(), give('s', STAB, 'Stab der Funken'));
    const s = sheetOf(e);
    expect(s.d.play.uses.find((u) => u.id === 'charges')).toMatchObject({ max: 7, rest: 'long', label: 'Ladungen' });
  });

  it('Ladungen je Exemplar: zwei verschiedene Gegenstände und zwei gleiche Stäbe haben je einen eigenen Zähler', () => {
    const e = apply(guard(), give('s', STAB, 'Stab der Funken'), give('r', RUTE, 'Rute der Glut'), give('s2', STAB, 'Stab der Funken'));
    const s = sheetOf(e);
    const charges = s.d.play.uses.filter((u) => u.label === 'Ladungen');
    // Erstes Exemplar behält den alten Pfad (gespeicherte Stände bleiben), das zweite zählt unter seiner Kennung.
    expect(charges.map((u) => [u.source, u.id, u.max])).toEqual([[STAB, 'charges', 7], [RUTE, 'charges', 3], [STAB, 's2-charges', 7]]);
    const trackers = s.p.trackers.filter((t) => t.label === 'Ladungen');
    expect(trackers.map((t) => [t.path, t.max])).toEqual([[`use/${STAB}/charges`, 7], [`use/${RUTE}/charges`, 3], [`use/${STAB}/s2-charges`, 7]]);
    // Verbrauch am einen Stab ändert die anderen nicht.
    const used = sheetOf(apply(e, { [`use/${STAB}/charges`]: 2 }));
    expect(used.p.trackers.filter((t) => t.label === 'Ladungen').map((t) => t.used)).toEqual([2, 0, 0]);
    // Der Zauber aus dem Stab zeigt den Zähler seines Exemplars (eine Zeile je Zauber, beide Stäbe zur Wahl).
    expect(s.d.spells.filter((x) => x.page === 'tw-funkenwurf').map((x) => x.usesId)).toEqual([`${STAB}@s#charges`, `${STAB}@s2#charges`]);
    expect(s.p.spells.levels.flatMap((l) => l.spells).find((x) => x.page === 'tw-funkenwurf')?.uses?.path).toBe(`use/${STAB}/charges`);
  });

  it('mehrere Rüstungen und Schilde: gezählt wird die beste samt ihrem eigenen Bonus, Boni der anderen gelten nicht', () => {
    let e = apply(guard(), give('k', PANZER3, 'Kette +3', { [P.item('k', 'eq')]: true }));
    expect(sheetOf(e).d.values.ac).toBe(19);
    e = apply(e, give('p', PLATTE, 'Platte der Probe', { [P.item('p', 'eq')]: true }));
    const d = sheetOf(e).d;
    expect(d.values.ac).toBe(19);
    expect(d.hints).toContain('Mehrere Rüstungen angelegt (Kette +3, Platte der Probe) – gezählt wird Kette +3; getragen werden kann nur eine.');
    const shields = apply(guard(), give('a', SCHILD1, 'Schild +1', { [P.item('a', 'eq')]: true }), give('b', SCHILD2, 'Schild +2', { [P.item('b', 'eq')]: true }));
    const base = sheetOf(guard()).d.values.ac as number;
    expect(sheetOf(shields).d.values.ac).toBe(base + 2 + 2);
  });

  it('zwei gleiche Gegenstände: Wirkungen gelten nur einmal, ein Hinweis nennt das zweite Exemplar', () => {
    const base = sheetOf(guard());
    const e = apply(guard(), give('a', REIF, 'Reif der Wacht', { [P.item('a', 'eq')]: true, [P.item('a', 'att')]: true }), give('b', REIF, 'Reif der Wacht', { [P.item('b', 'eq')]: true, [P.item('b', 'att')]: true }));
    const s = sheetOf(e);
    expect(s.d.values.ac).toBe((base.d.values.ac as number) + 1);
    expect(s.d.play.saveBonuses).toHaveLength(1);
    const n = (x: string | undefined) => Number((x ?? '').replace('−', '-').replace('+', ''));
    expect(n(save(s, 'str')?.text)).toBe(n(save(base, 'str')?.text) + 1);
    expect(s.d.hints).toContain('Reif der Wacht: weiteres Exemplar von Reif der Wacht – seine Wirkungen gelten nicht doppelt (gleichnamige Wirkungen zählen nur einmal).');
  });

  it('zwei Spielarten derselben Seite wirken beide, zweimal dieselbe nur einmal', () => {
    const STEIN = 'tw-stein-der-kreise';
    const own = rulesLookup([...FULL_WORLD, item(STEIN, 'Stein der Kreise', { needs: 'attuned', base: null, effects: [], choices: [{ id: 'kind', label: 'Art', count: 1, from: { from: 'list', options: [
      { id: 'v1', label: 'Wall', effects: [{ t: 'acBonus', amount: 1 }] }, { id: 'v2', label: 'Kraft', effects: [{ t: 'ability', ability: 'str', amount: 2, max: 20 }] },
    ] } }] })]);
    const stone = (id: string, kind: string) => give(id, STEIN, 'Stein der Kreise', { [P.item(id, 'eq')]: true, [P.item(id, 'att')]: true, [P.itemPick(id, 'kind')]: [kind] });
    const of = (...all: CharChanges[]) => deriveCharacter(own, apply(guard(), ...all));
    const none = of();
    const str = (d: ReturnType<typeof of>) => d.abilities.str.total ?? 0;
    const ac = (d: ReturnType<typeof of>) => d.values.ac as number;
    const both = of(stone('a', 'v1'), stone('b', 'v2'));
    expect([ac(both) - ac(none), str(both) - str(none)]).toEqual([1, 2]);
    const twice = of(stone('a', 'v2'), stone('b', 'v2'));
    expect(str(twice) - str(none)).toBe(2);
    expect(twice.hints.join()).toContain('gelten nicht doppelt');
    expect(twice.items.map((x) => x.double ?? false)).toEqual([false, true]);
    expect(both.items.some((x) => x.double)).toBe(false);
  });

  it('gleicher Gegenstand über Startausrüstung oder später hinzugefügt: gleiche Ableitung', () => {
    const added = apply(guard(), addFromRulesChanges('n1', { id: REIF, title: 'Reif der Wacht' }), { [P.item('n1', 'eq')]: true, [P.item('n1', 'att')]: true });
    const direct = apply(guard(), give('n1', REIF, 'Reif der Wacht', { [P.item('n1', 'eq')]: true, [P.item('n1', 'att')]: true }));
    expect(deriveCharacter(rules, added).values.ac).toBe(deriveCharacter(rules, direct).values.ac);
  });

  it('ohne Gegenstandsbausteine bleibt alles wie bisher', () => {
    const e = apply(guard(), give('x', 'tw-srd-langklinge', 'Langklinge', { [P.item('x', 'eq')]: true }));
    const d = deriveCharacter(rulesLookup(FULL_WORLD), e);
    expect(d.items).toEqual([]);
    expect(deriveCharacter(rules, e).values).toEqual(d.values);
  });
});
