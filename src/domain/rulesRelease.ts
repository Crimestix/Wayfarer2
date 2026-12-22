/**
 * „Regelwerk für Spieler freigeben“ (Dialog „Spieler am Tisch“): was freigegeben ist, ob sich seitdem etwas geändert
 * hat, und die Zeilen dazu. Gepackt und hochgeladen wird in ui/playerLink; gebaut in domain/rulesPackage.
 */
import { blockSources } from './blocks';
import { isHeadVariant, RULE_VARIANT_NAMES, reviveRuleBlockData, type RuleBlock, type RuleVariant } from './ruleBlocks';
import { choiceText, effectText, HINT_HIDDEN, HINT_NO_SOURCE, HINT_SECRET, listedChoices, listedEffects, ruleSummary, type RuleContext, type TitleOf } from './ruleForm';
import { RULES_AREAS, type RulesPage, type RulesRelease } from './rulesPackage';
import { srdFieldId } from './srdFormat';
import type { Stats } from './stats';
import type { Page } from './types';

/** In der Kampagne gemerkt: die letzte Freigabe und der Fingerabdruck des Inhalts dazu. */
export interface SavedRules {
  fingerprint: string;
  release: RulesRelease;
}

const HEX64 = /^[0-9a-f]{64}$/;
const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;

export function reviveRelease(raw: unknown): RulesRelease | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const blobs = Array.isArray(r['blobs']) ? r['blobs'] : null;
  if (typeof r['index'] !== 'string' || !HEX64.test(r['index']) || !isCount(r['at']) || !isCount(r['pages']) || !isCount(r['bytes'])) return null;
  if (!blobs || !blobs.every((b): b is string => typeof b === 'string' && HEX64.test(b))) return null;
  return { index: r['index'], at: r['at'], pages: r['pages'], bytes: r['bytes'], blobs: [...blobs] };
}

export function reviveSavedRules(raw: unknown): SavedRules | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const release = reviveRelease(r['release']);
  return release && typeof r['fingerprint'] === 'string' && r['fingerprint'] !== '' ? { fingerprint: r['fingerprint'], release } : null;
}

/** Die Freigabe aus den hochgeladenen Blobs: Verzeichnis zuerst, dann die Stücke. */
export function makeRelease(index: { hash: string; bytes: number }, chunks: readonly { hash: string; bytes: number }[], at: number, pages: number): RulesRelease {
  return { index: index.hash, at, pages, bytes: index.bytes + chunks.reduce((s, c) => s + c.bytes, 0), blobs: [index.hash, ...chunks.map((c) => c.hash)] };
}

/**
 * Stand der Freigabe:
 * - 'none': nie freigegeben (oder zurückgezogen)
 * - 'released': freigegeben, nichts geändert
 * - 'changed': Regelseiten seitdem geändert – neu freigeben
 * - 'lost': Weltwerk hat freigegeben, der Dienst kennt die Freigabe nicht (mehr) – neu freigeben
 * - 'other': der Dienst hat eine Freigabe, die Weltwerk nicht kennt (von einem anderen Rechner)
 * `live` = was der Dienst meldet; undefined = (noch) unbekannt (kein hello, alter Dienst).
 */
export type ReleaseState = 'none' | 'released' | 'changed' | 'lost' | 'other';

export function releaseState(saved: SavedRules | null, live: RulesRelease | null | undefined, fingerprint: string | null): ReleaseState {
  if (live === null) return saved ? 'lost' : 'none';
  if (live === undefined && !saved) return 'none';
  if (live && (!saved || saved.release.index !== live.index)) return 'other';
  if (fingerprint !== null && saved && saved.fingerprint !== fingerprint) return 'changed';
  return 'released';
}

/** „0,5 MB“, „84 KB“. */
export function bytesText(n: number): string {
  if (n >= 100_000) return `${(n / 1_000_000).toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(n / 1000)).toLocaleString('de-DE')} KB`;
}

const PLURAL: Record<RuleVariant, [string, string]> = {
  class: ['Klasse', 'Klassen'],
  subclass: ['Unterklasse', 'Unterklassen'],
  species: ['Spezies', 'Spezies'],
  background: ['Hintergrund', 'Hintergründe'],
  feat: ['Talent', 'Talente'],
  feature: ['Fähigkeit', 'Fähigkeiten'],
  item: ['Gegenstand', 'Gegenstände'],
};

/** Umfang: „1.361 Seiten · 12 Klassen · 9 Spezies · 4 Hintergründe …“ (nur Sorten, die es gibt). */
export function scopeText(pages: readonly RulesPage[]): string {
  const counts = new Map<RuleVariant, number>();
  for (const p of pages) for (const r of p.rules) counts.set(r.rule.variant, (counts.get(r.rule.variant) ?? 0) + 1);
  const parts = [`${pages.length.toLocaleString('de-DE')} ${pages.length === 1 ? 'Seite' : 'Seiten'}`];
  for (const v of Object.keys(RULE_VARIANT_NAMES) as RuleVariant[]) {
    const n = counts.get(v) ?? 0;
    if (n > 0) parts.push(`${n.toLocaleString('de-DE')} ${PLURAL[v][n === 1 ? 0 : 1]}`);
  }
  return parts.join(' · ');
}

const when = (t: number): string => new Date(t).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** „Freigegeben am 16. Dez., 14:02 · 1.361 Seiten · 0,5 MB“. */
export function releaseLine(r: RulesRelease): string {
  return `Freigegeben am ${when(r.at)} · ${r.pages.toLocaleString('de-DE')} ${r.pages === 1 ? 'Seite' : 'Seiten'} · ${bytesText(r.bytes)}`;
}

// ---------------------------------------------------------------- Von selbst an die Spieler geben

/** So lange nach der letzten Änderung am Regelwerk wartet die selbsttätige Freigabe. */
export const AUTO_RELEASE_MS = 60_000;

/**
 * Wann das geänderte Regelwerk von selbst hinausgeht: Millisekunden bis dahin (0 = jetzt), null = gar nicht. Nur, wenn
 * der Spielleiter es eingeschaltet hat und sich gegenüber seiner letzten Freigabe wirklich etwas geändert hat – die
 * erste Freigabe, eine zurückgezogene oder eine fremde rührt sie nie an.
 */
export function autoReleaseIn(on: boolean, state: ReleaseState, lastChange: number, now: number): number | null {
  return on && state === 'changed' ? Math.max(0, lastChange + AUTO_RELEASE_MS - now) : null;
}

/** Seiten, die ins Regelwerk der Spieler gehören können (für „hat sich hier etwas geändert?“). */
export const rulesPagesOf = (pages: readonly Page[]): Page[] => pages.filter((p) => p.area !== null && RULES_AREAS.includes(p.area));

/** Dieselben Seiten im selben Stand (Seiten sind unveränderliche Objekte)? */
export const samePages = (a: readonly Page[], b: readonly Page[]): boolean => a.length === b.length && a.every((p, i) => p === b[i]);

// ---------------------------------------------------------------- Was ein Regelbaustein in der App bewirkt

/** Lesemodus eines Regelbausteins. */
export interface RuleAppView {
  /** Kopfangaben („Stufe 3“, „W8 · Rettungswürfe Wei, Cha“) ohne Wahlen und Wirkungen – die stehen in `line`/`list`. */
  head: string;
  /** Eine Zeile: was der Baustein in der App bewirkt, oder warum nichts. */
  line: string;
  /** Mehrere Wahlen und Wirkungen einzeln (sonst leer, dann steht alles in `line`). */
  list: string[];
  /** Rechnet der Baustein? */
  counts: boolean;
}

export const TEXT_ONLY = 'Nur Regeltext – rechnet nichts';

/** Was schon die Kopfangaben rechnen lassen (ohne eigene Wahlen und Wirkungen). */
function headEffect(rule: RuleBlock): string[] {
  switch (rule.variant) {
    case 'class':
      return ['Trefferpunkte, Rettungswürfe und Übungen', ...(rule.spellcasting ? ['Zauberwirken'] : []), ...(rule.equipment.length ? ['Startausrüstung'] : [])];
    case 'species':
      return ['Größe und Bewegungsrate'];
    case 'background':
      return [...(rule.abilities.length ? ['Attributswerte'] : []), ...(rule.feat ? ['Talent'] : []), ...(rule.equipment.length ? ['Startausrüstung'] : [])];
    case 'item':
      return rule.base ? ['Grundgegenstand'] : [];
    default:
      return [];
  }
}

/** Was ohne Kopfangaben, Wahlen und Wirkungen bleibt. */
function emptyLine(rule: RuleBlock): string {
  if (rule.variant === 'subclass') return 'In der App: wählbar – gerechnet wird in ihren Merkmalen';
  if (rule.variant === 'item') return 'Der Baustein rechnet nichts – Waffe und Rüstung rechnen aus den Werten';
  return TEXT_ONLY;
}

/** Die feste Zeile am Regelbaustein: ein Blick genügt, ob er rechnet – und wenn er gar nicht zählt, warum. */
export function ruleAppView(rule: RuleBlock, ctx: RuleContext | null, opts: { title?: TitleOf; columns?: readonly { id: string; name: string }[]; template?: boolean } = {}): RuleAppView {
  const title = opts.title ?? (() => null);
  const choices = listedChoices(rule).map((i) => rule.choices[i]!);
  const effects = listedEffects(rule).map((i) => rule.effects[i]!);
  const bare = { ...rule, choices: rule.choices.filter((c) => !choices.includes(c)), effects: rule.effects.filter((e) => !effects.includes(e)) };
  const head = ruleSummary(bare, title).split(' · ').slice(1).join(' · ');
  const all = [...choices.map((c) => choiceText(c, title, opts.columns ?? [], rule.effects)), ...effects.map((e) => effectText(e, title, rule.effects))];
  const list = all.length > 1 ? all : [];
  const off = opts.template
    ? 'Vorlage – zählt erst auf einer Seite im Regelwerk'
    : ctx?.inSecret
      ? HINT_SECRET
      : ctx?.playerVisible === false
        ? HINT_HIDDEN
        : ctx && rule.variant === 'feature' && !ctx.hasSource
          ? HINT_NO_SOURCE
          : null;
  if (off) return { head, line: off, list: all, counts: false };
  const base = headEffect(rule);
  if (choices.length === 0 && effects.every((e) => e.t === 'note') && base.length === 0) {
    return { head, line: effects.length ? 'In der App: nur ein Hinweis am Bogen – rechnet nichts' : emptyLine(rule), list: all, counts: false };
  }
  const count = [...(choices.length ? [choices.length === 1 ? '1 Wahl' : `${choices.length} Wahlen`] : []), ...(effects.length ? [effects.length === 1 ? '1 Wirkung' : `${effects.length} Wirkungen`] : [])];
  return { head, line: `In der App: ${[...base, ...(all.length === 1 ? all : count)].join(', ')}`, list, counts: true };
}

// ---------------------------------------------------------------- Angaben aus dem Buch

/** Felder der Werte-Blöcke, deren Angaben der Kopf-Baustein derselben Seite trägt (Feldlisten des SRD). */
const BOOK_FIELDS: Partial<Record<RuleVariant, readonly string[]>> = {
  class: ['hit-die', 'primary-ability', 'saves', 'class-skills', 'weapons', 'armor-training', 'tools', 'starting-equipment', 'spellcasting-ability'],
  species: ['creature-type', 'size', 'speed'],
  background: ['ability-scores', 'background-skills', 'tools', 'starting-equipment'],
  feat: ['feat-category', 'prerequisite', 'repeatable'],
};

/**
 * Wiederholt dieser Werte-Block nur, was der Kopf-Baustein der Seite trägt? Dann liefert die Funktion seine
 * Überschrift zum Zuklappen („Angaben aus dem Buch (rechnen nicht)“), sonst null. Eigene Werte-Blöcke – auch ein
 * Buch-Block mit einem eigenen Feld –, Gegenstände, Zauber und Feldlisten bleiben offen.
 */
export function bookStatsLabel(page: Pick<Page, 'id' | 'blocks' | 'content' | 'tabs'>, stats: Stats): string | null {
  if (stats.define || stats.fields.length === 0) return null;
  let head: { id: string; rule: RuleBlock } | null = null;
  for (const b of blockSources(page)) {
    const d = b.kind === 'rule' ? reviveRuleBlockData(b) : null;
    if (d && isHeadVariant(d.rule.variant)) {
      head = { id: d.id, rule: d.rule };
      break;
    }
  }
  const rule = head?.rule;
  const known = rule ? BOOK_FIELDS[rule.variant]?.map(srdFieldId) : undefined;
  if (!head || !rule || !known || !stats.fields.every((f) => known.includes(f.id))) return null;
  // Eingefügtes ohne Ausrüstung im Baustein: das Regelpaket liest sie noch aus diesem Block (rulesPackage).
  const equipment = stats.values[srdFieldId('starting-equipment')];
  const reads = (rule.variant === 'class' || rule.variant === 'background') && rule.equipment.length === 0 && head.id === `${page.id}-rule` && typeof equipment === 'string' && equipment.trim() !== '';
  return reads ? 'Angaben aus dem Buch (nur die Ausrüstung zählt)' : 'Angaben aus dem Buch (rechnen nicht)';
}
