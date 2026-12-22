/**
 * Einfüge-Import, Teil Würfe: Sätze über Vorteil, Wurf-Boni, Mindestwurf und Rettungswurf-Bonus nach Attribut werden
 * Wirkungen ('advantage', 'checkBonus', 'rollFloor', 'saveBonusAbility'). Englisch (D&D Beyond) und deutsch (SRD).
 * Rein; die Namen von Attributen und Fertigkeiten liest der Aufrufer (pasteRules) und reicht seine Leser herein.
 *
 * Erkannt wird nur, was die Figur selbst betrifft („you have Advantage …“, „du bist … im Vorteil“). Vorteile für ein
 * Ziel, für Verbündete oder nur für den nächsten Wurf bleiben Text. Ein Vorteil mit Einschränkung („… while in icy
 * terrain“, „… against the creature“) bekommt den Satz als Bedingung (`note`) – der Bogen zeigt ihn dann als Hinweis.
 */
import type { AbilityKey, CheckAmount, Effect } from './ruleBlocks';

export interface RollReaders {
  abilitiesIn: (text: string) => AbilityKey[];
  skillsIn: (text: string) => string[];
}

export interface RollFound {
  effect: Effect;
  label: string;
  sure: 'sure' | 'unsure';
}

const quoteOf = (s: string): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 120 ? `${t.slice(0, 119)}…` : t;
};

/** Nur einmal, nur der nächste Wurf, alle W20-Tests: kein dauerhaftes Zeichen. */
const ONE_SHOT = /\bnext\b|\bthe roll\b|\bthat roll\b|\bD20 Tests?\b|\bthis turn\b|\bnächste[nmr]?\b|\bW20-Tests?\b|\bdiesem Wurf\b/i;
/** Einschränkung hinter dem Ziel: dann nur unter dieser Bedingung. */
const QUALIFIED = /\b(?:against|that|which|while|when|whenever|if|made|you make|as part|in (?:icy|snowy|dim|darkness|bright)|within|involv\w*|to (?:avoid|end|resist|maintain|track|find|hide|recall)|for (?:\d+|one|the)|gegen|die du|wenn|solange|während|falls|um (?:zu|den|die|das))\b/i;
/** Ein anderer ist im Vorteil (Ziel, Verbündete, Gegner) – nicht die Figur. */
const OTHER_SUBJECT = /\b(?:the target|targets?|the creature|creatures?|allies|ally|enemies|enemy|it|they|each|the vestige|das Ziel|Ziele|die Kreatur|Kreaturen|Verbündete\w*|Gegner)\s+(?:also\s+)?(?:has|have|gains?|hat|haben|erhält|erhalten|ist|sind)\b[^.]*?\b(?:Advantage|im Vorteil|Vorteil)\b/i;

/** Ein anderer bekommt den Bonus („Each creature of your choice … gains a bonus to saving throws“) – nicht die Figur.
 * „You and your allies in the aura gain …“ gilt auch für die Figur. */
const OTHER_GETS = /\b(?:each|every|one|a|the) (?:creature|ally|target|willing creature)\b|\b(?:each|every)\b[^.]*?\b(?:gains|has|gets|adds)\b|\b(?:creatures?|allies|targets?)\s+(?:[^.]*?\s)?(?:gains?|has|have|gets?|adds?)\b|\b(?:it|they)\s+(?:gains?|has|have|gets?|adds?)\b|\b(?:jede|eine|die) (?:Kreatur|Verbündete\w*|Ziel)\b|\b(?:Kreaturen|Verbündete\w*|Ziele)\s+(?:[^.]*?\s)?(?:erhalten|haben|addieren)\b/i;
const SELF_TOO = /\b[Yy]ou and (?:each of )?(?:your |each )?(?:allies|ally|companions?)\b|\b[Dd]u und (?:deine |alle |jede[rn]? )?Verbündete\w*/;
/** Der Wurf-Bonus ab `at` betrifft einen anderen (Subjekt vor der Fundstelle). */
const SELF_GETS = /\b[Yy]ou (?:also )?(?:gain|have|get|add|can add)\b|\bdu (?:erhältst|hast|addierst|kannst)\b|\b(?:erhältst|hast|addierst|kannst) du\b/;
const forOther = (s: string, at: number): boolean => {
  const before = s.slice(0, at);
  return OTHER_GETS.test(before) && !SELF_TOO.test(before) && !SELF_GETS.test(before);
};

/** Ziel-Wörter eines Vorteils aus dem Satzteil nach „Advantage on“ bzw. vor „im Vorteil“. */
function advantageTargets(clause: string, r: RollReaders): { on: 'skill' | 'ability' | 'initiative' | 'deathSave' | 'attack'; ids?: string[] }[] {
  const out: { on: 'skill' | 'ability' | 'initiative' | 'deathSave' | 'attack'; ids?: string[] }[] = [];
  if (/\bdeath saving throws?\b|\bTodesrettungsw[uü]rf/i.test(clause)) return [{ on: 'deathSave' }];
  if (/\bsaving throws?\b|Rettungsw[uü]rf/i.test(clause)) return [];
  if (/\bInitiative/i.test(clause)) out.push({ on: 'initiative' });
  // „Strength (Athletics)“ / „Stärkewürfen (Athletik)“: die Fertigkeit in Klammern; das Attribut davor gehört dazu.
  const skills: string[] = [];
  const rest = clause.replace(/[\p{L}-]+\s*\(([^)]*)\)/gu, (_m, inner: string) => {
    skills.push(...r.skillsIn(inner));
    return ' ';
  });
  if (skills.length) out.push({ on: 'skill', ids: [...new Set(skills)] });
  if (/\bchecks?\b|w[uü]rf/i.test(rest)) {
    const abil = r.abilitiesIn(rest.replace(/\bInitiative\w*/gi, ' ').replace(/\b(?:Angriffs|Rettungs)\w*/gi, ' '));
    if (abil.length) out.push({ on: 'ability', ids: abil });
    else if (/\b(?:all|any) ability checks?\b|\balle[nr]? Attributsw[uü]rf/i.test(rest)) out.push({ on: 'ability' });
  }
  if (/\battack rolls?\b|\bAngriffsw[uü]rf/i.test(clause)) out.push({ on: 'attack' });
  return out;
}

/** Vorteile eines Satzes; `temporary`: der Satz gilt nur zeitweise (dann immer mit Bedingung). */
function advantagesOf(s: string, r: RollReaders): RollFound[] {
  // „… choose yourself or a willing creature to have Advantage“: wen es trifft, entscheidet erst der Tisch.
  if (/\bto have Advantage\b|\bwilling creature\b|\bbereitwillige Kreatur\b/i.test(s)) return [];
  if (OTHER_SUBJECT.test(s) && !/\byou (?:have|gain)\b|\bdu (?:hast|bist|erhältst)\b/i.test(s)) return [];
  const en = /\b(?:you|You)\b[^.;]*?\b(?:have|gain|gaining|get|also have)(?: an?)? Advantage on ([^.;]+)/.exec(s);
  const deA = /\bbei ([^.;]+?) im Vorteil\b/i.exec(s);
  const deB = /\b(?:hast|erhältst|bekommst) du Vorteil (?:bei|auf) ([^.;]+)|\bdu (?:hast|erhältst) (?:auch )?Vorteil (?:bei|auf) ([^.;]+)/i.exec(s);
  const m = en ?? deA ?? deB;
  const clause = m?.[1] ?? m?.[2];
  if (!m || !clause) return [];
  // „If you have Advantage on …“ / „Wenn du bei … im Vorteil bist“ ist eine Bedingung, kein Vorteil.
  if (/\b(?:if|when|whenever|unless|while)\s*$/i.test(s.slice(0, m.index)) || /\b(?:wenn|falls|sofern|solange|sobald) du\s*$/i.test(s.slice(0, m.index))) return [];
  if (ONE_SHOT.test(clause)) return [];
  const targets = advantageTargets(clause, r);
  if (!targets.length) return [];
  // Steht nach den Zielwörtern noch eine Einschränkung, gilt der Vorteil nur dann.
  const after = clause.replace(/^[^,]*?\b(?:checks?|rolls?|throws?|w[uü]rfen?)\b/i, '');
  // Zweck hinter dem Ziel („… checks to identify magic items“, „… made to escape a grapple“) schränkt ebenfalls ein.
  const purpose = /^[^,]*?\b(?:made )?to [a-z]+\b|^[^,]*?\bum\b[^,]*?\bzu\b/i.test(after);
  const qualified = purpose || QUALIFIED.test(after) || QUALIFIED.test(clause.replace(/\([^)]*\)/g, '').replace(/\b(?:checks?|rolls?)\b.*$/i, '')) || targets.some((t) => t.on === 'attack');
  const note = qualified ? quoteOf(s) : undefined;
  return targets.map((t) => {
    const effect: Effect = { t: 'advantage', on: t.on };
    if (t.ids?.length) effect.ids = t.ids;
    if (note) effect.note = note;
    return { effect, label: 'Vorteil', sure: note ? 'unsure' : 'sure' };
  });
}

const UNPROFICIENT = /\bdoesn[’']?t (?:already |otherwise )?(?:include|use)\b|\bdoes not (?:already |otherwise )?(?:include|use)\b|\black\b|\bnicht geübt\b|\bnicht bereits\b|\bsonst nicht\b|\bungeübt/i;
const ROUND_UP = /\bround(?:ed)? up\b|\baufgerundet\b/i;

/** „half your Proficiency Bonus … to any ability check …“ / „die Hälfte deines Übungsbonus … jedem Attributswurf“. */
function halfPbOf(s: string, r: RollReaders): RollFound[] {
  const en = /\badd half (?:of )?your Proficiency Bonus\b[^.]*?\bto any (.*?)\bchecks?\b([^.]*)/i.exec(s);
  const de = /\b(?:die )?Hälfte deines Übungsbonus\b[^.]*?\b(?:jedem|allen|auf (?:jeden|alle)) (\p{L}*?)(?:Attributs)?w[uü]rf\p{L}*([^.]*)/iu.exec(s);
  const m = en ?? de;
  if (!m || forOther(s, m.index)) return [];
  const amount: CheckAmount = ROUND_UP.test(s) ? { halfPb: true, up: true } : { halfPb: true };
  const tail = `${m[2] ?? ''}`;
  const skillOnly = /\bskill(?: proficiency)?\b|\bFertigkeit\b/i.test(tail);
  const abil = r.abilitiesIn(m[1] ?? '');
  // Nur ungeübt, wenn der Satz es sagt („… that doesn't already use your Proficiency Bonus“, „… nicht geübt bist“).
  const unproficient = UNPROFICIENT.test(s);
  const effect: Effect = skillOnly ? { t: 'checkBonus', on: 'skill', amount } : { t: 'checkBonus', on: 'ability', amount };
  if (unproficient) effect.onlyUnproficient = true;
  if (!skillOnly && abil.length) effect.ids = abil;
  return [{ effect, label: 'Bonus auf Würfe', sure: 'sure' }];
}

/** „bonus to your Intelligence (Arcana or Religion) checks … equals your Wisdom modifier (minimum of +1)“. */
function skillBonusOf(s: string, next: string | undefined, r: RollReaders): RollFound[] {
  const en = /\bbonus to (?:your |any )?(\w+) \(([^)]+)\) checks?\b/i.exec(s);
  const de = /\bBonus auf (?:deine |alle )?(\p{L}+?)w[uü]rfe? \(([^)]+)\)/iu.exec(s);
  const m = en ?? de;
  if (!m?.[2]) return [];
  const skills = r.skillsIn(m[2]);
  if (!skills.length) return [];
  const around = `${s} ${next ?? ''}`;
  const mod = /\b(?:equal to|equals) your (\w+) modifier\b/i.exec(around) ?? /\b(?:entspricht|in Höhe) (?:deinem|deines) (\p{L}+?)-?modifikators?\b/iu.exec(around);
  const ab = mod?.[1] ? r.abilitiesIn(mod[1])[0] : undefined;
  if (!ab) return [];
  const min = /\bminimum(?: bonus)? of \+(\d)|\bmindestens \+(\d)/i.exec(around);
  const effect: Effect = { t: 'checkBonus', on: 'skill', ids: skills, amount: { ability: ab } };
  if (min) effect.min = Number(min[1] ?? min[2]);
  return [{ effect, label: 'Bonus auf Würfe', sure: 'sure' }];
}

/** „treat a d20 roll of 9 or lower as a 10“ / „Stärkewert statt des Gesamtergebnisses“. */
function floorsOf(s: string, r: RollReaders): RollFound[] {
  const en = /\btreat (?:a d20 roll|a roll|the d20 roll|any d20 roll) of (\d+) or lower(?: on the d20)? as an? (\d+)\b/i.exec(s);
  const de = /\bein(?:en)? W20-(?:Ergebnis|Wurf) von (\d+) oder (?:darunter|weniger) als (\d+)\b/i.exec(s);
  const m = en ?? de;
  if (m?.[2]) {
    const min = Number(m[2]);
    if (/\bskill\b[^.]*?\bproficienc|\bproficienc\w*[^.]*?\bskill|Übungen? in Fertigkeiten|Fertigkeit\p{L}*[^.]*?geübt|geübt\p{L}*[^.]*?Fertigkeit/iu.test(s)) {
      return [{ effect: { t: 'rollFloor', on: 'proficientSkills', min }, label: 'Mindestwurf', sure: 'sure' }];
    }
    const abil = r.abilitiesIn(s.slice(0, m.index));
    if (abil.length) return [{ effect: { t: 'rollFloor', on: 'ability', ids: abil, min }, label: 'Mindestwurf', sure: 'unsure' }];
    return [];
  }
  const sc = /\btotal for an? (\w+) check( or (?:an? )?\w+ saving throw)? is less than your \w+ score/i.exec(s)
    ?? /\bGesamtergebnis deines (\p{L}+?)wurfs( oder (?:deines )?\p{L}+?rettungswurfs)? unter deinem \p{L}+?wert\b/iu.exec(s);
  if (sc?.[1]) {
    const ab = r.abilitiesIn(sc[1])[0];
    if (!ab) return [];
    const out: RollFound[] = [{ effect: { t: 'rollFloor', on: 'ability', ids: [ab], min: 'score' }, label: 'Mindestwurf', sure: 'sure' }];
    if (sc[2]) out.push({ effect: { t: 'rollFloor', on: 'save', ids: [ab], min: 'score' }, label: 'Mindestwurf', sure: 'sure' });
    return out;
  }
  return [];
}

/** „bonus to saving throws equal to your Charisma modifier“ / „Bonus in Höhe deines Charismamodifikators … auf Rettungswürfe“. */
function saveAbilityOf(s: string, r: RollReaders): RollFound[] {
  const en = /\bbonus to (?:all |your |their |the )?saving throws? equal to your (\w+) modifier/i.exec(s)
    ?? /\bbonus equal to your (\w+) modifier[^.]*?\bto (?:all |your |their |any )?saving throws\b/i.exec(s)
    ?? /\badd your (\w+) modifier[^.]*?\bto (?:all |your |any )?saving throws\b/i.exec(s);
  const de = /\bBonus in Höhe deines (\p{L}+?)-?modifikators\b[^.]*?\bauf (?:alle |deine )?Rettungsw[uü]rfe\b/iu.exec(s);
  // Nur ein Attribut: „bonus to Constitution saving throws equal to your Wisdom modifier“ / „… auf Konstitutionsrettungswürfe“.
  const oneEn = en ? null : /\bbonus to (\w+) saving throws? equal to your (\w+) modifier/i.exec(s);
  const oneDe = en || oneEn ? null : /\bBonus in Höhe deines (\p{L}+?)-?modifikators\b[^.]*?\bauf (?:deine )?(\p{L}+?)-?rettungsw[uü]rfe\b/iu.exec(s);
  const one = oneEn ? r.abilitiesIn(oneEn[1]!)[0] : oneDe ? r.abilitiesIn(oneDe[2]!)[0] : undefined;
  const m = en ?? de ?? (one && oneEn ? Object.assign([...oneEn], { index: oneEn.index, 1: oneEn[2]! }) : one ? oneDe : null);
  const ab = m?.[1] ? r.abilitiesIn(m[1])[0] : undefined;
  if (!ab || !m || forOther(s, m.index)) return [];
  const min = /\bminimum(?: bonus)? of \+(\d)|\bmindestens \+(\d)/i.exec(s);
  const effect: Effect = { t: 'saveBonusAbility', ability: ab, saves: one ? [one] : 'all' };
  if (min) effect.min = Number(min[1] ?? min[2]);
  return [{ effect, label: 'Rettungswürfe + Attribut', sure: 'sure' }];
}

/** „reroll it with a bonus equal to your Fighter level“ / „mit einem Bonus in Höhe deiner Kämpferstufe erneut“. */
function rerollOf(s: string): RollFound[] {
  const en = /\byou can (?:immediately )?reroll (?:it|the save|the saving throw)\b[^.]*?\bwith a bonus equal to your (?:\w+ )?level\b/i.test(s);
  const de = /\bkannst du\b[^.]*?\bmit einem Bonus in Höhe deiner \p{L}*stufe erneut\b/iu.test(s);
  if (!en && !de) return [];
  if (!/saving throw|Rettungswurf/i.test(s)) return [];
  return [{ effect: { t: 'checkBonus', on: 'save', amount: { classLevel: true }, hint: true }, label: 'Bonus auf Würfe (Hinweis)', sure: 'sure' }];
}

/** Alle Wurf-Wirkungen eines Satzes; `next` = Folgesatz („The bonus equals your Wisdom modifier.“). */
export function rollEffectsOf(s: string, next: string | undefined, r: RollReaders): RollFound[] {
  return [...advantagesOf(s, r), ...halfPbOf(s, r), ...skillBonusOf(s, next, r), ...floorsOf(s, r), ...saveAbilityOf(s, r), ...rerollOf(s)];
}

/** „if you already have proficiency in it, you gain Expertise“ / „wenn du darin schon geübt bist, erhältst du Expertise“. */
export const PROF_OR_EXPERTISE =
  /\bif you (?:already )?(?:have|are) (?:proficien\w*|already proficient)\b[^.]*?\bExpertise\b|\balready (?:have )?proficien\w*[^.]*?\byou gain Expertise\b|\b(?:wenn|falls) du (?:darin |in ihr |in dieser Fertigkeit )?(?:bereits|schon) (?:geübt bist|Übung hast)\b[^.]*?\bExpertise\b|\b(?:Bist|Hast) du (?:darin |in ihr |in dieser Fertigkeit )?(?:bereits|schon) (?:geübt|Übung)\b[^.]*?\bExpertise\b/i;
