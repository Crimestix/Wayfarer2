/**
 * Aufstieg (Entscheidung 3 und 7, Vorbild D&D Beyond; Stufe frei ohne Freigabe seit 17. 12. 2026): Schritte einer neuen
 * Stufe, TP-Wurf, Klassenkombination, Rücknahme der letzten Stufe. Rein; die Zahlen rechnet weiter deriveCharacter.
 *
 * Ablauf: „Aufstieg auf Stufe N“ → Klasse wählen (addLevelChanges schreibt sofort `lvl/<N>`) → ab da beschreibt
 * levelUpPlan die Stufe aus der Ableitung (Merkmale, Unterklasse, Wahlen, Zauber). Abbrechen = undoLastLevelChanges.
 *
 * Vertrag: docs/charakterbau.md („Aufstieg, Klassenkombination, Zauber (Vertrag 16. 12. 2026)“). Besitzer: KERN-A.
 */
import { B, BASE_SOURCE, buildView, characterLevel, entriesUpTo, hpCoveredUpTo, MAX_LEVEL, staleHpTotalChanges } from './build';
import type { WizardCard } from './buildWizard';
import { P, type CharEntries, type Json } from './charDoc';
import { deriveCharacter, finishBuildChanges, headRule, multiclassRequirementHints, ruleList, type ChoiceState, type Derived, type GrantedFeature } from './character';
import { choiceText, PROF_KIND_NAMES, profLabel, withNames } from './ruleForm';
import { ruleNames } from './ruleNames';
import type { ProfKind, RuleBlock } from './ruleBlocks';
import type { RulesLookup } from './rulesPackage';
import { ABILITIES, findField, STATE, type CharChanges } from './sheet';
import { spellSlots } from './sheetPlay';
import { isSpellChoice } from './spellPick';
import { lifeField, type StatField } from './stats';

// ---------------------------------------------------------------- Stufe frei (früher: Freigabe)

/**
 * Gespeicherte Freigabe (`gm/lvl`), null = keine. Seit 17. 12. 2026 stellt der Spieler die Stufe selbst ein (frei bis
 * 20 wie bei D&D Beyond); der Wert bleibt in alten Figuren stehen, begrenzt aber nichts mehr.
 */
export const releasedLevel = (e: CharEntries): number | null => buildView(e).released;

/** Kann die Figur aufsteigen? Mit gebauter Stufe 1 und unter Stufe 20 – ohne Freigabe. */
export function canLevelUp(e: CharEntries): boolean {
  const n = characterLevel(buildView(e));
  return n >= 1 && n < MAX_LEVEL;
}

/** Nächste Stufe für den Knopf „Aufstieg auf Stufe N“; null = kein Aufstieg (keine Klasse oder Stufe 20). */
export function levelUpTo(e: CharEntries): number | null {
  return canLevelUp(e) ? characterLevel(buildView(e)) + 1 : null;
}

/**
 * Stufe für „Aufstieg auf Stufe N“: eine angefangene Stufe (Klasse gewählt, TP-Wurf fehlt) geht vor – sie steht ja
 * schon (etwa vom Spielleiter ohne Wurf angelegt) –, sonst die nächste Stufe (levelUpTo); null = kein Aufstieg.
 */
export function levelUpTarget(e: CharEntries): number | null {
  const v = buildView(e);
  const n = characterLevel(v);
  if (n >= 2 && n > hpCoveredUpTo(v) && v.levels[n - 1]?.hp === null) return n;
  return levelUpTo(e);
}

/** Freigabe setzen (nur noch für alte Stände und Tests): Zahl 1–20, null = zurückziehen (Grabstein). */
export function releaseChanges(level: number | null): CharChanges {
  return { [B.release]: level === null ? null : Math.max(1, Math.min(MAX_LEVEL, Math.floor(level))) };
}

/** Übungsbonus nach Charakterstufe (5E: +2 auf 1–4, +3 auf 5–8 …) – bei Klassenkombination nach der Gesamtstufe. */
export const proficiencyBonus = (level: number): number => 2 + Math.floor((Math.max(1, Math.min(MAX_LEVEL, level)) - 1) / 4);

// ---------------------------------------------------------------- Klasse wählen (erhöhen oder hinzufügen)

/** Eine Klasse im Schritt „Klasse“ des Aufstiegs. */
export interface LevelUpClassOption {
  page: string;
  title: string;
  /** Jetzige Stufe in dieser Klasse (0 = neue Klasse, Klassenkombination). */
  current: number;
  hitDie: number;
  /** Gruppe der Liste: eigene Klassen zuerst, dann wie ruleList. */
  group: 'mine' | 'Eigenes' | 'Regelwerk';
  /** Hinweise zur Voraussetzung (nur Hinweis, nie gesperrt): „Voraussetzung: Weisheit 13 (jetzt 12)“. */
  hints: string[];
  /** Was die Klasse bei Klassenkombination gibt: „Rüstung: Leichte Rüstung, Schilde“, „1 Fertigkeit“ … */
  gains: string[];
}

type ClassRule = Extract<RuleBlock, { variant: 'class' }>;

function classRuleOf(rules: RulesLookup, page: string): ClassRule | null {
  const h = headRule(rules.page(page));
  return h && h.rule.variant === 'class' ? h.rule : null;
}

/** Klassen für den Aufstieg: erst die eigenen (erhöhen), dann alle anderen (hinzufügen), mit Suche. */
export function levelUpClassOptions(rules: RulesLookup, d: Derived, query = ''): LevelUpClassOption[] {
  const own = new Set(d.classes.map((c) => c.page));
  const mine: LevelUpClassOption[] = d.classes.map((c) => ({ page: c.page, title: c.title, current: c.level, hitDie: c.hitDie, group: 'mine', hints: [], gains: [] }));
  const others = ruleList(rules, 'class', query).flatMap((g) =>
    g.pages
      .filter((p) => !own.has(p.id))
      .map((p): LevelUpClassOption => ({
        page: p.id,
        title: p.title,
        current: 0,
        hitDie: classRuleOf(rules, p.id)?.hitDie ?? 0,
        group: g.group,
        hints: d.classes.length ? multiclassHints(rules, d, p.id) : [],
        gains: d.classes.length ? multiclassGains(rules, p.id) : [],
      })),
  );
  return [...mine, ...others];
}

/** Hinweis, wenn eine Klasse keine Angabe „Bei Klassenkombination“ hat. */
const missingMulticlass = (title: string): string => `${title}: Übungen bei Klassenkombination fehlen im Regelbaustein – bitte selbst eintragen.`;

/**
 * Voraussetzung der Klassenkombination (5E 2024): mindestens 13 im Hauptattribut der neuen **und** jeder bisherigen
 * Klasse (MulticlassRule.requires/requiresAny/minimum). Leer = erfüllt (auch, wenn die Klasse schon dabei ist oder es
 * noch keine gibt). Nur Hinweise; fehlt „Bei Klassenkombination“, sagt es ein weiterer Hinweis.
 */
export function multiclassHints(rules: RulesLookup, d: Derived, classPage: string): string[] {
  if (!d.classes.length || d.classes.some((c) => c.page === classPage)) return [];
  const out = multiclassRequirementHints(rules, [...d.classes.map((c) => c.page), classPage], (k) => d.abilities[k].total);
  const rule = classRuleOf(rules, classPage);
  if (rule && !rule.multiclass) out.push(missingMulticlass(rules.page(classPage)?.title ?? classPage));
  return out;
}

/** Was eine Klasse als weitere Klasse gibt: „Rüstung: Leichte Rüstung, Schilde“, „Fertigkeit: wähle 1 aus …“. */
export function multiclassGains(rules: RulesLookup, classPage: string): string[] {
  const mc = classRuleOf(rules, classPage)?.multiclass;
  if (!mc) return [];
  const title = withNames((id) => rules.page(id)?.title ?? null, () => ruleNames(rules));
  const byKind = new Map<ProfKind, string[]>();
  const other: string[] = [];
  for (const eff of mc.effects) {
    if (eff.t === 'prof') byKind.set(eff.what, [...(byKind.get(eff.what) ?? []), ...eff.ids.map((id) => profLabel(eff.what, id, title))]);
    else if (eff.t === 'note' && eff.text.trim()) other.push(eff.text.trim());
  }
  const out = [...byKind].map(([what, labels]) => `${PROF_KIND_NAMES[what]}: ${[...new Set(labels)].join(', ')}`);
  out.push(...mc.choices.map((c) => choiceText(c, title)), ...other);
  return out.length ? out : ['keine Übungen'];
}

/**
 * Stufe `n` (= jetzige Stufe + 1) mit dieser Klasse anlegen: `lvl/<n> = {cls, hp: null}`. Steht `lvl/<n>` schon (Aufstieg
 * angefangen), wird nur die Klasse getauscht (der Wurf fällt weg, er gehört zum Würfel der alten Klasse). Lückenlos:
 * `n` über der nächsten Stufe zählt als die nächste. Über Stufe 20 geht nichts.
 */
export function addLevelChanges(e: CharEntries, classPage: string, n?: number): CharChanges {
  const v = buildView(e);
  const cur = characterLevel(v);
  const target = Math.max(1, Math.min(Math.floor(n ?? cur + 1), cur + 1));
  if (target > MAX_LEVEL || classPage === '') return {};
  const old = v.levels[target - 1];
  if (old && old.cls === classPage) return {};
  return { [B.level(target)]: { cls: classPage, hp: null } };
}

// ---------------------------------------------------------------- Trefferpunkte (würfeln oder fester Wert, Entscheidung 7)

/** Ein Trefferwürfel: 1 … die. */
export function rollHitDie(die: number, rand: () => number): number {
  return 1 + Math.floor(Math.min(0.999999, Math.max(0, rand())) * Math.max(1, die));
}

const isObj = (x: Json | undefined): x is { [k: string]: Json } => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Wurf auf Stufe `n` speichern (`lvl/<n>.hp`); null = Wurf löschen. Außerhalb 1–W nur Hinweis (levelUpPlan.hints). */
export function hpRollChanges(e: CharEntries, n: number, roll: number | null): CharChanges {
  const entry = buildView(e).levels[n - 1];
  const raw = e[B.level(n)]?.v;
  if (!entry || !isObj(raw)) return {};
  const hp = roll === null || !Number.isFinite(roll) ? null : Math.round(roll);
  if (entry.hp === hp) return {};
  return { [B.level(n)]: { ...raw, cls: entry.cls, hp } };
}

// ---------------------------------------------------------------- Plan einer Stufe

export type LevelUpStep = 'class' | 'hp' | 'features' | 'spells' | 'summary';

export const LEVEL_UP_STEPS: readonly { key: LevelUpStep; label: string }[] = [
  { key: 'class', label: 'Klasse' },
  { key: 'hp', label: 'Trefferpunkte' },
  { key: 'features', label: 'Merkmale' },
  { key: 'spells', label: 'Zauber' },
  { key: 'summary', label: 'Zusammenfassung' },
];

/** Was eine Charakterstufe bringt (aus der Ableitung nach addLevelChanges). */
export interface LevelUpPlan {
  /** Beschriebene Charakterstufe. */
  level: number;
  /** Klasse dieser Stufe; null = `lvl/<level>` fehlt noch (Schritt Klasse offen). */
  cls: { page: string; title: string; classLevel: number; hitDie: number; newClass: boolean } | null;
  /** Trefferpunkte: Wurf (null = fehlt), Kon-Mod, Zuwachs = max(1, Wurf + Kon) + TP je Stufe; null ohne Wurf. */
  hp: { die: number; roll: number | null; con: number; gain: number | null };
  /** Neue Merkmale dieser Stufe (Klasse, Unterklasse, dort Gewährtes, Merkmale anderer Quellen auf dieser Charakterstufe). */
  features: GrantedFeature[];
  /** Karten wie im Bauassistenten (Merkmal mit seinen Wahlen; Unterklasse, Attributswerterhöhung/Talent als Karten). */
  cards: WizardCard[];
  /** Wahl der Unterklasse, wenn sie auf dieser Klassenstufe fällig ist. */
  subclass: ChoiceState | null;
  /** Neue Wahlen dieser Stufe außer Zaubern (choice/<Quelle>/<Wahl>/<Stufe>). */
  choices: ChoiceState[];
  /** Neue Zauberwahlen dieser Stufe (Zaubertricks, vorbereitete) – der Schritt „Zauber“ zeigt die ganze Klasse. */
  spells: ChoiceState[];
  /** Neue Klasse: Hinweise zur Voraussetzung und was sie gibt (LevelUpClassOption.gains). */
  multiclass: { hints: string[]; gains: string[] } | null;
  /** Schritte mit Anzahl Offenem („!“); 'spells' fehlt ohne Zauberwahlen. */
  steps: { key: LevelUpStep; label: string; open: number }[];
  /** Zusammenfassung: „TP 38 → 45“, „Übungsbonus +3“, „Zauberplätze 3. Grad: 2“ … */
  summary: string[];
  hints: string[];
}

export { entriesUpTo } from './build';

const isOpen = (c: ChoiceState): boolean => c.missing > 0 && !c.choice.optional;
const featureKey = (f: GrantedFeature): string => `${f.source}|${f.page}|${f.block ?? ''}|${f.inst ?? ''}`;
const signed = (n: number): string => (n >= 0 ? `+${n}` : `−${-n}`);

/**
 * Zusammenfassung von Stufe from − 1 nach to (geteilt von levelUpPlan, n − 1 → n, und levelJumpPlan): „TP 31 → 58“
 * (fehlen Würfe: „TP 31 → ? (Wurf fehlt)“), Übungsbonus, Trefferwürfel, geänderte Zauberplätze, Attribute, Angriffe je
 * Aktion, „Neu: …“ und weitere Zeilen (`extra`) am Ende. `before` = Ableitung bis from − 1, `after` = bis to.
 */
export function summaryLines(rules: RulesLookup, before: Derived, after: Derived, from: number, to: number, o: { missing: number; newTitles: readonly string[]; extra: readonly string[] }): string[] {
  const out: string[] = [];
  out.push(from <= 1 ? `TP ${after.hp.max}` : o.missing > 0 ? `TP ${before.hp.max} → ? (${o.missing === 1 ? 'Wurf fehlt' : `${o.missing} Würfe fehlen`})` : `TP ${before.hp.max} → ${after.hp.max}`);
  const pbA = proficiencyBonus(Math.max(1, from - 1));
  const pbB = proficiencyBonus(to);
  out.push(to > 1 && pbA !== pbB ? `Übungsbonus ${signed(pbA)} → ${signed(pbB)}` : `Übungsbonus ${signed(pbB)}`);
  if (after.hp.hitDice) out.push(`Trefferwürfel ${after.hp.hitDice}`);
  const slotsB = spellSlots(after.classes, rules);
  const slotsA = from > 1 ? spellSlots(before.classes, rules) : [];
  for (const s of slotsB) {
    const old = slotsA.find((x) => x.grade === s.grade);
    if (old && old.max === s.max && old.level === s.level) continue;
    out.push(s.grade === 'pact' ? `Paktmagie: ${s.max} ${s.max === 1 ? 'Platz' : 'Plätze'}${s.level ? ` (${s.level}. Grad)` : ''}` : `Zauberplätze ${s.grade}. Grad: ${s.max}`);
  }
  const raised = ABILITIES.flatMap((a) => {
    const x = before.abilities[a.key]?.total ?? null;
    const y = after.abilities[a.key]?.total ?? null;
    return x !== null && y !== null && x !== y ? [`${a.label} ${x} → ${y}`] : [];
  });
  if (from > 1 && raised.length) out.push(`Attribute: ${raised.join(', ')}`);
  if (after.play.attacksPerAction > before.play.attacksPerAction) out.push(`Angriffe je Aktion: ${after.play.attacksPerAction}`);
  if (o.newTitles.length) out.push(`Neu: ${o.newTitles.join(', ')}`);
  out.push(...o.extra);
  return out;
}

/**
 * Plan der Stufe `level` (Vorgabe: die jetzige Charakterstufe, also die eben angelegte). Neu ist, was die Ableitung mit
 * dieser Stufe hat und ohne sie nicht: Merkmale nach Klassenstufe (Klasse, Unterklasse, dort gewährte Talente) und nach
 * Charakterstufe (Spezies, Hintergrund …), dazu Wahlen, die genau auf dieser Stufe fallen.
 */
export function levelUpPlan(rules: RulesLookup, e: CharEntries, level?: number): LevelUpPlan {
  const v = buildView(e);
  const n = Math.max(1, Math.floor(level ?? Math.max(1, characterLevel(v))));
  const d = deriveCharacter(rules, entriesUpTo(e, n));
  // Kon-Mod wie im TP-Maximum: der jetzige der ganzen Figur (gilt rückwirkend; im Sprung kann er später steigen).
  const con = (n < characterLevel(v) ? deriveCharacter(rules, e) : d).abilities.con.mod ?? 0;
  const entry = v.levels[n - 1];
  const steps = (open: Partial<Record<LevelUpStep, number>>, withSpells: boolean) =>
    LEVEL_UP_STEPS.filter((s) => s.key !== 'spells' || withSpells).map((s) => ({ ...s, open: open[s.key] ?? 0 }));
  if (!entry) {
    return { level: n, cls: null, hp: { die: 0, roll: null, con, gain: null }, features: [], cards: [], subclass: null, choices: [], spells: [], multiclass: null, steps: steps({ class: 1 }, false), summary: [], hints: [] };
  }
  const before = deriveCharacter(rules, entriesUpTo(e, n - 1));
  const cls = entry.cls;
  const classLevel = v.levels.slice(0, n).filter((l) => l.cls === cls).length;
  const dc = d.classes.find((c) => c.page === cls);
  const die = dc?.hitDie ?? 0;
  const newClass = classLevel === 1 && n > 1;
  const roll = n === 1 ? null : entry.hp;
  // Im eingetragenen TP-Höchstwert insgesamt: kein Wurf offen, kein Zuwachs je Stufe.
  const covered = n <= hpCoveredUpTo(v);
  const gain = covered ? null : n === 1 || roll !== null ? d.hp.max - before.hp.max : null;

  // Neue Wahlen: auf dieser Klassen- bzw. Charakterstufe oder vorher nicht vorhanden (gewährtes Talent …).
  const beforePaths = new Set(before.choices.map((c) => c.path));
  const subPath = B.subclass(cls);
  const fresh = d.choices.filter(
    (c) => c.step !== 'equipment' && c.path !== subPath && ((c.classPage === cls && c.level === classLevel) || (c.classPage === null && n >= 2 && c.level === n) || !beforePaths.has(c.path)),
  );
  const freshPaths = new Set(fresh.map((c) => c.path));
  const spells = fresh.filter(isSpellChoice);
  const choices = fresh.filter((c) => !isSpellChoice(c));
  const subclass = dc && dc.subclassLevel === classLevel ? d.choices.find((c) => c.path === subPath) ?? null : null;

  const beforeKeys = new Set(before.features.map(featureKey));
  const features = d.features.filter((f) => f.source !== BASE_SOURCE && (!beforeKeys.has(featureKey(f)) || f.choices.some((p) => freshPaths.has(p))));

  // Karten wie im Bau (Zauberwahlen stehen im Schritt Zauber, nicht auf den Karten).
  const byPath = new Map(d.choices.map((c) => [c.path, c]));
  const placed = new Set<string>();
  const cards: WizardCard[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    const own = f.choices.flatMap((p) => {
      const c = byPath.get(p);
      if (!c || placed.has(p) || !freshPaths.has(p) || isSpellChoice(c)) return [];
      placed.add(p);
      return [c];
    });
    const key = `${f.page}|${f.block ?? ''}|${f.level}|${f.inst ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // Kommt die Fähigkeit wieder (Attributswerterhöhung 4 → 8), nennt die Karte die Stufe ihrer neuen Wahl.
    const level = Math.max(f.level, ...own.map((c) => c.level));
    cards.push({ key, page: f.page, block: f.block, title: f.title, level, source: f.source, own: f.page === f.source && f.block === null, choices: own, open: own.filter(isOpen).length, notes: f.notes, builtin: false });
  }
  const builtin = (c: ChoiceState, title: string): WizardCard => ({ key: c.path, page: null, block: null, title, level: c.level, source: c.source, own: false, choices: [c], open: isOpen(c) ? 1 : 0, notes: [], builtin: true });
  if (subclass) cards.push(builtin(subclass, 'Unterklasse'));
  for (const c of choices) if (!placed.has(c.path)) cards.push(builtin(c, c.choice.label || 'Wahl'));

  // Hinweise: Wurf außerhalb des Würfels, Voraussetzung der neuen Klasse, was diese Stufe sonst neu meldet.
  const hints: string[] = [];
  if (roll !== null && die > 0 && (roll < 1 || roll > die)) hints.push(`Wurf ${roll} passt nicht zu W${die} (1–${die}).`);
  const mc = newClass ? { hints: multiclassHints(rules, before, cls), gains: multiclassGains(rules, cls) } : null;
  if (mc) hints.push(...mc.hints);
  for (const h of d.hints) if (!before.hints.includes(h) && !/^Stufe \d+: TP-Wurf fehlt\.$/.test(h)) hints.push(h);

  // Zusammenfassung.
  const titles = [...new Set(features.filter((f) => !beforeKeys.has(featureKey(f))).map((f) => f.title))];
  const summary = summaryLines(rules, before, d, n, n, {
    missing: n > 1 && roll === null && !covered ? 1 : 0,
    newTitles: titles,
    extra: mc && mc.gains.length ? [`Übungen der neuen Klasse: ${mc.gains.join(' · ')}`] : [],
  });

  const open = { hp: n > 1 && roll === null && !covered ? 1 : 0, features: choices.filter(isOpen).length + (subclass && isOpen(subclass) ? 1 : 0), spells: spells.filter(isOpen).length };
  return {
    level: n,
    cls: { page: cls, title: dc?.title ?? rules.page(cls)?.title ?? cls, classLevel, hitDie: die, newClass },
    hp: { die, roll, con, gain },
    features,
    cards,
    subclass,
    choices,
    spells,
    multiclass: mc,
    steps: steps(open, spells.length > 0),
    summary,
    hints: [...new Set(hints)],
  };
}

/**
 * „Fertig“: ist der TP-Vorrat voll und unverletzt, folgt er dem neuen Höchstwert. Einen verletzten hat schon withHpFollow
 * bei jeder Änderung mitgenommen – hier ist der Stand davor nicht mehr bekannt. Wie finishBuildChanges, nur ohne `st/built`, wenn die Figur schon gebaut ist.
 */
export function finishLevelUpChanges(fields: readonly StatField[], d: Derived, e: CharEntries): CharChanges {
  const out = finishBuildChanges(fields, d, e);
  if (e[B.built]?.v === true) delete out[B.built];
  return out;
}

/**
 * Letzte Stufe zurücknehmen: `lvl/<n>` wird Grabstein (n ≥ 2; Stufe 1 gehört dem Bauassistenten). Die Wahlen dieser
 * Stufe bleiben gespeichert (verwaist) und gelten wieder, wenn dieselbe Klasse erneut aufsteigt.
 */
export function undoLastLevelChanges(e: CharEntries): CharChanges {
  const n = characterLevel(buildView(e));
  return n >= 2 ? { [B.level(n)]: null, ...staleHpTotalChanges(e, n - 1) } : {};
}

/**
 * Letzte Stufe zurücknehmen, nachdem sie fertig war (Weltwerk): wie undoLastLevelChanges; der TP-Vorrat
 * folgt dem kleineren Höchstwert (36/36 → 30/30, 20/36 → 14/30).
 */
export function undoFinishedLevelChanges(rules: RulesLookup, fields: readonly StatField[], e: CharEntries): CharChanges {
  return withHpFollow(rules, fields, e, undoLastLevelChanges(e));
}

/** Stand der Figur nach den Änderungen (nur zum Rechnen, ohne echte Stempel). */
function entriesAfter(e: CharEntries, changes: CharChanges): CharEntries {
  const after: CharEntries = { ...e };
  for (const [path, v] of Object.entries(changes)) {
    const old = after[path];
    if (old) after[path] = { v, s: old.s };
    else if (v !== null) after[path] = { v, s: { at: 0, n: 0, by: '' } };
  }
  return after;
}

/**
 * TP nach einer neuen Höchstzahl (SRD 5.2.1: die Höchstzahl wächst je Stufe bzw. mit der Konstitution): die aktuellen TP
 * gehen um dieselbe Differenz mit, auch rückwärts – so ergibt hin und zurück wieder den alten Stand. Wer bei 0 liegt,
 * bleibt bei 0; wer noch steht, behält mindestens 1 – was darunter gefallen wäre, steht in `owed` und geht beim nächsten
 * Mal ab (Amulett der Gesundheit ab und wieder an heilt nicht).
 */
export function followedHp(pool: { cur: number; max: number }, max: number, owed = 0): { cur: number; max: number; owed: number } {
  if (pool.cur >= pool.max) return { cur: max, max, owed: 0 };
  if (pool.cur <= 0) return { cur: pool.cur, max, owed: 0 };
  const to = Math.min(max, pool.cur - Math.max(0, owed) + max - pool.max);
  return { cur: Math.max(1, to), max, owed: Math.max(0, 1 - to) };
}

/** Pfade, die die TP-Höchstzahl nach den Regeln nicht ändern (Zähler, Laufendes, Name …). */
const HP_NEUTRAL = /^(?:use|slot|hd|st|tr)\/|^(?:name|img|notes)$/;

/** Gespeicherter Vorrat eines TP-Felds; null = keiner. */
function hpPoolOf(v: Json | undefined): { cur: number; max: number } | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && typeof v['cur'] === 'number' && typeof v['max'] === 'number' ? { cur: v['cur'], max: v['max'] } : null;
}

/**
 * Jede Änderung im Charakterbau (Stufe, TP-Wurf, Attribut, Herkunft, Talent, Zurücknehmen …) samt TP-Vorrat: stand die
 * gespeicherte Höchstzahl auf dem bisherigen Regelwert, folgt sie dem neuen, und die aktuellen TP gehen um die Differenz
 * mit (5/12 → 12/19 und zurück). Fehlt ein Vorrat noch, entsteht er voll; ein voller mit anderer Höchstzahl (alter Stand)
 * folgt ebenfalls. Verletzt mit selbst gesetzter Höchstzahl: bleibt. `st/built` und `hp/<n>` bleiben unberührt.
 */
export function withHpFollow(rules: RulesLookup, fields: readonly StatField[], e: CharEntries, changes: CharChanges): CharChanges {
  return hpFollow(rules, fields, e, changes, true);
}

/**
 * Änderungen am Bogen (Gegenstand angelegt oder eingestimmt, Talent gewechselt …) samt TP-Höchstzahl: wie withHpFollow
 * (Amulett der Gesundheit 34 → 40, Zäh abgewählt 34 → 28), aber eine selbst gesetzte abweichende Höchstzahl bleibt auch
 * bei vollem Vorrat unberührt, und ohne eigene TP entsteht keiner.
 */
export function withRuleHpFollow(rules: RulesLookup, fields: readonly StatField[], e: CharEntries, changes: CharChanges): CharChanges {
  return hpFollow(rules, fields, e, changes, false);
}

/** Der gespeicherte TP-Vorrat, wie er ist – damit „Rückgängig“ im Bau ihn genau wiederherstellt; ohne TP-Feld leer. */
export function hpStored(fields: readonly StatField[], e: CharEntries): CharChanges {
  const field = findField(fields, 'hp', ['TP', 'Trefferpunkte']) ?? lifeField(fields) ?? null;
  return field ? { [P.value(field.id)]: e[P.value(field.id)]?.v ?? null } : {};
}

/** Noch offene TP nach einer gesunkenen Höchstzahl (HpState.owed). */
const hpOwed = (e: CharEntries): number => {
  const v = e[P.state(STATE.hpOwed)]?.v;
  return typeof v === 'number' && v > 0 ? Math.trunc(v) : 0;
};

function hpFollow(rules: RulesLookup, fields: readonly StatField[], e: CharEntries, changes: CharChanges, build: boolean): CharChanges {
  const field = findField(fields, 'hp', ['TP', 'Trefferpunkte']) ?? lifeField(fields) ?? null;
  if (!field) return changes;
  const path = P.value(field.id);
  const keys = Object.keys(changes);
  if (!keys.length || keys.every((k) => HP_NEUTRAL.test(k) || k === path)) return changes;
  // Setzt die Änderung die TP selbst (Lange Rast), folgt der neue Stand nur dem, was dabei zu laufen aufhört (Beistand).
  const given = path in changes ? hpPoolOf(changes[path]) : null;
  if (path in changes && (build || !given || !keys.some((k) => k.startsWith('run/')))) return changes;
  const max = deriveCharacter(rules, entriesAfter(e, changes)).hp.max;
  if (max <= 0) return changes;
  const own = given ?? e[path]?.v ?? null;
  // Die Stufen zuerst, dann der TP-Vorrat – beim Teilen des Ausgangs kommen Stufen zuerst.
  if (own === null) return build ? { ...changes, [path]: field.type === 'pool' ? { cur: max, max } : max } : changes;
  const before = deriveCharacter(rules, e).hp.max;
  if (max === before) return changes;
  const pool = hpPoolOf(own);
  if (!pool) return own === before ? { ...changes, [path]: max } : changes;
  // Eine Veränderung am Tisch (`st/hpmaxmod`) steckt in der gespeicherten Höchstzahl und bleibt.
  const rawMod = e[P.state('hpmaxmod')]?.v;
  const mod = typeof rawMod === 'number' && before > 0 ? rawMod : 0;
  if (pool.max === Math.max(1, before + mod)) {
    const was = hpOwed(e);
    const { owed, ...next } = followedHp(pool, Math.max(1, max + mod), was);
    return { ...changes, [path]: next, ...(owed !== was ? { [P.state(STATE.hpOwed)]: owed || null } : {}) };
  }
  return build && pool.cur === pool.max ? { ...changes, [path]: { cur: max, max } } : changes;
}
