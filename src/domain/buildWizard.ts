/**
 * Bauassistent der Spieler-App (Vorbild D&D Beyond, docs/charakterbau.md Entscheidung 9 und Vertrag § 8): Schritte,
 * Karten je Schritt, Zählen offener Wahlen, Zeilen für die Anzeige und die wenigen Eingaben, die character.ts nicht
 * schon fertig hat. Rein; die Ableitung selbst steht in domain/character.
 */
import { B, BASE_SOURCE, BUILTIN_CHOICES, buildView, STANDARD_ARRAY } from './build';
import type { CharEntries } from './charDoc';
import type { CharChanges } from './sheet';
import { chooseClassChanges, equipChanges, openChoices, pointBuyCost, type ChoiceOptionView, type ChoiceState, type Derived, type GrantedFeature, type BuildStep } from './character';
import { ABILITY_KEYS, type AbilityKey, type Effect, type ProfKind, type RuleBlock } from './ruleBlocks';
import { profLabel } from './ruleForm';
import type { RulesLookup } from './rulesPackage';

export type WizardStep = 'settings' | 'class' | 'background' | 'species' | 'abilities' | 'equipment' | 'done';

export const WIZARD_STEPS: readonly { key: WizardStep; label: string; short: string }[] = [
  { key: 'settings', label: 'Einstellungen', short: 'Einstellungen' },
  { key: 'class', label: '1. Klasse', short: 'Klasse' },
  { key: 'background', label: '2. Hintergrund', short: 'Hintergrund' },
  { key: 'species', label: '3. Spezies', short: 'Spezies' },
  { key: 'abilities', label: '4. Attribute', short: 'Attribute' },
  { key: 'equipment', label: '5. Ausrüstung', short: 'Ausrüstung' },
  { key: 'done', label: 'Was nun', short: 'Was nun' },
];

/** Schritt des Assistenten, in dem eine Wahl steht. Die Sprachen jeder Figur stehen beim Hintergrund (wie 5E 2024). */
export function wizardStepOf(step: BuildStep): WizardStep {
  return step === 'base' ? 'background' : step;
}

export function nextStep(s: WizardStep): WizardStep | null {
  const i = WIZARD_STEPS.findIndex((x) => x.key === s);
  return WIZARD_STEPS[i + 1]?.key ?? null;
}

export function prevStep(s: WizardStep): WizardStep | null {
  const i = WIZARD_STEPS.findIndex((x) => x.key === s);
  return i > 0 ? WIZARD_STEPS[i - 1]!.key : null;
}

/**
 * Offenes je Schritt (für das „!“ in der Schrittleiste): offene Wahlen, dazu je eins für noch nicht gewählte Klasse,
 * Hintergrund oder Spezies und für Attribute ohne Wert. „Was nun“ zählt alles zusammen.
 */
export function openByStep(d: Derived): Record<WizardStep, number> {
  const out: Record<WizardStep, number> = { settings: 0, class: 0, background: 0, species: 0, abilities: 0, equipment: 0, done: 0 };
  for (const c of openChoices(d)) out[wizardStepOf(c.step)]++;
  if (!d.classes.length) out.class++;
  if (!d.background) out.background++;
  if (!d.species) out.species++;
  if (ABILITY_KEYS.some((k) => d.abilities[k].base === null)) out.abilities++;
  out.done = out.class + out.background + out.species + out.abilities + out.equipment;
  return out;
}

/** Was „Was nun“ als offen auflistet, außer den Wahlen: fehlende Klasse, Hintergrund, Spezies, Attributswerte. */
export function missingBasics(d: Derived): { step: WizardStep; label: string }[] {
  const out: { step: WizardStep; label: string }[] = [];
  if (!d.classes.length) out.push({ step: 'class', label: 'Klasse' });
  if (!d.background) out.push({ step: 'background', label: 'Hintergrund' });
  if (!d.species) out.push({ step: 'species', label: 'Spezies' });
  const empty = ABILITY_KEYS.filter((k) => d.abilities[k].base === null).length;
  if (empty) out.push({ step: 'abilities', label: empty === 6 ? 'Attributswerte' : `${empty} Attributswerte` });
  return out;
}

/** Eine Karte im Assistenten: Fähigkeit (Regeltext + Wahlen) oder eine eingebaute Wahl (Größe, Attribute, Sprachen …). */
export interface WizardCard {
  key: string;
  /** Seite für den Regeltext; null = kein Text (eingebaute Wahl). */
  page: string | null;
  /** Regelbaustein, wenn die Fähigkeit eingebettet ist (dann nur ihr Abschnitt der Seite). */
  block: string | null;
  title: string;
  /** Stufe, auf der sie kommt. */
  level: number;
  /** Quelle der Karte (Klasse, Talent …) – Karte der Quelle selbst: `own` = true. */
  source: string;
  own: boolean;
  choices: ChoiceState[];
  /** Offene, nicht freiwillige Wahlen („!“). */
  open: number;
  notes: string[];
  /** Eingebaute Wahl (Unterklasse, Größe, Attributswerte, Sprachen). */
  builtin: boolean;
}

const isOpen = (c: ChoiceState): boolean => c.missing > 0 && !c.choice.optional;

/**
 * Karten eines Schritts: gewährte Fähigkeiten in der Reihenfolge der Ableitung (jede mit ihren Wahlen), danach die
 * Wahlen ohne Karte (eingebaute). Die Ausrüstung hat ihren eigenen Schritt und erscheint hier nie.
 */
export function stepCards(d: Derived, step: WizardStep): WizardCard[] {
  if (step === 'settings' || step === 'equipment' || step === 'abilities' || step === 'done') return [];
  const byPath = new Map(d.choices.map((c) => [c.path, c]));
  const placed = new Set<string>();
  const cards: WizardCard[] = [];
  const seen = new Set<string>();
  const of = (f: GrantedFeature): WizardCard => {
    const choices = f.choices.flatMap((p) => {
      const c = byPath.get(p);
      if (!c || placed.has(p)) return [];
      placed.add(p);
      return [c];
    });
    return {
      key: `${f.page}|${f.block ?? ''}|${f.level}|${f.inst ?? ''}`,
      page: f.page,
      block: f.block,
      title: f.title,
      level: f.level,
      source: f.source,
      own: f.page === f.source && f.block === null,
      choices,
      open: choices.filter(isOpen).length,
      notes: f.notes,
      builtin: false,
    };
  };
  for (const f of d.features) {
    if (f.source === BASE_SOURCE || wizardStepOf(f.step) !== step) continue;
    const card = of(f);
    if (seen.has(card.key)) continue;
    seen.add(card.key);
    cards.push(card);
  }
  for (const c of d.choices) {
    if (placed.has(c.path) || c.step === 'equipment' || wizardStepOf(c.step) !== step) continue;
    placed.add(c.path);
    cards.push({
      key: c.path,
      page: null,
      block: null,
      title: c.choice.label || 'Wahl',
      level: c.level,
      source: c.source,
      own: false,
      choices: [c],
      open: isOpen(c) ? 1 : 0,
      notes: [],
      builtin: true,
    });
  }
  return cards;
}

/** Fähigkeiten auf höheren Stufen (nur lesen), nach Stufe. */
export function upcomingCards(d: Derived, step: WizardStep): { key: string; page: string; title: string; level: number }[] {
  return d.upcoming.filter((f) => wizardStepOf(f.step) === step).map((f) => ({ key: `${f.page}|${f.block ?? ''}|${f.level}`, page: f.page, title: f.title, level: f.level }));
}

export const levelText = (level: number): string => `${level}. Stufe`;
export const choicesText = (n: number): string => (n === 1 ? '1 Wahl' : `${n} Wahlen`);

/** Zeile einer Möglichkeit im Auswahlfeld: „Speer – Meisterschaft: Umstoßen · schon geübt (Soldat)“. */
export function optionText(o: ChoiceOptionView): string {
  const extra = [o.note, o.hint].filter((x): x is string => !!x && x.trim() !== '');
  return extra.length ? `${o.label} – ${extra.join(' · ')}` : o.label;
}

/** Wie viele Auswahlfelder eine Wahl zeigt (mindestens so viele wie schon gewählt, damit nichts verschwindet). */
export const slotCount = (c: Pick<ChoiceState, 'count' | 'picked'>): number => Math.max(c.count, c.picked.length, 1);

// ---------------------------------------------------------------- Kopf einer Quelle

/**
 * Zeilen „Fertigkeiten: Wahrnehmung, Überlebenskunst“, „Werkzeuge: …“ aus den festen Übungen eines Kopf-Bausteins
 * (Hintergrund, Klasse) – wie D&D Beyond über den Karten.
 */
export function profLines(rules: RulesLookup, rule: RuleBlock): string[] {
  const title = (id: string): string | null => rules.page(id)?.title ?? null;
  const names: Record<ProfKind, string> = { skill: 'Fertigkeiten', save: 'Rettungswürfe', armor: 'Rüstung', weapon: 'Waffen', tool: 'Werkzeuge', language: 'Sprachen' };
  const order: ProfKind[] = ['save', 'skill', 'armor', 'weapon', 'tool', 'language'];
  const out: string[] = [];
  for (const what of order) {
    const ids = rule.effects.filter((e): e is Extract<Effect, { t: 'prof' }> => e.t === 'prof' && e.what === what && !e.level).flatMap((e) => e.ids);
    if (ids.length) out.push(`${names[what]}: ${[...new Set(ids)].map((id) => profLabel(what, id, title)).join(', ')}`);
  }
  return out;
}

// ---------------------------------------------------------------- Attributswerte des Hintergrunds

export type Spread = '2-1' | '1-1-1';

/**
 * Gewähltes der Wahl „Attributswerte“ (drei Stück, höchstens zwei auf eines) als Verteilung: [a, a, b] = +2 a, +1 b;
 * sonst +1 je Feld. `hint` = die zuletzt gewählte Verteilung, wenn die Einträge sie nicht eindeutig sagen.
 */
export function abilitySpread(picked: readonly string[], hint: Spread | null = null): { spread: Spread; slots: (AbilityKey | null)[] } {
  const ks = picked.filter((k): k is AbilityKey => (ABILITY_KEYS as readonly string[]).includes(k));
  const twice = ks.find((k, i) => ks.indexOf(k) !== i);
  if (twice) return { spread: '2-1', slots: [twice, ks.find((k) => k !== twice) ?? null] };
  if (hint === '2-1' && ks.length <= 1) return { spread: '2-1', slots: [null, ks[0] ?? null] };
  return { spread: '1-1-1', slots: [ks[0] ?? null, ks[1] ?? null, ks[2] ?? null] };
}

/** Einträge aus einer Verteilung (leere Felder fallen weg). */
export function spreadPicked(spread: Spread, slots: readonly (AbilityKey | null)[]): AbilityKey[] {
  if (spread === '2-1') {
    const [a, b] = slots;
    return [...(a ? [a, a] : []), ...(b && b !== a ? [b] : [])];
  }
  return slots.slice(0, 3).filter((k): k is AbilityKey => k !== null);
}

/** Verteilung wechseln: was passt, bleibt stehen. */
export function changeSpread(from: { spread: Spread; slots: (AbilityKey | null)[] }, to: Spread): (AbilityKey | null)[] {
  if (from.spread === to) return from.slots;
  if (to === '2-1') return [from.slots[0] ?? null, from.slots[1] ?? null];
  return [from.slots[0] ?? null, from.slots[1] ?? null, null];
}

export function spreadChanges(path: string, spread: Spread, slots: readonly (AbilityKey | null)[]): CharChanges {
  const picked = spreadPicked(spread, slots);
  return { [path]: picked.length ? picked : null };
}

/** Pfad der Wahl „Attributswerte“ eines Hintergrunds. */
export const backgroundAbilitiesPath = (backgroundPage: string): string => B.choice(backgroundPage, BUILTIN_CHOICES.abilities, 1);

// ---------------------------------------------------------------- Attribute (Auswahlfelder)

/** Werte im Punktekauf mit ihren Kosten: „13 (5)“. */
export const POINT_BUY_OPTIONS: readonly { value: number; label: string }[] = [8, 9, 10, 11, 12, 13, 14, 15].map((v) => ({ value: v, label: `${v} (${pointBuyCost(v) ?? 0})` }));

/** Möglichkeiten der Standardreihe für ein Attribut: jeder Wert mit „vergeben (Stä)“, wenn ein anderes ihn hat – nie gesperrt. */
export function standardOptions(base: Partial<Record<AbilityKey, number>>, self: AbilityKey, short: (k: AbilityKey) => string): { value: number; label: string }[] {
  return STANDARD_ARRAY.map((v) => {
    const other = ABILITY_KEYS.find((k) => k !== self && base[k] === v);
    return { value: v, label: other ? `${v} – vergeben (${short(other)})` : String(v) };
  });
}

/** Möglichkeiten beim Würfeln: die gewürfelten Summen (jede einmal je Wurf), mit „vergeben“, wenn sie aufgebraucht ist. */
export function rollOptions(rolls: readonly number[], base: Partial<Record<AbilityKey, number>>, self: AbilityKey): { value: number; label: string }[] {
  const distinct = [...new Set(rolls)].sort((a, b) => b - a);
  return distinct.map((v) => {
    const have = rolls.filter((x) => x === v).length;
    const used = ABILITY_KEYS.filter((k) => k !== self && base[k] === v).length;
    return { value: v, label: used >= have ? `${v} – vergeben` : String(v) };
  });
}

/** „+2“, „−1“, „+0“. */
export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '+0');

// ---------------------------------------------------------------- Klasse wechseln

/**
 * Klasse auf Stufe 1 wählen bzw. wechseln: wie chooseClassChanges, dazu fällt die Startausrüstung der bisherigen Klasse
 * weg (ihre Gegenstände werden Grabsteine, ihr Gold wird abgezogen), damit kein Kettenpanzer des Kämpfers am neuen
 * Sturmrufer hängt. Die übrigen Wahlen der alten Klasse bleiben gespeichert und gelten beim Zurückwechseln wieder.
 */
export function switchClassChanges(rules: RulesLookup, e: CharEntries, classPage: string): CharChanges {
  const old = buildView(e).levels[0]?.cls ?? null;
  const gear = old && old !== classPage && buildView(e).equip[old] ? equipChanges(rules, e, old, null) : {};
  return { ...gear, ...chooseClassChanges(e, classPage) };
}

/**
 * Hintergrund wählen bzw. wechseln: wie beim Klassenwechsel fällt die Startausrüstung des bisherigen Hintergrunds weg
 * (Gegenstände werden Grabsteine, sein Gold wird abgezogen), sonst zählten Gold und Gegenstände doppelt. Die übrigen
 * Wahlen des alten Hintergrunds bleiben gespeichert und gelten beim Zurückwechseln wieder.
 */
export function switchBackgroundChanges(rules: RulesLookup, e: CharEntries, backgroundPage: string): CharChanges {
  const old = buildView(e).background;
  if (old === backgroundPage) return {};
  const gear = old && buildView(e).equip[old] ? equipChanges(rules, e, old, null) : {};
  return { ...gear, [B.background]: backgroundPage };
}
