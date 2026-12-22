/**
 * Namen der Vorräte und Spalten aus dem Regelwerk der Kampagne: die Kurztexte der Regelbausteine (domain/ruleForm) nennen
 * damit nie eine innere Kennung, auch wenn der Vorrat auf einer anderen Seite steht. Rein.
 */
import type { RuleNames } from './ruleForm';
import type { Effect } from './ruleBlocks';
import type { RulesLookup, RulesPage } from './rulesPackage';

/** Kennungen, die es auf vielen Seiten gibt – sie sagen allein nichts über den Vorrat. */
const LOCAL = /^(?:u\d+|charges|dawn(?:-\d+)*|short|long|uses)$/;

export function ruleNamesOf(pages: readonly Pick<RulesPage, 'title' | 'rules' | 'levels'>[]): RuleNames {
  const uses = new Map<string, string>();
  const columns = new Map<string, string>();
  for (const p of pages) {
    for (const c of p.levels?.columns ?? []) if (c.name.trim() && !columns.has(c.id)) columns.set(c.id, c.name.trim());
    for (const r of p.rules) {
      const read = (effects: readonly Effect[]) => {
        for (const e of effects) {
          if (e.t !== 'uses' || LOCAL.test(e.id) || uses.has(e.id)) continue;
          const name = e.label?.trim() || r.title?.trim() || p.title.trim();
          if (name) uses.set(e.id, name);
        }
      };
      read(r.rule.effects);
      for (const c of r.rule.choices) if (c.from.from === 'list') for (const o of c.from.options) read(o.effects);
    }
  }
  return { uses, columns };
}

const cache = new WeakMap<RulesLookup, RuleNames>();
/** Namen zu einem Verzeichnis (einmal je Stand gerechnet). */
export function ruleNames(rules: RulesLookup): RuleNames {
  let names = cache.get(rules);
  if (!names) {
    names = ruleNamesOf(rules.all());
    cache.set(rules, names);
  }
  return names;
}
