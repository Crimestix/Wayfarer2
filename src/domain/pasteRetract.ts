/**
 * Nachbessern, Teil „zurücknehmen“: Was eine frühere Fassung der Erkennung falsch in einen Baustein schrieb (zeitweise
 * Resistenz als dauerhafte, Wirkungsdauer als Nutzung, Aktion ohne ihren Preis …), fällt wieder heraus oder wird
 * ersetzt – nur, wenn es unverändert so dasteht, wie die frühere Fassung es schrieb (`Outdated`, von inferRules).
 * Eigene Änderungen und alles andere bleiben. Rein; ein zweiter Lauf findet nichts mehr.
 */
import { srdNameSlug } from './srdFormat';
import type { Outdated } from './pasteTypes';
import type { Choice, Effect, RuleBlock } from './ruleBlocks';

type Uses = Extract<Effect, { t: 'uses' }>;

export interface Retraction<R extends RuleBlock> {
  rule: R;
  removed: Effect[];
  /** Was an die Stelle des Zurückgenommenen kam. */
  added: Effect[];
  /** Berichtigte Wahlen (gleiche Kennung). */
  choices: Choice[];
}

/** Vergleich ohne Reihenfolge der Angaben und ohne Stufe. */
const sortedJson = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** Verweise auf einen weggefallenen Zähler lösen; null = die Wirkung braucht ihn (dann bleibt der Zähler). */
function unlinked(e: Effect, id: string): Effect | null {
  switch (e.t) {
    case 'refill':
      return e.target === id || ('uses' in e.by && e.by.uses === id) ? null : e;
    case 'onInitiative':
      return e.target === id ? null : e;
    case 'convert':
      return e.from === id ? null : e;
    case 'optionAction':
      return e.cost?.uses === id ? null : e;
    case 'slotRecovery':
      if (e.cost?.uses === id) return null;
      break;
    default:
  }
  if (!('uses' in e) || e.uses !== id) return e;
  const { uses: _uses, ...rest } = e;
  void _uses;
  return rest as Effect;
}

/** `fresh` = heutige Lesung desselben Textes, `name` = Titel der Seite. null = nichts zurückzunehmen. */
export function retractOutdated<R extends RuleBlock>(old: R, fresh: RuleBlock, outdated: readonly Outdated[], name: string): Retraction<R> | null {
  if (!outdated.length) return null;
  const slug = srdNameSlug(name) || 'nutzung';
  const own = (id: string): boolean => /^u\d+[a-z]?$/.test(id) || id === slug;
  /** Zähler der Seite heißen je nach Fassung `u3` oder nach dem Titel – im Vergleich sind sie gleich. */
  const key = (e: Effect): string => {
    const { level: _level, ...rest } = e;
    void _level;
    return sortedJson('uses' in rest && typeof rest.uses === 'string' && own(rest.uses) ? { ...rest, uses: '#' } : rest);
  };
  let effects: Effect[] = [...old.effects];
  let choices: Choice[] = [...old.choices];
  const removed: Effect[] = [];
  const added: Effect[] = [];
  const fixed: Choice[] = [];

  // 1. Nutzungen zuerst: danach sehen die Aktionen so aus, wie sie ohne den falschen Zähler dastünden.
  for (const o of outdated) {
    if (!('was' in o) || o.was.t !== 'uses') continue;
    const was: Uses = o.was;
    const at = effects.findIndex((e) => e.t === 'uses' && own(e.id) && !e.level && !e.shortRegain && e.label === was.label && e.rest === was.rest && sortedJson(e.count) === sortedJson(was.count));
    const hit = effects[at];
    if (hit?.t !== 'uses') continue;
    if (o.now?.t === 'uses') {
      const now: Effect = { ...o.now, id: hit.id };
      if (sortedJson(now) === sortedJson(hit)) continue;
      effects[at] = now;
      removed.push(hit);
      added.push(now);
      continue;
    }
    const rest = effects.filter((_e, i) => i !== at).map((e) => unlinked(e, hit.id));
    if (rest.some((e) => e === null)) continue;
    effects = rest.filter((e): e is Effect => e !== null);
    choices = choices.map((c) => {
      if (c.from.from !== 'spells' || c.from.uses !== hit.id) return c;
      const { uses: _uses, ...from } = c.from;
      void _uses;
      return { ...c, from };
    });
    removed.push(hit);
  }

  // 2. Alle übrigen Wirkungen. Liest auch die heutige Fassung dieselbe Wirkung (aus einem anderen Satz), bleibt sie so oft.
  const seen = new Set<string>();
  for (const o of outdated) {
    if (!('was' in o) || o.was.t === 'uses') continue;
    const k = key(o.was);
    if (seen.has(k)) continue;
    seen.add(k);
    let keep = fresh.effects.filter((e) => key(e) === k).length;
    let now = o.now;
    effects = effects.flatMap((e) => {
      if (key(e) !== k || keep-- > 0) return [e];
      removed.push(e);
      if (!now || effects.some((x) => key(x) === key(now!))) return [];
      const next: Effect = e.level !== undefined ? { ...now, level: e.level } : now;
      now = undefined;
      added.push(next);
      return [next];
    });
  }
  // Was nur zeitweise gilt, bleibt als kurzer Hinweis lesbar.
  if (removed.length) {
    for (const e of fresh.effects) {
      if (e.t !== 'note' || !e.text.startsWith('Nur zeitweise (') || effects.some((x) => x.t === 'note' && x.text === e.text)) continue;
      effects.push(e);
      added.push(e);
    }
  }

  // 3. Wahlen mit derselben Kennung.
  for (const o of outdated) {
    if (!('wasChoice' in o)) continue;
    choices = choices.map((c) => {
      if (sortedJson(c) !== sortedJson(o.wasChoice)) return c;
      fixed.push(o.nowChoice);
      return o.nowChoice;
    });
  }
  if (!removed.length && !fixed.length) return null;
  return { rule: { ...old, effects, choices }, removed, added, choices: fixed };
}
