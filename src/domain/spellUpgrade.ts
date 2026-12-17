/**
 * Zauber auf höherem Grad und Zaubertrick-Aufwertung: der Kopf des Absatzes (deutsch und englisch) und die Würfel, die
 * je Grad bzw. je Stufe dazukommen. Reine Funktionen; was sich nicht eindeutig lesen lässt, bleibt leer (dann gilt der
 * Regeltext, der Bogen zeigt nur einen Hinweis).
 */

/** Kopf eines Höhergrad- oder Aufwertungs-Absatzes am Absatzanfang (SRD deutsch, D&D Beyond englisch, ältere Fassungen). */
export const SPELL_UPGRADE_HEAD =
  /^(?:Verwenden von Zauberplätzen höheren Grades|Zaubertrick-Aufwertung|Auf höheren Graden|Auf höheren Stufen|Mit einem höheren Zauberplatz|Einsatz eines höheren Zauberplatzes|Verbesserung des Zaubertricks|Zaubertrick-Verbesserung|Using a Higher-Level Spell Slot|At Higher Levels|Cantrip Upgrade)\b/i;

/** Englische Würfel („4d6“, „1d4 + 1“) in der Schreibweise des Bogens („4W6“). */
export function germanDice(text: string): string {
  return text.replace(/\b(\d+)d(\d+)\b/g, '$1W$2');
}

/** Würfelart einer Angabe („8W6“ → 6, „1W4+1“ → 4); null = keine Würfel. */
function dieOf(dice: string): number | null {
  const m = /^\d+W(\d+)/.exec(dice);
  return m ? Number(m[1]) : null;
}

/**
 * Würfel je Grad über einem Grad aus dem Höhergrad-Absatz, nur wenn Schaden bzw. Heilung mit derselben Würfelart wie die
 * Grundwirkung steigt („Für jeden Zauberplatzgrad über dem 1. wird die Heilung um 2W8 erhöht“, „The damage increases by
 * 1d6 for each spell slot level above 2“). Andere Würfel, Ziele, Dauer usw. → null.
 */
export function slotStepOf(upgrade: string, baseDice: string): { step: number; from: number } | null {
  const die = dieOf(baseDice);
  if (die === null || upgrade.trim() === '') return null;
  const t = germanDice(upgrade);
  const found: { n: number; die: number; from: number; seg: string }[] = [];
  // Deutsch (SRD 5.2): „über dem 3. wird der Schaden um 1W6 erhöht“ – der Satz endet am nächsten Punkt.
  for (const m of t.matchAll(/über\s+dem\s+(\d+)\.\s([^.]*?)\bum\s+(\d+)W(\d+)/gi)) found.push({ from: Number(m[1]), seg: m[2]!, n: Number(m[3]), die: Number(m[4]) });
  // Deutsch (ältere Fassung): „steigt der Schaden um 1W6 für jeden Grad über dem 1.“
  for (const m of t.matchAll(/([^.]*?)\bum\s+(\d+)W(\d+)\s+(?:für\s+jeden|je)\s+(?:zauberplatz)?grad\s+über\s+dem\s+(\d+)/gi)) found.push({ seg: m[1]!, n: Number(m[2]), die: Number(m[3]), from: Number(m[4]) });
  // Englisch: „The healing increases by 2d8 for each spell slot level above 1“ (auch „slot level above 1st“).
  for (const m of t.matchAll(/([^.]*?)\bincreases?\s+by\s+(\d+)W(\d+)\s+for\s+each\s+(?:spell\s+)?slot\s+level\s+above\s+(\d+)/gi)) found.push({ seg: m[1]!, n: Number(m[2]), die: Number(m[3]), from: Number(m[4]) });
  const first = found[0];
  if (!first || first.n <= 0 || first.from < 0 || first.from > 9) return null;
  if (!/(schaden|heilung|damage|healing)/i.test(first.seg)) return null;
  if (first.die !== die) return null;
  return { step: first.n, from: first.from };
}

/**
 * Würfel je Stufe 5, 11, 17 bei einem Zaubertrick („Der Schaden wird um jeweils 1W10 erhöht, wenn du die 5. …“,
 * „The damage increases by 1d10 when you reach levels 5 …“), nur bei derselben Würfelart; Würfelwechsel → null.
 */
export function cantripStepOf(upgrade: string, baseDice: string): number | null {
  const die = dieOf(baseDice);
  if (die === null) return null;
  const t = germanDice(upgrade);
  if (!/zaubertrick-aufwertung|cantrip upgrade|when you reach level|wenn du die 5\.|5th level/i.test(t)) return null;
  const m = /\b(?:um\s+(?:jeweils\s+)?|increases?\s+by\s+)(\d+)W(\d+)\b/i.exec(t);
  if (!m || Number(m[2]) !== die || Number(m[1]) <= 0) return null;
  return Number(m[1]);
}
