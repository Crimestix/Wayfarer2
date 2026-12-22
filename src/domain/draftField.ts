/**
 * Entwurf eines Eingabefeldes, rein: was im Feld steht (`draft`), der gespeicherte Wert von außen (`value`) und ob seit
 * dem letzten Speichern wirklich getippt wurde (`dirty`). Nur Getipptes wird gespeichert – ein bloß angetipptes Feld
 * übernimmt neue Stände und schreibt nichts zurück.
 */
export interface FieldDraft {
  draft: string;
  value: string;
  dirty: boolean;
  /** Zuletzt gespeicherter Entwurf: sein Echo (ohne Leerraum am Ende) ändert das Feld nicht, während man weiterschreibt. */
  saved: string | null;
  /** Gespeicherter Wert, auf dem das Getippte aufbaut (Stand beim Tippbeginn). */
  from: string;
}

export const fieldDraft = (value: string): FieldDraft => ({ draft: value, value, dirty: false, saved: null, from: value });

/** Getippt. */
export const draftTyped = (d: FieldDraft, draft: string): FieldDraft => ({ ...d, draft, dirty: true, from: d.dirty ? d.from : d.value });

/** Neuer Wert von außen: gilt sofort, solange nichts Ungespeichertes im Feld steht. */
export function draftReceived(d: FieldDraft, value: string): FieldDraft {
  if (value === d.value) return d;
  // Das Echo des eigenen Speicherns ist nichts Neues: darauf baut das Weitergetippte auf.
  if (d.saved !== null && value.trimEnd() === d.saved.trimEnd()) return { ...d, value, from: value };
  if (d.dirty) return { ...d, value };
  return fieldDraft(value);
}

/** Entwurf zurücknehmen (Escape). */
export const draftReset = (d: FieldDraft): FieldDraft => fieldDraft(d.value);

/**
 * Speichern: `commit` ist der Text, der hinausgeht, oder null (nichts getippt, gleich geblieben, unbrauchbar). `unseen` ist
 * der Wert, der während des Tippens von außen kam und den `commit` jetzt ersetzt, ohne dass er im Feld zu sehen war.
 */
export function draftFlush(d: FieldDraft, accept?: (value: string) => boolean): { next: FieldDraft; commit: string | null; unseen: string | null } {
  if (!d.dirty) return { next: d, commit: null, unseen: null };
  if (d.draft === d.value) return { next: { ...d, dirty: false }, commit: null, unseen: null };
  if (accept && !accept(d.draft)) return { next: draftReset(d), commit: null, unseen: null };
  return { next: { ...d, dirty: false, saved: d.draft }, commit: d.draft, unseen: d.value !== d.from ? d.value : null };
}
