/**
 * „Läuft gerade“ (domain/running) mit dem echten SRD-Schnappschuss: Einschalten durch Einsetzen und Wirken, Rechnen, solange
 * es läuft, Beenden von Hand, mit der Konzentration, bei Rast und mit 0 TP; Zusatzwürfel und selbst gewählter Vorteil.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { choiceChanges, deriveCharacter, sheetDerived, type Derived } from './character';
import { isCharPath, mergeEntries, P, type CharEntries } from './charDoc';
import { revertChanges } from './entryDraft';
import { withRuleHpFollow } from './levelUp';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveEffect, type Effect } from './ruleBlocks';
import { effectText, emptyEffect, EFFECT_TYPES } from './ruleForm';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesPage } from './rulesPackage';
import {
  attackRunEnds, durationMinutes, endRunChanges, endsWithRest, otherRunChanges, otherSpellRuns, readRun, RUN, runMeChanges, runPickChanges, runValue, spellMinutes, spellWhiles, startRunChanges,
} from './running';
import { rollMode, sheetModel, stampChanges, withOwnWay, type CharChanges, type SheetModel } from './sheet';
import { actionsView, castChanges, castOptions, ownEntries, playCtx } from './sheetActions';
import { concentrateChanges, longRestChanges, PLAY, rollD20, settledChanges, sheetPlay, shortRestChanges, type AttackRow, type SheetPlay } from './sheetPlay';
import { optionUsePlan } from './sheetResources';
import { abilityRollMode, concentrationRollMode, damageWithCheck, passiveValues, saveRollMode, skillRollMode } from './sheetRolls';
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

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);

type Scores = Partial<Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>>;
/** Figur aus Klassen („monk: 5“), Attributen und Wahlen (Kennung der Wahl → gewählt, der Reihe nach verteilt). */
function hero(classes: Record<string, number>, scores: Scores, picks: Record<string, string[]> = {}, more: CharChanges = {}): CharEntries {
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
    for (const c of deriveCharacter(SRD, e).choices) {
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
function sheet(e: CharEntries): SheetPlay & { d: Derived; m: SheetModel } {
  const d = deriveCharacter(SRD, e);
  const sd = sheetDerived(SET.fields, d, SRD);
  const m = sheetModel(SET, e, sd);
  return { ...sheetPlay({ model: m, entries: e, derived: sd, rules: SRD }), d, m };
}
const attack = (p: SheetPlay, page: string): AttackRow => p.combat.attacks.find((x) => x.page === page && !x.rider)!;
/** Speichern wie am Bogen. */
function save(e: CharEntries, changes: CharChanges): CharEntries {
  const p = sheet(e);
  return apply(e, withRuleHpFollow(SRD, SET.fields, e, settledChanges(changes, e, p, p.m.hp)));
}
const use = (e: CharEntries, title: string): CharEntries => {
  const row = sheet(e).combat.actions.find((a) => a.title === title && a.run);
  if (!row) throw new Error(`Aktion ${title} fehlt: ${sheet(e).combat.actions.map((a) => a.title).join(', ')}`);
  return save(e, optionUsePlan(row).changes);
};
const cast = (e: CharEntries, k: string, level?: number, me = false): CharEntries => {
  const p = sheet(e);
  const row = p.spells.levels.flatMap((l) => l.spells).find((x) => x.page === spell(k))!;
  const opts = castOptions(p.spells, row);
  const opt = level === undefined ? opts[0]! : opts.find((o) => o.level === level)!;
  return save(e, castChanges(opt, { row, ownId: null }, me));
};
const other = (e: CharEntries, k: string, grade?: number, pick?: string): CharEntries => {
  const page = SRD.page(spell(k))!;
  let next = save(e, otherRunChanges(page.id, spellWhiles(page).map(({ w }) => ({ id: w.id })), grade ?? page.spell!.level));
  if (pick) next = save(next, runPickChanges(sheet(next).running![0]!.run, pick));
  return next;
};
const titles = (e: CharEntries): string[] => (sheet(e).running ?? []).map((r) => r.title);
const ability = (p: ReturnType<typeof sheet>, k: string) => p.m.abilities.find((a) => a.key === k)!;
const defenses = (p: SheetPlay): string[] => p.defenses.map((d) => `${d.kind}:${d.key}`);

describe('Läuft gerade – Eintrag', () => {
  it('Pfad, Lesen und Schreiben', () => {
    for (const p of SRD.all()) for (const { w } of spellWhiles(p)) expect(isCharPath(RUN.path(p.id, w.id))).toBe(true);
    expect([RUN.concentration, RUN.concGrade, RUN.concChecks].every(isCharPath)).toBe(true);
    expect(runValue({ me: true })).toBe(true);
    for (const x of [{ me: false, grade: 3 }, { me: true, pick: 'cold', other: true as const }]) expect(readRun(runValue(x))).toEqual(x);
    expect(readRun('quatsch')).toBeNull();
    expect(readRun(null)).toBeNull();
  });
  it('Dauer in Minuten und Rast', () => {
    expect(['1 Runde', 'Konzentration, bis zu 10 Minuten', '8 Stunden', '10 Tage', 'Unmittelbar', 'Bis der Zauber gebannt wird'].map(durationMinutes)).toEqual([1, 10, 480, 14400, null, Infinity]);
    expect([endsWithRest(60, 'short'), endsWithRest(480, 'short'), endsWithRest(480, 'long'), endsWithRest(1440, 'long')]).toEqual([true, false, true, false]);
    expect([1, 2, 3, 4, 5].map((g) => spellMinutes(SRD.page(spell('hex')), g))).toEqual([60, 240, 480, 480, 1440]);
  });
  it('jede neue Wirkungsart hat Text, Vorgabe und übersteht das Speichern', () => {
    const list: Effect[] = [
      { t: 'while', id: 'x', by: 'Los', minutes: 10, ends: 'incapacitated', noConcentration: true, pick: { what: 'weapon', group: 'melee' }, effects: [{ t: 'oneWeapon', attack: { ability: 'cha' }, min: 1 }] },
      { t: 'while', id: 'y', during: 'seite', hostile: true, effects: [{ t: 'acMin', value: 17 }, { t: 'speedFactor', factor: 2 }] },
      { t: 'hpMax', amount: 5, perGrade: true }, { t: 'attackMode', way: 'advantage', with: 'spell', classOnly: true }, { t: 'rollDie', on: ['attack'], dice: '1W4', minus: true },
      { t: 'condition', conditions: ['invisible'] }, { t: 'spellDuration', steps: [{ grade: 2, minutes: 240 }] }, { t: 'concentrationKeep', spell: 'z' },
    ];
    for (const e of list) {
      expect(reviveEffect(JSON.parse(JSON.stringify(e)))).toEqual(e);
      expect(effectText(e, (id) => id)).not.toBe('');
      expect(EFFECT_TYPES.some((x) => (typeof x === 'string' ? x : (x as { t?: string; key?: string }).t ?? (x as { key?: string }).key) === e.t)).toBe(true);
      expect(emptyEffect(e.t).t).toBe(e.t);
    }
  });
});

describe('Läuft gerade – Merkmale', () => {
  const barb = () => apply(hero({ 'barbarian/path-of-the-berserker': 6 }, { str: 18, dex: 14, con: 14 }), give(gear('greataxe')), give(gear('longbow')));

  it('Kampfrausch: Einsetzen verbraucht und rechnet, 0 TP beendet, Rückgängig stellt genau wieder her', () => {
    const e0 = barb();
    expect(attack(sheet(e0), gear('greataxe')).damage).toBe('1W12+4');
    const e = use(e0, 'Kampfrausch');
    const p = sheet(e);
    expect(titles(e)).toEqual(['Kampfrausch']);
    expect(p.trackers.find((x) => x.label === 'Kampfrausch')?.used).toBe(1);
    expect(attack(p, gear('greataxe')).damage).toBe('1W12+6');
    expect(attack(p, gear('longbow')).damage).toBe('1W8+2');
    expect(defenses(p)).toEqual(expect.arrayContaining(['resistance:slashing', 'resistance:piercing', 'resistance:bludgeoning', 'condition:charmed', 'condition:frightened']));
    expect(abilityRollMode(p, ability(p, 'str')).way).toBe('advantage');
    expect(saveRollMode(p, ability(p, 'str')).way).toBe('advantage');
    expect(skillRollMode(p, p.m.skills.find((s) => s.key === 'athletics')!).way).toBe('advantage');
    expect(abilityRollMode(p, ability(p, 'dex')).way).toBe('normal');
    expect(defenses(sheet(e0)).some((x) => x.startsWith('condition:'))).toBe(false);
    // Rückgängig aus den vollständigen Änderungen.
    const down = settledChanges({ [PLAY.condition('stunned')]: true }, e, p, p.m.hp);
    expect(down[RUN.path(cls('barbarian/rage'), 'rage')]).toBeNull();
    expect(titles(apply(e, down))).toEqual([]);
    expect(titles(apply(apply(e, down), revertChanges(e, down)))).toEqual(['Kampfrausch']);
    // Beenden und Rasten.
    expect(titles(save(e, endRunChanges(p.running![0]!.run, null)))).toEqual([]);
    expect(titles(save(e, shortRestChanges({ play: p, entries: e, hp: p.m.hp, spend: [], conMod: 0 } as never)))).toEqual([]);
  });

  it('Kampfrausch beendet die Konzentration', () => {
    const e = apply(barb(), { 'st/conc': spell('bless') });
    expect(sheet(use(e, 'Kampfrausch')).concentration).toBeNull();
  });

  it('Gefahrengespür: Vorteil, mit Festgesetzt aufgehoben, kampfunfähig nicht', () => {
    const e = barb();
    const way = (more: CharChanges = {}) => { const p = sheet(apply(e, more)); return saveRollMode(p, ability(p, 'dex')); };
    expect(way().way).toBe('advantage');
    expect(way({ [PLAY.condition('restrained')]: true })).toMatchObject({ way: 'normal', advantage: ['Gefahrengespür'], disadvantage: ['Festgesetzt'] });
    expect(way({ [PLAY.condition('incapacitated')]: true }).way).toBe('normal');
  });

  it('Rücksichtsloser Angriff nur mit Stärke, Zielsicher auf alles', () => {
    const p = sheet(use(barb(), 'Rücksichtsloser Angriff'));
    expect(attack(p, gear('greataxe')).roll?.way).toBe('advantage');
    expect(attack(p, gear('longbow')).roll?.way).toBe('normal');
    expect(p.running![0]!.when).not.toBe('');
    const r = sheet(use(apply(hero({ rogue: 5 }, { dex: 18 }), give(gear('longbow'))), 'Zielsicher'));
    expect(attack(r, gear('longbow')).roll?.way).toBe('advantage');
    expect(r.running![0]!.run.until).toBe('attack');
  });

  it('Intuitive Zauberei: SG +1 und Vorteil nur auf Zauberangriffe', () => {
    const e = use(apply(hero({ sorcerer: 6 }, { cha: 18 }, { cantrips: [spell('fire-bolt')] }), give(gear('dagger'))), 'Intuitive Zauberei');
    const p = sheet(e);
    expect(p.spells.casting[0]?.dc).toBe('16');
    expect(p.spells.levels[0]!.spells.find((x) => x.page === spell('fire-bolt'))?.roll?.way).toBe('advantage');
    expect(attack(p, gear('dagger')).roll?.way).toBe('normal');
  });

  it('Heilige Waffe: Charisma auf die gewählte Waffe, mindestens +1; Gegner verdammen nennt den SG', () => {
    const e0 = apply(hero({ 'paladin/oath-of-devotion': 9 }, { str: 16, cha: 18 }), give(gear('longsword')), give(gear('mace')));
    const e = use(e0, 'Heilige Waffe');
    const p = sheet(e);
    expect(p.trackers.find((x) => x.label === 'Göttliche Macht fokussieren')?.used).toBe(1);
    const pick = p.running![0]!.pick!;
    expect(pick.options).toHaveLength(2);
    expect(attack(p, gear('longsword')).toHit).toBe('+11');
    expect(attack(p, gear('mace')).toHit).toBe('+7');
    const mace = pick.options.find((o) => o.key !== pick.value)!;
    const p2 = sheet(save(e, runPickChanges(p.running![0]!.run, mace.key)));
    expect([attack(p2, gear('longsword')).toHit, attack(p2, gear('mace')).toHit]).toEqual(['+7', '+11']);
    const rows = p.combat.actions.filter((a) => a.title === 'Gegner verdammen');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.cost).toBe(1);
    const v = actionsView(p, ownEntries(e), playCtx(p.m), 'all');
    expect(JSON.stringify(v)).toContain('SG 16');
  });

  it('weitere Merkmale: Überlegene Verteidigung, Drachenflügel, Naturschleier, Jägerverteidigung mit Wahl', () => {
    expect(defenses(sheet(use(hero({ monk: 18 }, {}), 'Überlegene Verteidigung')))).toHaveLength(12);
    expect(sheet(use(hero({ 'sorcerer/draconic-sorcery': 14 }, { cha: 16 }), 'Drachenflügel')).d.speed.fly).toBe(18);
    expect(sheet(use(hero({ ranger: 14 }, { wis: 16 }), 'Naturschleier')).conditions.active).toEqual(['invisible']);
    const e = use(hero({ 'ranger/hunter': 15 }, {}), 'Verteidigung des überlegenen Jägers');
    expect(defenses(sheet(e))).toEqual([]);
    expect(defenses(sheet(save(e, runPickChanges(sheet(e).running![0]!.run, 'fire'))))).toEqual(['resistance:fire']);
  });

  it('Aura der Tapferkeit: Verängstigt bleibt sichtbar, rechnet aber nicht', () => {
    const p = sheet(apply(hero({ paladin: 10 }, {}), { [PLAY.condition('frightened')]: true }));
    expect(p.conditions.active).toEqual([]);
    expect(p.conditions.muted).toEqual({ frightened: 'Aura der Tapferkeit' });
  });
});

describe('Läuft gerade – Zauber', () => {
  const wiz = (lv = 5) => hero({ wizard: lv }, { dex: 14, int: 16 }, { prepared: [spell('mage-armor'), spell('shield'), spell('haste'), spell('invisibility')].slice(0, lv >= 5 ? 4 : 2) }, { [B.species]: srdPageId('srd-5.2.1:species:human') });

  it('Magierrüstung: nur mit „Auf mich“; Rüstung gibt einen Hinweis; Lange Rast beendet', () => {
    const e0 = wiz();
    expect(sheet(e0).m.singles.ac?.text).toBe('12');
    const ally = cast(e0, 'mage-armor');
    expect(sheet(ally).m.singles.ac?.text).toBe('12');
    expect(sheet(ally).running![0]).toMatchObject({ me: false, askMe: true });
    expect(sheet(save(ally, runMeChanges(sheet(ally).running![0]!.run, true))).m.singles.ac?.text).toBe('15');
    const e = cast(e0, 'mage-armor', undefined, true);
    expect(sheet(e).m.singles.ac?.text).toBe('15');
    const armored = sheet(apply(e, give(gear('leather-armor'))));
    expect(armored.d.hints.join()).toMatch(/Magierrüstung: gilt nicht mit angelegter Rüstung/);
    const p = sheet(e);
    expect(titles(save(e, shortRestChanges({ play: p, entries: e, hp: p.m.hp, spend: [], conMod: 0 } as never)))).toEqual(['Magierrüstung']);
    expect(titles(save(e, longRestChanges({ play: p, entries: e, hp: p.m.hp, death: { ok: 0, fail: 0, stable: false } } as never)))).toEqual([]);
  });

  it('Schild sofort auf sich, Hast mit der Konzentration und ihrem Ende', () => {
    let e = cast(wiz(), 'shield');
    expect(sheet(e).m.singles.ac?.text).toBe('17');
    e = cast(wiz(), 'haste', undefined, true);
    const p = sheet(e);
    expect(p.m.singles.ac?.text).toBe('14');
    expect(p.d.speed.walk).toBe(18);
    expect(saveRollMode(p, ability(p, 'dex')).way).toBe('advantage');
    const end = settledChanges({ 'st/conc': null }, e, p, p.m.hp);
    expect(titles(apply(e, end))).toEqual([]);
    expect(sheet(apply(apply(e, end), revertChanges(e, end))).m.singles.ac?.text).toBe('14');
    // Ein anderer Zauber mit Konzentration löst ihn ab; ein alter Rest ohne Konzentration rechnet nicht mit.
    expect(titles(cast(e, 'invisibility', undefined, true))).toEqual(['Unsichtbarkeit']);
    expect(sheet(apply(e, { 'st/conc': null })).m.singles.ac?.text).toBe('12');
  });

  it('von jemand anderem: hängt nicht an der eigenen Konzentration', () => {
    const e = other(cast(wiz(), 'haste', undefined, true), 'bless');
    expect(titles(save(e, { 'st/conc': null }))).toEqual(['Segnen']);
    const list = otherSpellRuns(SRD.all()).map((x) => x.page);
    expect(list).toEqual(expect.arrayContaining([spell('bless'), spell('bane'), spell('mage-armor')]));
    expect(list).not.toContain(spell('shield'));
    expect(list).not.toContain(spell('hex'));
  });

  it('Verwünschung: Zusatzschaden als Zeile, Dauer nach Grad, Kurze Rast', () => {
    const e0 = apply(hero({ warlock: 5 }, { cha: 16 }, { prepared: [spell('hex')] }), give(gear('dagger')));
    const e = cast(e0, 'hex');
    const p = sheet(e);
    expect(p.concentration).toMatchObject({ page: spell('hex'), long: true });
    expect(p.combat.attacks.find((x) => x.rider && x.name === 'Verwünschung')).toMatchObject({ damage: '1W6', damageType: expect.stringContaining('Nekrotisch') });
    expect(shortRestChanges({ play: p, entries: e, hp: p.m.hp, spend: [], conMod: 0 } as never)['st/conc']).toBeUndefined();
    // Ohne gemerkten Grad (ältere App) gilt die gedruckte Dauer.
    expect(sheet(apply(e0, { 'st/conc': spell('hex') })).concentration?.long).toBe(false);
    expect(concentrateChanges({ page: 'z', ownId: null }, 3)).toEqual({ 'st/conc': 'z', 'st/concgrade': { p: 'z', g: 3 } });
  });

  it('Unermüdlicher Jäger: Schaden verlangt für das Zeichen des Jägers keinen Rettungswurf', () => {
    const at = (lv: number, on: string) => { const p = sheet(apply(hero({ ranger: lv }, { con: 14 }), { 'st/conc': spell(on) })); return damageWithCheck(p, p.m.hp!, 12, {}); };
    expect(at(13, 'hunters-mark')).toEqual({});
    expect(at(12, 'hunters-mark')).toEqual({ 'st/concchecks': { id: spell('hunters-mark'), dcs: [10] } });
    expect(at(13, 'entangle')).not.toEqual({});
  });

  it('offene Rettungswürfe stehen in den Einträgen und verfallen mit der Konzentration', () => {
    const e = apply(cast(wiz(), 'haste'), { 'st/concchecks': { id: spell('haste'), dcs: [10, 14] } });
    expect(sheet(e).concentration?.checks).toEqual([10, 14]);
    const next = cast(e, 'invisibility');
    expect(sheet(next).concentration?.checks).toEqual([]);
    expect(next['st/concchecks']?.v).toBeNull();
  });

  it('Beistand hebt Höchstwert und aktuelle TP je Grad, das Ende nimmt sie wieder', () => {
    const e0 = apply(hero({ fighter: 5 }, { con: 14 }), { [P.value('srd521-field-hp')]: null });
    const max = sheet(e0).m.hp!.max!;
    const e = other(e0, 'aid', 3);
    expect(sheet(e).m.hp).toMatchObject({ max: max + 10, cur: max + 10 });
    expect(sheet(save(e, endRunChanges(sheet(e).running![0]!.run, null))).m.hp).toMatchObject({ max, cur: max });
  });

  const plain = () => apply(hero({ fighter: 5 }, { str: 16, dex: 14 }, {}, { [B.species]: srdPageId('srd-5.2.1:species:human') }), give(gear('longsword')));
  const facts = (k: string, pick?: string, grade?: number) => sheet(other(plain(), k, grade, pick));
  it('Rüstungsklasse, Bewegung, Sinne', () => {
    expect(['mage-armor', 'shield-of-faith', 'barkskin', 'haste', 'slow', 'warding-bond'].map((k) => facts(k).m.singles.ac?.text)).toEqual(['15', '14', '17', '14', '10', '13']);
    const speed = (k: string, mode: 'walk' | 'fly' | 'swim' | 'climb') => facts(k).d.speed[mode];
    expect([speed('longstrider', 'walk'), speed('haste', 'walk'), speed('slow', 'walk'), speed('fly', 'fly'), speed('spider-climb', 'climb'), speed('freedom-of-movement', 'swim'), speed('gaseous-form', 'fly')]).toEqual([12, 18, 4.5, 18, 9, 9, 3]);
    expect(facts('darkvision').d.senses.find((x) => x.sense === 'darkvision')?.meters).toBe(45);
    expect(facts('true-seeing').d.senses.find((x) => x.sense === 'truesight')?.meters).toBe(36);
  });
  it('Resistenzen, Immunitäten, Zustände', () => {
    expect(defenses(facts('stoneskin')).sort()).toEqual(['resistance:bludgeoning', 'resistance:piercing', 'resistance:slashing']);
    expect(defenses(facts('protection-from-energy', 'cold'))).toEqual(['resistance:cold']);
    expect(defenses(facts('protection-from-energy'))).toEqual([]);
    expect(defenses(facts('mind-blank')).sort()).toEqual(['condition:charmed', 'immunity:psychic']);
    expect(defenses(facts('heroism'))).toEqual(['condition:frightened']);
    expect(facts('greater-invisibility').conditions).toMatchObject({ active: ['invisible'], byRun: { invisible: 'Mächtige Unsichtbarkeit' } });
    expect(attack(facts('greater-invisibility'), gear('longsword')).roll?.way).toBe('advantage');
  });
  it('Würfe: Segnen, Verderben, Göttliche Führung, Attribut verbessern, Voraussicht', () => {
    const dice = (p: SheetPlay, row: { roll?: { dice?: { dice: string; minus?: true }[] } }) => (void p, row.roll?.dice?.map((d) => `${d.minus ? '-' : '+'}${d.dice}`));
    const b = facts('bless');
    expect(dice(b, attack(b, gear('longsword')))).toEqual(['+1W4']);
    expect(saveRollMode(b, ability(b, 'wis')).dice).toEqual([{ dice: '1W4', source: 'Segnen' }]);
    expect(concentrationRollMode(b, ability(b, 'con')).dice).toHaveLength(1);
    expect(abilityRollMode(b, ability(b, 'wis')).dice).toBeUndefined();
    const c = facts('bane');
    expect(dice(c, attack(c, gear('longsword')))).toEqual(['-1W4']);
    const g = facts('guidance', 'stealth');
    const skill = (p: ReturnType<typeof sheet>, k: string) => skillRollMode(p, p.m.skills.find((s) => s.key === k)!);
    expect([skill(g, 'stealth').dice?.length, skill(g, 'arcana').dice?.length]).toEqual([1, undefined]);
    const a = facts('enhance-ability', 'wis');
    expect([abilityRollMode(a, ability(a, 'wis')).way, abilityRollMode(a, ability(a, 'int')).way, skill(a, 'perception').way]).toEqual(['advantage', 'normal', 'advantage']);
    const f = facts('foresight');
    expect([skill(f, 'arcana').way, saveRollMode(f, ability(f, 'int')).way, attack(f, gear('longsword')).roll?.way]).toEqual(['advantage', 'advantage', 'advantage']);
  });
  it('Waffen: Magische Waffe nach Grad, Göttliche Gunst, Vergrößern', () => {
    expect([2, 3, 5, 6].map((g) => attack(facts('magic-weapon', undefined, g), gear('longsword')).damage)).toEqual(['1W8+4', '1W8+5', '1W8+5', '1W8+6']);
    expect(attack(facts('enlarge-reduce'), gear('longsword')).damage).toBe('1W8+1W4+3');
    const p = apply(hero({ paladin: 5 }, { str: 16 }, { prepared: [spell('divine-favor')] }), give(gear('longsword')));
    expect(attack(sheet(cast(p, 'divine-favor')), gear('longsword')).damage).toBe('1W8+1W4+3');
  });
  it('kein Zauber mit laufender Wirkung bringt den Bogen durcheinander', () => {
    for (const x of otherSpellRuns(SRD.all())) expect(sheet(other(plain(), x.page.replace('srd521-spells-', ''))).running).toHaveLength(1);
  });
});

describe('Wurfmodus', () => {
  it('selbst gewählt verrechnet sich mit dem, was gilt', () => {
    const poisoned = rollMode({ kind: 'attack', active: ['poisoned'] });
    expect(withOwnWay(undefined, 'advantage')).toMatchObject({ way: 'advantage' });
    expect(withOwnWay(poisoned, 'advantage')).toMatchObject({ way: 'normal' });
    expect(withOwnWay(poisoned, 'disadvantage')).toMatchObject({ way: 'disadvantage' });
    expect(withOwnWay(poisoned, null)).toBe(poisoned);
  });
  it('Zusatzwürfel zählen zum Ergebnis, nicht zum natürlichen W20', () => {
    const seq = [0.45, 0.5];
    let i = 0;
    const r = rollD20({ dice: [{ count: 1, sides: 20 }], bonus: 5 }, 'normal', () => seq[i++]!, 20, [{ dice: '1W4', source: 'Segnen' }]);
    expect(r).toMatchObject({ d20: 10, total: 18 });
    expect(r.text).toContain('+3 (1W4) = 18');
  });
  it('passive Werte: −5 bei Nachteil mit Grund, eigener Wert bleibt', () => {
    const e = apply(hero({ fighter: 1 }, { wis: 12 }), { [PLAY.condition('poisoned')]: true });
    const p = sheet(e);
    const now = passiveValues(p.m, p).find((x) => x.key === 'perception')!;
    expect(now).toMatchObject({ text: '6', why: '−5 Vergiftet' });
    // Eigener Wert in einem Zahlenfeld (eigenes Feldschema) bleibt, wie eingetragen.
    const cell = p.m.singles.passive!;
    const own = { ...p.m, singles: { ...p.m.singles, passive: { ...cell, field: { ...cell.field, type: 'number' as const } } }, view: { ...p.m.view, values: { [cell.field.id]: 15 } } };
    expect(passiveValues(own, p).find((x) => x.key === 'perception')).toMatchObject({ text: '11', why: '' });
  });
  it('ein Angriff beendet nur, was der Figur selbst gilt – samt Konzentration', () => {
    const base = { page: 'u', block: null, id: 'on', path: 'run/u/on', title: 'U', minutes: 0, until: 'attack' as const, concentration: true as const, self: false, note: '' };
    expect(attackRunEnds([{ ...base, entry: { me: true } }], 'u')).toEqual({ 'run/u/on': null, [RUN.concentration]: null });
    expect(attackRunEnds([{ ...base, entry: { me: true, other: true } }], 'u')).toEqual({ 'run/u/on': null });
    expect(attackRunEnds([{ ...base, entry: { me: false } }], 'u')).toEqual({});
  });
  it('Einschalten merkt sich die letzte Wahl', () => {
    expect(startRunChanges({ path: 'run/a/b', entry: { me: true, pick: 'x' } })).toEqual({ 'run/a/b': { pick: 'x' } });
  });
});
