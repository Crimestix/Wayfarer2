/**
 * Plätze der Zauberwahlen untereinander ausgleichen: ein Kontingent (Zaubertricks bzw. Zauber einer Gruppe) besteht oft
 * aus mehreren Wahlen verschiedener Stufen. Ist eine überfüllt und eine andere offen, gehört der überzählige Zauber in die
 * offene, sofern sie ihn anbietet – auch über eine dritte Wahl hinweg. Kein Zauber geht dabei verloren.
 *
 * Eigene Datei, weil Ableitung (character: was fehlt noch?) und Zauberwahl (spellPick: antippen, Zähler) sie brauchen.
 */
import { parseBuildPath } from './build';
import type { ChoiceState, DerivedClass } from './character';
import { isBookChoice } from './duplicates';
import type { RulesLookup } from './rulesPackage';

type Picks = Pick<ChoiceState, 'path' | 'level' | 'count' | 'picked' | 'options'>;

export const byChoiceLevel = (a: Pick<ChoiceState, 'level' | 'path'>, b: Pick<ChoiceState, 'level' | 'path'>): number => a.level - b.level || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Engste zuerst: wenigste Möglichkeiten, dann niedrigste Stufe. */
export const byNarrow = (a: Picks, b: Picks): number => a.options.length - b.options.length || byChoiceLevel(a, b);

/** Freie Plätze einer Wahl (negativ = zu viele). */
export const freeSlots = (c: Pick<ChoiceState, 'count' | 'picked'>): number => c.count - new Set(c.picked).size;

/** Möglichkeit (Anrufung „Pakt des Buches“), die diese Wahl mitbringt; null = die Wahl steht direkt im Baustein. */
function grantingOption(rules: RulesLookup, c: ChoiceState): { id: string; label: string } | null {
  for (const r of rules.page(c.card)?.rules ?? [])
    for (const x of r.rule.choices)
      if (x.from.from === 'list') for (const o of x.from.options) if (o.choices?.some((n) => n.id === c.choice.id)) return { id: o.id, label: o.label };
  return null;
}

/** Wohin eine Zauberwahl gehört: zur Klasse (Klasse, Unterklasse, ihre Merkmale) oder zu ihrer eigenen Quelle. */
export function spellGroupKey(classes: readonly DerivedClass[], c: ChoiceState, rules: RulesLookup): { key: string; classPage: string | null; owner?: string; title?: string } {
  if (c.classPage) {
    const cls = classes.find((x) => x.page === c.classPage);
    if (cls && (c.source === cls.page || c.source === cls.subclass?.page)) {
      // Zauber mit eigener Nutzung ohne Platz (Mystisches Arkanum: je ein Zauber des 6.–9. Grades, einmal je Langer
      // Rast) sind kein Teil des Kontingents der Klasse: je Wahl eine eigene Gruppe, Grad nach der Wahl.
      // Ebenso stets vorbereitete Zauber aus anderen Listen (Magische Entdeckungen).
      if (c.choice.from.from === 'spells' && (c.choice.from.uses || c.choice.from.always)) return { key: `${cls.page}|${c.choice.id}`, classPage: null, owner: cls.page };
      // Zauber beliebiger Klassen (Pakt des Buches: drei Zaubertricks, zwei Rituale) zählen getrennt von der Liste der Klasse.
      if (c.choice.from.from === 'spells' && c.choice.from.anyClass) {
        const option = grantingOption(rules, c);
        return { key: `${cls.page}|${option?.id ?? c.card}`, classPage: null, owner: cls.page, title: option?.label ?? rules.page(c.card)?.title ?? c.choice.label };
      }
      return { key: cls.page, classPage: cls.page };
    }
  }
  const p = parseBuildPath(c.path);
  const inst = p?.kind === 'choice' ? p.inst : undefined;
  return { key: inst ? `${c.source}|${inst}` : c.source, classPage: null };
}

/** Kontingent einer Zauberwahl: Zauberbuch, Zaubertricks oder Zauber mit Grad. */
export function spellQuotaKind(c: Pick<ChoiceState, 'choice'>): 'book' | 'cantrips' | 'spells' {
  if (isBookChoice(c.choice.id)) return 'book';
  return c.choice.from.from === 'spells' && c.choice.from.maxLevel === 0 ? 'cantrips' : 'spells';
}

/**
 * Überzählige Zauber in offene Wahlen rücken, die sie anbieten – der kürzeste Weg, zuletzt Gewähltes zuerst. Ergebnis: nur
 * die geänderten Wahlen (Pfad → Gewähltes). Ohne überfüllte oder ohne offene Wahl bleibt alles, wie es ist.
 */
export function balancePicks(choices: readonly Picks[]): Map<string, string[]> {
  const now = new Map(choices.map((c) => [c.path, [...c.picked]]));
  const changed = new Set<string>();
  const order = [...choices].sort(byNarrow);
  const free = (c: Picks): number => freeSlots({ count: c.count, picked: now.get(c.path)! });
  const step = (): boolean => {
    const queue = order.filter((c) => free(c) < 0);
    if (!queue.length || !order.some((c) => free(c) > 0)) return false;
    const seen = new Set(queue.map((c) => c.path));
    const came = new Map<string, { from: Picks; spell: string }>();
    for (let from = queue.shift(); from; from = queue.shift()) {
      const have = [...now.get(from.path)!].reverse();
      for (const to of order) {
        if (seen.has(to.path)) continue;
        const spell = have.find((x) => !now.get(to.path)!.includes(x) && to.options.some((o) => o.id === x));
        if (spell === undefined) continue;
        seen.add(to.path);
        came.set(to.path, { from, spell });
        if (free(to) <= 0) {
          queue.push(to);
          continue;
        }
        for (let at: Picks = to, move = came.get(at.path); move; at = move.from, move = came.get(at.path)) {
          const { from: source, spell: moved } = move;
          now.set(source.path, now.get(source.path)!.filter((x) => x !== moved));
          now.set(at.path, [...now.get(at.path)!, moved]);
          changed.add(source.path).add(at.path);
        }
        return true;
      }
    }
    return false;
  };
  while (step());
  return new Map([...changed].map((path) => [path, now.get(path)!]));
}

/**
 * Was in den Zauberwahlen wirklich noch fehlt: ein überzähliger Zauber einer anderen Wahl desselben Kontingents deckt den
 * offenen Platz (so gespeicherte Figuren haben nichts offen). Gespeichertes ändert sich nicht, nur `missing`.
 */
export function settleSpellMissing(classes: readonly DerivedClass[], choices: readonly ChoiceState[], rules: RulesLookup): ChoiceState[] {
  const quotas = new Map<string, ChoiceState[]>();
  for (const c of choices) {
    if (c.choice.from.from !== 'spells' || c.choice.from.owned) continue;
    const key = `${spellGroupKey(classes, c, rules).key}|${spellQuotaKind(c)}`;
    quotas.set(key, [...(quotas.get(key) ?? []), c]);
  }
  const missing = new Map<string, number>();
  for (const list of quotas.values())
    for (const [path, picked] of balancePicks(list)) {
      const c = list.find((x) => x.path === path)!;
      missing.set(path, Math.max(0, freeSlots({ count: c.count, picked })));
    }
  return choices.map((c) => (missing.has(c.path) ? { ...c, missing: missing.get(c.path)! } : c));
}
