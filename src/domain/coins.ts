/**
 * Münzen einnehmen und ausgeben (SRD 5.2.1, „Münzen“: 1 PM = 10 GM, 1 GM = 2 EM = 10 SM, 1 SM = 10 KM). Reicht eine
 * Sorte nicht, wird aus den anderen bezahlt und herausgegeben. Nie unter 0. Rein.
 */
import { P } from './charDoc';
import type { CharChanges, SheetModel } from './sheet';

export type CoinKind = SheetModel['coins'][number]['key'];
export type Purse = Record<CoinKind, number>;

/** Wert je Münze in Kupfer. */
export const COIN_VALUE: Readonly<Record<CoinKind, number>> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };
const KINDS: readonly CoinKind[] = ['pp', 'gp', 'ep', 'sp', 'cp'];

export const purseOf = (coins: SheetModel['coins']): Purse => {
  const out: Purse = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  for (const c of coins) out[c.key] = c.amount;
  return out;
};

export const purseValue = (p: Purse): number => KINDS.reduce((s, k) => s + p[k] * COIN_VALUE[k], 0);

export const addCoins = (have: Purse, plus: Purse): Purse => {
  const out = { ...have };
  for (const k of KINDS) out[k] += Math.max(0, plus[k]);
  return out;
};

/** Ausgeben; null = das Geld reicht nicht. */
export function spendCoins(have: Purse, cost: Purse): Purse | null {
  if (purseValue(have) < purseValue(cost)) return null;
  const out = { ...have };
  let due = 0;
  for (const k of KINDS) {
    const paid = Math.min(out[k], cost[k]);
    out[k] -= paid;
    due += (cost[k] - paid) * COIN_VALUE[k];
  }
  // Rest mit den übrigen Münzen, große zuerst, soweit sie glatt aufgehen.
  for (const k of KINDS) {
    const n = Math.min(out[k], Math.floor(due / COIN_VALUE[k]));
    out[k] -= n;
    due -= n * COIN_VALUE[k];
  }
  if (due === 0) return out;
  // Bleibt etwas übrig, wechselt die kleinste Münze, die mehr wert ist; heraus kommen GM, SM und KM.
  const big = [...KINDS].reverse().find((k) => out[k] > 0 && COIN_VALUE[k] > due);
  if (!big) return null;
  out[big] -= 1;
  let back = COIN_VALUE[big] - due;
  for (const k of ['gp', 'sp', 'cp'] as const) {
    const n = Math.floor(back / COIN_VALUE[k]);
    out[k] += n;
    back -= n * COIN_VALUE[k];
  }
  return out;
}

const UNITS: Readonly<Record<string, CoinKind>> = { km: 'cp', sm: 'sp', em: 'ep', gm: 'gp', pm: 'pp', cp: 'cp', sp: 'sp', ep: 'ep', gp: 'gp', pp: 'pp' };

/**
 * Listenpreis lesen („50 GM“, „1.500 GM“, „0,5 GM“, „1 GM je 20“ für volle Bündel), mal Menge. Alles andere („Variiert“, „ab 50 GM“, ohne Münzsorte,
 * 0) = null: dann gibt es keinen festen Preis.
 */
export function priceOf(text: string, qty = 1): Purse | null {
  const pack = /^(.+?)\s+je\s+(\d{1,4})$/i.exec(text.trim());
  if (pack) return Number(pack[2]) > 0 && qty % Number(pack[2]) === 0 ? priceOf(pack[1]!, qty / Number(pack[2])) : null;
  const m = /^(\d{1,3}(?:\.\d{3})+|\d{1,7})(?:,(\d{1,2}))?\s*(KM|SM|EM|GM|PM|cp|sp|ep|gp|pp)$/i.exec(text.trim());
  const kind = m ? UNITS[m[3]!.toLowerCase()] : undefined;
  if (!m || !kind || qty < 1) return null;
  const out: Purse = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  out[kind] = Number(m[1]!.replaceAll('.', '')) * qty;
  // Bruchteile in Kupfer („0,5 GM“ = 5 SM).
  let rest = Math.round(Number(`0.${m[2] ?? '0'}`) * COIN_VALUE[kind] * qty);
  for (const k of ['gp', 'sp', 'cp'] as const) {
    const n = Math.floor(rest / COIN_VALUE[k]);
    out[k] += n;
    rest -= n * COIN_VALUE[k];
  }
  return purseValue(out) > 0 ? out : null;
}

/** Bezahltes zurück: steht die Börse noch wie nach dem Bezahlen, wieder genau wie davor; sonst kommt der Preis dazu. */
export function refundChanges(before: Purse, paid: Purse, now: Purse, price: Purse): CharChanges {
  return purseChanges(now, KINDS.every((k) => now[k] === paid[k]) ? before : addCoins(now, price));
}

/** Änderungen vom alten zum neuen Stand (0 löscht). */
export function purseChanges(have: Purse, next: Purse): CharChanges {
  const out: CharChanges = {};
  for (const k of KINDS) if (have[k] !== next[k]) out[P.state(k)] = next[k] > 0 ? next[k] : null;
  return out;
}

/** „3 GM, 5 SM“; leer = „nichts“. */
export function purseText(p: Purse): string {
  const label: Record<CoinKind, string> = { cp: 'KM', sp: 'SM', ep: 'EM', gp: 'GM', pp: 'PM' };
  return KINDS.filter((k) => p[k] > 0).map((k) => `${p[k]} ${label[k]}`).join(', ') || 'nichts';
}
