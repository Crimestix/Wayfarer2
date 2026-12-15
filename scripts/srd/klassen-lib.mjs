// Hilfen für den Klassen-Umsetzer (scripts/srd/klassen.mjs): Text aus pdftotext laden, Seitenköpfe entfernen,
// Zeilen zu Absätzen fügen, Silbentrennung reparieren, kleines neutrales Dokument (SrdBlock) bauen.
// Nur Node-Bordmittel. Läuft nur auf dem Rechner des Entwicklers (braucht pdftotext).

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Wie srdSlug in src/domain/srdFormat.ts (muss gleich bleiben). */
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

export const SRC = 'srd-5.2.1';
export const srdId = (space, ...slugs) => `${SRC}:${space}:${slugs.join('/')}`;

/** pdftotext (xpdf oder poppler) mit UTF-8; Modus 'raw' oder 'plain'. */
export function pdfText(pdf, mode, pdftotext = process.env.PDFTOTEXT || 'pdftotext') {
  const dir = mkdtempSync(join(tmpdir(), 'srd-klassen-'));
  const out = join(dir, `${mode}.txt`);
  const args = ['-enc', 'UTF-8', ...(mode === 'raw' ? ['-raw'] : []), pdf, out];
  execFileSync(pdftotext, args, { stdio: ['ignore', 'ignore', 'ignore'] });
  return readFileSync(out, 'utf8');
}

/**
 * Zeilen mit Seitenzahl; Seitenkopf („Systemreferenzdokument 5.2.1“ + Seitenzahl) entfällt.
 * @returns {{ t: string, page: number }[]}
 */
export function pageLines(text, headerRe) {
  const out = [];
  text.split('\f').forEach((pg, i) => {
    const lines = pg.split(/\r?\n/);
    let k = 0;
    while (k < lines.length && lines[k].trim() === '') k++;
    if (headerRe.test(lines[k] ?? '') && /^\d+$/.test((lines[k + 1] ?? '').trim())) k += 2;
    for (; k < lines.length; k++) {
      const t = lines[k].replace(/\s+$/, '');
      if (t.trim() === '') continue;
      out.push({ t: t.trim().normalize('NFC'), page: i + 1 });
    }
  });
  return out;
}

const CONJ = new Set(['und', 'oder', 'sowie', 'bzw.', 'bis', 'plus', 'als', 'noch', 'wie', 'and', 'or']);

/** Fügt zwei Zeilen eines Absatzes zusammen (Silbentrennung, weiche Trennstriche, Ergänzungsstriche). */
export function joinLines(a, b) {
  if (a === '') return b;
  if (a.endsWith('­')) return a.slice(0, -1) + b;
  if (a.endsWith('‑')) return /^[a-zäöüß]/.test(b) ? a.slice(0, -1) + b : a.slice(0, -1) + '-' + b;
  if (/[A-Za-zÄÖÜäöüß0-9]-$/.test(a)) {
    const w = b.split(/\s/)[0];
    if (CONJ.has(w) || w === ',') return a + ' ' + b;
    if (/^[a-zäöüß]/.test(b)) return a.slice(0, -1) + b;
    return a + b;
  }
  if (a.endsWith('/')) return a + b;
  return a + ' ' + b;
}

/** Reste der Satzsetzung bereinigen. */
export function tidy(s) {
  return s
    .replace(/­/g, '')
    .replace(/‑/g, '-')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ([,.;:!?)])/g, '$1')
    .replace(/\( /g, '(')
    .replace(/\.\.\.$/, '…')
    .trim();
}

/** Schlüssel für den Abgleich mit dem Fließtext-Auszug: nur Buchstaben/Ziffern, die ersten n. */
export const letterKey = (s, n = 24) => s.replace(/[^A-Za-zÄÖÜäöüß0-9]/g, '').slice(0, n);

/**
 * Absatzanfänge laut pdftotext-Normalmodus (dort steht jeder Absatz in einer Zeile). Dient als Orakel, ob nach
 * einem Satzende in der Roh-Ausgabe ein neuer Absatz beginnt.
 */
export function plainOracle(plain) {
  const starts = new Set();
  const whole = new Set();
  for (const line of plain.normalize('NFC').split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    starts.add(letterKey(t));
    whole.add(t.replace(/\s+/g, ''));
  }
  return { starts, whole };
}

const TERMINAL = /[.!?:“”")…]$/;
/** Einzeilige Angaben vor dem Text einer Option (enden ohne Satzzeichen). */
const FIELD_LINE = /^(Voraussetzung|Voraussetzungen|Kosten|Prerequisite|Cost):/;
const BULLET = /^[•●▪]\s*/;

/**
 * Baut aus Rohzeilen ein Textdokument. Elemente von `items` sind Zeilen (string) oder fertige Bausteine
 * ({ block: SrdBlock }). Optionen: `oracle`, `isHeading(line, prevLine, i)` → Stufe 3/4 oder 0, `label` (fett).
 */
export function buildBlocks(items, { oracle, isHeading = () => 0, labels = true, inline = (s) => [s] } = {}) {
  /** @type {any[]} */
  const blocks = [];
  let para = null; // { kind:'p'|'li', text }
  let list = null;
  const flush = () => {
    if (!para) return;
    const text = tidy(para.text);
    if (text) {
      const c = labels ? labelled(text, inline) : inline(text);
      if (para.kind === 'li') {
        if (!list) {
          list = { type: 'ul', items: [] };
          blocks.push(list);
        }
        list.items.push([{ type: 'p', c }]);
      } else {
        list = null;
        blocks.push({ type: 'p', c });
      }
    }
    para = null;
  };
  const lines = items;
  for (let i = 0; i < lines.length; i++) {
    const it = lines[i];
    if (typeof it !== 'string') {
      flush();
      list = null;
      blocks.push(it.block);
      continue;
    }
    const prev = typeof lines[i - 1] === 'string' ? lines[i - 1] : null;
    const h = isHeading(it, prev, i, lines);
    if (h) {
      flush();
      list = null;
      blocks.push({ type: 'h', level: h, c: [tidy(it)] });
      continue;
    }
    if (BULLET.test(it)) {
      flush();
      para = { kind: 'li', text: it.replace(BULLET, '') };
      continue;
    }
    // Listenpunkte enden oft ohne Satzzeichen („… mit der Eigenschaft Leicht“); beginnt der Fließtext-Auszug hier einen
    // Absatz (z. B. nach einer Tabelle, die die Spalte unterbricht), endet der Listenpunkt.
    if (para && para.kind === 'li' && !TERMINAL.test(para.text) && /^[A-ZÄÖÜ]/.test(it) && startsParagraph(lines, i, oracle)) {
      flush();
      list = null;
    }
    // Satzende (oder eine Kopfzeile wie „Voraussetzung: …“), und der Fließtext-Auszug beginnt hier einen Absatz
    if (para && (TERMINAL.test(para.text) || FIELD_LINE.test(para.text)) && startsParagraph(lines, i, oracle)) {
      flush();
      list = null;
    }
    if (!para) para = { kind: 'p', text: it };
    else para.text = joinLines(para.text, it);
  }
  flush();
  return blocks;
}

function startsParagraph(lines, i, oracle) {
  if (!oracle) return false;
  let s = '';
  for (let k = i; k < lines.length && typeof lines[k] === 'string' && s.length < 40; k++) s += lines[k];
  return oracle.starts.has(letterKey(s));
}

const NOT_LABEL_START = new Set(
  'Du Wenn Als Solange Wann Diese Dieser Dieses Ein Eine Einer Sie Es Er Jede Jeder Außerdem Falls Sobald Nachdem Bei Für Um Während Nach Zudem Dabei Damit Hierzu Folgende Wähle Beispiel Einmal'.split(' '),
);

/** „Bezeichnung: Text“ am Absatzanfang → fette Bezeichnung (so setzt das PDF solche Absätze). */
export function labelled(text, inline = (s) => [s]) {
  const k = /^([A-ZÄÖÜ][\wäöüßÄÖÜ -]{1,40} \(Kosten: [^)]+\)):\s+(.*)$/su.exec(text);
  if (k) return [{ type: 'b', text: `${k[1]}:` }, ' ', ...inline(k[2])];
  const m = /^([A-ZÄÖÜ0-9][^:!?„“()]{0,58}?):\s+(.*)$/s.exec(text);
  if (m && !/[.] /.test(m[1].replace(/\d\. /g, ''))) {
    const label = m[1];
    const words = label.split(/\s+/);
    if (words.length <= 7 && !NOT_LABEL_START.has(words[0]) && !/\b(du|dich|dir|dein\w*)\b/.test(label)) {
      return [{ type: 'b', text: `${label}:` }, ' ', ...inline(m[2])];
    }
  }
  return inline(text);
}

/** Inline-Liste aufräumen: leere Texte weg, benachbarte Texte verbinden. */
export function compactInline(c) {
  const out = [];
  for (const x of c) {
    if (typeof x === 'string') {
      if (x === '') continue;
      if (typeof out[out.length - 1] === 'string') out[out.length - 1] += x;
      else out.push(x);
    } else out.push(x);
  }
  return out;
}

/** Sortierung wie vom Vertrag verlangt: parent, order, id. */
export function sortEntries(entries) {
  return [...entries].sort((a, b) => (a.parent < b.parent ? -1 : a.parent > b.parent ? 1 : a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
}
