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
  const file = { format: 2, source: 'srd-5.2.1', lang: 'de', category, entries };
  writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`, 'utf8');
}

/** Sortierung laut Vertrag: parent, dann order, dann id. */
export function sortEntries(entries) {
  return entries.sort((a, b) => (a.parent < b.parent ? -1 : a.parent > b.parent ? 1 : a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
}

/** Zustände klein im Fließtext eines Wertekastens („ist gepackt“, „eine bezauberte Kreatur“) → Kennung (Endung egal). */
export const CONDITION_WORDS = {
  blind: 'blinded', bezaubert: 'charmed', taub: 'deafened', verängstigt: 'frightened', gepackt: 'grappled',
  kampfunfähig: 'incapacitated', unsichtbar: 'invisible', gelähmt: 'paralyzed', versteinert: 'petrified',
  vergiftet: 'poisoned', liegend: 'prone', festgesetzt: 'restrained', betäubt: 'stunned', bewusstlos: 'unconscious',
};
const CONDITION_RE = new RegExp(`(?<![\\p{L}])(${Object.keys(CONDITION_WORDS).join('|')})(?:e|en|er|es|em)?(?![\\p{L}])`, 'gu');

/**
 * Verweise im Fließtext eines Wertekastens wie im Buch: Zustände (klein geschrieben, mit Endung) und Zauber, die hinter
 * „Zauber“/„Zaubers“ genannt sind („wirkt den Zauber Gegenzauber oder Schild“). `spells`: Name (klein) → Kennung,
 * null = keine Zauber-Verweise. Liefert Texte und `ref`-Stücke; nur reiner Text wird angefasst.
 */
export function linkStatblockText(text, spells) {
  const hits = [];
  for (const m of text.matchAll(CONDITION_RE)) hits.push({ at: m.index, end: m.index + m[0].length, id: `srd-5.2.1:conditions:${CONDITION_WORDS[m[1]]}` });
  if (spells) {
    const names = [...spells.keys()].sort((a, b) => b.length - a.length);
    const lower = text.toLowerCase();
    const spellAt = (pos) => {
      for (const n of names) {
        if (!lower.startsWith(n, pos)) continue;
        const next = text[pos + n.length];
        if (next !== undefined && /[\p{L}\p{N}]/u.test(next)) continue;
        return n;
      }
      return null;
    };
    for (const m of text.matchAll(/(?<![\p{L}])Zaubers? /gu)) {
      let pos = m.index + m[0].length;
      for (;;) {
        const n = spellAt(pos);
        if (!n) break;
        hits.push({ at: pos, end: pos + n.length, id: spells.get(n) });
        pos += n.length;
        const more = /^(?: oder | und |, )/.exec(text.slice(pos));
        if (!more) break;
        pos += more[0].length;
      }
    }
  }
  hits.sort((a, b) => a.at - b.at);
  const out = [];
  let last = 0;
  for (const h of hits) {
    if (h.at < last) continue;
    if (h.at > last) out.push(text.slice(last, h.at));
    out.push({ type: 'ref', id: h.id, text: text.slice(h.at, h.end) });
    last = h.end;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
