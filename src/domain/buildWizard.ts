/**
 * Bauassistent der Spieler-App (Vorbild D&D Beyond, docs/charakterbau.md Entscheidung 9 und Vertrag § 8): Schritte,
 * Karten je Schritt, Zählen offener Wahlen, Zeilen für die Anzeige und die wenigen Eingaben, die character.ts nicht
 * schon fertig hat. Rein; die Ableitung selbst steht in domain/character.
 */
import { B, BASE_SOURCE, BUILTIN_CHOICES, buildView, STANDARD_ARRAY } from './build';
import type { CharEntries } from './charDoc';
import type { CharChanges } from './sheet';
import { abilityBaseChanges, abilityScoreChanges, chooseClassChanges, equipChanges, headRule, pointBuyCost, type ChoiceOptionView, type ChoiceState, type Derived, type GrantedFeature, type BuildStep } from './character';
import { choiceDuplicates, duplicateText, fixedDuplicates, fixedDuplicateText, sourceTitle } from './duplicates';
import { ABILITY_KEYS, joinPrimary, type AbilityKey, type Effect, type ProfKind, type RuleBlock } from './ruleBlocks';
import { multiclassGains } from './levelUp';
import { profLabel } from './ruleForm';
import type { RulesLookup } from './rulesPackage';
import { ABILITIES } from './sheet';
import { isSpellChoice } from './spellPick';

export type WizardStep = 'settings' | 'class' | 'background' | 'species' | 'abilities' | 'spells' | 'equipment' | 'done';

export const WIZARD_STEPS: readonly { key: WizardStep; label: string; short: string }[] = [
  { key: 'settings', label: 'Einstellungen', short: 'Einstellungen' },
  { key: 'class', label: '1. Klasse', short: 'Klasse' },
  { key: 'background', label: '2. Hintergrund', short: 'Hintergrund' },
  { key: 'species', label: '3. Spezies', short: 'Spezies' },
  { key: 'abilities', label: '4. Attribute', short: 'Attribute' },
  { key: 'spells', label: '5. Zauber', short: 'Zauber' },
  { key: 'equipment', label: '6. Ausrüstung', short: 'Ausrüstung' },
  { key: 'done', label: 'Was nun', short: 'Was nun' },
];

/** Schritt des Assistenten, in dem eine Wahl steht. Die Sprachen jeder Figur stehen beim Hintergrund (wie 5E 2024). */
export function wizardStepOf(step: BuildStep): WizardStep {
  return step === 'base' ? 'background' : step;
}

/** Hat die Figur Zauberwahlen (dann gibt es den Schritt „Zauber“)? */
export const hasSpellChoices = (d: Derived): boolean => d.choices.some(isSpellChoice);

/**
 * Schritte für diese Figur: ohne Zauberwahlen fällt „Zauber“ weg und die Nummern rücken nach (Vertrag „Aufstieg,
 * Klassenkombination, Zauber“, 4).
 */
export function wizardSteps(d: Derived): readonly { key: WizardStep; label: string; short: string }[] {
  if (hasSpellChoices(d)) return WIZARD_STEPS;
  let n = 0;
  return WIZARD_STEPS.filter((s) => s.key !== 'spells').map((s) => (s.key === 'settings' || s.key === 'done' ? s : { ...s, label: `${++n}. ${s.short}` }));
}

/** „3 / 7“ in der Fußleiste: zählt genau die Schritte mit Nummer („Einstellungen“ davor und „Was nun“ danach: leer). */
export function stepCount(s: WizardStep, steps: readonly { key: WizardStep }[]): string {
  const counted = steps.filter((x) => x.key !== 'settings' && x.key !== 'done');
  const i = counted.findIndex((x) => x.key === s);
  return i < 0 ? '' : `${i + 1} / ${counted.length}`;
}

export function nextStep(s: WizardStep, steps: readonly { key: WizardStep }[] = WIZARD_STEPS): WizardStep | null {
  const i = steps.findIndex((x) => x.key === s);
  return steps[i + 1]?.key ?? null;
}

export function prevStep(s: WizardStep, steps: readonly { key: WizardStep }[] = WIZARD_STEPS): WizardStep | null {
  const i = steps.findIndex((x) => x.key === s);
  return i > 0 ? steps[i - 1]!.key : null;
}

/** Schritt, in dem eine Wahl beantwortet wird: Zauberwahlen im Schritt „Zauber“, sonst der ihrer Karte. */
export const choiceStep = (c: Pick<ChoiceState, 'choice' | 'step'>): WizardStep =>
  isSpellChoice(c) ? 'spells' : isBackgroundAbilities(c) ? 'abilities' : wizardStepOf(c.step);

/** Die Attributswerte des Hintergrunds (+2/+1 …) werden im Schritt „Attribute“ verteilt, nicht auf der Karte. */
export const isBackgroundAbilities = (c: Pick<ChoiceState, 'choice' | 'step'>): boolean =>
  c.step === 'background' && c.choice.id === BUILTIN_CHOICES.abilities && c.choice.from.from === 'abilities';

/**
 * Ist eine Wahl offen („!“)? Fehlt etwas (nicht freiwillig) oder steht ein Doppel darin – ein gewähltes Doppel zählt
 * nicht als erfüllt (Vertrag Feinschliff, Entscheidung zu Doppelwahlen).
 */
export function isChoiceOpen(d: Derived, c: ChoiceState, rules?: RulesLookup): boolean {
  return (c.missing > 0 && !c.choice.optional) || choiceDuplicates(d, c, rules).length > 0;
}

/**
 * Offenes je Schritt (für das „!“ in der Schrittleiste): offene Wahlen (auch solche mit Doppel), dazu je eins für noch
 * nicht gewählte Klasse, Hintergrund oder Spezies und für Attribute ohne Wert. Zauberwahlen zählen unter „Zauber“.
 * „Was nun“ zählt alles zusammen.
 */
export function openByStep(d: Derived, rules?: RulesLookup): Record<WizardStep, number> {
  const out: Record<WizardStep, number> = { settings: 0, class: 0, background: 0, species: 0, abilities: 0, spells: 0, equipment: 0, done: 0 };
  for (const c of d.choices) if (isChoiceOpen(d, c, rules)) out[choiceStep(c)]++;
  if (!d.classes.length) out.class++;
  // Fehlende TP-Würfe (Stufen ab 2) stehen im Schritt Klasse (Block „Trefferpunkte“).
  out.class += missingHpHints(d).length;
  if (!d.background) out.background++;
  if (!d.species) out.species++;
  if (ABILITY_KEYS.some((k) => d.abilities[k].base === null)) out.abilities++;
  out.done = out.class + out.background + out.species + out.abilities + out.spells + out.equipment;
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

/** Ein Eintrag in „Was nun“: Antippen führt zu `step` (und dort zur Karte `card`); `step` null = nur Hinweis. */
export interface OpenEntry {
  key: string;
  kind: 'basic' | 'choice' | 'duplicate' | 'fixed';
  step: WizardStep | null;
  /** Schlüssel der Karte (WizardCard.key), die aufklappen soll; null = keine. */
  card: string | null;
  /** „Elfische Abstammung: Zauberattribut“, „Geschichte doppelt (Weiser)“. */
  title: string;
  /** „Spezies · noch 1“, „Klasse · bei Fertigkeiten (Magier) neu wählen“. */
  sub: string;
  /** Ganzer Satz (Vorlesen, Hinweisliste). */
  text: string;
}

/** Stufen ohne TP-Wurf aus den Hinweisen der Ableitung („Stufe 4: TP-Wurf fehlt.“), aufsteigend. */
export function missingHpHints(d: Pick<Derived, 'hints'>): number[] {
  return d.hints.flatMap((h) => {
    const m = /^Stufe (\d+): TP-Wurf fehlt\.$/.exec(h);
    return m ? [Number(m[1])] : [];
  });
}

const shortOf = (s: WizardStep): string => WIZARD_STEPS.find((x) => x.key === s)?.short ?? s;

/**
 * Alles, was „Was nun“ als offen auflistet: fehlende Grundlagen, offene Wahlen (mit Kartentitel, B8), Doppel in Wahlen
 * mit Sprung zur Karte (B2) und feste Doppel als Hinweis (B3).
 */
export function openEntries(d: Derived, rules?: RulesLookup): OpenEntry[] {
  const out: OpenEntry[] = missingBasics(d).map((b) => ({ key: `basic|${b.step}`, kind: 'basic', step: b.step, card: null, title: b.label, sub: `${shortOf(b.step)} · noch nicht gewählt`, text: `${b.label}: noch nicht gewählt` }));
  for (const n of missingHpHints(d)) out.push({ key: `hp|${n}`, kind: 'basic', step: 'class', card: null, title: `Stufe ${n}: TP-Wurf fehlt`, sub: 'Klasse · Trefferpunkte würfeln', text: `Stufe ${n}: TP-Wurf fehlt` });
  const order = wizardSteps(d).map((s) => s.key);
  const choices = d.choices.map((c, i) => ({ c, i })).sort((x, y) => order.indexOf(choiceStep(x.c)) - order.indexOf(choiceStep(y.c)) || x.i - y.i).map((x) => x.c);
  for (const c of choices) {
    const step = choiceStep(c);
    const card = step === 'spells' || step === 'abilities' ? null : cardKeyOf(d, c);
    if (c.missing > 0 && !c.choice.optional) {
      const title = choiceTitle(d, c);
      out.push({ key: `choice|${c.path}`, kind: 'choice', step, card, title, sub: `${shortOf(step)} · noch ${c.missing}`, text: `${title}: noch ${c.missing}` });
    }
    for (const x of choiceDuplicates(d, c, rules)) {
      const place = `${c.choice.label || 'Wahl'} (${sourceTitle(d, c.source, rules)})`;
      const title = x.twice ? `${x.label} zweimal gewählt` : `${x.label} doppelt${x.by.length ? ` (${x.by.join(', ')})` : ''}`;
      out.push({ key: `dup|${c.path}|${x.id}`, kind: 'duplicate', step, card, title, sub: `${shortOf(step)} · bei ${place} neu wählen`, text: duplicateText(d, c, x, rules) });
    }
  }
  for (const x of fixedDuplicates(d, rules)) {
    out.push({ key: `fixed|${x.kind}|${x.id}`, kind: 'fixed', step: null, card: null, title: `${x.label} kommt doppelt (${x.by.join(', ')})`, sub: 'Nach den Regeln darfst du eine andere Übung derselben Art nehmen (von Hand im Bogen).', text: fixedDuplicateText(x) });
  }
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
  /** Klasse, in deren Stufen `level` zählt (null außerhalb von Klassen); nur aus `stepCards`, für `cardGroups`. */
  classPage?: string | null;
}

/** Hinweis auf der Karte, deren Zauberwahlen im Schritt „Zauber“ stehen. */
export const SPELLS_ELSEWHERE = 'Zauber im Schritt „Zauber“ wählen.';

/** Schlüssel der Karte, auf der eine Wahl steht (wie `WizardCard.key`) – für „Was nun“ → hin zur Karte. */
export function cardKeyOf(d: Derived, c: ChoiceState): string {
  const f = d.features.find((x) => x.choices.includes(c.path));
  return f ? cardKey(f, c.level) : c.path;
}

const featureKey = (f: GrantedFeature): string => `${f.page}|${f.block ?? ''}|${f.level}|${f.inst ?? ''}`;

/**
 * Schlüssel der Karte einer Wahl: Wahlen einer Fähigkeit, die erst auf einer höheren Stufe dazukommen
 * (Attributswerterhöhung 4 → 6, Waffenmeisterschaft 1 → 4), stehen auf eigener Karte dieser Stufe – wie bei D&D Beyond,
 * damit beim Bau auf höherer Stufe jede Wahl unter ihrer Stufe steht.
 */
const cardKey = (f: GrantedFeature, choiceLevel: number): string => (choiceLevel > f.level ? `${featureKey(f)}@${choiceLevel}` : featureKey(f));

/** Titel einer Wahl mit ihrer Karte: „Elfische Abstammung: Zauberattribut“ (ohne Karte nur die Wahl). */
export function choiceTitle(d: Derived, c: ChoiceState): string {
  const label = c.choice.label || 'Wahl';
  const f = d.features.find((x) => x.choices.includes(c.path));
  return f && f.title.trim() !== '' && f.title !== label ? `${f.title}: ${label}` : label;
}

/**
 * Karten eines Schritts: gewährte Fähigkeiten in der Reihenfolge der Ableitung (jede mit ihren Wahlen), danach die
 * Wahlen ohne Karte (eingebaute). Die Ausrüstung hat ihren eigenen Schritt und erscheint hier nie. Zauberwahlen stehen
 * im Schritt „Zauber“: die Karte zeigt dann nur den Hinweis `SPELLS_ELSEWHERE`. `open` zählt auch Wahlen mit Doppel.
 */
export function stepCards(d: Derived, step: WizardStep, rules?: RulesLookup): WizardCard[] {
  const isOpen = (c: ChoiceState): boolean => isChoiceOpen(d, c, rules);
  if (step === 'settings' || step === 'equipment' || step === 'abilities' || step === 'spells' || step === 'done') return [];
  const byPath = new Map(d.choices.map((c) => [c.path, c]));
  const placed = new Set<string>();
  const cards: WizardCard[] = [];
  const seen = new Set<string>();
  // Eine Fähigkeit = eine Karte auf ihrer Stufe; Wahlen, die erst später dazukommen, je Stufe eine weitere Karte.
  const of = (f: GrantedFeature): WizardCard[] => {
    let spells = false;
    const byLevel = new Map<number, ChoiceState[]>([[f.level, []]]);
    for (const p of f.choices) {
      const c = byPath.get(p);
      if (!c || placed.has(p)) continue;
      placed.add(p);
      if (isSpellChoice(c)) {
        spells = true;
        continue;
      }
      const at = c.level > f.level ? c.level : f.level;
      byLevel.set(at, [...(byLevel.get(at) ?? []), c]);
    }
    return [...byLevel.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([level, choices]) => ({
        key: cardKey(f, level),
        page: f.page,
        block: f.block,
        title: f.title,
        level,
        source: f.source,
        own: f.page === f.source && f.block === null,
        choices,
        open: choices.filter(isOpen).length,
        notes: level === f.level ? (spells ? [...f.notes, SPELLS_ELSEWHERE] : f.notes) : [],
        builtin: false,
        classPage: f.classPage,
      }));
  };
  for (const f of d.features) {
    if (f.source === BASE_SOURCE || wizardStepOf(f.step) !== step) continue;
    for (const card of of(f)) {
      if (seen.has(card.key)) continue;
      seen.add(card.key);
      cards.push(card);
    }
  }
  for (const c of d.choices) {
    if (placed.has(c.path) || c.step === 'equipment' || isSpellChoice(c) || wizardStepOf(c.step) !== step) continue;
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
      classPage: c.classPage,
    });
  }
  return cards;
}

/** Karten des Schritts Klasse nach Stufe gruppiert (Neubau auf höherer Stufe). */
export interface CardGroup {
  key: string;
  /** „3. Stufe“ (eine Klasse) bzw. „Stufe 7 · Kämpfer 3“ (Klassenkombination). */
  title: string;
  cards: WizardCard[];
}

/**
 * Gruppen „je Stufe“ für den Schritt Klasse. Bei einer Klasse nach Stufe („3. Stufe“). Bei mehreren Klassen zählt
 * `card.level` je Klasse – dann je Klasse und Klassenstufe eine Gruppe, geordnet nach der Charakterstufe, auf der sie
 * erreicht wird („Stufe 7 · Kämpfer 3“), damit z. B. zwei Unterklassen-Wahlen nicht unter einem „3. Stufe“ landen.
 * `order` = Klasse je Charakterstufe (buildView(e).levels → cls), `titleOf` = Name einer Klasse.
 */
export function cardGroups(cards: readonly WizardCard[], order: readonly (string | null)[], titleOf: (cls: string) => string): CardGroup[] {
  const classes = new Set(order.filter((c): c is string => !!c));
  const charLevelOf = (cls: string | null | undefined, level: number): number => {
    if (!cls || classes.size < 2) return level;
    let n = 0;
    for (let i = 0; i < order.length; i++) if (order[i] === cls && ++n === level) return i + 1;
    return level;
  };
  const multi = classes.size > 1;
  const groups = new Map<string, { at: number; title: string; cards: WizardCard[] }>();
  for (const c of cards) {
    const cls = multi && c.classPage && classes.has(c.classPage) ? c.classPage : null;
    const at = charLevelOf(cls, c.level);
    const key = cls ? `${cls}|${c.level}` : `|${c.level}`;
    const g = groups.get(key) ?? { at, title: cls ? `Stufe ${at} · ${titleOf(cls)} ${c.level}` : levelText(c.level), cards: [] };
    g.cards.push(c);
    groups.set(key, g);
  }
  return [...groups.entries()].sort((a, b) => a[1].at - b[1].at).map(([key, g]) => ({ key, title: g.title, cards: g.cards }));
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
 * (Hintergrund, Klasse) – wie D&D Beyond über den Karten. Rettungswürfe ausgeschrieben („Geschicklichkeit, Weisheit“).
 */
export function profLines(rules: RulesLookup, rule: RuleBlock): string[] {
  const title = (id: string): string | null => rules.page(id)?.title ?? null;
  const names: Record<ProfKind, string> = { skill: 'Fertigkeiten', save: 'Rettungswürfe', armor: 'Rüstung', weapon: 'Waffen', tool: 'Werkzeuge', language: 'Sprachen' };
  const order: ProfKind[] = ['save', 'skill', 'armor', 'weapon', 'tool', 'language'];
  const out: string[] = [];
  for (const what of order) {
    const ids = rule.effects.filter((e): e is Extract<Effect, { t: 'prof' }> => e.t === 'prof' && e.what === what && !e.level).flatMap((e) => e.ids);
    if (ids.length) out.push(`${names[what]}: ${[...new Set(ids)].map((id) => (what === 'save' ? (ABILITIES.find((a) => a.key === id)?.label ?? profLabel(what, id, title)) : profLabel(what, id, title))).join(', ')}`);
  }
  return out;
}

/**
 * Zeilen auf der Karte „… – Grundlagen“ einer Klasse: bei der ersten ihre vollen Übungen, bei jeder weiteren nur, was die
 * Klassenkombination gibt (keine Rettungswürfe, meist weniger Waffen und Rüstung).
 */
export function classLines(d: Pick<Derived, 'classes'>, rules: RulesLookup, page: string, rule: RuleBlock): string[] {
  if (!d.classes.some((c, i) => i > 0 && c.page === page)) return profLines(rules, rule);
  const gains = multiclassGains(rules, page);
  return gains.length ? [`Als weitere Klasse: ${gains.join(' · ')}`] : [];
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

/** Verteilung im Auswahlfeld: stehen nur drei Attribute zur Wahl und ist nichts gewählt, beginnt es mit +2 / +1. */
export function spreadStart(picked: readonly string[], hint: Spread | null, only: readonly AbilityKey[]): { spread: Spread; slots: (AbilityKey | null)[] } {
  return abilitySpread(picked, hint ?? (only.length === 3 && picked.length === 0 ? '2-1' : null));
}

/** +1 / +1 / +1 bei genau drei möglichen Attributen: das Ergebnis steht fest, alle drei sind gewählt. */
export function fillSpread(spread: Spread, slots: readonly (AbilityKey | null)[], only: readonly AbilityKey[]): (AbilityKey | null)[] {
  return spread === '1-1-1' && only.length === 3 ? [...only] : [...slots];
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

/**
 * Möglichkeiten der Standardreihe für ein Attribut: jeder Wert; hat ein anderes Attribut ihn, steht „tauscht mit Stä“
 * dabei (bzw. „von Stä“, wenn dieses Attribut noch leer ist) – nie gesperrt, standardArrayChanges tauscht.
 */
export function standardOptions(base: Partial<Record<AbilityKey, number>>, self: AbilityKey, short: (k: AbilityKey) => string): { value: number; label: string }[] {
  return STANDARD_ARRAY.map((v) => {
    const other = ABILITY_KEYS.find((k) => k !== self && base[k] === v);
    if (!other) return { value: v, label: String(v) };
    return { value: v, label: base[self] === undefined ? `${v} – von ${short(other)}` : `${v} – tauscht mit ${short(other)}` };
  });
}

/**
 * Wert der Standardreihe setzen und tauschen (B9): hat ein anderes Attribut den Wert schon, bekommt es den bisherigen
 * Wert dieses Attributs (war keiner da, wird es leer). Nichts geht verloren, jede Zahl bleibt genau einmal vergeben.
 */
export function standardArrayChanges(e: CharEntries, ability: AbilityKey, value: number | null): CharChanges {
  const base = buildView(e).base;
  const out = abilityScoreChanges(e, ability, value);
  if (value === null || base[ability] === value) return out;
  const other = ABILITY_KEYS.find((k) => k !== ability && base[k] === value);
  if (other) Object.assign(out, abilityBaseChanges(other, base[ability] ?? null));
  return out;
}

/** „Magier: Intelligenz zuerst“, „Kämpfer: Stärke oder Geschicklichkeit zuerst“ – Hauptattribut der ersten Klasse. */
export function primaryHint(d: Derived, rules: RulesLookup): string | null {
  const first = d.classes[0];
  if (!first) return null;
  const head = headRule(rules.page(first.page));
  if (!head || head.rule.variant !== 'class' || !head.rule.primary.length) return null;
  const names = head.rule.primary.map((k) => ABILITIES.find((a) => a.key === k)?.label ?? k);
  return `${first.title}: ${joinPrimary(head.rule, names)} zuerst`;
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
 * Neubau mit mehreren Stufen einer einzigen Klasse (Vertrag „Mehrere Stufen auf einmal“): auch `lvl/2…n` wechseln die
 * Klasse, ihr Wurf fällt weg (er gehört zum Würfel der alten Klasse). Mit mehreren Klassen bleibt es bei `lvl/1`.
 */
export function switchClassChanges(rules: RulesLookup, e: CharEntries, classPage: string): CharChanges {
  const v = buildView(e);
  const old = v.levels[0]?.cls ?? null;
  const gear = old && old !== classPage && v.equip[old] ? equipChanges(rules, e, old, null) : {};
  const out: CharChanges = { ...gear, ...chooseClassChanges(e, classPage) };
  if (old && old !== classPage && v.levels.every((l) => l.cls === old)) for (let n = 2; n <= v.levels.length; n++) out[B.level(n)] = { cls: classPage, hp: null };
  return out;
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

/**
 * Was ein Klassen- oder Hintergrundwechsel wegnimmt, als Satz und was zu tun ist („4 TP-Würfe und 5 Gegenstände der
 * Startausrüstung sind weggefallen. Würfle die TP und wähle die Ausrüstung neu.“); leer = nichts. `changes` = switchClassChanges bzw. switchBackgroundChanges, `e` = Stand davor.
 */
export function switchLossText(e: CharEntries, changes: CharChanges): string {
  let rolls = 0;
  const items = new Set<string>();
  const levels = buildView(e).levels;
  for (const [path, v] of Object.entries(changes)) {
    const level = /^lvl\/(\d+)$/.exec(path);
    if (level) {
      const old = levels[Number(level[1]) - 1]?.hp ?? null;
      const next = typeof v === 'object' && v !== null && !Array.isArray(v) ? (v['hp'] ?? null) : null;
      if (old !== null && next === null) rolls++;
      continue;
    }
    const item = /^inv\/([^/]+)\/name$/.exec(path);
    if (item && v === null && (e[path]?.v ?? null) !== null) items.add(item[1]!);
  }
  const parts = [rolls ? (rolls === 1 ? '1 TP-Wurf' : `${rolls} TP-Würfe`) : '', items.size ? `${items.size === 1 ? '1 Gegenstand' : `${items.size} Gegenstände`} der Startausrüstung` : ''].filter(Boolean);
  if (!parts.length) return '';
  return `${parts.join(' und ')} ${rolls + items.size === 1 ? 'ist' : 'sind'} weggefallen. ${rolls ? (items.size ? 'Würfle die TP und wähle die Ausrüstung neu.' : 'Würfle die TP neu.') : 'Wähle die Ausrüstung neu.'}`;
}
