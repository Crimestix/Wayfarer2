/**
 * Nachschlagen in der Spieler-App („Regeln“): ein Suchfeld über alles Freigegebene – Titel und Zweitnamen, also deutsch
 * und englisch. Leere Sammelseiten (ohne Text) kommen nicht vor. Rein.
 */
import type { RulesLookup, RulesPage } from './rulesPackage';
import { nameScore, searchWords } from './wordSearch';

export interface RuleHit {
  page: RulesPage;
  /** „Zauber · 3. Grad“, „Merkmal · Barbar“, „Regel · Regelglossar“ … */
  kind: string;
  /** Zweitname, wenn der Titel allein nicht passte. */
  alias: string | null;
}

const VARIANT: Readonly<Record<string, string>> = { class: 'Klasse', subclass: 'Unterklasse', species: 'Spezies', background: 'Hintergrund', feat: 'Talent' };
const ITEM: Readonly<Record<string, string>> = { weapon: 'Waffe', armor: 'Rüstung', tool: 'Werkzeug', gear: 'Ausrüstung', magic: 'Magischer Gegenstand' };

/** Was die Seite ist, mit dem Ort, der gleichnamige unterscheidet. */
export function ruleKind(rules: RulesLookup, p: RulesPage): string {
  if (p.spell) return p.spell.level === 0 ? 'Zaubertrick' : `Zauber · ${p.spell.level}. Grad`;
  if (p.item) return ITEM[p.item.kind] ?? 'Gegenstand';
  const parent = p.parentId ? rules.page(p.parentId) : undefined;
  const own = p.rules.map((r) => VARIANT[r.rule.variant]).find(Boolean);
  if (own) return own === 'Unterklasse' && parent ? `${own} · ${parent.title}` : own;
  if (p.rules.some((r) => r.rule.variant === 'feature')) return parent ? `Merkmal · ${parent.title}` : 'Merkmal';
  return parent ? `Regel · ${parent.title}` : 'Regel';
}

/** Treffer, bester zuerst. Weniger als zwei Zeichen: keine. */
export function searchRules(rules: RulesLookup, query: string, max = 40): RuleHit[] {
  const words = searchWords(query);
  if (words.join('').length < 2) return [];
  const hits: { page: RulesPage; score: number; alias: string | null }[] = [];
  for (const page of rules.all()) {
    if (page.chunk === undefined) continue;
    const title = nameScore([page.title], words);
    let alias: string | null = null;
    let score = title;
    for (const a of page.aliases ?? []) {
      const s = nameScore([a], words);
      if (s > score) {
        score = s;
        alias = a;
      }
    }
    if (score > 0) hits.push({ page, score, alias });
  }
  const strict = hits.filter((h) => h.score >= 2);
  return (strict.length ? strict : hits)
    .sort((a, b) => b.score - a.score || a.page.title.length - b.page.title.length || a.page.title.localeCompare(b.page.title, 'de'))
    .slice(0, max)
    .map((h) => ({ page: h.page, kind: ruleKind(rules, h.page), alias: h.alias }));
}

/** Ab so vielen Möglichkeiten zeigt das Merkmalfenster zuerst nur die gewählten. */
const LONG_LIST = 6;

/**
 * Gewähltes aus langen Listen einer Merkmalseite (Anrufungen, Metamagie …), dessen Text ein Abschnitt dieser Seite ist.
 * `picks` = getroffene Wahlen, wie sie auf der Merkmalskarte stehen.
 */
export function longListPicks(page: RulesPage | undefined, picks: readonly { label: string; picked: readonly string[] }[]): string[] {
  const labels = new Set<string>();
  for (const { rule } of page?.rules ?? []) {
    for (const c of rule.choices) if (c.from.from === 'list' && c.from.options.length >= LONG_LIST) for (const o of c.from.options) labels.add(o.label);
  }
  return [...new Set(picks.flatMap((p) => p.picked))].filter((l) => labels.has(l));
}
