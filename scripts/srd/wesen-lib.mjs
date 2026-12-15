// Kleine Helfer für die Umsetzung der Wesen (Bestiarium) aus dem deutschen SRD 5.2.1.
// Nur Node-Bordmittel. Wird nur beim Erzeugen des Datenstands benutzt, nie von der App.

import { writeFileSync } from 'node:fs';

/** Wie `srdSlug` in src/domain/srdFormat.ts (muss gleich bleiben). */
export function srdSlug(nameEn) {
  return nameEn
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const SOFT_HYPHEN = '­';

/**
 * Bereinigt eine Zeile aus `pdftotext -enc UTF-8`: Silbentrennung (weiches Trennzeichen mit Leerzeichen dahinter),
 * Trennstriche vor großgeschriebenem Wortteil („ZerfetzenAngriffe“ → „Zerfetzen-Angriffe“), doppelte Leerzeichen.
 * Gibt die Zahl der Reparaturen über `fix` zurück.
 */
export function cleanText(s, fix = { soft: 0, camel: 0 }) {
  let t = s.replace(/­\s*([a-zäöüß])/g, (_, c) => (fix.soft++, c));
  t = t.replace(/­\s*([A-ZÄÖÜ])/g, (_, c) => (fix.soft++, `-${c}`));
  t = t.replace(/­/g, () => (fix.soft++, ''));
  // Kleinbuchstabe direkt vor Großbuchstabe + Kleinbuchstabe mitten im Wort: weggefallener Trennstrich.
  t = t.replace(/([a-zäöüß]{2})([A-ZÄÖÜ][a-zäöüß])/g, (_, a, b) => (fix.camel++, `${a}-${b}`));
  return t.replace(/[ \t]+/g, ' ').trim();
}

/** Zahl wie gedruckt: „−1“ (Minuszeichen), „+5“, „5.900“ (Tausenderpunkt). */
export function num(s) {
  const t = String(s).replace(/[−–]/g, '-').replace(/\./g, '').replace(/^\+/, '');
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Error(`keine Zahl: „${s}“`);
  return n;
}

/** Schreibt eine Datei des Datenstands: JSON mit Einrückung 1, LF, ohne BOM, mit Zeilenende. */
export function writeSrdFile(path, category, entries) {
  const file = { format: 1, source: 'srd-5.2.1', lang: 'de', category, entries };
  writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`, 'utf8');
}

/** Sortierung laut Vertrag: parent, dann order, dann id. */
export function sortEntries(entries) {
  return entries.sort((a, b) => (a.parent < b.parent ? -1 : a.parent > b.parent ? 1 : a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
}
