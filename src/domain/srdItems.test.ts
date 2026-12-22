/**
 * Regelbausteine der magischen Gegenstände aus dem öffentlichen SRD-Datenstand (domain/srdItems) und Nachtragen in eine
 * erfundene Kampagne (planRuleBackfill).
 */
import { describe, expect, it } from 'vitest';
import { reviveRuleBlock, type Effect } from './ruleBlocks';
import type { SrdFile, SrdMagicItem } from './srdFormat';
import { srdItemRule } from './srdItems';
import { srdRuleBlocks } from './srdRules';

const files = import.meta.glob('../../content/srd-5.2.1/de/magicItems.json', { eager: true, import: 'default' });
const items = (Object.values(files)[0] as SrdFile<'magicItems'>).entries as SrdMagicItem[];
const byId = (id: string): SrdMagicItem => {
  const e = items.find((x) => x.id === `srd-5.2.1:magicItems:${id}`);
  if (!e) throw new Error(id);
  return e;
};
const rule = (id: string) => {
  const r = srdItemRule(byId(id));
  if (!r) throw new Error(`kein Baustein: ${id}`);
  return r;
};
const has = (effects: readonly Effect[], e: Effect) => expect(effects).toContainEqual(e);

describe('SRD: magische Gegenstände bekommen Bausteine', () => {
  it('Ring, Umhang und Skarabäus des Schutzes: RK +1, Ring und Umhang auch Rettungswürfe +1', () => {
    for (const id of ['ring-of-protection', 'cloak-of-protection']) {
      const r = rule(id);
      expect(r.needs).toBe('attuned');
      has(r.effects, { t: 'acBonus', amount: 1 });
      has(r.effects, { t: 'saveBonus', abilities: 'all', amount: 1 });
    }
    has(rule('scarab-of-protection').effects, { t: 'acBonus', amount: 1 });
  });

  it('Amulett der Gesundheit, Panzerhandschuhe der Ogerkraft, Stirnband des Intellekts: Attribut wird 19', () => {
    has(rule('amulet-of-health').effects, { t: 'abilitySet', ability: 'con', score: 19 });
    has(rule('gauntlets-of-ogre-power').effects, { t: 'abilitySet', ability: 'str', score: 19 });
    has(rule('headband-of-intellect').effects, { t: 'abilitySet', ability: 'int', score: 19 });
  });

  it('Gürtel der Riesenstärke: Wahl der Art mit Stärke 21–29', () => {
    const c = rule('belt-of-giant-strength').choices.find((x) => x.id === 'kind');
    expect(c?.from.from === 'list' && c.from.options.map((o) => o.label)).toEqual(['Hügel (21)', 'Frost oder Stein (23)', 'Feuer (25)', 'Wolken (27)', 'Sturm (29)']);
  });

  it('Waffe/Rüstung/Schild +1, +2 oder +3: Grundgegenstand wählbar und Bonus zur Wahl', () => {
    const w = rule('weapon');
    expect(w.base).toEqual({ pick: 'weapon' });
    const wc = w.choices.find((c) => c.id === 'bonus');
    expect(wc?.from.from === 'list' && wc.from.options[1]?.effects).toEqual([{ t: 'itemWeapon', attack: 2, damage: 2 }]);
    const a = rule('armor');
    expect(a.base).toEqual({ pick: 'armor' });
    const ac = a.choices.find((c) => c.id === 'bonus');
    expect(ac?.from.from === 'list' && ac.from.options[2]?.effects).toEqual([{ t: 'acBonus', amount: 3 }]);
    expect(rule('shield').base).toEqual({ page: 'srd-5.2.1:equipment:shield' });
    // Stab mit Waffenbonus: Kampfstab als Grundwaffe, damit die Angriffszeile mit +3 erscheint; Stab ohne Bonus nicht.
    expect(rule('staff-of-striking').base).toEqual({ page: 'srd-5.2.1:equipment:quarterstaff' });
    expect(rule('staff-of-striking').effects).toContainEqual({ t: 'itemWeapon', attack: 3, damage: 3 });
    expect(srdItemRule(byId('staff-of-fire'))?.base ?? null).toBeNull();
  });

  it('Ring der Resistenz: Wahl der Schadensart; Zauberstab der Geschosse: sieben Ladungen, 1W6+1 zurück, Zauber mit Ladungen', () => {
    expect(rule('ring-of-resistance').choices.map((c) => c.id)).toEqual(['damage']);
    const wand = rule('wand-of-magic-missiles');
    has(wand.effects, { t: 'uses', id: 'charges', label: 'Ladungen', count: 7, rest: 'long', regain: '1W6+1' });
    has(wand.effects, { t: 'spell', spell: 'srd-5.2.1:spells:magic-missile', mode: 'known', uses: 'charges' });
  });

  it('Mehr Ladungen, höherer Grad; Zauber ohne Verweis und aus Aufzählungen; Angriffsbonus', () => {
    const casts = (id: string) => rule(id).effects.flatMap((e) => (e.t === 'spellCast' ? [[e.cost ?? 1, e.grade]] : []));
    expect(casts('wand-of-magic-missiles')).toEqual([[1, 1], [2, 2], [3, 3]]);
    expect(casts('wand-of-lightning-bolts')).toEqual([[1, 3], [2, 4], [3, 5]]);
    expect(casts('eyes-of-charming')).toEqual([[1, 1], [2, 2], [3, 3]]);
    const spells = (id: string) => rule(id).effects.flatMap((e) => (e.t === 'spell' ? [e.spell.split(':').at(-1)] : []));
    expect(spells('eyes-of-charming')).toEqual(['charm-person']);
    expect(spells('ring-of-animal-influence')).toEqual(['animal-friendship', 'fear', 'speak-with-animals']);
    has(rule('ring-of-animal-influence').effects, { t: 'spellDc', spell: 'srd-5.2.1:spells:fear', dc: 13 });
    has(rule('ring-of-animal-influence').effects, { t: 'spellCast', spell: 'srd-5.2.1:spells:fear', uses: 'charges', note: 'wirkt nur auf Tiere' });
    expect(spells('staff-of-charming')).toEqual(['command', 'charm-person', 'comprehend-languages']);
    has(rule('circlet-of-blasting').effects, { t: 'spellDc', spell: 'srd-5.2.1:spells:scorching-ray', attack: 5 });
  });

  it('Attribut steigt, TP je Stufe, Fertigkeitsbonus, Schadensart, Grundwaffe', () => {
    has(rule('thunderous-greatclub').effects, { t: 'abilitySet', ability: 'str', score: 20 });
    has(rule('berserker-axe').effects, { t: 'hpPerLevel', amount: 1 });
    has(rule('gloves-of-thievery').effects, { t: 'checkBonus', on: 'skill', ids: ['sleight-of-hand'], amount: 5 });
    has(rule('gloves-of-swimming-and-climbing').effects, { t: 'checkBonus', on: 'skill', ids: ['athletics'], amount: 5, hint: true });
    has(rule('energy-bow').effects, { t: 'weaponTraits', damage: 'force' });
    expect(rule('javelin-of-lightning').effects.some((e) => e.t === 'weaponTraits')).toBe(false);
    expect(rule('staff-of-withering').base).toEqual({ page: 'srd-5.2.1:equipment:quarterstaff' });
    expect(rule('rod-of-lordly-might').base).toEqual({ page: 'srd-5.2.1:equipment:mace' });
  });

  it('Armschienen der Verteidigung: RK +2 nur ohne Rüstung und ohne Schild; Robe der Erzmagier: RK 15 + Ges ohne Rüstung', () => {
    const r = rule('bracers-of-defense');
    expect(r.effects.some((e) => e.t === 'acBonus')).toBe(false);
    has(r.effects, { t: 'acBonusUnarmored', amount: 2 });
    has(rule('robe-of-the-archmagi').effects, { t: 'acBase', base: 15, abilities: ['dex'], shield: true });
  });

  it('Ioun-Stein: Wahl der Art; Attribut +2 bis 20, RK +1, Vorteile; der Rest als Hinweis', () => {
    const r = rule('ioun-stone');
    expect([r.needs, r.effects, r.choices.length]).toEqual(['attuned', [], 1]);
    const c = r.choices[0]!;
    const options = c.from.from === 'list' ? c.from.options : [];
    expect(options).toHaveLength(14);
    const of = (label: string) => options.find((o) => o.label === label)?.effects;
    expect(of('Agilität')).toEqual([{ t: 'ability', ability: 'dex', amount: 2, max: 20 }]);
    expect(of('Erkenntnis')).toEqual([{ t: 'ability', ability: 'wis', amount: 2, max: 20 }]);
    expect(of('Führungskraft')).toEqual([{ t: 'ability', ability: 'cha', amount: 2, max: 20 }]);
    expect(of('Stärke')).toEqual([{ t: 'ability', ability: 'str', amount: 2, max: 20 }]);
    expect(of('Standhaftigkeit')).toEqual([{ t: 'ability', ability: 'con', amount: 2, max: 20 }]);
    expect(of('Verstand')).toEqual([{ t: 'ability', ability: 'int', amount: 2, max: 20 }]);
    expect(of('Schutz')).toEqual([{ t: 'acBonus', amount: 1 }]);
    expect(of('Wahrnehmung')).toEqual([{ t: 'advantage', on: 'initiative' }, { t: 'advantage', on: 'skill', ids: ['perception'] }]);
    for (const x of ['Absorption', 'Höhere Absorption']) expect(of(x)?.map((e) => e.t)).toEqual(['action', 'note']);
    for (const x of ['Ernährung', 'Meisterschaft', 'Regeneration', 'Reserve']) expect(of(x)?.map((e) => e.t)).toEqual(['note']);
  });

  it('Handbücher steigern einmalig durch Lesen: kein Attributsbonus beim Tragen', () => {
    for (const id of ['manual-of-gainful-exercise', 'tome-of-understanding']) expect(srdItemRule(byId(id))?.effects.some((e) => e.t === 'ability') ?? false).toBe(false);
  });

  it('Tränke und Schriftrollen ohne Baustein; jeder Baustein übersteht das Wiederbeleben unverändert', () => {
    expect(srdItemRule(byId('potion-of-giant-strength'))).toBeNull();
    expect(srdItemRule(byId('spell-scroll'))).toBeNull();
    let n = 0;
    for (const e of items) {
      for (const b of srdRuleBlocks(e)) {
        n++;
        expect(reviveRuleBlock(JSON.parse(JSON.stringify(b.rule)))).toEqual(b.rule);
        expect(b.blockId).toBe(`${b.pageId}-rule`);
      }
    }
    expect(n).toBeGreaterThan(60);
  });
});
