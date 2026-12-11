/**
 * Schnellster Weg, wenn feste Zeiten und Strecken gemischt sind. Reine Rechnung.
 *
 * Die Dauer eines Wegs ist nicht einfach die Summe seiner Stücke: feste Zeiten werden addiert, die Strecke aller
 * übrigen Stücke zählt zusammen, und erst über die ganze Strecke ergeben sich die nächtlichen Rasten
 * (`elapsed(km)`). Ein einfaches Dijkstra mit Gewichten je Stück wählt darum manchmal einen Weg, der beim Reisen
 * länger dauert, als er bei der Suche aussah. Hier merkt sich die Suche je Haltestelle alle Stände (feste Minuten,
 * Kilometer, Schritte ohne Zeit), von denen keiner in allem besser ist als ein anderer – so gewinnt genau der Weg,
 * der beim Reisen am schnellsten ist.
 *
 * Reihenfolge: zuerst möglichst wenige Schritte ohne rechenbare Dauer (Karte ohne Maßstab), dann die Dauer, dann
 * möglichst wenige Schritte; bei Gleichstand der zuerst gefundene (früher angelegte Verbindungen zuerst).
 */

/** Was ein Stück des Wegs beiträgt. */
export interface PathStep {
  /** Feste Minuten. */
  fixed: number;
  /** Strecke in Kilometern (zählt mit den übrigen zusammen, Rasten über die ganze Strecke). */
  km: number;
  /** 1, wenn sich die Dauer dieses Stücks nicht rechnen lässt. */
  untimed: number;
}

/** Gewicht eines Schritts ohne rechenbare Dauer: jeder Weg mit bekannten Zeiten geht vor. */
export const UNTIMED_STEP = 1e6;
/** Winziges Gewicht je Schritt: bei gleicher Dauer gewinnt der Weg mit weniger Halten. */
export const HOP = 1e-6;

interface Label<E> {
  node: string;
  fixed: number;
  km: number;
  untimed: number;
  hops: number;
  key: number;
  prev: Label<E> | null;
  via: E | null;
  dead: boolean;
}

/**
 * Schnellster Weg von `start` zu einem Knoten, für den `goal` gilt. `out`: die Stücke ab einem Knoten (in der
 * Reihenfolge, in der sie bei Gleichstand bevorzugt werden). `elapsed`: vergangene Minuten für eine Strecke in km.
 * Liefert die Stücke der Reihe nach ([] wenn `start` schon ein Ziel ist) – oder null, wenn keins hinführt.
 */
export function fastestPath<E extends { to: string }>(
  start: string,
  goal: (node: string) => boolean,
  out: (node: string) => readonly E[],
  step: (edge: E) => PathStep,
  elapsed: (km: number) => number,
): E[] | null {
  const keyOf = (l: Pick<Label<E>, 'fixed' | 'km' | 'untimed' | 'hops'>) => l.untimed * UNTIMED_STEP + l.fixed + (l.km > 0 ? elapsed(l.km) : 0) + l.hops * HOP;
  const first: Label<E> = { node: start, fixed: 0, km: 0, untimed: 0, hops: 0, key: 0, prev: null, via: null, dead: false };
  const byNode = new Map<string, Label<E>[]>([[start, [first]]]);
  const open: Label<E>[] = [first];
  while (open.length > 0) {
    // Einfache Suche nach dem kleinsten Stand: die Netze sind klein.
    let bi = 0;
    for (let i = 1; i < open.length; i++) if ((open[i] as Label<E>).key < (open[bi] as Label<E>).key) bi = i;
    const cur = open.splice(bi, 1)[0] as Label<E>;
    if (cur.dead) continue;
    if (goal(cur.node)) {
      const edges: E[] = [];
      for (let l: Label<E> | null = cur; l && l.via; l = l.prev) edges.push(l.via);
      return edges.reverse();
    }
    for (const e of out(cur.node)) {
      const s = step(e);
      const n = { fixed: cur.fixed + s.fixed, km: cur.km + s.km, untimed: cur.untimed + s.untimed, hops: cur.hops + 1 };
      const there = byNode.get(e.to) ?? [];
      if (there.some((l) => !l.dead && l.fixed <= n.fixed && l.km <= n.km && l.untimed <= n.untimed && l.hops <= n.hops)) continue;
      for (const l of there) if (n.fixed <= l.fixed && n.km <= l.km && n.untimed <= l.untimed && n.hops <= l.hops) l.dead = true;
      const label: Label<E> = { node: e.to, ...n, key: keyOf(n), prev: cur, via: e, dead: false };
      byNode.set(e.to, [...there.filter((l) => !l.dead), label]);
      open.push(label);
    }
  }
  return null;
}
