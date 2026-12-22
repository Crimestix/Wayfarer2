/**
 * Doppelwahlen (Bedienhilfe, kein Verbot): was eine Figur schon aus anderen Quellen hat, erscheint in einer Wahl als
 * „schon vorhanden (Weiser)“ und ist dort nicht noch einmal wählbar – 5E 2024: wer eine Übung doppelt bekäme, wählt
 * stattdessen eine andere derselben Art. Was schon gewählt ist, bleibt immer stehen (nichts verschwindet); doppelt
 * Gewähltes wird ein „!“ mit Hinweis. Nie wird etwas automatisch geändert; eigene Werte und der Bogen von Hand bleiben frei.
 *
 * Grundlage ist `Derived.granted` (Übungen und Expertise mit Herkunft und Pfad der Wahl) und `Derived.spells`.
 *
 * Vertrag: docs/charakterbau.md („Aufstieg, Klassenkombination, Zauber“, 5 und 7, B1–B3, B10). Besitzer: KERN-B.
 */
import { BASE_SOURCE, parseBuildPath } from './build';
import type { ChoiceOptionView, ChoiceState, Derived, GrantIndex } from './character';
import { TOOLS, WEAPON_CATEGORIES, type Choice, type WeaponCategory } from './ruleBlocks';
import type { RulesLookup } from './rulesPackage';
import { SKILLS } from './sheet';

/** Kennung der Wahl „Zauberbuch“ (Magier, A4): Zauber im Buch sind weder bekannt noch vorbereitet – kein Doppel. */
export const BOOK_CHOICE = 'spellbook';

/** Zauberbuch-Wahl? Auch weitere derselben Seite (`spellbook-2`: ein Zauber je neuem Platzgrad). */
export const isBookChoice = (id: string): boolean => id === BOOK_CHOICE || /^spellbook-\d+$/.test(id);

/** Steht dieser Pfad für eine Zauberbuch-Wahl? */
export const isBookPath = (path: string | undefined): boolean => {
  if (!path) return false;
  const p = parseBuildPath(path);
  return p?.kind === 'choice' && isBookChoice(p.choice);
};

/** Welche Art eine Wahl vergibt: Kennung in `GrantIndex`, 'spell' (Derived.spells), 'feat' (nicht wiederholbar),
 * 'mastery' (Waffenmeisterschaft in einer anderen Wahl), 'option' (Möglichkeit einer Liste, die auf einer anderen
 * Stufe derselben Wahl schon steht – Anrufung, Metamagie) oder null. */
export type DuplicateKind = keyof GrantIndex | 'spell' | 'feat' | 'mastery' | 'option';

export function duplicateKind(c: Choice): DuplicateKind | null {
  const f = c.from;
  switch (f.from) {
    case 'skills':
      // Übung oder Expertise: schon geübt ist gewollt (wird Expertise) – kein Doppel.
      return f.profOrExpertise ? null : f.expertise ? 'expertise' : 'skill';
    case 'languages':
      return 'language';
    case 'tools':
      return 'tool';
    case 'weapons':
      return f.mastery ? 'mastery' : 'weapon';
    case 'spells':
      // Einen bekannten Zauber benennen (`owned`) ist kein Doppel: genau das ist gewollt.
      return isBookChoice(c.id) || f.owned ? null : 'spell';
    case 'pages':
      return f.variant === 'feat' || f.featCategory !== undefined ? 'feat' : null;
    case 'list':
      return 'option';
    default:
      return null;
  }
}

/** Eine Möglichkeit, wie das Auswahlfeld sie zeigt. */
export interface SlotOption {
  option: ChoiceOptionView;
  /** Nicht wählbar in diesem Feld (Bedienhilfe): schon aus anderer Quelle da oder in einem anderen Feld derselben Wahl. */
  disabled: boolean;
  /** „schon vorhanden (Weiser)“, „schon gewählt“. */
  reason?: string;
}

/** Titel einer Quelle (Klasse, Unterklasse, Spezies, Hintergrund, Fähigkeit, Talent); BASE_SOURCE = „alle Figuren“. */
export function sourceTitle(d: Derived, id: string, rules?: RulesLookup): string {
  if (id === BASE_SOURCE) return 'alle Figuren';
  for (const c of d.classes) {
    if (c.page === id) return c.title;
    if (c.subclass?.page === id) return c.subclass.title;
  }
  if (d.species?.page === id) return d.species.title;
  if (d.background?.page === id) return d.background.title;
  return d.features.find((f) => f.page === id)?.title ?? rules?.page(id)?.title ?? id;
}

const uniq = (xs: readonly string[]): string[] => [...new Set(xs)];

/**
 * Sammelkennungen für Werkzeuge ohne einzelne Stücke („Musikinstrument“, „Spielset“): ein Instrument aus einer anderen
 * Quelle ist ein anderes Instrument – nie „schon vorhanden“, nie ein festes Doppel (sonst bliebe etwa die einzige
 * Möglichkeit der Barden-Wahl bei Klassenkombination gesperrt).
 */
export const GENERIC_TOOLS: ReadonlySet<string> = new Set(['musical-instrument', 'gaming-set']);

/** Waffenkategorie einer Möglichkeit: aus dem Regelwerk, sonst aus dem Zusatz („Einfache Waffen“). */
function weaponCategory(o: ChoiceOptionView, rules?: RulesLookup): WeaponCategory | null {
  const fromRules = rules?.page(o.page ?? o.id)?.item?.weapon?.category;
  if (fromRules) return fromRules;
  return WEAPON_CATEGORIES.find((w) => w.label === o.note)?.key ?? null;
}

/** Gleiche Wahl auf anderen Stufen: Pfad ohne Stufe, „… (weitere)“ (`maneuvers-more`, `forms-2`) gehört zu ihrer ersten Wahl. */
const listKey = (path: string): string => path.slice(0, path.lastIndexOf('/')).replace(/-(?:more|\d+)$/, '');

/** Stufen, auf denen die gleiche Listen-Wahl diese Möglichkeit schon hat; Wiederholbares zählt nicht. */
function pickedLevels(d: Derived, c: ChoiceState): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const f = c.choice.from;
  if (f.from !== 'list' || c.item) return out;
  const again = new Set(f.options.filter((o) => o.repeatable).map((o) => o.id));
  for (const x of d.choices) {
    if (x.path === c.path || x.choice.from.from !== 'list' || x.source !== c.source || listKey(x.path) !== listKey(c.path)) continue;
    for (const id of x.picked) if (!again.has(id)) out.set(id, [...(out.get(id) ?? []), x.level]);
  }
  return out;
}

/**
 * Quellen außerhalb dieser Wahl je Möglichkeit: Kennung → Titel („Weiser“, „Sturmrufer“). Nur Möglichkeiten, die es
 * anderswo schon gibt, stehen in der Karte. Talente ohne bekannte Quelle: leere Liste („schon gewählt“).
 */
export function takenElsewhere(d: Derived, c: ChoiceState, rules?: RulesLookup): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const kind = duplicateKind(c.choice);
  if (!kind) return out;
  // Meisterschaften: was andere Meisterschafts-Wahlen (spätere Stufe, zweite Klasse) schon haben.
  const mastered = kind === 'mastery' ? new Set(d.choices.filter((x) => x.path !== c.path && duplicateKind(x.choice) === 'mastery').flatMap((x) => x.picked)) : null;
  const levels = kind === 'option' ? pickedLevels(d, c) : null;
  const other = (list: readonly { title: string; path?: string }[] | undefined): string[] => uniq((list ?? []).filter((s) => s.path !== c.path).map((s) => s.title));
  for (const o of c.options) {
    let titles: string[] = [];
    let taken = false;
    switch (kind) {
      case 'spell': {
        const src = d.spells.filter((s) => s.page === o.id && s.path !== c.path && !isBookPath(s.path));
        titles = uniq(src.map((s) => sourceTitle(d, s.source, rules)));
        taken = src.length > 0;
        break;
      }
      case 'mastery':
        taken = mastered?.has(o.id) === true;
        break;
      case 'feat':
        taken = o.hint === 'schon gewählt';
        break;
      case 'option':
        titles = uniq((levels?.get(o.id) ?? []).map((n) => `Stufe ${n}`));
        taken = titles.length > 0;
        break;
      case 'weapon': {
        titles = other(d.granted.weapon[o.id]);
        const cat = weaponCategory(o, rules);
        if (cat) titles = uniq([...titles, ...other(d.granted.weapon[cat])]);
        taken = titles.length > 0;
        break;
      }
      default:
        if (kind === 'tool' && GENERIC_TOOLS.has(o.id)) break;
        titles = other(d.granted[kind][o.id]);
        taken = titles.length > 0;
    }
    if (taken) out.set(o.id, titles);
  }
  return out;
}

const REASON_WORD: Record<DuplicateKind, string> = {
  skill: 'schon vorhanden',
  save: 'schon vorhanden',
  armor: 'schon vorhanden',
  weapon: 'schon vorhanden',
  tool: 'schon vorhanden',
  language: 'schon vorhanden',
  expertise: 'schon Expertise',
  spell: 'schon bekannt',
  feat: 'schon gewählt',
  mastery: 'schon gewählt',
  option: 'schon gewählt',
};

const reasonOf = (kind: DuplicateKind, titles: readonly string[]): string => (titles.length ? `${REASON_WORD[kind]} (${titles.join(', ')})` : REASON_WORD[kind]);

/** Möglichkeiten, die bei dieser Wahl nach unten gehören (B10): Expertise ohne Übung, Meisterschaft ohne Übung. */
function sinks(c: ChoiceState, o: ChoiceOptionView): boolean {
  const f = c.choice.from;
  if (f.from === 'skills' && f.expertise) return o.hint === 'noch nicht geübt';
  if (f.from === 'weapons' && f.mastery) return o.hint === 'ohne Übung';
  return false;
}

/**
 * Möglichkeiten für Feld `slot` einer Wahl: alles aus `c.options`, deaktiviert, was anderswo schon da ist oder in einem
 * anderen Feld derselben Wahl steht – außer dem Wert, der in diesem Feld schon steht (bleibt wählbar). Reihenfolge:
 * Wählbares zuerst (bei Expertise und Waffenmeisterschaft das Geübte oben), Deaktiviertes am Ende; nie entfernt.
 * Attributswahlen (+2/+1) dürfen dasselbe mehrmals – dort gibt es kein „schon gewählt“.
 */
export function slotOptions(d: Derived, c: ChoiceState, slot: number, rules?: RulesLookup): SlotOption[] {
  const kind = duplicateKind(c.choice);
  const taken = takenElsewhere(d, c, rules);
  const current = c.picked[slot] ?? null;
  const neighbours = new Set(c.picked.filter((_, i) => i !== slot));
  const sameTwice = c.choice.from.from !== 'abilities';
  const out = c.options.map((option): SlotOption => {
    if (option.id === current) return { option, disabled: false };
    const t = taken.get(option.id);
    if (t && kind) return { option, disabled: true, reason: reasonOf(kind, t) };
    if (sameTwice && neighbours.has(option.id)) return { option, disabled: true, reason: 'schon gewählt' };
    return { option, disabled: false };
  });
  const rank = (s: SlotOption): number => (s.disabled ? 2 : sinks(c, s.option) ? 1 : 0);
  return out.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map((x) => x.s);
}

/** Wählbares nach Überschrift gebündelt, in der Reihenfolge des ersten Auftretens; ohne Überschrift ein Bündel mit ''. */
export function slotGroups(list: readonly SlotOption[]): { title: string; options: SlotOption[] }[] {
  const out: { title: string; options: SlotOption[] }[] = [];
  for (const s of list) {
    const title = s.option.group ?? '';
    const g = out.find((x) => x.title === title);
    if (g) g.options.push(s);
    else out.push({ title, options: [s] });
  }
  return out;
}

/** Ein Doppel einer Wahl. `by` = Titel der anderen Quellen; `twice` = in dieser Wahl selbst zweimal gewählt. */
export interface ChoiceDuplicate {
  id: string;
  label: string;
  by: string[];
  twice?: true;
}

/** Gewähltes, das es anderswo schon gibt (oder in dieser Wahl zweimal steht): je Stück mit Titel der anderen Quellen. */
export function choiceDuplicates(d: Derived, c: ChoiceState, rules?: RulesLookup): ChoiceDuplicate[] {
  const kind = duplicateKind(c.choice);
  if (!kind) return [];
  const taken = takenElsewhere(d, c, rules);
  // Dieselbe Möglichkeit auf zwei Stufen: gemeldet wird nur die spätere Wahl.
  if (kind === 'option') for (const [id, at] of pickedLevels(d, c)) if (Math.min(...at) > c.level) taken.delete(id);
  const label = (id: string): string => c.options.find((o) => o.id === id)?.label ?? id;
  const out: ChoiceDuplicate[] = [];
  const seen = new Set<string>();
  for (const id of c.picked) {
    if (seen.has(id)) {
      if (!out.some((x) => x.id === id)) out.push({ id, label: label(id), by: [], twice: true });
      continue;
    }
    seen.add(id);
    const t = taken.get(id);
    if (t) out.push({ id, label: label(id), by: t });
  }
  return out;
}

/** Hat diese Wahl ein Doppel („!“ auch bei vollen Feldern)? */
export const hasDuplicate = (d: Derived, c: ChoiceState, rules?: RulesLookup): boolean => choiceDuplicates(d, c, rules).length > 0;

/** „Fertigkeiten (Magier)“ – Wahl und ihre Quelle. */
export function choicePlace(d: Derived, c: ChoiceState, rules?: RulesLookup): string {
  const label = c.choice.label || 'Wahl';
  const src = sourceTitle(d, c.source, rules);
  return src && src !== label ? `${label} (${src})` : label;
}

/** Doppel einer Wahl als Satz. */
export function duplicateText(d: Derived, c: ChoiceState, x: ChoiceDuplicate, rules?: RulesLookup): string {
  if (x.twice) return `${x.label} ist bei ${choicePlace(d, c, rules)} zweimal gewählt – eine andere wählen.`;
  const by = x.by.length ? ` (${x.by.join(', ')})` : '';
  const kind = duplicateKind(c.choice);
  const word = kind === 'spell' ? 'schon bekannt' : kind === 'feat' || kind === 'mastery' || kind === 'option' ? 'schon gewählt' : 'schon vorhanden';
  return `${x.label} ist ${word}${by} – bei ${choicePlace(d, c, rules)} eine andere wählen.`;
}

/** Feste Übung aus mehreren Quellen (Diebeswerkzeug von Schurke und Krimineller). */
export interface FixedDuplicate {
  kind: 'skill' | 'tool';
  id: string;
  label: string;
  by: string[];
}

/** Feste Doppel (ohne Wahl): Fertigkeiten und Werkzeuge, die zwei oder mehr Quellen fest geben. */
export function fixedDuplicates(d: Derived, rules?: RulesLookup): FixedDuplicate[] {
  const out: FixedDuplicate[] = [];
  const label = (kind: 'skill' | 'tool', id: string): string =>
    kind === 'skill' ? SKILLS.find((s) => s.key === id)?.name ?? id : TOOLS.find((t) => t.key === id)?.label ?? rules?.page(id)?.title ?? id;
  for (const kind of ['skill', 'tool'] as const) {
    for (const [id, list] of Object.entries(d.granted[kind])) {
      if (kind === 'tool' && GENERIC_TOOLS.has(id)) continue;
      const by = uniq(list.filter((s) => s.path === undefined).map((s) => s.title));
      if (by.length >= 2) out.push({ kind, id, label: label(kind, id), by });
    }
  }
  return out;
}

export const fixedDuplicateText = (x: FixedDuplicate): string =>
  `${x.label} kommt doppelt (${x.by.join(', ')}) – nach den Regeln darfst du eine andere Übung derselben Art nehmen.`;

/** Alle Doppel einer Figur als Hinweise: „Geschichte ist schon vorhanden (Weiser) – bei Fertigkeiten (Sturmrufer) eine andere wählen.“ */
export function duplicateHints(d: Derived, rules?: RulesLookup): string[] {
  const out: string[] = [];
  for (const c of d.choices) for (const x of choiceDuplicates(d, c, rules)) out.push(duplicateText(d, c, x, rules));
  for (const x of fixedDuplicates(d, rules)) out.push(fixedDuplicateText(x));
  return uniq(out);
}
