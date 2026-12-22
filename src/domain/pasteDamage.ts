/**
 * Einfüge-Import, Teil Schaden: Sätze über zusätzlichen Schaden, den Bereich kritischer Treffer, Boni auf Zauber
 * (Schaden, Heilung, SG), den Mindestwurf beim Schaden, waffenlose Angriffe mit anderem Attribut und Einstimmungen werden
 * Wirkungen ('extraDamage', 'critRange', 'spellBonus', 'damageFloor', 'attackStyle', 'attunement'). Englisch (D&D Beyond)
 * und die üblichen deutschen Formeln (SRD). Rein; die Namen liest der Aufrufer (pasteRules) und reicht seine Leser herein.
 *
 * Erkannt wird nur, was die Figur selbst bewirkt – nie der Schaden eines Begleiters. Gilt etwas nur unter einer Bedingung
 * („einmal pro Zug“, „im Kampfrausch“), steht sie als `note` an der Wirkung: der Bogen zeigt dann eine eigene
 * Schadenszeile bzw. einen Hinweis und rechnet nichts dauerhaft ein.
 */
import { foreignCostOf, type OwnPool } from './pasteResources';
import { ABILITIES } from './sheet';
import type { AbilityKey, AttackGroup, CheckAmount, DamageType, Effect } from './ruleBlocks';

export interface DamageReaders {
  damageIn: (text: string) => DamageType[];
  abilitiesIn: (text: string) => AbilityKey[];
  /** Zustände in einem Satzteil, deutsch („Verängstigt“). */
  conditionsIn: (text: string) => string[];
  schoolName: (school: string) => string;
}

export interface DamageFound {
  effect: Effect;
  label: string;
  sure: 'sure' | 'unsure';
  quote: string;
}

/** Ein Absatz des Merkmals: seine Sätze, sein fettes Etikett und die Einleitung, unter der er steht. */
export interface DamageUnit {
  sentences: readonly string[];
  /** Name der Wirkung (Etikett des Unterpunkts bzw. Name des Merkmals). */
  name: string;
  /** Der Absatz gilt nur zeitweise (Aktivierung, „while … is active, you gain the following benefits“). */
  temporary: boolean;
  /** Die Einleitung („While your Rage is active, you gain …“) – für die Bedingung. */
  lead?: string;
  own?: readonly OwnPool[];
  /** Sätze der folgenden Absätze ohne Etikett – dort stehen oft die Stufen („When you reach Ranger level 11 …“). */
  after?: readonly string[];
}

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
const abilityShort = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.short ?? k;

const DICE = String.raw`\d{0,2}[dW]\d{1,3}`;
/** „1d6“, „d8“, „2W10“ → „1W6“ … */
const diceOf = (raw: string): string => raw.replace(/^(\d*)[dDwW](\d+)$/, (_m, n: string, s: string) => `${n || '1'}W${s}`);

/** Nicht die Figur schlägt zu, sondern ein Begleiter, ein Verbündeter oder jemand anderes. */
const OTHER_STRIKER = /\b(?:the|your|an?|each|every) (?:[A-Za-z]+ )?(?:beast|companion|undead|aberration|vestige|familiar|mount|spirit|steed|summon\w*|ally|elemental|construct|fiend|celestial|thrall|servant)\b[^.;]*?\b(?:deals?|hits?|moved|takes?)\b|\byou or (?:an? |one of your )?(?:ally|allies|another creature)\b|\b(?:das Tier|der Begleiter|ein Verbündeter|dein Gefährte)\b/i;
/** „…, the heron deals an extra …“: jedes andere Wesen; Angriff, Waffe und Treffer sind die der Figur. */
const OTHER_DEALS = /\bthe (?!attacks?\b|weapons?\b|strikes?\b|hits?\b|spells?\b|target\b|ammunition\b|shot\b|arrow\b)[a-z]+ deals? /;
/** Der Satz senkt oder tauscht Schaden, statt welchen dazuzugeben. */
const NOT_EXTRA = /\b(?:instead of the (?:extra|additional) damage|no (?:extra|additional) damage|doesn[’']t (?:take|deal)|forgo)\b/i;

interface Amount {
  dice?: string;
  amount?: CheckAmount;
  /** Würfel aus einer Klassentabelle („your Martial Arts die“), gedruckter Name. */
  column?: string;
}

/** „1d6 plus half your Barbarian level (round down)“, „your Charisma modifier (minimum of 1)“, „one roll of your X die“. */
function amountOf(raw: string, r: DamageReaders): Amount | null {
  const text = clean(raw.replace(/\([^)]*\)/g, ' ')).replace(/[.,;:]$/, '');
  const out: Amount = {};
  for (const term of text.split(/\s+(?:plus|und|sowie|and)\s+|\s*\+\s*/i)) {
    const dice = new RegExp(String.raw`^(?:an? )?(${DICE})\b`, 'i').exec(term);
    if (dice) {
      if (out.dice || out.column) return null;
      out.dice = diceOf(dice[1]!);
      continue;
    }
    const die = /^(?:one|a) rolls? of (?:your |the )?([A-Z][\w’' -]*?) die\b/i.exec(term) ?? /^(?:a |your )([A-Z][\w’' -]*?) die\b/.exec(term);
    if (die) {
      if (out.dice || out.column) return null;
      out.column = die[1]!;
      continue;
    }
    const value = plainAmount(term, r);
    if (value === null || out.amount !== undefined) return null;
    out.amount = value;
  }
  return out.dice || out.column || out.amount !== undefined ? out : null;
}

/** Ein Summand ohne Würfel; null = nicht zu fassen („twice your …“). */
function plainAmount(term: string, r: DamageReaders): CheckAmount | null {
  const t = term.trim();
  const n = /^(\d{1,2})\b/.exec(t);
  if (n) return Number(n[1]);
  if (/\b(?:twice|double|three times|five times|doppelte|doppelten)\b/i.test(t)) return null;
  if (/^(?:one-)?half (?:of )?your [A-Z][\w’'-]* level\b|^(?:der )?Hälfte deiner [\p{L}]+stufe\b/iu.test(t)) return { halfClassLevel: true };
  if (/^half\b|^(?:der )?Hälfte\b/i.test(t)) return null;
  if (/^your Proficiency Bonus\b|^(?:deines )?Übungsbonus\b/i.test(t)) return { pb: true };
  if (/^your (?!character\b)[A-Z][\w’'-]* level\b/.test(t)) return { classLevel: true };
  const ab = /^(?:your )?(\w+) modifier\b/i.exec(t)?.[1] ?? /^(?:deines? |dein )?(\p{L}+)modifikators?\b/iu.exec(t)?.[1];
  const key = ab ? r.abilitiesIn(ab)[0] : undefined;
  return key ? { ability: key } : null;
}

/** Zeitpunkte und Treffer-Formeln, die keine Einschränkung sind (sie heißen im Bogen einfach „bei einem Treffer“). */
const HIT_TIMING = /\b(?:when(?:ever)?|each time|if|once) you (?:attack a creature and )?(?:hit|damage) (?:it|a (?:creature|target)|with (?:it|an?))\b[^,.;]*|\bon a hit\b|\bwhen you (?:do|do so)\b|\bwhen you reach [^,.;]*|\bwenn du (?:eine Kreatur|ein Ziel)\b(?![^,.;]*\bPaktwaffe\b)[^,.;]*?\btriffst\b/gi;
const CONDITION_WORD = /\b(?:while|when(?:ever)?|if|until|unless|for \d+ (?:minutes?|hours?|rounds?)|solange|während|wenn|sofern|falls)\b/i;

/** Einleitung „While you aren’t wearing armor …, you gain the following benefits“. */
const NO_ARMOR_LEAD = /\b(?:aren[’']t|not) wearing (?:any )?armor\b/i;

/** Bedingung einer Wirkung in kurzen deutschen Worten; '' = gilt immer. `scope` = Satz ohne das, was der Treffer noch
 * bewirkt („… and reduce its Speed until …“). */
function conditionNote(sentence: string, scope: string, unit: DamageUnit, kind: 'damage' | 'spell', r: DamageReaders): string {
  const out: string[] = [];
  let rest = scope;
  const take = (re: RegExp, text: string | ((m: RegExpExecArray) => string)): boolean => {
    const m = re.exec(rest);
    if (!m) return false;
    out.push(typeof text === 'string' ? text : text(m));
    rest = rest.replace(re, ' ');
    return true;
  };
  const all = unit.sentences.join(' ');
  if (/\bonce (?:per|each) turn\b|\bonce (?:on|during) each of your turns\b|\bonly once per turn\b|\bOn each of your turns\b[^.]*\bfirst\b|\beinmal (?:pro Zug|in jedem deiner Züge)\b/i.test(all)) out.push('einmal pro Zug');
  // Bedingung aus Satz oder Einleitung: „while your Rage is active“, „While your X is active“.
  const active = /\b[Ww]hile (?:your |the )?([A-Z][\w’'-]*(?: [A-Z][\w’'-]*)*) (?:feature )?is active\b/;
  const rage = /\bwhile (?:you[’']re |you are )?raging\b|\bwhile your Rage is active\b|\bim Kampfrausch\b/i;
  if (!take(rage, 'im Kampfrausch') && !take(active, (m) => `solange ${m[1]!} wirkt`) && unit.temporary) {
    const m = unit.lead ? active.exec(unit.lead) : null;
    out.push(unit.lead && rage.test(unit.lead) ? 'im Kampfrausch' : m ? `solange ${m[1]!} wirkt` : unit.lead && NO_ARMOR_LEAD.test(unit.lead) ? 'ohne Rüstung' : 'nur zeitweise');
  }
  if (kind === 'damage') {
    take(/\b(?:when(?:ever)? )?(?:you make an attack roll )?with Advantage\b(?: and hit)?|\b(?:if|when) you (?:have|had) Advantage\b[^,.;]*|\bim Vorteil\b/i, 'bei einem Treffer mit Vorteil');
    take(/\bmissing any (?:of its )?Hit Points\b|\bbelow (?:its|their) Hit Point maximum\b|\bdoesn[’']t have all its Hit Points\b|\bif it is Bloodied\b|\bnicht mehr all seine Trefferpunkte\b/i, 'Ziel schon verletzt');
    take(/\bBloodied\b/, 'Ziel höchstens bei halben TP');
    take(/\b(?:creature|target)s? (?:that (?:has|have)|with|under) the ([A-Z]\w+) condition\b/, (m) => `Ziel ist ${(r.conditionsIn(m[1]!)[0] ?? m[1]!).toLocaleLowerCase('de')}`);
    rest = rest.replace(HEAVY, ' '); // steht schon in der Gruppe
    take(/\bHeavy property\b|\bHeavy weapon\b/i, 'mit schwerer Waffe');
    take(/\bas part of the Attack action\b/i, 'bei der Aktion Angriff');
    take(/\bWild Shape\b[^,.;]*|\bin Tiergestalt\b/, 'in Tiergestalt');
    take(/\bIf you move at least (\d+) feet[^,.;]*/i, (m) => `nach ${Math.round((Number(m[1]) / 5) * 15) / 10} m gerader Bewegung`.replace('.', ','));
    take(/\bSneak Attack\b/, 'mit Hinterhältigem Angriff');
    take(/\b(?:during|on) (?:that|the first) round\b/i, 'erste Runde');
    if (/\bUnarmed Strikes?\b/i.test(sentence) && !/\bweapon\b/i.test(sentence)) out.push('nur waffenlos');
    if (/\bcasting a spell\b/i.test(sentence)) out.push('mit Angriff oder Zauber');
    if (foreignCostOf(sentence, unit.own ?? [])) out.push('beim Einsetzen');
    else if (/\byou can use (?:it|this (?:benefit|feature)) a number of times\b/i.test(all)) out.push('kostet eine Nutzung');
    if (/\bFor (?:\d+|one|ten) (?:minutes?|hours?)\b/i.test(rest)) out.push('nur zeitweise');
  }
  rest = rest.replace(HIT_TIMING, ' ');
  if (CONDITION_WORD.test(rest) && !out.includes('nur zeitweise') && !out.some((x) => x !== 'einmal pro Zug' && x !== 'nur waffenlos')) out.push('Bedingung siehe Text');
  // „You can deal this extra damage a number of times equal to your X modifier“: eigene Grenze, nur genannt.
  const times = /\bthis extra damage a number of times equal to your (\w+) modifier\b/i.exec(all);
  const ab = times ? r.abilitiesIn(times[1]!)[0] : undefined;
  if (kind === 'damage' && ab) out.push(`${abilityShort(ab)}-Mod-mal je Langer Rast`);
  return [...new Set(out)].join(', ');
}

/** „a weapon that has the Heavy property“ – die Eigenschaft Schwer. */
const HEAVY = /\b(?:with|using) (?:a |an )?(?:\w+ )?(?:weapons? (?:that (?:has|have)|with) the Heavy property|Heavy weapons?)\b|\bmit einer (?:schweren Waffe|Waffe mit der Eigenschaft Schwer)\b/i;

/** Bei welchen Angriffen der Zusatzschaden gilt. */
function groupOf(s: string): AttackGroup {
  if (/\bWild Shape\b|\bcasting a spell\b|\bTiergestalt\b/i.test(s)) return 'feature';
  if (/\bStrength-based attack\b|\battack[^.;]*?\busing Strength\b|\bstärkebasiert/i.test(s)) return 'strength';
  if (HEAVY.test(s)) return 'heavy';
  const unarmed = /\bUnarmed Strikes?\b|\bwaffenlosen? Angriff/i.test(s);
  if (/\bmelee\b|\bNahkampf/i.test(s)) return unarmed ? 'meleeUnarmed' : 'melee';
  if (/\branged\b|\bAmmunition\b|\bFernkampf/i.test(s)) return 'ranged';
  return unarmed && !/\bweapon\b|\bWaffe\b/i.test(s) ? 'meleeUnarmed' : 'weapon';
}

/** Steigerung in einem Folgesatz: „increases to 1d6 when you reach X level 11“, „… levels 9 (2d6) and 16 (3d6)“. */
function stepsOf(sentence: string): { level: number; dice: string }[] {
  if (!/\bincreases?\b|\berhöht\b|\bsteigt\b|\bwird auf\b/i.test(sentence) || !/\bdamage\b|\bSchaden\b|\bdie\b|^It\b/i.test(sentence)) return [];
  const pairs = [...sentence.matchAll(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\.?(?: level| Stufe)? \((${DICE})\)`, 'gi'))].map((m) => ({ level: Number(m[1]), dice: diceOf(m[2]!) }));
  const levels = pairs.length ? [] : [...sentence.matchAll(/\blevels? (\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)[- ]level\b|\b(\d{1,2})(?:st|nd|rd|th) level\b|\bStufe (\d{1,2})\b|\b(\d{1,2})\. Stufe\b/gi)].map((m) => Number(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]));
  const dice = pairs.length ? [] : [...sentence.matchAll(new RegExp(String.raw`\b(?:to|auf) (${DICE})`, 'gi'))].map((m) => diceOf(m[1]!));
  const out = pairs.length ? pairs : levels.length === dice.length ? levels.map((level, i) => ({ level, dice: dice[i]! })) : [];
  return out.filter((x) => x.level >= 2 && x.level <= 20);
}

/** Zusätzlicher Schaden eines Absatzes, mit seinen Stufen. */
function extraDamageOf(unit: DamageUnit, r: DamageReaders): DamageFound[] {
  const out: DamageFound[] = [];
  const ss = unit.sentences.map(clean);
  for (let i = 0; i < ss.length; i++) {
    const s = ss[i]!;
    const next = ss[i + 1] ?? '';
    if (OTHER_STRIKER.test(s) || OTHER_DEALS.test(s) || NOT_EXTRA.test(s) || !/\byou(?:r)?\b|\bdu\b|\bdeine/i.test(s)) continue;
    // Nur für den nächsten Angriff bzw. den gewählten Schuss: kein eigener Zusatzschaden.
    if (/\bthe next (?:time|attack)\b|\bthat attack hits\b|\bbeim nächsten\b/i.test(s)) continue;
    let found: Amount | null = null;
    let typeText = '';
    // „When you do, the target takes …“: Bedingung und Angriff stehen im Satz davor.
    const ctx = /^When you do\b/.test(s) && i > 0 ? `${ss[i - 1]!} ${s}` : s;
    const dice = new RegExp(String.raw`\b(?:takes?|deals?|dealing|take|suffers?)\b[^.;]*?\b(?:extra|additional) (${DICE})\b( [^.;]*?)? ?damage\b`, 'i').exec(s)
      ?? new RegExp(String.raw`\bzusätzlich (${DICE})( [^.;]*?)? ?\p{L}*schaden\b`, 'iu').exec(s);
    const equal = /\b(?:extra|additional)( [A-Z][^.;]*?)? damage\b[^.;]*?\bequal to (.+?)(?= (?:whenever|when|if|while|to the target|on a hit)\b|[,;]|\.?$)/i.exec(s);
    const bare = /\b(?:deals?|takes?|dealing)\b[^.;]*?\b(?:extra|additional)( [A-Z][^.;]*?)? damage\b/i.exec(s);
    const equals = bare && !equal ? /^The (?:extra|additional) damage (?:equals|is equal to) (.+?)\.?$/i.exec(next) : null;
    const bonus = new RegExp(String.raw`\ban? (${DICE}) bonus to the attack[’']s damage roll\b`, 'i').exec(s);
    if (dice) {
      found = { dice: diceOf(dice[1]!) };
      typeText = dice[0];
    } else if (equal) {
      found = amountOf(equal[2]!, r);
      typeText = equal[1] ?? '';
    } else if (equals && bare) {
      found = amountOf(equals[1]!, r);
      typeText = bare[1] ?? '';
    } else if (bonus) found = { dice: diceOf(bonus[1]!) };
    if (!found) continue;
    // Schadensart: im Satz oder im Folgesatz („The extra damage is Necrotic or Radiant“).
    const later = ss.slice(i + 1).find((x) => /^The (?:extra )?damage(?: type)? is\b|^Der (?:zusätzliche )?Schaden ist\b/i.test(x)) ?? '';
    const damage = r.damageIn(typeText).length ? r.damageIn(typeText) : /\bsame type\b|\bgleichen Art\b/i.test(later) ? [] : r.damageIn(later);
    const hit = dice ?? equal ?? bare ?? bonus;
    const at = ctx.length - s.length + (hit ? hit.index + hit[0].length : s.length);
    const note = conditionNote(ctx, ctx.slice(0, at) + ctx.slice(at).split(/,(?! ?(?:if|when|while|unless|sofern|wenn|falls)\b)| and /)[0]!, unit, 'damage', r);
    // Ohne Bedingung zählt er dauerhaft mit: nur bei eindeutigem Satzbau, sonst „bei einem Treffer“.
    const always = note === '' && !/\byou (?:can|may)\b|\bkannst\b/i.test(s) && !equal && !equals && !bonus;
    const base: Extract<Effect, { t: 'extraDamage' }> = { t: 'extraDamage', on: groupOf(ctx) };
    if (found.dice) base.dice = found.dice;
    if (found.column) base.column = `?${found.column}`;
    if (found.amount !== undefined) base.amount = found.amount;
    if (damage.length) base.damage = damage;
    base.label = unit.name;
    if (!always) base.note = note || 'bei einem Treffer';
    if (out.some((x) => x.effect.t === 'extraDamage' && x.effect.label === base.label)) continue;
    out.push({ effect: base, label: 'Zusätzlicher Schaden', sure: 'sure', quote: s });
    if (!found.dice) continue;
    for (const x of [...ss.slice(i + 1), ...(unit.after ?? []).map(clean)]) {
      for (const st of stepsOf(x)) out.push({ effect: { ...base, dice: st.dice, level: st.level }, label: 'Zusätzlicher Schaden (ab Stufe)', sure: 'sure', quote: x });
    }
  }
  return out;
}

/** „score a Critical Hit on a roll of 19 or 20“, „… eine 19 oder eine 20 würfelst“. */
function critOf(s: string): number | null {
  if (!/\bCritical Hit\b|\bkritische[nr]? Treffer/i.test(s)) return null;
  const m = /\b(?:on a (?:d20 )?roll of|roll(?:s|ing)? an?|a roll of) (\d{1,2})(?:\s*(?:[–-]|to|or|and|,)\s*(?:an? )?(?:19(?:,? or )?)?20|\s*or higher)\b/i.exec(s)
    ?? /\b(?:eine |Ergebnis von )(\d{1,2})(?:\s*(?:[–-]|bis|oder|und)\s*(?:eine )?20)\b/i.exec(s);
  const n = m ? Number(m[1]) : NaN;
  return n >= 15 && n <= 19 ? n : null;
}

/** Boni auf Zauber eines Satzes (`next` = Folgesatz). */
function spellBonusOf(s: string, next: string, unit: DamageUnit, r: DamageReaders): Extract<Effect, { t: 'spellBonus' }>[] {
  const out: Extract<Effect, { t: 'spellBonus' }>[] = [];
  const note = (): { note?: string } => {
    const n = unit.temporary ? conditionNote('', '', unit, 'spell', r) : '';
    return n ? { note: n } : {};
  };
  // Schaden: „add your Wisdom modifier to the damage you deal with any Cleric cantrip“, „… one damage roll of any Mage
  // Evocation spell you cast“, „when a spell you cast deals Fire damage, you can add your X modifier …“.
  const add = /\badd your (\w+) modifier to (?:the damage|one (?:of the )?damage rolls?|one of the spell[’']s damage rolls|that spell[’']s damage|the spell[’']s damage)\b/i.exec(s)
    ?? /\bdeinen (\p{L}+)modifikator (?:zum Schaden|zu (?:einem|dem) (?:der )?Schadenswu?ü?rfe?)\b/iu.exec(s);
  const ability = add ? r.abilitiesIn(add[1]!)[0] : undefined;
  if (add && ability && /\b(?:spell|cantrip)s?\b|\bZauber/i.test(s)) {
    const e: Extract<Effect, { t: 'spellBonus' }> = { t: 'spellBonus', to: 'damage', amount: { ability } };
    const school = /\b(Abjuration|Conjuration|Divination|Enchantment|Evocation|Illusion|Necromancy|Transmutation) (?:spells?|cantrips?)\b/i.exec(s);
    const types = /\bdeals? (.+?) damage\b/i.exec(s);
    if (/\bcantrips?\b|\bZaubertrick/i.test(s)) e.cantrips = true;
    if (/\b(?:any|an?|your) [A-Z]\w+ (?:[A-Z]?\w+ )?(?:spells?|cantrips?)\b/.test(s) && !(school && !new RegExp(String.raw`\b[A-Z]\w+ ${school[1]}`, 'i').test(s))) e.classOnly = true;
    if (school) e.school = r.schoolName(school[1]!);
    const damage = types ? r.damageIn(types[0]) : [];
    if (damage.length) e.damage = damage;
    // Ohne jede Eingrenzung zu ungenau („… to the damage roll“ eines einzelnen Zaubers).
    if (e.cantrips || e.classOnly || e.school || e.damage) out.push({ ...e, ...note() });
  }
  // Heilung: „… regains additional Hit Points equal to 2 plus the spell slot’s level“ (auch über zwei Sätze).
  const both = `${s} ${next}`;
  const heal = /\bspell\b/i.test(s) && /\b(?:restores?|regains?)\b/i.test(s) && /\badditional Hit Points\b/i.test(s)
    ? /\b(?:additional )?Hit Points (?:equal to|equals?) (?:(\d+)|your (\w+) modifier)( (?:plus|\+) the spell(?: slot)?[’']s level)?/i.exec(both)
    : /\bZauber\b/.test(s) && /\bzusätzliche Trefferpunkte\b/i.test(s) ? /\bzusätzlichen Trefferpunkte betragen (\d+)()( plus Zauberplatzgrad)?/i.exec(both) : null;
  if (heal) {
    const ab = heal[2] ? r.abilitiesIn(heal[2])[0] : undefined;
    const amount: CheckAmount | null = heal[1] ? Number(heal[1]) : ab ? { ability: ab } : null;
    if (amount !== null) out.push({ t: 'spellBonus', to: 'heal', amount, ...(heal[3] ? { perGrade: true as const } : {}), ...note() });
  }
  if (/\broll one or more dice to restore Hit Points\b[^.]*?\bspell\b/i.test(both) && /\buse the highest number possible for each die\b/i.test(both)) {
    const down = /\bto a creature (?:at|with) 0 Hit Points\b/i.test(both);
    out.push({ t: 'spellBonus', to: 'heal', max: true, ...(down ? { note: 'nur bei einem Ziel mit 0 TP' } : note()) });
  }
  // SG und Zauberangriff: „+1 bonus to your spell save DC“, „The spell save DC of your X spells increases by 1“.
  const dc = /\+(\d) bonus to (?:your |the )?(?:spell attack rolls and (?:your |the )?)?(?:saving throw DCs?|spell save DC)\b/i.exec(s) ?? /\bspell save DC\b[^.;]*?\bincreases? by (\d)\b/i.exec(s);
  const atk = /\+(\d) bonus to (?:your |the )?(?:spell save DC and (?:your |the )?)?spell attack rolls\b/i.exec(s);
  const cls = /\bof your ([A-Z]\w+) spells\b|\byour [A-Z]\w+ spells\b/.test(s) ? { classOnly: true as const } : {};
  if (dc) out.push({ t: 'spellBonus', to: 'dc', amount: Number(dc[1]), ...cls, ...note() });
  if (atk) out.push({ t: 'spellBonus', to: 'attack', amount: Number(atk[1]), ...cls, ...note() });
  return out;
}

const UP_TO: Record<string, number> = { four: 4, five: 5, six: 6, vier: 4, fünf: 5, sechs: 6 };

/** Alle Funde eines Absatzes. */
export function damageEffectsOf(unit: DamageUnit, r: DamageReaders): DamageFound[] {
  const out: DamageFound[] = extraDamageOf(unit, r);
  const ss = unit.sentences.map(clean);
  ss.forEach((s, i) => {
    const push = (effect: Effect, label: string): void => {
      if (!out.some((x) => JSON.stringify(x.effect) === JSON.stringify(effect))) out.push({ effect, label, sure: 'sure', quote: s });
    };
    const crit = critOf(s);
    if (crit !== null) {
      // Nur gegen ein bestimmtes Ziel oder zeitweise: der Bogen würfe sonst immer damit.
      const limited = unit.temporary || /\bagainst (?:the|that|a|an) (?:cursed |marked |chosen )?(?:target|creature)\b|\bwhile\b|\buntil\b|\bfor \d+\b|\bgegen das\b|\bsolange\b/i.test(s);
      push(limited ? { t: 'note', text: `Kritischer Treffer ab ${crit}, nur unter einer Bedingung (siehe Text).` } : { t: 'critRange', from: crit }, 'Kritischer Treffer');
    }
    for (const e of spellBonusOf(s, ss[i + 1] ?? '', unit, r)) push(e, 'Bonus auf Zauber');
    const att = /\battune (?:yourself )?to (?:up to |as many as )?(\w+) (?:magic )?items\b/i.exec(s) ?? /\bauf bis zu (\w+) (?:magische )?Gegenstände\b[^.]*?\beinstimmen\b/i.exec(s);
    const max = att ? UP_TO[att[1]!.toLowerCase()] : undefined;
    if (max && !unit.temporary) push({ t: 'attunement', max }, 'Einstimmungen');
    if (/\btreat any 1 or 2 on a damage die as a 3\b/i.test(s) && /\bMelee\b/i.test(s) || /\bErgebnisse des Schadenswürfels von 1 oder 2 als 3\b/.test(s) && /\bNahkampf/.test(s)) push({ t: 'damageFloor', min: 3 }, 'Mindestwurf beim Schaden');
    // Waffenlos mit Geschicklichkeit, Würfel aus der Klassentabelle („… equal to a roll of your X die plus your Dexterity modifier“).
    const style = /\bYou can use (\w+) instead of Strength for the attack rolls of your Unarmed Strikes\b/i.exec(s);
    const ab = style ? r.abilitiesIn(style[1]!)[0] : undefined;
    if (style && ab) {
      const die = /\bUnarmed Strike\b[^.]*?\bequal to (?:a|one) roll of your ([A-Z][\w’' -]*?) die\b/.exec(ss[i + 1] ?? '');
      const unarmored = unit.lead !== undefined && NO_ARMOR_LEAD.test(unit.lead);
      push({ t: 'attackStyle', weapons: 'none', unarmed: true, abilities: [ab], ...(die ? { column: `?${die[1]!}` } : {}), ...(unarmored ? { unarmored: true } : {}) }, 'Waffenloser Angriff');
    }
  });
  return out;
}
