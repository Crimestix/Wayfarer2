/**
 * Klasse oder Hintergrund wechseln und wieder zurück: was der Wechsel wegnimmt (TP-Würfe, Startausrüstung, ihr Gold),
 * bleibt je verlassener Seite gemerkt. „Rückgängig“ und das erneute Wählen derselben Seite holen es zurück – gerechnet
 * mit dem jetzigen Stand: was seitdem dazukam (weitere Stufen, Attribute, anderes Gold), bleibt. Rein.
 */
import { buildView } from './build';
import { switchBackgroundChanges, switchClassChanges } from './buildWizard';
import { P, sameJson, type CharEntries } from './charDoc';
import { revertChanges, withChanges } from './entryDraft';
import { hpStored, withHpFollow } from './levelUp';
import type { RulesLookup } from './rulesPackage';
import { STATE, type CharChanges } from './sheet';
import type { StatField } from './stats';

export type SwitchKind = 'class' | 'background';

/** Stand beim Verlassen einer Klasse bzw. eines Hintergrunds, je Seite. */
export type SwitchMemory = Readonly<Record<string, CharEntries>>;

export const switchChanges = (rules: RulesLookup, e: CharEntries, kind: SwitchKind, page: string): CharChanges =>
  kind === 'class' ? switchClassChanges(rules, e, page) : switchBackgroundChanges(rules, e, page);

const GOLD = P.state('gp');
const goldAt = (e: CharEntries): number => {
  const v = e[GOLD]?.v;
  return typeof v === 'number' ? v : 0;
};

/**
 * Zu `page` wechseln. War sie schon einmal gewählt (`left` = Stand beim Verlassen), kommen ihre Würfe, Gegenstände und
 * ihr Gold zurück; die TP stehen wieder wie damals, verschoben um das, was sich seither am Höchstwert geändert hat.
 */
export function switchToChanges(rules: RulesLookup, fields: readonly StatField[], now: CharEntries, kind: SwitchKind, page: string, left?: CharEntries): CharChanges {
  const plain = switchChanges(rules, now, kind, page);
  if (!left || !Object.keys(plain).length) return plain;
  // Welche Seite damals kam, ist gleich: weggenommen wird immer dasselbe (`now` hat gerade eine andere als `left`).
  const other = kind === 'class' ? buildView(now).levels[0]?.cls : buildView(now).background;
  if (!other) return plain;
  const lost = switchChanges(rules, left, kind, other);
  const levels = buildView(now).levels;
  const back: CharChanges = { ...plain };
  for (const [path, v] of Object.entries(revertChanges(left, lost))) {
    if (path === GOLD) continue;
    const level = /^lvl\/(\d+)$/.exec(path);
    // Nur Stufen, die es noch gibt und die mitwechseln: seitdem entfernte oder anders vergebene bleiben, wie sie sind.
    if (level && !(path in plain)) continue;
    if (level && levels[Number(level[1]) - 1]?.cls !== other) continue;
    back[path] = v;
  }
  const gold = Math.max(0, goldAt(withChanges(now, plain)) + goldAt(left) - goldAt(withChanges(left, lost)));
  if (gold !== goldAt(now)) back[GOLD] = gold > 0 ? gold : null;
  else delete back[GOLD];
  return { ...back, ...hpBack(rules, fields, left, withChanges(now, back)) };
}

/** TP-Vorrat beim Zurückkehren: der von damals, samt dem Unterschied am Höchstwert zwischen damals und jetzt. */
function hpBack(rules: RulesLookup, fields: readonly StatField[], left: CharEntries, target: CharEntries): CharChanges {
  const stored = hpStored(fields, left);
  const path = Object.keys(stored)[0];
  if (path === undefined) return {};
  // Offene TP nach gesunkener Höchstzahl gehören zum Vorrat: auch sie kehren von damals zurück.
  const owedPath = P.state(STATE.hpOwed);
  const since: CharChanges = {};
  for (const p of new Set([...Object.keys(left), ...Object.keys(target)])) {
    const v = target[p]?.v ?? null;
    if (p !== path && p !== owedPath && !sameJson(left[p]?.v ?? null, v)) since[p] = v;
  }
  const follow = withHpFollow(rules, fields, left, since);
  const owed = follow[owedPath] !== undefined ? follow[owedPath] : left[owedPath]?.v ?? null;
  return { [path]: follow[path] ?? stored[path] ?? null, ...(owed !== (target[owedPath]?.v ?? null) ? { [owedPath]: owed } : {}) };
}
