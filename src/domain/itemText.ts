/**
 * Was ein magischer Gegenstand bewirkt, gelesen aus seinem Regeltext (deutsch wie im SRD 5.2.1, englisch wie in den
 * gängigen Online-Quellen) – für den SRD-Baustein (domain/srdItems) und den Einfüge-Import (domain/pasteRules). Rein.
 *
 * Erkannt werden nur feste Satzbauarten; alles andere bleibt Text (nie geraten). Was halb passt (Bedingung „sofern du
 * keine Rüstung trägst“, Würfel als Anzahl der Ladungen), wird ein Hinweis zum Nachtragen.
 */
import { DAMAGE_TYPES, type AbilityKey, type Choice, type DamageType, type Effect, type ItemBase, type ItemNeeds, type RuleBlock } from './ruleBlocks';

/** Ein Satz des Textes, mit den Seiten, auf die er verweist (Zauber im SRD). */
export interface ItemSentence {
  text: string;
  refs?: string[];
}

export interface ItemTextResult {
  effects: Effect[];
  choices: Choice[];
  /** Halb Erkanntes zum Nachtragen („Bonus auf die RK nur ohne Rüstung“). */
  unsure: string[];
}

const NUMBER_WORDS: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, one: 1, zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4, fünf: 5, five: 5, sechs: 6, six: 6, sieben: 7, seven: 7,
  acht: 8, eight: 8, neun: 9, nine: 9, zehn: 10, ten: 10, elf: 11, eleven: 11, zwölf: 12, twelve: 12, zwanzig: 20, twenty: 20, fünfzig: 50, fifty: 50,
};
const numberOf = (w: string): number | null => (/^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w.toLocaleLowerCase('de')] ?? null);

const ABILITY_WORDS: [RegExp, AbilityKey][] = [
  [/^(?:stärke|strength)/i, 'str'],
  [/^(?:geschicklichkeit|dexterity)/i, 'dex'],
  [/^(?:konstitution|constitution)/i, 'con'],
  [/^(?:intelligenz|intelligence)/i, 'int'],
  [/^(?:weisheit|wisdom)/i, 'wis'],
  [/^(?:charisma)/i, 'cha'],
];
const abilityOf = (w: string): AbilityKey | null => ABILITY_WORDS.find(([re]) => re.test(w.trim()))?.[1] ?? null;

const DAMAGE_EN: Record<string, DamageType> = {
  acid: 'acid', bludgeoning: 'bludgeoning', cold: 'cold', fire: 'fire', force: 'force', lightning: 'lightning', necrotic: 'necrotic',
  piercing: 'piercing', poison: 'poison', psychic: 'psychic', radiant: 'radiant', slashing: 'slashing', thunder: 'thunder',
};
/** Schadensart aus „Feuer“, „Feuerschaden“, „fire“. */
export function damageOf(w: string): DamageType | null {
  const t = w.trim().toLocaleLowerCase('de').replace(/schaden$/, '');
  return DAMAGE_EN[t] ?? DAMAGE_TYPES.find((d) => d.label.toLocaleLowerCase('de') === t)?.key ?? null;
}

/** Würfelangabe deutsch: „1d6 + 1“ → „1W6+1“. */
const diceDe = (s: string): string => s.replace(/\s+/g, '').replace(/d/gi, 'W');

/** Wahl „+1/+2/+3“ (Bonus nach Seltenheit) mit der Wirkung je Stufe. */
export function bonusChoice(effect: (n: number) => Effect): Choice {
  return { id: 'bonus', label: 'Bonus', count: 1, from: { from: 'list', options: [1, 2, 3].map((n) => ({ id: `plus${n}`, label: `+${n}`, effects: [effect(n)] })) } };
}

/** Wahl einer Schadensart (Ring der Resistenz …). */
export function damageChoice(): Choice {
  return { id: 'damage', label: 'Schadensart', count: 1, from: { from: 'list', options: DAMAGE_TYPES.map((d) => ({ id: d.key, label: d.label, effects: [{ t: 'resist', damage: [d.key] }] })) } };
}

/**
 * Wirkungen aus den Sätzen eines Gegenstandstextes. `weaponLike`: der Gegenstand ist eine Waffe (dann gilt ein Bonus auf
 * Angriff und Schaden nur für sie); `armorLike`: eine Rüstung oder ein Schild.
 */
export function itemEffectsFromText(sentences: readonly ItemSentence[], opts: { weaponLike?: boolean; armorLike?: boolean } = {}): ItemTextResult {
  const effects: Effect[] = [];
  const choices: Choice[] = [];
  const unsure: string[] = [];
  const has = (t: Effect['t']) => effects.some((e) => e.t === t);
  let chargesId: string | null = null;
  // „Der Bonus hängt von der Seltenheit ab“ steht oft im nächsten Satz.
  const byRarity = /Seltenheit|\brarity\b/i.test(sentences.map((x) => x.text).join(' '));
  for (const { text, refs } of sentences) {
    const s = text.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    // Beispiele, übertragbare Boni, Wirkungen auf andere oder gegen einen einzelnen Angriff: nichts Festes.
    if (/\b(?:Beispiel|könntest|übertragen|ignoriert|auslösenden|Verbündeten|for example|transfer|ignores|triggering|allies)\b/i.test(s)) continue;
    const conditional = /\b(?:gegen (?:Fern|Nah)kampf\p{L}*|sofern|solange du keine|falls du keine|if you (?:aren't|are not)|while you (?:wear no|aren't wearing|are not wearing)|unless|against (?:ranged|melee))\b/iu.test(s);

    // Rüstungsklasse (und Rettungswürfe): „Bonus von +1 auf deine Rüstungsklasse und (auf) deine Rettungswürfe“.
    const acDe = /Bonus von \+(\d+) auf (?:deine |die )?Rüstungsklasse/i.exec(s);
    const acEn = /\+(\d+) bonus to (?:your )?(?:Armor Class|AC)\b/i.exec(s);
    const ac = acDe ?? acEn;
    if (ac) {
      if (conditional) unsure.push(`RK +${ac[1]} nur unter einer Bedingung – bitte selbst prüfen`);
      else if (!has('acBonus')) effects.push({ t: 'acBonus', amount: Number(ac[1]) });
      if (/Rüstungsklasse,? (?:und )?(?:auf )?(?:deine |alle )?Rettungswürfe|(?:Armor Class|AC),? (?:and )?(?:all )?saving throws/i.test(s) && !has('saveBonus')) effects.push({ t: 'saveBonus', abilities: 'all', amount: Number(ac[1]) });
    } else {
      const sv = /Bonus von \+(\d+) auf (?:deine |alle )?Rettungswürfe/i.exec(s) ?? /\+(\d+) bonus to (?:all )?(?:of your )?saving throws/i.exec(s);
      if (sv && !has('saveBonus')) effects.push({ t: 'saveBonus', abilities: 'all', amount: Number(sv[1]) });
    }
    // RK nach Seltenheit (Rüstung/Schild +1, +2 oder +3).
    if (opts.armorLike && !ac && byRarity && /Bonus auf (?:deine )?Rüstungsklasse|weiteren Bonus auf deine Rüstungsklasse|bonus to (?:your )?(?:Armor Class|AC)\b/i.test(s) && !choices.some((c) => c.id === 'bonus')) choices.push(bonusChoice((n) => ({ t: 'acBonus', amount: n })));

    // Attribut auf Wert: „beträgt dein Konstitutionswert 19“ / „Your Constitution score is 19“.
    const setDe = /beträgt dein (\p{L}+?)wert (\d{1,2})\b/iu.exec(s) ?? /dein (\p{L}+?)wert (?:beträgt|ist|wird|ändert sich auf) (\d{1,2})\b/iu.exec(s);
    const setEn = /your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) score (?:is|becomes|changes to) (\d{1,2})\b/i.exec(s);
    const set = setDe ?? setEn;
    if (set) {
      const k = abilityOf(set[1]!);
      if (k && !effects.some((e) => e.t === 'abilitySet' && e.ability === k)) effects.push({ t: 'abilitySet', ability: k, score: Number(set[2]) });
    }

    // Magische Waffe: fester Bonus oder nach Seltenheit.
    const wDe = /Bonus von \+(\d+) auf (?:deine )?Angriffs- und Schadenswürfe/i.exec(s);
    const wEn = /\+(\d+) bonus to attack (?:rolls )?and damage rolls/i.exec(s);
    const w = wDe ?? wEn;
    if (w && opts.weaponLike !== false && !has('itemWeapon')) effects.push({ t: 'itemWeapon', attack: Number(w[1]), damage: Number(w[1]) });
    else if (!w && byRarity && /Bonus auf Angriffs- und Schadenswürfe|bonus to attack (?:rolls )?and damage rolls/i.test(s) && !choices.some((c) => c.id === 'bonus')) choices.push(bonusChoice((n) => ({ t: 'itemWeapon', attack: n, damage: n })));

    // Resistenz: „bist du gegen Feuerschaden resistent“ / „Resistenz gegen Kälteschaden“ / „resistance to fire damage“.
    if (/gegen eine Schadensart resistent|resistance to one damage type/i.test(s)) {
      if (!choices.some((c) => c.id === 'damage')) choices.push(damageChoice());
    } else {
      const rDe = /(?:bist du|hast du) (?:gegen )?(\p{L}+?)schaden (?:resistent|Resistenz)|Resistenz gegen (\p{L}+?)schaden/iu.exec(s);
      const rEn = /resistance to (\w+) damage/i.exec(s);
      const d = rDe ? damageOf(rDe[1] ?? rDe[2] ?? '') : rEn ? damageOf(rEn[1]!) : null;
      if (d && !conditional && !effects.some((e) => e.t === 'resist' && e.damage.includes(d))) effects.push({ t: 'resist', damage: [d] });
    }

    // Ladungen: „hat sieben Ladungen“ / „has 7 charges“; zurück „täglich im Morgengrauen 1W6+1“ / „regains 1d6 + 1 … at dawn“.
    const chDe = /\bhat (\d+|\p{L}+) Ladungen\b/iu.exec(s) ?? /\bhaben (\d+|\p{L}+) Ladungen\b/iu.exec(s);
    const chEn = /\bhas (\d+|\w+) charges\b/i.exec(s);
    const ch = chDe ?? chEn;
    const count = ch ? numberOf(ch[1]!) : null;
    if (ch && count === null && /\d+\s*[WwDd]\s*\d+/.test(s)) unsure.push('Anzahl der Ladungen gewürfelt – bitte selbst eintragen');
    if (count !== null && chargesId === null) {
      chargesId = 'charges';
      effects.push({ t: 'uses', id: chargesId, label: 'Ladungen', count, rest: 'long' });
    }
    const rg = /Morgengrauen (\d+\s*[Ww]\s*\d+(?:\s*\+\s*\d+)?) verbrauchte Ladungen/i.exec(s) ?? /regains (\d+\s*d\s*\d+(?:\s*\+\s*\d+)?) expended charges/i.exec(s);
    const all = /Morgengrauen alle verbrauchten Ladungen|regains all expended charges/i.test(s);
    if (rg || all) {
      const u = effects.find((e): e is Extract<Effect, { t: 'uses' }> => e.t === 'uses' && e.id === chargesId);
      if (u && !u.regain) u.regain = rg ? diceDe(rg[1]!) : 'alle';
    }

    // Zauber aus dem Gegenstand: „… den Zauber <Verweis> (damit) zu wirken“ – nur mit Verweis auf eine Zauberseite.
    if (refs?.length && /Zauber\b.*\bwirken|\bcast\b/i.test(s)) {
      for (const r of refs) {
        if (effects.some((e) => e.t === 'spell' && e.spell === r)) continue;
        const sp: Effect = { t: 'spell', spell: r, mode: 'known' };
        if (chargesId) sp.uses = chargesId;
        effects.push(sp);
      }
    }
  }
  return { effects, choices, unsure };
}

/** Bedingung aus der Art-Zeile: Einstimmung → angelegt und eingestimmt, sonst angelegt. */
export const itemNeedsOf = (attunement: boolean): ItemNeeds => (attunement ? 'attuned' : 'equipped');

/** Grundgegenstand aus der Kategorie: „Waffe (beliebige …)“ / „Weapon (any …)“ → wählbar; ein Name → wählbar mit Hinweis. */
export function itemBaseOf(category: string, fixed: string | null): ItemBase | null {
  if (fixed) return { page: fixed };
  if (/^\s*(?:waffe|weapon)\b/i.test(category)) return { pick: 'weapon' };
  if (/^\s*(?:rüstung|armor|armour)\s*\((?:schild|shield)\)/i.test(category)) return { pick: 'shield' };
  if (/^\s*(?:rüstung|armor|armour)\b/i.test(category)) return { pick: 'armor' };
  return null;
}

/** Fertiger Baustein; null = nichts Rechenbares (dann bleibt der Gegenstand reiner Text). */
export function itemRule(needs: ItemNeeds, base: ItemBase | null, found: ItemTextResult, extra: { effects?: Effect[]; choices?: Choice[] } = {}): Extract<RuleBlock, { variant: 'item' }> | null {
  const effects = [...found.effects, ...(extra.effects ?? [])];
  const choices = [...found.choices, ...(extra.choices ?? [])].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i);
  if (!effects.length && !choices.length && !base) return null;
  return { variant: 'item', needs, base, choices, effects };
}

