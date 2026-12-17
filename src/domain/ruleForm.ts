/**
 * Formular der Regelbausteine (editor/RuleBlock): Kurzfassung für den Lesemodus, Namen der Kennungen, leere Wahlen und
 * Wirkungen, die eigenen Zeilen der Klasse (Rettungswürfe, Rüstung, Waffen, Fertigkeiten) und ruhige Hinweise. Rein –
 * die Komponente zeigt nur und gibt weiter. Vertrag in docs/charakterbau.md („Vertrag Charakterbau“ §2, §6).
 */
import type { Levels } from './levels';
import {
  ABILITY_KEYS, ACTIVATIONS, ITEM_BASE_KINDS, ITEM_NEEDS, ARMOR_TRAINING, CHOICE_SOURCE_NAMES, CONDITION_TYPES, DAMAGE_TYPES, RESTS, REST_GAINS, WEAPON_GROUPS, EFFECT_NAMES, FEAT_CATEGORIES, LANGUAGES, RULE_VARIANT_NAMES, SENSES, SIZES, SPEED_MODES, TOOLS, WEAPON_CATEGORIES,
  duplicateChoiceIds, isHeadVariant,
  type AbilityKey, type BonusAmount, type Choice, type ChoiceFrom, type ChoiceSource, type Effect, type EffectType, type EquipOption, type HealSpec, type MulticlassRule, type ProfKind, type RuleBlock, type UsesCount,
} from './ruleBlocks';
import { ABILITIES, SKILLS } from './sheet';

/** Titel einer Seite zur Kennung (Weltwerk: aktueller Titel; fehlt die Seite: null). */
export type TitleOf = (pageId: string) => string | null;

// ---------------------------------------------------------------- Namen

export const PROF_KIND_NAMES: Record<ProfKind, string> = {
  skill: 'Fertigkeit',
  save: 'Rettungswurf',
  armor: 'Rüstung',
  weapon: 'Waffen',
  tool: 'Werkzeug',
  language: 'Sprache',
};

export const abilityShort = (k: string): string => ABILITIES.find((a) => a.key === k)?.short ?? k;
export const abilityLabel = (k: string): string => ABILITIES.find((a) => a.key === k)?.label ?? k;
export const skillLabel = (k: string): string => SKILLS.find((s) => s.key === k)?.name ?? k;

const listLabel = (list: readonly { key: string; label: string }[], k: string): string => list.find((x) => x.key === k)?.label ?? k;

/** Auswahl je Art der Übung: Schlüssel und Name (fest, 5E). Eigene Kennungen sind daneben erlaubt. */
export function profOptions(what: ProfKind): { key: string; label: string }[] {
  switch (what) {
    case 'skill':
      return SKILLS.map((s) => ({ key: s.key, label: s.name }));
    case 'save':
      return ABILITIES.map((a) => ({ key: a.key, label: a.label }));
    case 'armor':
      return [...ARMOR_TRAINING];
    case 'weapon':
      return [...WEAPON_CATEGORIES];
    case 'tool':
      return [...TOOLS];
    case 'language':
      return LANGUAGES.map((l) => ({ key: l.key, label: l.label }));
  }
}

/** Name einer Kennung dieser Art; eine Seite (Waffe) mit Titel, Unbekanntes so, wie es geschrieben ist. */
export function profLabel(what: ProfKind, id: string, title: TitleOf = () => null): string {
  if (what === 'save') return abilityShort(id);
  const known = profOptions(what).find((o) => o.key === id);
  return known ? known.label : (title(id) ?? id);
}

const join = (xs: readonly string[]): string => xs.join(', ');
const page = (id: string, title: TitleOf): string => title(id) ?? 'Seite fehlt';
const meters = (m: number): string => `${String(m).replace('.', ',')} m`;

/** Eine Wirkung in einer Zeile („Übung: Athletik, Heimlichkeit“, „Dunkelsicht 18 m“). */
export function effectText(e: Effect, title: TitleOf = () => null): string {
  const from = e.level ? ` (ab Stufe ${e.level})` : '';
  const body = ((): string => {
    switch (e.t) {
      case 'prof':
        return `${e.what === 'save' ? 'Rettungswürfe' : 'Übung'}: ${e.ids.length ? join(e.ids.map((id) => profLabel(e.what, id, title))) : '–'}`;
      case 'expertise':
        return `Expertise: ${e.skills.length ? join(e.skills.map(skillLabel)) : '–'}`;
      case 'ability':
        return `${abilityShort(e.ability)} +${e.amount}${e.max !== undefined ? ` (höchstens ${e.max})` : ''}`;
      case 'acBase':
        return `RK ${e.base}${e.abilities.map((a) => ` + ${abilityShort(a)}`).join('')}${e.shield ? '' : ' (ohne Schild)'}`;
      case 'acBonus':
        return `RK +${e.amount}${e.armored ? ' mit Rüstung' : ''}`;
      case 'speed':
        return `${listLabel(SPEED_MODES, e.mode)} ${e.op === 'add' ? '+' : ''}${meters(e.meters)}`;
      case 'sense':
        return `${listLabel(SENSES, e.sense)} ${meters(e.meters)}`;
      case 'resist':
        return `${e.vulnerable ? 'Anfälligkeit' : e.immune ? 'Immunität' : 'Resistenz'}: ${e.damage.length ? join(e.damage.map((d) => listLabel(DAMAGE_TYPES, d))) : '–'}`;
      case 'conditionImmune':
        return `Immun gegen: ${e.conditions.length ? join(e.conditions.map((c) => listLabel(CONDITION_TYPES, c))) : '–'}`;
      case 'spell':
        return `${page(e.spell, title)} ${e.mode === 'known' ? 'bekannt' : 'immer vorbereitet'}${e.uses ? ` (Nutzung ${e.uses})` : ''}${e.abilityChoice ? ` (Attribut aus Wahl ${e.abilityChoice})` : ''}`;
      case 'uses':
        return `${e.label?.trim() || 'Nutzungen'}: ${usesCountText(e.count)} / ${listLabel(RESTS, e.rest)}${e.shortRegain ? ` (Kurze Rast: ${e.shortRegain} zurück)` : ''}${e.regain ? ` (${e.regain} zurück)` : ''}`;
      case 'action':
        return `${listLabel(ACTIVATIONS, e.activation)}${e.uses ? ` (Nutzung ${e.uses})` : ''}${e.heal ? `, ${healText(e.heal)}` : ''}`;
      case 'saveNote':
        return `Rettungswürfe${e.abilities === 'all' ? '' : ` ${e.abilities.length ? join(e.abilities.map(abilityShort)) : '–'}`}: ${e.text.trim() || '–'}`;
      case 'attack':
        return `Angriff ${e.name.trim() || 'ohne Namen'}: ${e.damage.trim() || '–'} (${e.ability === 'best' ? 'Stä oder Ges' : abilityShort(e.ability)})${e.range.trim() ? `, ${e.range.trim()}` : ''}`;
      case 'extraAttack':
        return `${e.count} Angriffe je Aktion`;
      case 'initiative':
        return `Initiative +${bonusAmountText(e.amount)}`;
      case 'weaponBonus':
        return `${e.amount >= 0 ? '+' : '−'}${Math.abs(e.amount)} auf ${e.to === 'attack' ? 'Angriffswürfe' : 'Schadenswürfe'} mit ${listLabel(WEAPON_GROUPS, e.weapons)}`;
      case 'restGain':
        return `${listLabel(REST_GAINS, e.what)} nach ${e.rest === 'short' ? 'Kurzer oder Langer Rast' : 'Langer Rast'}`;
      case 'hpPerLevel':
        return `+${e.amount} TP je Stufe`;
      case 'mastery':
        return `Waffenmeisterschaft: ${e.weapons.length ? join(e.weapons.map((w) => page(w, title))) : '–'}`;
      case 'grant':
        return `Erhält ${page(e.page, title)}${e.param ? ` (${page(e.param, title)})` : ''}`;
      case 'saveBonus':
        return `Rettungswürfe${e.abilities === 'all' ? '' : ` ${e.abilities.length ? join(e.abilities.map(abilityShort)) : '–'}`} ${signedText(e.amount)}`;
      case 'abilitySet':
        return `${abilityShort(e.ability)} wird ${e.score}`;
      case 'itemWeapon':
        return e.attack === e.damage ? `Waffe ${signedText(e.attack)}` : `Waffe: Angriff ${signedText(e.attack)}, Schaden ${signedText(e.damage)}`;
      case 'note':
        return `Hinweis: ${e.text.trim() || '–'}`;
    }
  })();
  return body + from;
}

/** „+1“, „−2“. */
const signedText = (n: number): string => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;

/** Höhe eines Bonus als Text („2“, „ÜB“, „Wei-Mod“). */
export function bonusAmountText(a: BonusAmount): string {
  if (typeof a === 'number') return String(a);
  if ('ability' in a) return `${abilityShort(a.ability)}-Mod`;
  return 'ÜB';
}

/** Heilwirkung einer Aktion als Text („heilt 1W10 + Klassenstufe“, „heilt aus dem TP-Vorrat, Vergiftet für 5“). */
export function healText(h: HealSpec): string {
  switch (h.mode) {
    case 'roll': {
      const b = h.bonus;
      const bonus = b === undefined ? '' : typeof b === 'number' ? ` ${b >= 0 ? '+' : '−'} ${Math.abs(b)}` : 'classLevel' in b ? ' + Klassenstufe' : ` + ${abilityShort(b.ability)}-Mod`;
      return `heilt ${h.dice}${bonus}${h.cost && h.cost > 1 ? ` (kostet ${h.cost})` : ''}`;
    }
    case 'points':
      return `heilt aus dem TP-Vorrat${h.cure ? `, ${join(h.cure.conditions.map((c) => listLabel(CONDITION_TYPES, c)))} entfernen für ${h.cure.cost}` : ''}`;
    case 'dice': {
      const p = h.perUse;
      return `heilt mit W${h.sides} aus dem Vorrat${p === undefined ? '' : typeof p === 'number' ? `, höchstens ${p} je Einsatz` : `, höchstens ${abilityShort(p.ability)}-Mod je Einsatz`}`;
    }
  }
}

/** Anzahl begrenzter Nutzungen als Text („2“, „nach Spalte“, „Cha-Mod“, „ÜB“). */
export function usesCountText(c: UsesCount): string {
  if (typeof c === 'number') return String(c);
  if ('column' in c) return 'nach Spalte';
  if ('ability' in c) return `${abilityShort(c.ability)}-Mod`;
  if ('perLevel' in c) return `${c.perLevel} × Klassenstufe${c.plus ? ` ${c.plus > 0 ? '+' : '−'} ${Math.abs(c.plus)}` : ''}`;
  return 'ÜB';
}

/** Woraus eine Wahl schöpft, kurz („aus 4 Fertigkeiten“, „Zauber Grad 0“, „Seiten: Kampfstil“). */
export function fromText(f: ChoiceFrom, title: TitleOf = () => null): string {
  switch (f.from) {
    case 'list':
      return f.options.length ? join(f.options.map((o) => o.label.trim() || 'ohne Namen')) : 'noch keine Möglichkeit';
    case 'skills':
      return `${f.expertise ? 'Expertise in ' : ''}${f.only?.length ? join(f.only.map(skillLabel)) : 'allen Fertigkeiten'}`;
    case 'abilities':
      return `${f.only?.length ? join(f.only.map(abilityShort)) : 'Attributen'} (+${f.amount}${f.saveProf ? ' und Rettungswurf-Übung' : ''})`;
    case 'languages':
      return f.only?.length ? join(f.only.map((l) => listLabel(LANGUAGES, l))) : f.rare ? 'allen Sprachen' : 'Standardsprachen';
    case 'tools':
      return f.only?.length ? join(f.only.map((t) => listLabel(TOOLS, t))) : 'allen Werkzeugen';
    case 'weapons':
      return `${f.categories?.length ? join(f.categories.map((c) => listLabel(WEAPON_CATEGORIES, c))) : 'allen Waffen'}${f.melee ? ', nur Nahkampf' : ''}${f.properties?.length ? ` mit ${f.properties.join(' oder ')}` : ''}${f.mastery ? ' (Meisterschaft)' : ''}`;
    case 'pages': {
      const parts: string[] = [];
      if (f.under) parts.push(`unter ${page(f.under, title)}`);
      if (f.kind) parts.push(`Art ${page(f.kind, title)}`);
      if (f.featCategory) parts.push(listLabel(FEAT_CATEGORIES, f.featCategory));
      else if (f.variant) parts.push(RULE_VARIANT_NAMES[f.variant]);
      return parts.length ? `Seiten ${join(parts)}` : 'beliebigen Seiten';
    }
    case 'spells': {
      const grade = f.minLevel === f.maxLevel ? (f.minLevel === 0 ? 'Zaubertricks' : `Grad ${f.minLevel}`) : `Grad ${f.minLevel}–${f.maxLevel}`;
      const extra = [f.anyClass ? 'alle Klassen' : '', f.schools?.length ? join(f.schools) : '', f.ritual ? 'nur Rituale' : ''].filter(Boolean);
      return `${grade}${f.classPage && !f.anyClass ? ` (${page(f.classPage, title)})` : ''}${extra.length ? ` (${join(extra)})` : ''}, ${f.mode === 'known' ? 'bekannt' : 'vorbereitet'}${f.uses ? ` (Nutzung ${f.uses})` : ''}`;
    }
  }
}

/** Anzahl einer Wahl als Text („2“, „nach Spalte Zaubertricks“). */
export function countText(c: Choice, columns: readonly { id: string; name: string }[] = []): string {
  if (typeof c.count === 'number') return String(c.count);
  if ('pb' in c.count) return 'so viele wie ÜB';
  const col = c.count.column;
  return `nach Spalte ${columns.find((x) => x.id === col)?.name || col}`;
}

/** Eine Wahl in einer Zeile („Fertigkeiten: wähle 2 aus Athletik, …“). */
export function choiceText(c: Choice, title: TitleOf = () => null, columns: readonly { id: string; name: string }[] = []): string {
  const at = c.at?.length ? ` · Stufe ${join(c.at.map(String))}` : '';
  return `${c.label.trim() || CHOICE_SOURCE_NAMES[c.from.from]}: wähle ${countText(c, columns)} aus ${fromText(c.from, title)}${c.optional ? ' (freiwillig)' : ''}${at}`;
}

const SKILLS_CHOICE = 'skills';
const HEAD_PROFS: readonly ProfKind[] = ['save', 'armor', 'weapon', 'tool'];

/** „Klassenkombination: Stä oder Ges 13“ (Voraussetzung; leere Liste = Hauptattribut). */
export function multiclassText(mc: MulticlassRule, primary: readonly AbilityKey[] = []): string {
  const req = mc.requires.length ? mc.requires : primary;
  return req.length ? `Klassenkombination: ${req.map(abilityShort).join(mc.requiresAny ? ' oder ' : ' und ')} ${mc.minimum}` : 'Klassenkombination';
}

/**
 * Lesemodus: eine Zeile („Klasse · W8 · Rettungswürfe Ges, Wei · 2 Fertigkeiten“, „Fähigkeit · Stufe 1 · 2 Wahlen ·
 * Übung: Athletik“).
 */
export function ruleSummary(rule: RuleBlock, title: TitleOf = () => null): string {
  const parts: string[] = [RULE_VARIANT_NAMES[rule.variant]];
  const profs = (what: ProfKind) => rule.effects.filter((e): e is Extract<Effect, { t: 'prof' }> => e.t === 'prof' && e.what === what && !e.level).flatMap((e) => e.ids);
  switch (rule.variant) {
    case 'class': {
      parts.push(`W${rule.hitDie}`);
      const saves = profs('save');
      if (saves.length) parts.push(`Rettungswürfe ${join(saves.map(abilityShort))}`);
      const skills = rule.choices.find((c) => c.id === SKILLS_CHOICE);
      if (skills && typeof skills.count === 'number') parts.push(`${skills.count} ${skills.count === 1 ? 'Fertigkeit' : 'Fertigkeiten'}`);
      if (rule.spellcasting) parts.push(`zaubert mit ${abilityShort(rule.spellcasting)}`);
      if (rule.equipment.length) parts.push(`Ausrüstung ${rule.equipment.map((o) => o.id).join('/')}`);
      if (rule.multiclass) parts.push(multiclassText(rule.multiclass, rule.primary));
      break;
    }
    case 'subclass':
      break;
    case 'species':
      parts.push(rule.size.map((s) => listLabel(SIZES, s)).join(' oder '), meters(rule.speed));
      if (rule.creatureType.trim()) parts.push(rule.creatureType.trim());
      break;
    case 'background':
      if (rule.abilities.length) parts.push(join(rule.abilities.map(abilityShort)));
      if (rule.feat) parts.push(`Talent ${page(rule.feat.page, title)}`);
      break;
    case 'feat':
      parts.push(listLabel(FEAT_CATEGORIES, rule.category));
      if (rule.prerequisite.trim()) parts.push(`Voraussetzung: ${rule.prerequisite.trim()}`);
      if (rule.repeatable) parts.push('wiederholbar');
      break;
    case 'feature':
      parts.push(rule.levels.length > 1 ? `Stufe ${join(rule.levels.map(String))}` : `Stufe ${rule.levels[0] ?? 1}`);
      break;
    case 'item':
      parts.push(listLabel(ITEM_NEEDS, rule.needs));
      if (rule.base) parts.push('page' in rule.base ? `Grundgegenstand ${page(rule.base.page, title)}` : `${listLabel(ITEM_BASE_KINDS, rule.base.pick)} wählbar`);
      // Gegenstände zeigen ihre Wirkungen einzeln („RK +1 · Rettungswürfe +1“) – meist sind es wenige.
      if (rule.choices.length) parts.push(rule.choices.length === 1 ? '1 Wahl' : `${rule.choices.length} Wahlen`);
      for (const e of rule.effects.slice(0, 4)) parts.push(effectText(e, title));
      if (rule.effects.length > 4) parts.push(`${rule.effects.length - 4} weitere Wirkungen`);
      return parts.filter((p) => p.trim() !== '').join(' · ');
  }
  const choices = rule.variant === 'class' ? rule.choices.filter((c) => c.id !== SKILLS_CHOICE) : rule.choices;
  if (choices.length) parts.push(choices.length === 1 ? '1 Wahl' : `${choices.length} Wahlen`);
  const effects = rule.variant === 'class' ? rule.effects.filter((e) => !(e.t === 'prof' && HEAD_PROFS.includes(e.what) && !e.level)) : rule.effects;
  if (effects.length === 1 && effects[0]) parts.push(effectText(effects[0], title));
  else if (effects.length > 1) parts.push(`${effects.length} Wirkungen`);
  return parts.filter((p) => p.trim() !== '').join(' · ');
}

// ---------------------------------------------------------------- Anlegen

/** Kennung einer neuen Wahl: „c“ + 8 Zeichen (bleibt für immer, siehe Choice.id). */
export const newChoiceId = (makeId: () => string): string => `c${makeId().replace(/[^A-Za-z0-9]/g, '').slice(0, 8)}`;
/** Kennung einer neuen Möglichkeit einer Liste. */
export const newOptionId = (makeId: () => string): string => `o${makeId().replace(/[^A-Za-z0-9]/g, '').slice(0, 8)}`;

export const EFFECT_TYPES = Object.keys(EFFECT_NAMES) as EffectType[];
export const CHOICE_SOURCES = Object.keys(CHOICE_SOURCE_NAMES) as ChoiceSource[];

/** Eine neue Wirkung dieser Art mit sinnvollen Vorgaben. */
export function emptyEffect(t: EffectType): Effect {
  switch (t) {
    case 'prof':
      return { t, what: 'skill', ids: [] };
    case 'expertise':
      return { t, skills: [] };
    case 'ability':
      return { t, ability: 'str', amount: 1 };
    case 'acBase':
      return { t, base: 10, abilities: ['dex'], shield: true };
    case 'acBonus':
      return { t, amount: 1 };
    case 'speed':
      return { t, mode: 'walk', meters: 3, op: 'add' };
    case 'sense':
      return { t, sense: 'darkvision', meters: 18 };
    case 'resist':
      return { t, damage: [] };
    case 'spell':
      return { t, spell: '', mode: 'prepared' };
    case 'hpPerLevel':
      return { t, amount: 1 };
    case 'mastery':
      return { t, weapons: [] };
    case 'grant':
      return { t, page: '' };
    case 'uses':
      return { t, id: 'uses', count: 1, rest: 'long' };
    case 'action':
      return { t, activation: 'bonus' };
    case 'saveNote':
      return { t, abilities: 'all', text: '' };
    case 'attack':
      return { t, name: '', ability: 'str', damage: '1W6 Hieb', range: '1,5 m' };
    case 'extraAttack':
      return { t, count: 2 };
    case 'initiative':
      return { t, amount: { pb: true } };
    case 'weaponBonus':
      return { t, amount: 2, to: 'attack', weapons: 'ranged' };
    case 'restGain':
      return { t, rest: 'long', what: 'inspiration' };
    case 'conditionImmune':
      return { t, conditions: [] };
    case 'saveBonus':
      return { t, abilities: 'all', amount: 1 };
    case 'abilitySet':
      return { t, ability: 'con', score: 19 };
    case 'itemWeapon':
      return { t, attack: 1, damage: 1 };
    case 'note':
      return { t, text: '' };
  }
}

/** Eine Wirkung auf eine andere Art umstellen; „ab Stufe“ bleibt. */
export function retypeEffect(e: Effect, t: EffectType): Effect {
  if (e.t === t) return e;
  const next = emptyEffect(t);
  return e.level ? { ...next, level: e.level } : next;
}

/** Woraus gewählt wird, neu (Vorgaben je Quelle). */
export function emptyChoiceFrom(from: ChoiceSource): ChoiceFrom {
  switch (from) {
    case 'list':
      return { from, options: [] };
    case 'skills':
      return { from };
    case 'abilities':
      return { from, amount: 1 };
    case 'languages':
      return { from };
    case 'tools':
      return { from };
    case 'weapons':
      return { from };
    case 'pages':
      return { from };
    case 'spells':
      return { from, minLevel: 0, maxLevel: 0, mode: 'known' };
  }
}

export function newChoice(makeId: () => string, from: ChoiceSource = 'skills'): Choice {
  return { id: newChoiceId(makeId), label: '', count: 1, from: emptyChoiceFrom(from) };
}

/** Nächste freie Kennung der Startausrüstung: A, B, C … */
export function nextEquipId(options: readonly EquipOption[]): string {
  for (let i = 0; i < 26; i++) {
    const id = String.fromCharCode(65 + i);
    if (!options.some((o) => o.id === id)) return id;
  }
  return `X${options.length + 1}`;
}

// ---------------------------------------------------------------- Eigene Zeilen der Klasse

/** Index der Wirkung „Übung in …“ dieser Art ohne Stufe (die Zeile im Kopf der Klasse); -1 = keine. */
export const headProfIndex = (rule: RuleBlock, what: ProfKind): number => rule.effects.findIndex((e) => e.t === 'prof' && e.what === what && !e.level);

export function headProf(rule: RuleBlock, what: ProfKind): string[] {
  const e = rule.effects[headProfIndex(rule, what)];
  return e && e.t === 'prof' ? e.ids : [];
}

/** Zeile im Kopf setzen: Wirkung ändern, anlegen oder (leer) entfernen. Andere Wirkungen bleiben, wie sie sind. */
export function setHeadProf<R extends RuleBlock>(rule: R, what: ProfKind, ids: readonly string[]): R {
  const i = headProfIndex(rule, what);
  const effects = [...rule.effects];
  if (ids.length === 0) {
    if (i >= 0) effects.splice(i, 1);
  } else if (i >= 0) effects[i] = { t: 'prof', what, ids: [...ids] };
  else effects.unshift({ t: 'prof', what, ids: [...ids] });
  return { ...rule, effects };
}

/** Indizes der Wirkungen, die nicht schon im Kopf der Klasse stehen (für die Liste „Wirkungen“). */
export function listedEffects(rule: RuleBlock): number[] {
  const head = new Set(rule.variant === 'class' ? HEAD_PROFS.map((w) => headProfIndex(rule, w)).filter((i) => i >= 0) : []);
  return rule.effects.map((_, i) => i).filter((i) => !head.has(i));
}

/** Die Fertigkeitenwahl der Klasse (Kennung 'skills'): Anzahl und Liste; null = keine. */
export function skillsChoice(rule: RuleBlock): { count: number; only: string[] } | null {
  const c = rule.choices.find((x) => x.id === SKILLS_CHOICE);
  if (!c || c.from.from !== 'skills') return null;
  return { count: typeof c.count === 'number' ? c.count : 0, only: c.from.only ?? [] };
}

/** Fertigkeitenwahl setzen (Anzahl 0 und keine Liste = keine Wahl). Kennung bleibt 'skills'. */
export function setSkillsChoice<R extends RuleBlock>(rule: R, count: number, only: readonly string[]): R {
  const rest = rule.choices.filter((c) => c.id !== SKILLS_CHOICE);
  if (count <= 0 && only.length === 0) return { ...rule, choices: rest };
  const old = rule.choices.find((c) => c.id === SKILLS_CHOICE);
  const choice: Choice = { id: SKILLS_CHOICE, label: old?.label || 'Fertigkeiten', count: Math.max(0, count), from: only.length ? { from: 'skills', only: [...only] } : { from: 'skills' } };
  const at = rule.choices.findIndex((c) => c.id === SKILLS_CHOICE);
  const choices = [...rest];
  choices.splice(at >= 0 ? at : 0, 0, choice);
  return { ...rule, choices };
}

/** Indizes der Wahlen für die Liste „Wahlen“ (ohne die Fertigkeitenwahl im Kopf der Klasse). */
export const listedChoices = (rule: RuleBlock): number[] =>
  rule.choices.map((c, i) => ({ c, i })).filter(({ c }) => !(rule.variant === 'class' && c.id === SKILLS_CHOICE && c.from.from === 'skills')).map(({ i }) => i);

// ---------------------------------------------------------------- Eingaben lesen

/** „1, 5, 11“ → [1, 5, 11] (sortiert, ohne Doppel, nur 1–20); Unlesbares fällt weg. */
export function parseLevelList(raw: string): number[] {
  const ns = raw
    .split(/[\s,;]+/)
    .map((x) => Number(x))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 20);
  return [...new Set(ns)].sort((a, b) => a - b);
}

export const levelListText = (ns: readonly number[] | undefined): string => (ns ?? []).join(', ');

/** Ganze Zahl aus einer Eingabe (Leeres oder Unlesbares: null). */
export function parseWhole(raw: string, min = 0, max = 999): number | null {
  const t = raw.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/** Meter (auch „10,5“). */
export function parseMeters(raw: string): number | null {
  const t = raw.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 999 ? Math.round(n * 10) / 10 : null;
}

export const metersInput = (m: number): string => String(m).replace('.', ',');

/** Zahlenspalten der Stufen-Blöcke (Klasse und darüber) – für „Anzahl nach Spalte“. */
export function countColumns(levels: readonly Levels[]): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const l of levels) for (const c of l.columns) if (c.type === 'number' && !out.some((o) => o.id === c.id)) out.push({ id: c.id, name: c.name || 'Spalte' });
  return out;
}

// ---------------------------------------------------------------- Hinweise

export interface RuleContext {
  /** Alle Regelbausteine der Seite (auch dieser) in Textreihenfolge. */
  pageRules: readonly { id: string; rule: RuleBlock }[];
  /** Gibt es über der Seite (sie selbst oder ein Vorfahr) einen Kopf-Baustein? Nur für Fähigkeiten wichtig. */
  hasSource: boolean;
  /** Steht die Unterklasse unter einer Klasse? */
  underClass: boolean;
  /** Geht die Seite mit der Freigabe zu den Spielern (Bereich Regelwerk, Zauber, Gegenstände; nicht ausgeblendet)? */
  playerVisible?: boolean;
  /** Steht dieser Baustein in einem Geheimnis (dann geht er nie hinaus)? */
  inSecret?: boolean;
  /** Name der Karte im Charakterbau (Fähigkeit) – und ob eine andere Fähigkeit der Seite genauso heißt. */
  cardTitle?: string;
  sameTitle?: boolean;
}

/**
 * Namen der Karten, die die Fähigkeiten einer Seite im Charakterbau bekommen (wie domain/character featureBlocks):
 * auf der Seite einer Quelle (Kopf-Baustein) und ab der zweiten Fähigkeit die Überschrift bzw. der fette „Name:“
 * davor, sonst der Name der ersten Wahl, sonst der Seitentitel; die erste Fähigkeit einer eigenen Seite = Seitentitel.
 */
export function featureCardTitles(pageTitle: string, rules: readonly { id: string; rule: RuleBlock; title?: string }[]): Map<string, string> {
  const embedded = rules.some((r) => isHeadVariant(r.rule.variant));
  const out = new Map<string, string>();
  let i = 0;
  for (const r of rules) {
    if (r.rule.variant !== 'feature') continue;
    const inline = embedded || i > 0;
    out.set(r.id, inline ? r.title || r.rule.choices[0]?.label || pageTitle : pageTitle);
    i++;
  }
  return out;
}

/** Ruhige Hinweise im Formular – nie gesperrt. */
export function ruleHints(id: string, rule: RuleBlock, ctx: RuleContext): string[] {
  const hints: string[] = [];
  if (isHeadVariant(rule.variant)) {
    const heads = ctx.pageRules.filter((r) => isHeadVariant(r.rule.variant));
    if (heads.length > 1 && heads[0]?.id !== id) hints.push(`Auf dieser Seite steht schon ein Baustein „${RULE_VARIANT_NAMES[heads[0]!.rule.variant]}“ – es zählt nur der erste.`);
  }
  const dup = duplicateChoiceIds(ctx.pageRules.map((r) => r.rule));
  if (dup.length) hints.push(`Wahlen mit gleicher Kennung auf dieser Seite (${dup.join(', ')}) – sie teilen sich ihre Antworten.`);
  if (rule.variant === 'class' && ![6, 8, 10, 12].includes(rule.hitDie)) hints.push('Ungewöhnlicher Trefferwürfel.');
  if (rule.variant === 'class' && headProf(rule, 'save').length === 0) hints.push('Noch keine Rettungswürfe.');
  if (rule.variant === 'class') {
    const sk = rule.choices.find((c) => c.id === SKILLS_CHOICE && c.from.from === 'skills');
    const only = sk?.from.from === 'skills' ? sk.from.only ?? [] : [];
    const n = sk && typeof sk.count === 'number' ? sk.count : null;
    if (n !== null && n <= 0) hints.push('Fertigkeiten: Anzahl fehlt („wähle _ aus“) – sonst wählen Spieler keine.');
    else if (n !== null && only.length > 0 && n > only.length) hints.push(`Fertigkeiten: wähle ${n}, aber nur ${only.length} zur Wahl.`);
  }
  if (rule.variant === 'feature' && !ctx.hasSource) hints.push('Über dieser Fähigkeit steht keine Klasse, Spezies, Hintergrund oder Talent – sie gilt erst, wenn eine Seite sie gewährt.');
  if (rule.variant === 'subclass' && !ctx.underClass) hints.push('Eine Unterklasse gehört als Unterseite unter ihre Klasse.');
  if (rule.variant === 'background' && rule.abilities.length !== 3 && rule.abilities.length !== 0) hints.push('Ein Hintergrund nennt meist drei Attribute.');
  if (ctx.inSecret) hints.push('Dieser Baustein steht in einem Geheimnis – er geht nie zu den Spielern und zählt im Charakterbau nicht.');
  else if (ctx.playerVisible === false) hints.push('Diese Seite geht nicht zu den Spielern: In die Freigabe kommen nur Seiten in Regelwerk, Zauber und Gegenstände, die nicht für Spieler ausgeblendet sind.');
  if (rule.variant === 'feature' && ctx.cardTitle !== undefined && !ctx.inSecret) {
    hints.push(`Name der Karte im Charakterbau: „${ctx.cardTitle}“.`);
    if (ctx.sameTitle) hints.push('Eine andere Fähigkeit dieser Seite heißt genauso – eine eigene Überschrift (oder ein fetter „Name:“) direkt davor trennt sie.');
  }
  for (const c of rule.choices) if (c.from.from === 'list' && c.from.options.length === 0) hints.push(`Wahl „${c.label.trim() || 'ohne Namen'}“ hat noch keine Möglichkeit.`);
  for (const e of rule.effects) {
    if ((e.t === 'grant' && e.page === '') || (e.t === 'spell' && e.spell === '')) hints.push(`${EFFECT_NAMES[e.t]}: noch keine Seite gewählt.`);
  }
  return hints;
}

/** Attribute in fester Reihenfolge (für Chips). */
export const ABILITY_OPTIONS: { key: AbilityKey; label: string }[] = ABILITY_KEYS.map((k) => ({ key: k, label: abilityShort(k) }));
