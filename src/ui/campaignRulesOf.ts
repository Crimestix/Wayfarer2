/**
 * Regelwerk der Kampagne je Arbeitsbereich (ein Merker für alle: Bogen einer Figur und Spiegel im Werte-Block) –
 * neu gebaut nur, wenn sich eine Seite in Regelwerk, Zauber oder Gegenstände ändert.
 */
import { campaignRulesMemo } from '../domain/campaignRules';
import type { RulesLookup } from '../domain/rulesPackage';
import type { Page } from '../domain/types';
import type { Workspace } from '../storage/workspace';

const memos = new WeakMap<Workspace, (pages: readonly Page[]) => RulesLookup>();

export function campaignRulesOf(ws: Workspace): RulesLookup {
  let memo = memos.get(ws);
  if (!memo) {
    memo = campaignRulesMemo();
    memos.set(ws, memo);
  }
  return memo(ws.all());
}
