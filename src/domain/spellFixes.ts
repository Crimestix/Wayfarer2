/**
 * SRD-Zauber, deren Zahlen sich nicht aus dem Satzbau lesen lassen: Schaden, der nur bei einem Missgeschick entsteht
 * (Dimensionstür), zwei Würfe zu verschiedenen Zeiten (Eismesser), wechselnde Würfel (Shillelagh), Tabellen
 * (Regenbogenspiel). Statt immer weiterer Texterkennung steht hier, was der Bogen rechnen darf.
 *
 * Ein Eintrag gilt nur, solange der Text der Seite alle Angaben aus `needs` noch enthält – hat der Spielleiter den Zauber
 * umgeschrieben, zählt wieder sein Text.
 */
import type { AbilityKey } from './ruleBlocks';
import type { SpellEffect } from './rulesPackage';

export interface SpellFix {
  needs: readonly string[];
  /** Zauberangriff, den der Satzbau nicht hergibt (beschworene Kreaturen greifen mit deinem Wert an). */
  attack?: 'melee' | 'ranged';
  /** Ersetzt den gelesenen Rettungswurf; null = keiner. */
  save?: AbilityKey | null;
  /** Ersetzt die gelesene Wirkung; null = keine. */
  effect?: SpellEffect | null;
  concentrationTo?: number;
}

const FIXES: Readonly<Record<string, SpellFix>> = {
  // Schaden nur bei einem Missgeschick oder an der eigenen Figur: keine Wirkung zum Würfeln.
  'dimension-door': { needs: ['4W6'], effect: null },
  'meld-into-stone': { needs: ['6W6'], effect: null },
  teleport: { needs: ['3W10'], effect: null },
  wish: { needs: ['1W10'], effect: null },
  'contact-other-plane': { needs: ['6W6', 'SG-15'], effect: null, save: null },
  // Schaden nur, wenn die Netze brennen.
  web: { needs: ['2W4'], effect: null },
  // Jede Rune hat ihren eigenen Rettungswurf.
  symbol: { needs: ['10W10'], effect: null, save: null },

  // Würfel, die mit der Stufe wechseln.
  shillelagh: { needs: ['W8', 'W10', 'W12', '2W6'], effect: { kind: 'damage', dice: '1W8', tiers: ['1W8', '1W10', '1W12', '2W6'], addMod: true, label: 'Waffenschaden' } },
  'true-strike': { needs: ['1W6', '2W6', '3W6'], effect: { kind: 'damage', dice: '1W6', tiers: ['', '1W6', '2W6', '3W6'], damage: 'radiant', label: 'Gleißend zusätzlich' } },

  // Natürliche Waffen schlagen mit dem Zauberattribut zu.
  'alter-self': { needs: ['1W6'], effect: { kind: 'damage', dice: '1W6', addMod: true, label: 'Natürliche Waffe' } },

  // Zwei Teile, einzeln gewürfelt.
  'ice-knife': { needs: ['1W10', '2W6'], effect: { kind: 'damage', dice: '1W10', damage: 'piercing', also: [{ dice: '2W6', damage: 'cold', slotStep: 1, slotFrom: 1, note: 'Ges-Rettungswurf' }] } },
  'arcane-hand': {
    needs: ['5W8', '4W6'],
    effect: { kind: 'damage', dice: '5W8', damage: 'force', slotStep: 2, slotFrom: 5, also: [{ dice: '4W6', damage: 'bludgeoning', addMod: true, slotStep: 2, slotFrom: 5, note: 'Greifende Hand' }] },
  },
  'wall-of-ice': { needs: ['10W6', '5W6'], effect: { kind: 'damage', dice: '10W6', damage: 'cold', slotStep: 2, slotFrom: 6, also: [{ dice: '5W6', damage: 'cold', slotStep: 1, slotFrom: 6, note: 'Kalte Luftschicht, Kon-Rettungswurf' }] } },
  'wall-of-thorns': { needs: ['7W8'], effect: { kind: 'damage', dice: '7W8', damage: 'piercing', slotStep: 1, slotFrom: 6, also: [{ dice: '7W8', damage: 'slashing', slotStep: 1, slotFrom: 6, note: 'Betreten der Wand' }] } },
  'conjure-celestial': { needs: ['4W12', '6W12'], effect: { kind: 'heal', dice: '4W12', addMod: true, slotStep: 1, slotFrom: 7, also: [{ dice: '6W12', damage: 'radiant', slotStep: 1, slotFrom: 7, note: 'Ges-Rettungswurf' }] } },

  // Schadensart nach Wahl oder aus einer Tabelle, feste Beträge, ungewöhnlicher Satzbau.
  'glyph-of-warding': { needs: ['5W8'], effect: { kind: 'damage', dice: '5W8', slotStep: 1, slotFrom: 3, label: 'Explosive Rune' } },
  'guardian-of-faith': { needs: ['20'], effect: { kind: 'damage', dice: '20', damage: 'radiant' } },
  forbiddance: { needs: ['5W10'], effect: { kind: 'damage', dice: '5W10', label: 'Gleißend oder Nekrotisch' } },
  'prismatic-spray': { needs: ['12W6'], effect: { kind: 'damage', dice: '12W6', label: 'je nach Strahl' } },
  'prismatic-wall': { needs: ['12W6'], effect: { kind: 'damage', dice: '12W6', label: 'je Schicht' }, save: 'dex' },
  'delayed-blast-fireball': { needs: ['12W6'], effect: { kind: 'damage', dice: '12W6', damage: 'fire', slotStep: 1, slotFrom: 7 } },
  'mass-heal': { needs: ['700'], effect: { kind: 'heal', dice: '700' } },

  // Beschworene Kreaturen: ihr Angriff nutzt deinen Zauberangriff, der Schaden den Zaubergrad.
  'find-steed': { needs: ['1W8 plus Zaubergrad'], attack: 'melee', save: null, effect: { kind: 'damage', dice: '1W8+2', slotBonus: 1, label: 'Hieb des Reittiers' } },
  'giant-insect': { needs: ['1W6+3 plus Zaubergrad', '1W4 Giftschaden'], attack: 'melee', save: null, effect: { kind: 'damage', dice: '1W6+7', slotBonus: 1, label: 'Giftstich', also: [{ dice: '1W4', damage: 'poison' }] } },
  'summon-dragon': { needs: ['1W6+4 + Zaubergrad', '2W6 Schaden'], attack: 'melee', effect: { kind: 'damage', dice: '1W6+9', slotBonus: 1, label: 'Zerfetzen', also: [{ dice: '2W6', note: 'Odemwaffe, Ges-Rettungswurf' }] } },
  'animate-objects': {
    needs: ['1W4+3', '2W6+3', '2W12+3'],
    attack: 'melee',
    effect: { kind: 'damage', dice: '1W4+3', damage: 'force', slotStep: 1, slotFrom: 5, also: [{ dice: '2W6+3', damage: 'force', addMod: true, slotStep: 1, slotFrom: 5, note: 'großer Gegenstand' }, { dice: '2W12+3', damage: 'force', addMod: true, slotStep: 1, slotFrom: 5, note: 'riesiger Gegenstand' }] },
  },
  'heroes-feast': { needs: ['2W10'], effect: { kind: 'damage', dice: '2W10', label: 'TP-Maximum' } },
  'fire-shield': { needs: ['2W8 Feuerschaden', '2W8 Kälteschaden'], effect: { kind: 'damage', dice: '2W8', label: 'Feuer oder Kälte' } },

  'bestow-curse': { needs: ['1W8', 'keine Konzentration'], concentrationTo: 4 },
};

/**
 * SRD-Zauber, mit denen man anders zuschlägt, als ihr Kopf sagt. `action`: gewirkt als Bonusaktion, der Angriff kostet
 * danach eine Aktion (Flammen erzeugen) – mit seiner Reichweite. `weapons`: eine dieser Waffen schlägt mit dem
 * Zauberattribut und den Würfeln des Zaubers zu (Shillelagh).
 */
const STRIKES: Readonly<Record<string, { action?: { range: string }; weapons?: readonly string[] }>> = {
  'produce-flame': { action: { range: '18 m' } },
  shillelagh: { weapons: ['srd521-equipment-club', 'srd521-equipment-quarterstaff'] },
};
export const spellStrike = (page: string): (typeof STRIKES)[string] | undefined => {
  const slug = /^srd521-spells-([a-z0-9-]+)$/.exec(page)?.[1];
  return slug === undefined ? undefined : STRIKES[slug];
};

/** Fester Eintrag eines SRD-Zaubers (Kennung der Herkunft oder der Seite), wenn sein Text noch dazu passt; sonst null. */
export function fixedSpell(id: string, text: string): SpellFix | null {
  const slug = /^(?:srd-5\.2\.1:spells:|srd521-spells-)([a-z0-9-]+)$/.exec(id)?.[1];
  const fix = slug === undefined ? undefined : FIXES[slug];
  return fix && fix.needs.every((n) => text.includes(n)) ? fix : null;
}
