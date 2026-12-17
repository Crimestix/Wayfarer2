/**
 * „Regelwerk für Spieler freigeben“ (Dialog „Spieler am Tisch“): was freigegeben ist, ob sich seitdem etwas geändert
 * hat, und die Zeilen dazu. Gepackt und hochgeladen wird in ui/playerLink; gebaut in domain/rulesPackage.
 */
import { RULE_VARIANT_NAMES, type RuleVariant } from './ruleBlocks';
import type { RulesPage, RulesRelease } from './rulesPackage';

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
