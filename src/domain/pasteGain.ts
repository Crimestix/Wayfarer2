/**
 * Einfüge-Import: temporäre TP und Heilung, die 'action'.heal nicht fassen kann – als Wirkung 'tempHp' bzw. 'healFrom'.
 * - „gain(s) (a number of) Temporary Hit Points equal to …“, „gains 1d10 Temporary Hit Points“, „erhältst temporäre
 *   Trefferpunkte in Höhe von …“, „1W10 temporäre Trefferpunkte“;
 * - „regain(s) Hit Points equal to a roll of your X die“, „… equal to twice your Cleric level“, „Trefferpunkte in Höhe
 *   des Fünffachen deiner Klerikerstufe“ (was parseHeal schon fasst, bleibt dort);
 * - „expend one of your Hit Point Dice, roll it, and regain …“ bzw. „gib einen Trefferwürfel aus … zurück“ → einen eigenen
 *   Trefferwürfel ausgeben.
 * Der Betrag wird nur übernommen, wenn jeder Summand bekannt ist (Würfel, Würfel aus einer Spalte, Attributsmodifikator,
 * n × Klassen- bzw. Charakterstufe, Übungsbonus, Zahl, „mindestens n“). Regeneration zu Beginn jedes Zuges und
 * Beschworenes bleiben außen vor (Hinweis bzw. Text). Rein; gelesen werden nur kurze Regelformeln.
 */
import type { AbilityKey, Effect, GainSpec, HealTerm } from './ruleBlocks';

const ABILITY_WORDS: readonly [RegExp, AbilityKey][] = [
  [/^(?:strength|stärke)/i, 'str'],
  [/^(?:dexterity|geschicklichkeit)/i, 'dex'],
  [/^(?:constitution|konstitution)/i, 'con'],
  [/^(?:intelligence|intelligenz)/i, 'int'],
  [/^(?:wisdom|weisheit)/i, 'wis'],
  [/^(?:charisma)/i, 'cha'],
];
const abilityWord = (w: string): AbilityKey | null => ABILITY_WORDS.find(([re]) => re.test(w.trim()))?.[1] ?? null;

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, twice: 2,
  ein: 1, eine: 1, einen: 1, einem: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, zehn: 10,
};
const numberOf = (w: string): number | null => (/^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w.toLocaleLowerCase('de')] ?? null);
const MULTIPLE_DE: Record<string, number> = { doppelte: 2, zweifache: 2, dreifache: 3, vierfache: 4, fünffache: 5, sechsfache: 6, zehnfache: 10 };

/** Vorräte anderer Merkmale, die ein Merkmal verbraucht (Kennungen wie im SRD-Baustein). */
const FOREIGN_POOLS: readonly [RegExp, string][] = [
  [/\b(?:expend|spend|use) (?:one|a|1) uses? of (?:your )?Channel Divinity\b|\bAnwendung (?:von|deiner) Göttliche(?:n)? Macht fokussieren\b/i, 'channel-divinity'],
  [/\b(?:expend|spend|use) (?:one|a|1) uses? of (?:your )?Wild Shape\b|\bAnwendung (?:von|deiner) Tiergestalt\b/i, 'wild-shape'],
  [/\b(?:expend|spend|use) (?:one|a|1) uses? of (?:your )?Bardic Inspiration\b|\bAnwendung (?:von|deiner) Bardischen? Inspiration\b/i, 'bardic-inspiration'],
  [/\b(?:expend|spend) (?:one|a|1) Focus Point\b|\b(?:einen|1) Fokuspunkt (?:verbrauch|ausgeb)/i, 'focus'],
];

/** Verbrauchter fremder Vorrat im Satz; null = keiner genannt. */
export function foreignPoolOf(text: string): string | null {
  return FOREIGN_POOLS.find(([re]) => re.test(text))?.[1] ?? null;
}

/** Betrag einer Wirkung: Würfel, Würfel aus einer Spalte (Name wie gedruckt), Summanden, Untergrenze. */
export interface GainAmount {
  dice?: string;
  /** Gedruckter Name der Spalte („Martial Arts“, „Kampfkünste“) – der Aufrufer löst ihn zur Kennung auf. */
  columnName?: string;
  rolls?: number;
  bonus: HealTerm[];
  min?: number;
  /** Ein Summand ist „das durch dieses Talent erhöhte Attribut“ – der Aufrufer setzt die Attributs-Wahl. */
  fromChoice?: true;
}

/** Platzhalter der Attributs-Wahl eines Talents, bis featHead die echte Kennung kennt. */
export const CHOICE_PLACEHOLDER = 'ability';

/** Ein Summand; null = unbekannt (dann wird der ganze Betrag verworfen). `dieContext` = zuvor gewürfelter Würfel. */
function termOf(raw: string, out: GainAmount, dieContext: string | null): boolean {
  const p = raw.trim().replace(/^(?:a number (?:of hit points )?equal to|eine Anzahl (?:von )?|in Höhe (?:von )?)\s*/i, '').trim();
  if (!p) return false;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{0,2})\s*[dDwW](\d{1,3})$/.exec(p))) {
    if (out.dice) return false;
    out.dice = `${m[1] ? Number(m[1]) : 1}W${Number(m[2])}`;
    return true;
  }
  if ((m = /^(\d{1,3})$/.exec(p))) {
    out.bonus.push(Number(m[1]));
    return true;
  }
  // Würfel aus einer Spalte.
  if ((m = /^(?:a roll of|one roll of|a roll on|the number rolled on|the result of) your ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*){0,3}) (?:die|dice)$/.exec(p)) || (m = /^the ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*){0,3}) Die roll$/.exec(p))) {
    if (out.columnName) return false;
    out.columnName = m[1]!;
    return true;
  }
  if ((m = /^(two|three|four) rolls of your ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*){0,3}) (?:die|dice)$/.exec(p))) {
    if (out.columnName) return false;
    out.columnName = m[2]!;
    out.rolls = numberOf(m[1]!) ?? 1;
    return true;
  }
  if ((m = /^(?:einem|einen|eines) Wurfs? (?:mit |von )?(?:deinem|deines|deinen) ([A-ZÄÖÜ][\wäöüß-]*?)-?Würfels?$/.exec(p))) {
    if (out.columnName) return false;
    out.columnName = m[1]!.replace(/-$/, '');
    return true;
  }
  if ((m = /^(zwei|drei|vier) Würfen (?:mit |von )?(?:deinem|deines|deinen) ([A-ZÄÖÜ][\wäöüß-]*?)-?Würfels?$/.exec(p))) {
    if (out.columnName) return false;
    out.columnName = m[2]!.replace(/-$/, '');
    out.rolls = numberOf(m[1]!) ?? 1;
    return true;
  }
  // „the number rolled“ / „the roll“ / „des Ergebnisses“: der zuvor im Absatz gewürfelte Würfel.
  if (/^(?:the number rolled|the roll|the die roll|the total|des Ergebnisses|dem Ergebnis|das Ergebnis)$/i.test(p)) {
    if (!dieContext || out.columnName || out.dice) return false;
    const d = /^(\d{0,2})W(\d{1,3})$/.exec(dieContext);
    if (d) out.dice = dieContext;
    else out.columnName = dieContext;
    return true;
  }
  // Attributsmodifikator.
  if ((m = /^(?:your |dein(?:e[mns]?)? )?(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) modifier$/i.exec(p)) || (m = /^(?:dein(?:e[mns]?)? )?(Stärke|Geschicklichkeit|Konstitution|Intelligenz|Weisheit|Charisma)s?-?[mM]odifikators?$/.exec(p))) {
    const k = abilityWord(m[1]!);
    if (!k) return false;
    out.bonus.push({ ability: k });
    return true;
  }
  if (/^the modifier of the ability(?: score)? (?:you )?increased (?:with|by) this feat$|^(?:dem |den |des )?Modifikators? (?:des|deines) (?:durch|mit) diese[sm]? Talent erhöhten Attributs$/i.test(p)) {
    out.bonus.push({ abilityChoice: CHOICE_PLACEHOLDER });
    out.fromChoice = true;
    return true;
  }
  // Übungsbonus.
  if (/^(?:your |dein(?:e[mns]?)? )?(?:Proficiency Bonus|Übungsbonus)$/i.test(p)) {
    out.bonus.push({ pb: true });
    return true;
  }
  // n × Stufe.
  const level = (cls: string, n: number): boolean => {
    out.bonus.push(/^(?:character|charakter)$/i.test(cls) ? { characterLevel: n } : { classLevel: n });
    return true;
  };
  if ((m = /^(twice|(?:two|three|four|five|six|ten|\d+) times) your (\w+) level$/i.exec(p))) {
    const n = numberOf(m[1]!.replace(/ times$/i, ''));
    return n !== null && level(m[2]!, n);
  }
  if ((m = /^your (\w+) level$/i.exec(p))) return level(m[1]!, 1);
  if ((m = /^(?:(?:das|dem|des) )?(doppelte|zweifache|dreifache|vierfache|fünffache|sechsfache|zehnfache)n? (?:deiner |der )?([a-zäöüß]+?)stufe$/i.exec(p))) {
    const n = MULTIPLE_DE[m[1]!.toLocaleLowerCase('de')];
    return n !== undefined && level(m[2]!, n);
  }
  if ((m = /^(?:deine[rmns]? |der )?([A-Za-zÄÖÜäöüß]+?)stufe$/.exec(p))) return level(m[1]!, 1);
  return false;
}

/** Betrag aus einem Ausdruck wie „1d8 plus your Wisdom modifier (minimum of 1)“; null = nicht sicher lesbar. */
export function parseGainAmount(raw: string, dieContext: string | null = null): GainAmount | null {
  let t = raw.replace(/\s+/g, ' ').trim();
  const out: GainAmount = { bonus: [] };
  const min = /\((?:minimum of|mindestens) (\d+|one|two|ein(?:e[nm]?)?|zwei)\b[^)]*\)/i.exec(t);
  if (min) {
    const n = numberOf(min[1]!);
    if (n !== null && n >= 1) out.min = n;
    t = t.replace(min[0], ' ');
  }
  // Nebensätze am Ende abschneiden („… when it first appears“, „…, and …“).
  t = t.replace(/\s*\([^)]*\)/g, ' ').replace(/\s*(?:[,;:]| and | und | while | solange | until | bis | for | für | when | wenn | which | if | falls | that | to | each | je ).*$/i, '').trim();
  // Deutsche Verben am Satzende („… verleihen“, „… zurück“, „… wiederherstellen lässt“).
  t = t.replace(/\s+(?:verleih|erhalt|erhält|gewähr|zurück|wiederher|bekomm|lässt|kannst)\w*.*$/i, '');
  t = t.replace(/[.\s]+$/, '');
  if (!t) return null;
  const parts = t.split(/\s+(?:plus|\+)\s+/i);
  for (const part of parts) if (!termOf(part, out, dieContext)) return null;
  if (!out.dice && !out.columnName && !out.bonus.length) return null;
  return out;
}

/** Ein gefundener Knopf für temporäre TP bzw. Heilung. */
export interface GainFound {
  kind: 'tempHp' | 'healFrom';
  amount: GainAmount;
  hitDie?: true;
  quote: string;
}

const quoteOf = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, 120);

/** Regeneration je Zug und Beschworenes: bleiben Text bzw. Hinweis. */
const SKIP = /\b(?:start of each of (?:your|its) turns|at the start of your turn|each of your turns|per turn|zu Beginn (?:jedes|jeder|deines) (?:deiner |seiner )?Züge?|summon|summoned|undead|aberration|vestige|familiar|thrall|beschwor|untote)\b/i;

/** Zuletzt im Text gewürfelter Würfel („roll your Martial Arts die“, „Würfle dazu mit deinem Kampfkünste-Würfel“, „roll 1d8“). */
export function rolledDieOf(text: string): string | null {
  const en = /\broll (?:your|the) ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*){0,3}) (?:die|dice)\b/.exec(text);
  if (en) return en[1]!;
  const de = /\bWürfle (?:dazu |damit )?(?:mit )?deinem ([A-ZÄÖÜ][\wäöüß-]*?)-?Würfel\b/.exec(text);
  if (de) return de[1]!.replace(/-$/, '');
  const dice = /\b(?:roll|Würfle (?:mit )?)\s*(\d{0,2})\s*[dDwW](\d{1,3})\b/.exec(text);
  return dice ? `${dice[1] ? Number(dice[1]) : 1}W${Number(dice[2])}` : null;
}

const TEMP_EN = /\btemporary hit points? (?:equal to|equals?|equal) (.+)$/i;
const TEMP_EN_DICE = /\b(?:gains?|grants?|receives?|gives?) (\d{0,2}d\d{1,3}) temporary hit points\b/i;
const TEMP_DE = /\btemporäre[nr]? Trefferpunkte[n]? in Höhe (?:von )?(.+)$/i;
const TEMP_DE_DICE = /\b(\d{0,2}W\d{1,3}) temporäre Trefferpunkte\b/;
const HEAL_EN = /\bregains? (?:a number of )?hit points? equal to (.+)$/i;
const HEAL_DE = /(?<!temporäre |temporären |temporärer )\bTrefferpunkte[n]? in Höhe (?:von |des |der )?(.+?)\s+(?:zurück|wieder)/i;
const HIT_DIE_EN = /\b(?:you can |you )?expend (?:one of your|a|one|1) hit (?:point )?di(?:e|ce)\b[^.]*?\bregain/i;
const HIT_DIE_DE = /\b(?:gibst du|gib|kannst du|verbrauchst du)\b[^.]*?\beinen (?:deiner |eigenen )?Trefferw(?:ü|u)rfel\b[^.]*?\b(?:ausgeben|aus|verbrauchen)\b[^.]*?\b(?:zurück|wiederher)/i;

/**
 * Temporäre TP bzw. Heilung in einem Satz; null = keine (oder nicht sicher lesbar). `context` = Text des Absatzes (für
 * „the number rolled“ nach „roll your X die“). Die Heilung, die parseHeal schon fasst, prüft der Aufrufer vorher.
 */
export function parseGain(sentence: string, context = ''): GainFound | null {
  const s = sentence.replace(/\s+/g, ' ').trim();
  if (SKIP.test(s)) return null;
  const die = rolledDieOf(context || s);
  const tempDice = TEMP_EN_DICE.exec(s) ?? TEMP_DE_DICE.exec(s);
  if (tempDice) {
    const amount = parseGainAmount(tempDice[1]!);
    if (amount) return { kind: 'tempHp', amount, quote: quoteOf(tempDice[0]) };
  }
  const temp = TEMP_EN.exec(s) ?? TEMP_DE.exec(s);
  if (temp) {
    const amount = parseGainAmount(temp[1]!, die);
    return amount ? { kind: 'tempHp', amount, quote: quoteOf(temp[0]) } : null;
  }
  if (/\btemporary hit points?\b|\btemporäre[nr]? Trefferpunkte/i.test(s)) return null;
  if (!/\bits hit (?:point )?di(?:e|ce)\b|\bseine[nr]? Trefferw/i.test(s) && (HIT_DIE_EN.test(s) || HIT_DIE_DE.test(s))) {
    const after = HEAL_EN.exec(s)?.[1] ?? '';
    const amount = (after ? parseGainAmount(after.replace(/^the roll(?: plus| \+)?/i, '').trim() || '0') : null) ?? { bonus: [] };
    // „equal to the roll“ → nur der Würfel; „the roll plus your Constitution modifier“ → mit Summand.
    const bonus = amount.bonus.filter((b) => b !== 0);
    return { kind: 'healFrom', hitDie: true, amount: { bonus, ...(amount.min ? { min: amount.min } : {}) }, quote: quoteOf(s) };
  }
  const heal = HEAL_EN.exec(s) ?? HEAL_DE.exec(s);
  if (heal) {
    if (/\bhalf (?:its|their|your|of) |\bHälfte\b|maximum\b/i.test(heal[1]!)) return null;
    const amount = parseGainAmount(heal[1]!, die);
    return amount ? { kind: 'healFrom', amount, quote: quoteOf(heal[0]) } : null;
  }
  return null;
}

/** Wirkung aus einem Fund (ohne Spalte; die setzt der Aufrufer nach dem Auflösen). */
export function gainEffect(g: GainFound, more: Pick<GainSpec, 'uses' | 'activation' | 'label'> = {}): Extract<Effect, { t: 'tempHp' | 'healFrom' }> {
  const a = g.amount;
  const spec: GainSpec = {};
  if (a.dice) spec.dice = a.dice;
  if (a.rolls && a.rolls > 1) spec.rolls = a.rolls;
  if (a.bonus.length) spec.bonus = [...a.bonus];
  if (a.min) spec.min = a.min;
  if (more.uses) spec.uses = more.uses;
  if (more.activation) spec.activation = more.activation;
  if (more.label) spec.label = more.label;
  return g.kind === 'tempHp' ? { t: 'tempHp', ...spec } : { t: 'healFrom', ...spec, ...(g.hitDie ? { hitDie: true as const } : {}) };
}
