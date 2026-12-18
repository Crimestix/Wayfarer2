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

  it('Armschienen der Verteidigung: RK +2 nur ohne Rüstung und ohne Schild; Robe der Erzmagier: RK 15 + Ges ohne Rüstung', () => {
    const r = rule('bracers-of-defense');
    expect(r.effects.some((e) => e.t === 'acBonus')).toBe(false);
    has(r.effects, { t: 'acBonusUnarmored', amount: 2 });
    has(rule('robe-of-the-archmagi').effects, { t: 'acBase', base: 15, abilities: ['dex'], shield: true });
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
