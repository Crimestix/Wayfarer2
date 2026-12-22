// Tiergestalten des Druiden: die Werte der Tiere aus dem mitgelieferten SRD-Inhalt (beastData.ts, erzeugt von
// scripts/srd/tiergestalten.mjs) lesbar machen. Reine Funktionen. Nie aus Seiten der Kampagne: das Regelpaket trägt nur
// Kennung und Name der Gestalten; eine Gestalt, die der Spielleiter selbst dazuschreibt, hat hier keine Werte und
// erscheint nur mit Namen.

import { BEAST_DATA } from './beastData';
import { SENSES, SPEED_MODES, type AbilityKey, type SenseKey, type SpeedMode } from './ruleBlocks';

export interface BeastAttack {
  name: string;
  ranged?: true;
  toHit: number;
  range: string;
  /** „1W6+2“, mit zweitem Schaden zusammengezählt („1W6+2+2W4“, Art „Stich + Gift“). */
  damage: string;
  type: string;
  note?: string;
}

export interface Beast {
  /** Kennung der Möglichkeit in der Wahl „Bekannte Gestalten“. */
  id: string;
  name: string;
  cr: string;
  size: string;
  ac: number;
  /** „12 m, Klettern 9 m“. */
  speed: string;
  senses: string;
  str: number;
  dex: number;
  con: number;
  /** Rettungswürfe und Fertigkeiten, die über dem reinen Modifikator liegen. */
  saves?: Partial<Record<AbilityKey, number>>;
  skills?: Record<string, number>;
  resist?: string;
  immune?: string;
  attacks: BeastAttack[];
  /** Merkmale und übrige Aktionen; `kind` = „Bonusaktion“ bzw. „Reaktion“. */
  texts: { name: string; kind?: string; text: string }[];
}

const BY_ID = new Map(BEAST_DATA.map((b) => [b.id, b]));

/** Das Tier zu einer gewählten Gestalt; null = selbst geschrieben, ohne Werte. */
export const beastById = (id: string | undefined): Beast | null => (id === undefined ? null : (BY_ID.get(id) ?? null));

const num = (t: string): number => Number(t.replace(',', '.'));

/** „3 m, Fliegen 18 m“ → { walk: 3, fly: 18 }. „Fliegen oder Klettern 6 m“ zählt für beide. */
export function beastSpeeds(b: Beast): Partial<Record<SpeedMode, number>> {
  const out: Partial<Record<SpeedMode, number>> = {};
  for (const part of b.speed.split(/,\s+/)) {
    const m = /([\d,]+) m/.exec(part);
    if (!m?.[1]) continue;
    const modes = SPEED_MODES.filter((x) => x.key !== 'walk' && part.includes(x.label));
    for (const k of modes.length ? modes.map((x) => x.key) : (['walk'] as const)) out[k] = num(m[1]);
  }
  return out;
}

export function beastSenses(b: Beast): { sense: SenseKey; meters: number }[] {
  return b.senses.split(/,\s+/).flatMap((part) => {
    const s = SENSES.find((x) => part.startsWith(x.label));
    const m = /([\d,]+) m/.exec(part);
    return s && m?.[1] ? [{ sense: s.key, meters: num(m[1]) }] : [];
  });
}

/** „HG 1/4 · RK 12 · 12 m“. */
export const beastLine = (b: Beast): string => `HG ${b.cr} · RK ${b.ac} · ${b.speed}`;
