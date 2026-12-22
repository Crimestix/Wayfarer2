/**
 * Änderungen als Entwurf über den Einträgen einer Figur (Aufstieg: erst beim Weitergehen geschrieben) und Änderungen
 * wieder zurücknehmen (Klassenwechsel: „Rückgängig“). Rein.
 */
import { sameJson, type CharEntries, type Json } from './charDoc';
import type { CharChanges } from './sheet';

const valueAt = (e: CharEntries, path: string): Json => e[path]?.v ?? null;

/** Einträge, wie sie mit den Änderungen aussähen (nur zum Anzeigen und Rechnen, nie zum Speichern). */
export function withChanges(e: CharEntries, changes: CharChanges): CharEntries {
  const paths = Object.keys(changes);
  if (!paths.length) return e;
  const out: CharEntries = { ...e };
  for (const path of paths) out[path] = { v: changes[path] ?? null, s: e[path]?.s ?? { at: 0, n: 0, by: '' } };
  return out;
}

/** Entwurf um Änderungen ergänzen; was dem gespeicherten Stand gleicht, fällt heraus. */
export function mergeDraft(e: CharEntries, draft: CharChanges, changes: CharChanges): CharChanges {
  const out: CharChanges = {};
  for (const [path, v] of Object.entries({ ...draft, ...changes })) if (!sameJson(valueAt(e, path), v)) out[path] = v;
  return out;
}

/** Änderungen, die genau diese Änderungen zurücknehmen (`e` = Stand davor). */
export function revertChanges(e: CharEntries, changes: CharChanges): CharChanges {
  const out: CharChanges = {};
  for (const [path, v] of Object.entries(changes)) if (!sameJson(valueAt(e, path), v)) out[path] = valueAt(e, path);
  return out;
}
