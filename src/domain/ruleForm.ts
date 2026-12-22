/**
 * Formular der Regelbausteine (editor/RuleBlock): Kurzfassung für den Lesemodus, Namen der Kennungen, leere Wahlen und
 * Wirkungen, die eigenen Zeilen der Klasse (Rettungswürfe, Rüstung, Waffen, Fertigkeiten) und ruhige Hinweise. Rein –
 * die Komponente zeigt nur und gibt weiter. Vertrag in docs/charakterbau.md („Vertrag Charakterbau“ §2, §6).
 */
import type { Levels } from './levels';
import {
  ABILITY_KEYS, ACTIVATIONS, ATTACK_GROUPS, SPELL_BONUS_TARGETS, STYLE_WEAPONS, ITEM_BASE_KINDS, ITEM_NEEDS, ARMOR_TRAINING, CHOICE_SOURCE_NAMES, CONDITION_TYPES, DAMAGE_TYPES, RESTS, REST_GAINS, WEAPON_GROUPS, EFFECT_NAMES, FEAT_CATEGORIES, LANGUAGES, RULE_VARIANT_NAMES, SENSES, SIZES, SPEED_MODES, TOOLS, WEAPON_CATEGORIES,
  duplicateChoiceIds, isHeadVariant, RUN_UNTILS, RUN_PICKS, ATTACK_MODE_GROUPS, ROLL_DIE_TARGETS,
  type AbilityKey, type BonusAmount, type CheckAmount, type RollTarget, type HealTerm, type Choice, type ChoiceFrom, type ChoiceSource, type CountScale, type Effect, type EffectType, type EquipOption, type HealSpec, type LevelAmount, type MulticlassRule, type ProfKind, type RuleBlock, type UsesCount,
} from './ruleBlocks';
import { ABILITIES, SKILLS } from './sheet';

/** Titel einer Seite zur Kennung (Weltwerk: aktueller Titel; fehlt die Seite: null). */
export interface TitleOf {
  (pageId: string): string | null;
  /** Namen der Vorräte und Spalten anderer Seiten (domain/ruleNames); fehlt = nur, was der Baustein selbst weiß. */
  names?: () => RuleNames;
}

/** Kennung → Name: Vorräte („psi-wuerfel“ → „Psi-Würfel“) und Spalten der Stufen-Blöcke. */
export interface RuleNames {
  uses: ReadonlyMap<string, string>;
  columns: ReadonlyMap<string, string>;
}

/** Titel samt Namen der Vorräte und Spalten. `names` erst bei Bedarf gerechnet. */
export const withNames = (title: (id: string) => string | null, names: () => RuleNames): TitleOf => Object.assign((id: string) => title(id), { names });

const NO_TITLE: TitleOf = () => null;

/** Eine Kennung ohne bekannten Namen lesbar: ohne Vorsilben, mit Leerzeichen („paste-c-vorbereitete-zauber“ → „Vorbereitete zauber“). */
function plainId(id: string): string {
  const t = id.replace(/^(?:srd521|paste)-(?:c-)?/, '').replace(/^\?/, '').replace(/[-_]+/g, ' ').trim() || id;
  return t.charAt(0).toLocaleUpperCase('de') + t.slice(1);
}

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
export function profLabel(what: ProfKind, id: string, title: TitleOf = NO_TITLE): string {
  if (what === 'save') return abilityShort(id);
  const known = profOptions(what).find((o) => o.key === id);
  return known ? known.label : (title(id) ?? id);
}

const join = (xs: readonly string[]): string => xs.join(', ');
const page = (id: string, title: TitleOf): string => title(id) ?? 'Seite fehlt';
const meters = (m: number): string => `${String(m).replace('.', ',')} m`;

/**
 * Verweis auf einen Zähler als Text, nie die innere Kennung: „Nutzung Kampfrausch“, „einmal bis zum Morgengrauen“,
 * „bis zur Langen Rast“. `siblings` = die übrigen Wirkungen desselben Bausteins (dort steht der Zähler mit Namen).
 * Vorräte anderer Merkmale (`channel-divinity` …) heißen deutsch; ein Zähler `u3` ohne Namen in der Nähe wird
 * „Nutzung dieses Merkmals“. Nur eine selbst vergebene Kennung ohne Zähler bleibt als „Nutzung <Kennung>“ stehen.
 */
export function usesRefText(id: string, siblings: readonly Effect[] = [], title: TitleOf = NO_TITLE): string {
  const u = siblings.find((x): x is Extract<Effect, { t: 'uses' }> => x.t === 'uses' && x.id === id);
  const label = u?.label?.trim();
  if (label) return /^(?:einmal|zweimal|dreimal|bis|\d)/i.test(label) ? label.charAt(0).toLocaleLowerCase('de') + label.slice(1) : `Nutzung ${label}`;
  if (/^dawn(?:-\d+)*$/.test(id)) {
    const n = u && typeof u.count === 'number' ? u.count : 1;
    return n === 1 ? 'einmal bis zum Morgengrauen' : `${n}-mal bis zum Morgengrauen`;
  }
  if (u) return `Nutzungen ${usesCountText(u.count)} / ${listLabel(RESTS, u.rest)}`;
  if (id === 'short') return 'bis zur Kurzen Rast';
  if (id === 'long') return 'bis zur Langen Rast';
  if (id === 'charges') return 'Ladungen';
  return `Nutzung ${foreignUsesName(id, title)}`;
}

/** Vorräte anderer Merkmale (Kennungen wie in den SRD-Bausteinen und beim Einfügen) → deutscher Name. */
const FOREIGN_USES: Readonly<Record<string, string>> = {
  'channel-divinity': 'Göttliche Macht fokussieren',
  'wild-shape': 'Tiergestalt',
  'bardic-inspiration': 'Bardische Inspiration',
  focus: 'Fokuspunkte',
  'second-wind': 'Durchschnaufen',
  rage: 'Kampfrausch',
  'superiority-dice': 'Überlegenheitswürfel',
  'sorcery-points': 'Zaubereipunkte',
  'lay-on-hands': 'Handauflegen',
};

/** Name einer Kennung ohne Zähler in der Nähe: bekannter Vorrat deutsch, innere Kennung `u3` neutral, sonst die Kennung. */
function foreignUsesName(id: string, title: TitleOf): string {
  if (/^u\d+$/.test(id)) return 'dieses Merkmals';
  return title.names?.().uses.get(id) ?? FOREIGN_USES[id] ?? plainId(id);
}

/** Kurzer Name eines Zählers für „kostet 2 × …“: sein Name im Baustein, sonst wie usesRefText ohne „Nutzung“. */
export function usesName(id: string, siblings: readonly Effect[] = [], title: TitleOf = NO_TITLE): string {
  const u = siblings.find((x): x is Extract<Effect, { t: 'uses' }> => x.t === 'uses' && x.id === id);
  const label = u?.label?.trim();
  if (label) return label;
  return /^u\d+$/.test(id) ? 'Nutzung dieses Merkmals' : foreignUsesName(id, title);
}

const columnName = (c: string, title: TitleOf): string => title.names?.().columns.get(c) ?? plainId(c);

/** Eine Wirkung in einer Zeile („Übung: Athletik, Heimlichkeit“, „Dunkelsicht 18 m“). `siblings` siehe usesRefText. */
export function effectText(e: Effect, title: TitleOf = NO_TITLE, siblings: readonly Effect[] = []): string {
  const ref = (id: string): string => usesRefText(id, siblings, title);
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
      case 'acBonusUnarmored':
        return `RK +${e.amount} ohne Rüstung${e.shieldOk ? '' : ' und ohne Schild'}`;
      case 'speed':
        return `${listLabel(SPEED_MODES, e.mode)} ${e.op === 'add' ? '+' : ''}${meters(e.meters)}`;
      case 'speedEqual':
        return `${listLabel(SPEED_MODES, e.mode)} gleich ${e.factor === 2 ? 'doppelter ' : ''}Gehbewegung`;
      case 'sense':
        return `${listLabel(SENSES, e.sense)} ${meters(e.meters)}`;
      case 'resist':
        return `${e.vulnerable ? 'Anfälligkeit' : e.immune ? 'Immunität' : 'Resistenz'}: ${e.damage.length ? join(e.damage.map((d) => listLabel(DAMAGE_TYPES, d))) : '–'}`;
      case 'conditionImmune':
        return `Immun gegen: ${e.conditions.length ? join(e.conditions.map((c) => listLabel(CONDITION_TYPES, c))) : '–'}`;
      case 'spell':
        return `${page(e.spell, title)} ${e.mode === 'known' ? 'bekannt' : 'immer vorbereitet'}${e.uses ? ` (${ref(e.uses)})` : ''}${e.abilityChoice ? ` (Attribut aus der Wahl)` : ''}`;
      case 'spellDc':
        return `${page(e.spell, title)}: ${[e.dc !== undefined ? `SG ${e.dc}` : '', e.attack !== undefined ? `Angriff ${signedText(e.attack)}` : ''].filter(Boolean).join(', ') || 'Werte der Figur'}`;
      case 'uses':
        return `${e.label?.trim() || 'Nutzungen'}: ${usesCountText(e.count)}${e.id === 'charges' && !e.regain ? ' (kommen nicht zurück)' : ` / ${listLabel(RESTS, e.rest)}`}${e.shortRegain ? ` (Kurze Rast: ${e.shortRegain} zurück)` : ''}${e.regain ? ` (${e.regain} zurück)` : ''}`;
      case 'action':
        return `${listLabel(ACTIVATIONS, e.activation)}${e.uses ? ` (${ref(e.uses)})` : ''}${e.heal ? `, ${healText(e.heal)}` : ''}`;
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
      case 'columnValue':
        return `${e.label.trim() || 'Wert'}: Spalte ${columnName(e.column, title)}${e.die ? ` (als W${e.die})` : ''}${e.spend ? `, Würfeln verbraucht ${ref(e.spend)}` : ''}`;
      case 'saveDc':
        return `Rettungswurf-SG: ${saveDcText(e)}`;
      case 'tempHp':
        return `Temporäre TP${e.label ? ` (${e.label})` : ''}: ${gainText(e, siblings, title)}`;
      case 'healFrom':
        return `${e.hitDie ? 'Trefferwürfel ausgeben' : 'Heilt'}${e.label ? ` (${e.label})` : ''}: ${gainText(e, siblings, title)}`;
      case 'damageFrom':
        return `Schaden${e.label ? ` (${e.label})` : ''}: ${e.dice}${e.times ? ` je Punkt ${abilityShort(e.times)}-Mod` : ''}${e.bonus ? ` + ${abilityShort(e.bonus)}-Mod` : ''} ${e.damage.map((d) => listLabel(DAMAGE_TYPES, d)).join(' oder ')}${e.save ? `, ${abilityShort(e.save)}-RW${e.half ? ' (Erfolg halb)' : ''}` : ''}${e.at ? `, bei „${e.at}“` : ''}`;
      case 'usesToSlot':
        return `${usesName(e.from, siblings, title)} in einen Zauberplatz umwandeln (je Nutzung ${e.grades} Grade)${e.uses ? ` (${ref(e.uses)})` : ''}`;
      case 'form':
        return 'Werte der gewählten Tiergestalt';
      case 'checkBonus':
        return `${e.hint ? 'Hinweis: ' : ''}${rollTargetText(e.on, e.ids)} +${checkAmountText(e.amount)}${e.min ? ` (mindestens +${e.min})` : ''}${e.onlyUnproficient ? ', nur ohne Übung' : ''}`;
      case 'advantage':
        return `Vorteil: ${rollTargetText(e.on, e.ids)}${e.note ? ` (${e.note})` : ''}${e.able ? ', nicht kampfunfähig' : ''}`;
      case 'rollFloor':
        return e.on === 'proficientSkills'
          ? `Geübte Fertigkeiten: W20 mindestens ${e.min === 'score' ? 'Attributswert' : e.min}`
          : `${rollTargetText(e.on, e.ids)}: ${e.min === 'score' ? 'Ergebnis mindestens Attributswert' : `W20 mindestens ${e.min}`}`;
      case 'saveBonusAbility':
        return `Rettungswürfe${e.saves === 'all' ? '' : ` ${e.saves.length ? join(e.saves.map(abilityShort)) : '–'}`} + ${abilityShort(e.ability)}-Mod${e.min ? ` (mindestens +${e.min})` : ''}`;
      case 'refill':
        return `${ref(e.target)} zurückholen${e.amount && e.amount !== 1 ? ` (${levelAmountText(e.amount)})` : ''} gegen ${'slotMin' in e.by ? (e.by.pact ? 'einen Paktmagie-Platz' : e.by.slotMin > 1 ? `einen Platz ab ${e.by.slotMin}. Grad` : 'einen Zauberplatz') : `${e.by.cost} × ${usesName(e.by.uses, siblings, title)}`}${e.empty ? ', wenn keine mehr übrig ist' : ''}`;
      case 'slotRecovery':
        return `${e.label ? `${e.label}: ` : ''}${e.pact ? 'Paktplätze' : 'Zauberplätze'} zurückholen, ${e.upTo === 'all' ? 'alle' : e.upTo === 'halfMax' ? 'bis zur Hälfte der Höchstzahl' : `Grade zusammen bis ${levelAmountText(e.upTo)}`}${e.maxLevel ? `, höchstens ${e.maxLevel}. Grad` : ''}${e.rest === 'short' ? ', nach Kurzer Rast' : ''}${e.uses ? ` (${ref(e.uses)})` : ''}${e.cost ? ` (kostet ${e.cost.n} × ${usesName(e.cost.uses, siblings, title)})` : ''}`;
      case 'convert':
        return `${e.label ? `${e.label}: ` : ''}${usesName(e.from, siblings, title)} ↔ Zauberplätze${e.table.length ? ` (${e.table.map((x) => `${x.level}. Grad ${x.cost}`).join(', ')})` : ''}`;
      case 'onInitiative':
        return `Bei Initiative: ${usesName(e.target, siblings, title)} auffüllen bis ${e.refillTo === 'all' ? 'voll' : e.refillTo}`;
      case 'optionAction':
        return `${e.name.trim() || 'Aktion'} (${listLabel(ACTIVATIONS, e.activation)}${e.cost ? `, kostet ${e.cost.n} × ${usesName(e.cost.uses, siblings, title)}` : ''}${e.unarmed ? ', waffenloser Angriff' : ''})${e.text ? `: ${e.text}` : ''}`;
      case 'attackStyle': {
        const what = [e.weapons === 'none' ? '' : e.weapons === 'choice' ? `gewählte Waffe${e.choice ? ' (aus der Wahl)' : ''}` : listLabel(STYLE_WEAPONS, e.weapons), e.unarmed ? 'waffenlos' : ''].filter(Boolean).join(' und ') || '–';
        const how = [e.abilities.length ? `auch mit ${join(e.abilities.map(abilityShort))}` : '', e.dice ?? '', e.column ? `Würfel aus Spalte ${columnName(e.column, title)}` : ''].filter(Boolean).join(', ') || '–';
        return `Angriff mit ${what}: ${how}${e.unarmored ? ' (ohne Rüstung und Schild)' : ''}${e.conjured ? ' (beschworen, mit Übung)' : ''}`;
      }
      case 'extraDamage': {
        const amount = [e.dice ?? '', e.column ? `Spalte ${columnName(e.column, title)}${e.die ? ` (als W${e.die})` : ''}` : '', e.amount !== undefined ? checkAmountText(e.amount) : ''].filter(Boolean).join(' + ') || '–';
        return `${e.label ? `${e.label}: ` : ''}+${amount}${e.damage?.length ? ` ${e.damage.map((d) => listLabel(DAMAGE_TYPES, d)).join(' oder ')}` : ''} Schaden, ${e.weapons?.length ? join(e.weapons.map((w) => page(w, title))) : listLabel(ATTACK_GROUPS, e.on)}${e.note ? ` (${e.note})` : ''}`;
      }
      case 'critRange':
        return `Kritischer Treffer ab ${e.from}`;
      case 'damageFloor':
        return `Schadenswürfel zweihändig geführter Nahkampfwaffen mindestens ${e.min}`;
      case 'spellBonus': {
        const which = [e.cantrips ? 'nur Zaubertricks' : '', e.classOnly ? 'nur dieser Klasse' : '', e.school ?? '', e.damage?.length ? e.damage.map((d) => listLabel(DAMAGE_TYPES, d)).join(', ') : '', e.choice ? 'nur gewählte' : ''].filter(Boolean).join(', ');
        const amount = [e.amount !== undefined ? `+${checkAmountText(e.amount)}` : '', e.perGrade ? '+ Grad' : '', e.max ? 'Würfel zählen ihr Höchstes' : ''].filter(Boolean).join(' ') || '–';
        return `${listLabel(SPELL_BONUS_TARGETS, e.to)} ${amount}${which ? ` (${which})` : ''}${e.uses ? `, auch bei Heilung aus ${ref(e.uses)}` : ''}${e.note ? ` – ${e.note}` : ''}`;
      }
      case 'spellCast':
        if (!e.spell && !e.choice && !e.all) return 'Zauber ohne Zauberplatz: noch kein Zauber gewählt';
        return `${e.spell ? page(e.spell, title) : e.all ? 'Alle stets vorbereiteten Zauber dieser Quelle' : 'Gewählte Zauber'} ohne Zauberplatz${e.uses ? `${e.cost !== undefined && e.cost !== 1 ? `, kostet ${e.cost}` : ''} (${ref(e.uses)})` : ', beliebig oft'}${e.grade ? `, ${e.grade}. Grad` : ''}${e.note ? ` – ${e.note}` : ''}`;
      case 'speedUnarmored':
        return `Gehen +${meters(e.meters)} ${e.armor === 'none' ? 'ohne Rüstung und Schild' : 'ohne schwere Rüstung'}`;
      case 'senseAdd':
        return `${listLabel(SENSES, e.sense)} +${meters(e.meters)}, wenn schon vorhanden`;
      case 'attunement':
        return `Einstimmung auf bis zu ${e.max} Gegenstände`;
      case 'weaponTraits':
        return `Waffe: ${[e.properties ?? '', e.damage ? `Schaden ${listLabel(DAMAGE_TYPES, e.damage)}` : ''].filter(Boolean).join(', ') || '–'}`;
      case 'while':
        return `Solange ${e.label?.trim() || (e.during ? `${title(e.during)} läuft` : 'es läuft')}${e.until ? ` (${listLabel(RUN_UNTILS, e.until)})` : e.minutes ? ` (${minutesText(e.minutes)})` : ''}${e.pick ? `, ${listLabel(RUN_PICKS, e.pick.what)} zur Wahl` : ''}: ${e.effects.length ? e.effects.map((x) => effectText(x, title, siblings)).join('; ') : '–'}`;
      case 'oneWeapon':
        return `Gewählte Waffe: ${[e.attack !== undefined ? `Angriff +${checkAmountText(e.attack)}` : '', e.damage !== undefined ? `Schaden +${checkAmountText(e.damage)}` : ''].filter(Boolean).join(', ') || '–'}${e.min ? ` (mindestens +${e.min})` : ''}`;
      case 'acMin':
        return `RK mindestens ${e.value}`;
      case 'speedFactor':
        return e.factor === 2 ? 'Bewegung verdoppelt' : 'Bewegung halbiert';
      case 'hpMax':
        return `TP-Höchstwert ${signedText(e.amount)}${e.perGrade ? ' je Grad ab dem des Zaubers' : ''}`;
      case 'attackMode':
        return `${e.way === 'advantage' ? 'Vorteil' : 'Nachteil'}: ${listLabel(ATTACK_MODE_GROUPS, e.with)}${e.classOnly ? ' (nur dieser Klasse)' : ''}`;
      case 'rollDie':
        return `${e.on.map((x) => listLabel(ROLL_DIE_TARGETS, x)).join(', ') || '–'} ${e.minus ? '−' : '+'}${e.dice}${e.ids?.length ? ` (${join(e.ids.map(skillLabel))})` : ''}`;
      case 'condition':
        return `Zustand: ${e.conditions.length ? join(e.conditions.map((c) => listLabel(CONDITION_TYPES, c))) : '–'}`;
      case 'd20Reroll':
        return 'Natürliche 1 auf dem W20 neu würfeln';
      case 'offhandMod':
        return 'Zweiter Angriff mit leichter Waffe: Schaden mit Attributsmodifikator';
      case 'usesRefill':
        return `${usesName(e.uses, siblings, title)} einsetzen füllt ${usesName(e.target, siblings, title)} ganz auf${e.initiative ? ' (nach dem Initiativewurf angeboten)' : ''}`;
      case 'spellDie':
        return `${page(e.spell, title)}: Zusatzschaden ${e.dice}`;
      case 'zeroHp':
        return `Bei 0 TP: ${e.save ? `${abilityShort(e.save.ability)}-Rettung SG ${e.save.dc}${e.save.step ? ` (+${e.save.step} je Einsatz)` : ''}, dann ` : ''}${typeof e.hp === 'number' ? e.hp : `${e.hp.classLevel} × Klassenstufe`} TP`;
      case 'spellDuration':
        return `Dauer: ${e.steps.length ? e.steps.map((x) => `ab ${x.grade}. Grad ${minutesText(x.minutes)}`).join(', ') : '–'}`;
      case 'concentrationKeep':
        return `Schaden bricht die Konzentration auf ${page(e.spell, title)} nicht`;
      case 'note':
        return `Hinweis: ${e.text.trim() || '–'}`;
    }
  })();
  return body + from;
}

/** Dauer in Minuten als Text („10 Minuten“, „8 Stunden“, „1 Tag“). */
export function minutesText(n: number): string {
  if (n % 1440 === 0) return n === 1440 ? '1 Tag' : `${n / 1440} Tage`;
  if (n % 60 === 0) return n === 60 ? '1 Stunde' : `${n / 60} Stunden`;
  return n === 1 ? '1 Minute' : `${n} Minuten`;
}

/** Menge nach Stufe („3“, „halbe Klassenstufe“). */
export function levelAmountText(a: LevelAmount): string {
  return typeof a === 'number' ? String(a) : a === 'halfClassLevel' ? 'halbe Klassenstufe (aufgerundet)' : 'halbe Klassenstufe (abgerundet)';
}

/** Formel des SG einer Wirkung 'saveDc' („8 + Ges + ÜB, Ziel: Kon“, „Zauber-SG“). */
export function saveDcText(e: Extract<Effect, { t: 'saveDc' }>): string {
  const by = e.abilityChoice ? 'Attribut aus der Wahl' : e.ability === 'spell' ? 'Zauber-SG' : e.ability ? `8 + ${abilityShort(e.ability)} + ÜB` : 'Attribut fehlt';
  return `${by}${e.save ? `, Ziel: ${abilityShort(e.save)}-RW` : ''}`;
}

/** Ein Summand temporärer TP bzw. einer Heilung („Wei-Mod“, „2 × Klassenstufe“, „Charakterstufe“, „ÜB“). */
export function healTermText(t: HealTerm): string {
  if (typeof t === 'number') return String(t);
  if ('ability' in t) return `${abilityShort(t.ability)}-Mod`;
  if ('abilityChoice' in t) return 'Mod. des gewählten Attributs';
  if ('classLevel' in t) return t.classLevel === 1 ? 'Klassenstufe' : `${t.classLevel} × Klassenstufe`;
  if ('characterLevel' in t) return t.characterLevel === 1 ? 'Charakterstufe' : `${t.characterLevel} × Charakterstufe`;
  return 'ÜB';
}

/** Menge, Zähler und Aktionsart von 'tempHp'/'healFrom' („1W8 + Wei-Mod, Aktion, Nutzung tireless“). */
export function gainText(e: Extract<Effect, { t: 'tempHp' | 'healFrom' }>, siblings: readonly Effect[] = [], title: TitleOf = NO_TITLE): string {
  const parts: string[] = [];
  if (e.t === 'healFrom' && e.hitDie) parts.push('Trefferwürfel');
  if (e.dice) parts.push(e.dice);
  if (e.column) parts.push(`${e.rolls && e.rolls > 1 ? `${e.rolls} × ` : ''}Würfel aus Spalte ${columnName(e.column, title)}`);
  for (const t of e.bonus ?? []) parts.push(healTermText(t));
  const amount = parts.length ? parts.join(' + ') : '–';
  const more = [
    e.min ? `mindestens ${e.min}` : '',
    e.half ? 'bis zur halben Höchst-TP' : '',
    e.t === 'healFrom' && e.others ? 'nur andere' : '',
    e.activation ? listLabel(ACTIVATIONS, e.activation) : '',
    e.uses ? `${usesRefText(e.uses, siblings, title)}${e.cost && e.cost > 1 ? ` × ${e.cost}` : ''}` : '',
  ].filter((x) => x !== '');
  return `${amount}${more.length ? ` (${more.join(', ')})` : ''}`;
}

/** „+1“, „−2“. */
const signedText = (n: number): string => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;

/** Höhe eines Bonus als Text („2“, „ÜB“, „Wei-Mod“). */
export function bonusAmountText(a: BonusAmount): string {
  if (typeof a === 'number') return String(a);
  if ('ability' in a) return `${abilityShort(a.ability)}-Mod`;
  return 'ÜB';
}

/** Höhe eines Wurf-Bonus („Wei-Mod“, „halber ÜB“, „Klassenstufe“). */
export function checkAmountText(a: CheckAmount): string {
  if (typeof a === 'number') return String(a);
  if ('ability' in a) return `${abilityShort(a.ability)}-Mod`;
  if ('halfPb' in a) return a.up ? 'halber ÜB (aufgerundet)' : 'halber ÜB';
  if ('classLevel' in a) return 'Klassenstufe';
  if ('halfClassLevel' in a) return 'halbe Klassenstufe';
  return 'ÜB';
}

/** Ziel eines Wurf-Bonus bzw. Vorteils („Arkane Kunde, Religion“, „Stä-Würfe“, „Initiative“, „alle Fertigkeiten“). */
export function rollTargetText(on: RollTarget | 'proficientSkills', ids?: readonly string[]): string {
  switch (on) {
    case 'skill':
      return ids?.length ? join(ids.map(skillLabel)) : 'alle Fertigkeiten';
    case 'ability':
      return ids?.length ? `${join(ids.map(abilityShort))}-Würfe` : 'alle Attributswürfe';
    case 'save':
      return ids?.length ? `${join(ids.map(abilityShort))}-Rettungswürfe` : 'alle Rettungswürfe';
    case 'initiative':
      return 'Initiative';
    case 'deathSave':
      return 'Todesrettungswürfe';
    case 'attack':
      return 'Angriffswürfe';
    case 'proficientSkills':
      return 'geübte Fertigkeiten';
  }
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
  if ('ability' in c) return scaleText(`${abilityShort(c.ability)}-Mod`, c);
  if ('perLevel' in c) return `${c.perLevel} × Klassenstufe${c.plus ? ` ${c.plus > 0 ? '+' : '−'} ${Math.abs(c.plus)}` : ''}`;
  return scaleText('ÜB', c);
}

/** „2 × ÜB“, „halber ÜB“, „Wei-Mod + 1“. */
const scaleText = (name: string, s: CountScale): string =>
  `${s.times === 0.5 ? 'halber ' : s.times ? `${s.times} × ` : ''}${name}${s.plus ? ` ${s.plus > 0 ? '+' : '−'} ${Math.abs(s.plus)}` : ''}`;

/** Woraus eine Wahl schöpft, kurz („aus 4 Fertigkeiten“, „Zauber Grad 0“, „Seiten: Kampfstil“). */
export function fromText(f: ChoiceFrom, title: TitleOf = NO_TITLE, siblings: readonly Effect[] = []): string {
  switch (f.from) {
    case 'list':
      return f.options.length ? join(f.options.map((o) => o.label.trim() || 'ohne Namen')) : 'noch keine Möglichkeit';
    case 'skills':
      return `${f.profOrExpertise ? 'Übung oder Expertise in ' : f.expertise ? 'Expertise in ' : ''}${f.only?.length ? join(f.only.map(skillLabel)) : 'allen Fertigkeiten'}`;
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
      const extra = [f.anyClass ? 'alle Klassen' : '', f.schools?.length ? join(f.schools) : '', f.ritual ? 'nur Rituale' : '', f.alsoClasses?.length ? `auch ${join(f.alsoClasses.map((x) => page(x, title)))}${f.alsoFrom ? ` ab Stufe ${f.alsoFrom}` : ''}` : '', f.always ? 'immer vorbereitet' : '', f.owned ? 'nur schon bekannte' : ''].filter(Boolean);
      return `${grade}${f.classPage && !f.anyClass ? ` (${page(f.classPage, title)})` : ''}${extra.length ? ` (${join(extra)})` : ''}, ${f.mode === 'known' ? 'bekannt' : 'vorbereitet'}${f.uses ? ` (${usesRefText(f.uses, siblings, title)})` : ''}`;
    }
  }
}

/** Anzahl einer Wahl als Text („2“, „nach Spalte Zaubertricks“). */
export function countText(c: Choice, columns: readonly { id: string; name: string }[] = [], title: TitleOf = NO_TITLE): string {
  if (typeof c.count === 'number') return String(c.count);
  if ('pb' in c.count) return 'so viele wie ÜB';
  const col = c.count.column;
  return `nach Spalte ${columns.find((x) => x.id === col)?.name || columnName(col, title)}`;
}

/** Eine Wahl in einer Zeile („Fertigkeiten: wähle 2 aus Athletik, …“). */
export function choiceText(c: Choice, title: TitleOf = NO_TITLE, columns: readonly { id: string; name: string }[] = [], siblings: readonly Effect[] = []): string {
  const at = c.at?.length ? ` · Stufe ${join(c.at.map(String))}` : '';
  return `${c.label.trim() || CHOICE_SOURCE_NAMES[c.from.from]}: wähle ${countText(c, columns, title)} aus ${fromText(c.from, title, siblings)}${c.optional ? ' (freiwillig)' : ''}${at}`;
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
export function ruleSummary(rule: RuleBlock, title: TitleOf = NO_TITLE): string {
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
      for (const e of rule.effects.slice(0, 4)) parts.push(effectText(e, title, rule.effects));
      if (rule.effects.length > 4) parts.push(`${rule.effects.length - 4} weitere Wirkungen`);
      return parts.filter((p) => p.trim() !== '').join(' · ');
  }
  const choices = rule.variant === 'class' ? rule.choices.filter((c) => c.id !== SKILLS_CHOICE) : rule.choices;
  if (choices.length) parts.push(choices.length === 1 ? '1 Wahl' : `${choices.length} Wahlen`);
  const effects = rule.variant === 'class' ? rule.effects.filter((e) => !(e.t === 'prof' && HEAD_PROFS.includes(e.what) && !e.level)) : rule.effects;
  if (effects.length === 1 && effects[0]) parts.push(effectText(effects[0], title, rule.effects));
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
    case 'acBonusUnarmored':
      return { t, amount: 2 };
    case 'spellDc':
      return { t, spell: '', dc: 13 };
    case 'speed':
      return { t, mode: 'walk', meters: 3, op: 'add' };
    case 'speedEqual':
      return { t, mode: 'climb', factor: 1 };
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
    case 'columnValue':
      return { t, column: '', label: '' };
    case 'saveDc':
      return { t, ability: 'spell' };
    case 'tempHp':
      return { t, dice: '1W8', bonus: [{ classLevel: 1 }], activation: 'action' };
    case 'healFrom':
      return { t, bonus: [{ classLevel: 2 }], activation: 'action' };
    case 'damageFrom':
      return { t, dice: '1W8', damage: ['radiant'] };
    case 'usesToSlot':
      return { t, from: 'uses', grades: 2 };
    case 'form':
      return { t };
    case 'checkBonus':
      return { t, on: 'skill', ids: ['arcana', 'religion'], amount: { ability: 'wis' }, min: 1 };
    case 'advantage':
      return { t, on: 'initiative' };
    case 'rollFloor':
      return { t, on: 'proficientSkills', min: 10 };
    case 'saveBonusAbility':
      return { t, ability: 'cha', saves: 'all', min: 1 };
    case 'refill':
      return { t, target: 'uses', by: { slotMin: 1 } };
    case 'slotRecovery':
      return { t, upTo: 'halfClassLevel', maxLevel: 5, rest: 'short' };
    case 'convert':
      return { t, from: 'sorcery-points', to: 'slots', table: [{ level: 1, cost: 2 }] };
    case 'onInitiative':
      return { t, target: 'uses', refillTo: 1 };
    case 'optionAction':
      return { t, name: '', activation: 'other' };
    case 'attackStyle':
      return { t, weapons: 'none', unarmed: true, abilities: [], dice: '1W6' };
    case 'extraDamage':
      return { t, on: 'melee', dice: '1W6' };
    case 'critRange':
      return { t, from: 19 };
    case 'damageFloor':
      return { t, min: 3 };
    case 'spellBonus':
      return { t, to: 'damage', amount: { ability: 'cha' } };
    case 'spellCast':
      return { t };
    case 'speedUnarmored':
      return { t, meters: 3, armor: 'none' };
    case 'senseAdd':
      return { t, sense: 'darkvision', meters: 18 };
    case 'attunement':
      return { t, max: 4 };
    case 'weaponTraits':
      return { t, properties: 'Finesse' };
    case 'while':
      return { t, id: 'run', minutes: 1, effects: [] };
    case 'oneWeapon':
      return { t, attack: 1 };
    case 'acMin':
      return { t, value: 17 };
    case 'speedFactor':
      return { t, factor: 2 };
    case 'hpMax':
      return { t, amount: 5 };
    case 'attackMode':
      return { t, way: 'advantage', with: 'all' };
    case 'rollDie':
      return { t, on: ['attack', 'save'], dice: '1W4' };
    case 'condition':
      return { t, conditions: [] };
    case 'spellDuration':
      return { t, steps: [{ grade: 2, minutes: 60 }] };
    case 'concentrationKeep':
      return { t, spell: '' };
    case 'd20Reroll':
    case 'offhandMod':
      return { t };
    case 'usesRefill':
      return { t, uses: 'uses', target: 'uses' };
    case 'spellDie':
      return { t, spell: '', dice: '1W10' };
    case 'zeroHp':
      return { t, uses: 'uses', hp: 1 };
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

/** Spalten für „Wert aus der Klassentabelle“ (Wirkung 'columnValue'): Zahlen und Text (Würfel wie „1W6“), ohne
 * Verweise. `text` markiert Textspalten – für Anzahlen (Nutzungen, Wahlen) zählen nur die Zahlenspalten. */
export function valueColumns(levels: readonly Levels[]): { id: string; name: string; text?: true }[] {
  const out: { id: string; name: string; text?: true }[] = [];
  for (const l of levels) {
    for (const c of l.columns) {
      if (c.type === 'refs' || out.some((o) => o.id === c.id)) continue;
      out.push(c.type === 'text' ? { id: c.id, name: c.name || 'Spalte', text: true } : { id: c.id, name: c.name || 'Spalte' });
    }
  }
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

/** Hinweise, warum ein Baustein (noch) nicht zählt – stehen immer am Baustein, nicht nur im Formular. */
export const HINT_SECRET =
  'Dieser Baustein steht in einem Geheimnis – er geht nie zu den Spielern und zählt im Charakterbau nicht.';
export const HINT_HIDDEN =
  'Diese Seite geht nicht zu den Spielern: In die Freigabe kommen nur Seiten in Regelwerk, Zauber und Gegenstände, die nicht für Spieler ausgeblendet sind.';
export const HINT_NO_SOURCE =
  'Über dieser Fähigkeit steht keine Klasse, Spezies, Hintergrund oder Talent – sie gilt erst, wenn eine Seite sie gewährt.';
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
  if (rule.variant === 'feature' && !ctx.hasSource) hints.push(HINT_NO_SOURCE);
  if (rule.variant === 'subclass' && !ctx.underClass) hints.push('Eine Unterklasse gehört als Unterseite unter ihre Klasse.');
  if (rule.variant === 'background' && rule.abilities.length !== 3 && rule.abilities.length !== 0) hints.push('Ein Hintergrund nennt meist drei Attribute.');
  if (ctx.inSecret) hints.push(HINT_SECRET);
  else if (ctx.playerVisible === false) hints.push(HINT_HIDDEN);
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
