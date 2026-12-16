// Helfer für die Umsetzung von Regeln, Zuständen, Spezies, Hintergründen und Talenten aus dem deutschen SRD 5.2.1.
// Nur Node-Bordmittel. Läuft nur beim Erzeugen des Datenstands (Entwicklerrechner), nie in der App.
//
// Eingabe: das deutsche PDF (DE_SRD_CC_v5.2.1.pdf). pdftotext (xpdf oder poppler) muss im PATH liegen; das Skript
// ruft es zweimal auf: ohne Schalter (ein Absatz je Zeile, Spalten in Lesereihenfolge) und mit `-raw` (nur, um
// Trennstriche am Zeilenende wiederzufinden, die die erste Fassung verschluckt).

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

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

export const srdId = (space, ...slugs) => `srd-5.2.1:${space}:${slugs.join('/')}`;

/** Liest Argumente `--name wert`. */
export function args(argv = process.argv.slice(2)) {
  const out = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1];
  return out;
}

/** Text eines PDFs über pdftotext (`mode` = [] oder ['-raw']); eine .txt-Datei wird unverändert gelesen. */
export function pdfText(src, mode) {
  if (!src || !existsSync(src)) throw new Error(`Quelle fehlt: ${src ?? '(kein Pfad)'}`);
  if (!src.toLowerCase().endsWith('.pdf')) return readFileSync(src, 'utf8');
  return execFileSync('pdftotext', ['-enc', 'UTF-8', ...mode, src, '-'], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
}

// ------------------------------------------------------------------ Text säubern

const FOOTER = /^(?:\d{1,3}|Systemreferenzdokument 5\.2\.1|\d{1,3} Systemreferenzdokument 5\.2\.1|Systemreferenzdokument 5\.2\.1 \d{1,3})$/;
const LINK_WORDS = new Set(['und', 'oder', 'bzw.', 'sowie', 'bis', 'als']);

/**
 * Trennstriche am Zeilenende aus dem `-raw`-Text: „Intelligenz-⏎und“ wird in der Absatzfassung zu „Intelligenzund“,
 * „Löschen-⏎Effekt“ zu „LöschenEffekt“. Ergebnis: Karte „verklebt“ → „richtig“.
 */
export function hyphenRepairs(raw) {
  const lines = raw.replace(/\r/g, '').split('\n');
  const words = new Set(raw.split(/[^\p{L}\p{N}-]+/u));
  const map = new Map();
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = /(\p{L}[\p{L}\p{N}]*)-$/u.exec(lines[i].trimEnd());
    const b = /^(\p{L}[\p{L}.]*)/u.exec(lines[i + 1].trimStart());
    if (!a || !b) continue;
    const w2 = b[1].replace(/\.$/, '') === 'bzw' ? 'bzw.' : b[1].replace(/\.$/, '');
    const glued = a[1] + w2.replace(/\.$/, '');
    if (words.has(glued)) continue;
    map.set(glued, LINK_WORDS.has(w2) ? `${a[1]}- ${w2.replace(/\.$/, '')}` : `${a[1]}-${w2}`);
  }
  return map;
}

/** Säubert einen Absatz: Silbentrennung, Sonderzeichen, Anführungszeichen, Leerzeichen. */
export function clean(s, repairs) {
  let t = s
    .replace(/­\s?/g, '')
    .replace(/​/g, '')
    .replace(/‑ (?=[a-zäöüß])/g, '')
    .replace(/‑ /g, '-')
    .replace(/‑/g, '-')
    .replace(/ /g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
  // „Kampf “ → „Kampf“ (Leerzeichen vor dem schließenden Anführungszeichen)
  t = t.replace(/„([^„“]*?) “/g, '„$1“');
  if (repairs) t = t.replace(/[\p{L}\p{N}]+/gu, (w) => repairs.get(w) ?? w);
  return t;
}

/** Seiten der Absatzfassung (Index 0 = Seite 1), jede als Liste von Zeilen ohne Fußzeile. */
export function pages(plain) {
  return plain
    .replace(/\r/g, '')
    .split('\f')
    .map((p) => p.split('\n').map((l) => l.trimEnd()).filter((l) => !FOOTER.test(l.trim())));
}

const ENDS = /[.!?:“)\]"…]$/;

/**
 * Zeilen der Seiten `from`–`to` (gedruckte Seitenzahlen, einschließlich) als Absätze: Zeilen, die mitten im Satz
 * umbrechen (lang, ohne Satzende), werden mit der nächsten verbunden; Leerzeilen bleiben als '' erhalten.
 * Nie verbunden wird mit einer Zeile aus `stop` (bekannte Überschriften), mit Platzhaltern und Aufzählungen.
 * Eine Zeile, die mit \u0003 beginnt (Ausbesserung in rest-tables.mjs), bleibt ein eigener Absatz (Formeln, Kopfzeilen).
 * Jede Zeile: { t, page, joined, own? } – `joined`, wenn mehrere Zeilen verbunden wurden.
 */
export function lines(pageList, from, to, repairs, stop = new Set()) {
  const out = [];
  for (let p = from; p <= to; p++) for (const l of pageList[p - 1] ?? []) out.push({ t: l, page: p });
  const res = [];
  for (let i = 0; i < out.length; i++) {
    let { t, page } = out[i];
    let joined = false;
    if (t.trim() === '') {
      res.push({ t: '', page, joined });
      continue;
    }
    // weiterverbinden, solange die Zeile lang ist und nicht mit einem Satzzeichen endet
    if (t.startsWith('\u0003')) {
      res.push({ t: clean(t.slice(1), repairs), page, joined, own: true });
      continue;
    }
    while (t.trim().length >= 58 && !ENDS.test(t.trim()) && !/^[•\u0001]/.test(t.trim()) && i + 1 < out.length) {
      let j = i + 1;
      while (j < out.length && out[j].t.trim() === '') j++;
      if (j >= out.length) break;
      const next = out[j].t.trim();
      if (next.startsWith('\u0001') || next.startsWith('\u0003') || stop.has(clean(next))) break;
      if (/^[•\d]/.test(next) && /^(?:•|\d+\.\s)/.test(next)) break;
      const tt = t.trimEnd();
      if (/[­‑]$/.test(tt)) t = tt.slice(0, -1) + next;
      else if (/-$/.test(tt)) t = LINK_WORDS.has(next.split(' ')[0]) ? `${tt} ${next}` : tt + next;
      else t = `${tt} ${next}`;
      joined = true;
      i = j;
    }
    res.push({ t: t.startsWith('\u0001') ? t : clean(t, repairs), page, joined });
  }
  return res;
}

// ------------------------------------------------------------------ Inline: Label und Verweise

/** Fettes Label am Absatzanfang („Waffen an- und ablegen: …“). Gibt [label, rest] oder null. */
export function splitLabel(t) {
  const m = /^((?:„[^“]{1,40}“|[A-ZÄÖÜ0-9][^:.!?;]{0,58}?)):\s+(?=\S)/.exec(t);
  if (!m) return null;
  const label = m[1];
  if (label.split(' ').length > 8) return null;
  if (/^(?:Beispiel|Hinweis)$/.test(label) === false && /\b(?:du|dein|deine|ist|sind|wird|kannst|hast)\b/.test(label)) return null;
  return [label, t.slice(m[0].length)];
}

/**
 * Teilt einen zusammengezogenen Absatz an Labels, die nach einem Satzende stehen („… Metern. Elfische Abstammung:
 * Du bist …“). Nur für Labels aus `known` (Namen, die an anderer Stelle schon als Label oder Merkmal stehen).
 */
export function splitAtKnownLabels(t, known) {
  if (!known || known.size === 0) return [t];
  const parts = [];
  let rest = t;
  for (;;) {
    let best = -1;
    let bestLabel = '';
    for (const label of known) {
      const re = new RegExp(`(?<=[.:!?“)] )${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: `, 'g');
      const m = re.exec(rest);
      if (m && m.index > 0 && (best < 0 || m.index < best)) {
        best = m.index;
        bestLabel = label;
      }
    }
    if (best < 0 || !bestLabel) break;
    parts.push(rest.slice(0, best).trim());
    rest = rest.slice(best);
  }
  parts.push(rest.trim());
  return parts.filter(Boolean);
}

/**
 * Verweise im Text: `resolve(name, context)` gibt eine Kennung oder null. Erkannt werden „Name“ in Anführungszeichen
 * und Zustandsnamen nach „Zustand/Zustände/Zustands“. Rückgabe: SrdInline[].
 */
export function inlineRefs(text, resolveQuoted, conditionIds) {
  const out = [];
  const re = /„([^„“]{1,60})“|(\bZustand(?:s|es)?|\bZustände[n]?) ([A-ZÄÖÜ][a-zäöüß]+)(?: und ([A-ZÄÖÜ][a-zäöüß]+))?/g;
  let last = 0;
  let m;
  const push = (s) => {
    if (!s) return;
    if (typeof out[out.length - 1] === 'string') out[out.length - 1] += s;
    else out.push(s);
  };
  while ((m = re.exec(text))) {
    if (m[1] !== undefined) {
      const id = resolveQuoted(m[1], text.slice(Math.max(0, m.index - 80), m.index + m[0].length + 80));
      if (!id) continue;
      push(text.slice(last, m.index) + '„');
      out.push({ type: 'ref', id, text: m[1] });
      push('“');
      last = m.index + m[0].length;
    } else {
      const a = conditionIds.get(m[3]);
      if (!a) continue;
      const b = m[4] ? conditionIds.get(m[4]) : null;
      push(text.slice(last, m.index) + m[2] + ' ');
      out.push({ type: 'ref', id: a, text: m[3] });
      if (m[4]) {
        push(' und ');
        if (b) out.push({ type: 'ref', id: b, text: m[4] });
        else push(m[4]);
      }
      last = m.index + m[0].length;
    }
  }
  push(text.slice(last));
  return out.filter((x) => x !== '');
}

// ------------------------------------------------------------------ Schreiben

/** Sortierung laut Vertrag: parent, dann order, dann id. */
export function sortEntries(entries) {
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return entries.sort((a, b) => cmp(a.parent, b.parent) || a.order - b.order || cmp(a.id, b.id));
}

/** Schreibt eine Datei des Datenstands: JSON mit Einrückung 1, LF, ohne BOM, mit Zeilenende. */
export function writeSrdFile(path, category, entries) {
  const file = { format: 2, source: 'srd-5.2.1', lang: 'de', category, entries: sortEntries(entries) };
  writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`, 'utf8');
}

// ------------------------------------------------------------------ Tabellen aus der Layout-Fassung

/** Abschnitte einer Zeile, getrennt durch mindestens zwei Leerzeichen: [{ x, t }]. */
function segments(line, from = 0, to = Infinity) {
  const out = [];
  const re = /\S+(?: \S+)*/g;
  let m;
  while ((m = re.exec(line))) {
    const x = m.index;
    const end = x + m[0].length;
    if (end <= from || x >= to) continue;
    // an den Bereichsgrenzen abschneiden
    const s = Math.max(x, from);
    const e = Math.min(end, to);
    const t = line.slice(s, e).trim();
    if (t) out.push({ x: s, end: e, t });
  }
  return out;
}

/** Spalte, an der auf einer Layout-Seite die rechte Textspalte beginnt. */
export function gutter(pageLines) {
  let best = 0;
  let at = 60;
  for (let x = 40; x <= 90; x++) {
    let n = 0;
    for (const l of pageLines) if (l.length > x && l[x] !== ' ' && l[x - 1] === ' ' && l[x - 2] === ' ') n++;
    if (n > best) {
      best = n;
      at = x;
    }
  }
  return at;
}

/**
 * Liest eine Tabelle aus einer Seite der Layout-Fassung. `spec`: { title, n (Zeilen ohne Kopf), headLines?, full?,
 * nth? (wievielter Treffer des Titels), cols? (Spaltenanzahl, wenn der Kopf anders gesetzt ist) }.
 * Ergebnis: { head: string[], rows: string[][] } oder { error }.
 */
export function layoutTable(pageText, spec) {
  const ls = pageText.split('\n').map((l) => l.replace(/\s+$/, ''));
  const g = gutter(ls);
  let hit = -1;
  let x0 = 0;
  let count = 0;
  for (let i = 0; i < ls.length; i++) {
    const j = ls[i].indexOf(spec.title);
    if (j < 0) continue;
    const before = ls[i].slice(0, j);
    const after = ls[i].slice(j + spec.title.length);
    if (!(before.trim() === '' || / {2}$/.test(before)) || !(after === '' || /^ {2}/.test(after))) continue;
    if (count++ === (spec.nth ?? 0)) {
      hit = i;
      x0 = j;
      break;
    }
  }
  if (hit < 0) return { error: `Titel „${spec.title}“ nicht gefunden` };
  const left = spec.full ? 0 : x0 >= g - 4 ? g - 2 : 0;
  const right = spec.full ? Infinity : x0 >= g - 4 ? Infinity : g - 1;
  const seg = (i) => segments(ls[i], left, right);
  let i = hit + 1;
  while (i < ls.length && seg(i).length === 0) i++;
  // Kopf: Abschnitte der Kopfzeilen nach x zusammenfassen
  const headSegs = [];
  const headAt = i;
  for (let k = 0; k < (spec.headLines ?? 1); k++, i++) {
    while (i < ls.length && seg(i).length === 0) i++;
    for (const s of seg(i)) {
      const c = headSegs.find((h) => s.x < h.end + 1 && s.end > h.x - 1);
      if (c) {
        c.t = `${c.t} ${s.t}`;
        c.x = Math.min(c.x, s.x);
        c.end = Math.max(c.end, s.end);
      } else headSegs.push({ ...s });
    }
  }
  headSegs.sort((p, q) => p.x - q.x);
  // Kopf von Hand (Namen in der ersten Kopfzeile gesucht), wenn der Satz die Spalten nur mit einem Leerzeichen trennt
  if (spec.head) {
    const hl = ls[headAt];
    let from = 0;
    headSegs.length = 0;
    for (const name of spec.head) {
      const x = hl.indexOf(name.split(' ')[0], from);
      if (x < 0) return { error: `„${spec.title}“: Kopf „${name}“ nicht gefunden` };
      headSegs.push({ x, end: x + name.length, t: name });
      from = x + 1;
    }
  }
  const xs = headSegs.map((h) => h.x);
  // Abschnitte an Spaltenanfängen teilen, wenn dort ein Leerzeichen davor steht
  const splitSeg = (line, ss) =>
    ss.flatMap((s) => {
      const parts = [];
      let start = s.x;
      for (const x of xs) if (x > start + 1 && x < s.end && line[x - 1] === ' ' && line[x] !== ' ') {
        parts.push({ x: start, end: x - 1, t: line.slice(start, x - 1).trim() });
        start = x;
      }
      parts.push({ x: start, end: s.end, t: line.slice(start, s.end).trim() });
      return parts.filter((q) => q.t);
    });
  const colOf = (s) => {
    let c = 0;
    for (let k = 0; k < xs.length; k++) if (s.x >= xs[k] - 2) c = k;
    return c;
  };
  const rows = [];
  let blank = 0;
  for (; i < ls.length && rows.length <= spec.n; i++) {
    const ss = splitSeg(ls[i], seg(i));
    if (ss.length === 0) {
      if (++blank > 3) break;
      continue;
    }
    blank = 0;
    // Fließtext über die Spaltengrenze → Ende
    if (ss.length === 1 && xs.length > 1 && ss[0].x < xs[1] - 2 && ss[0].end > xs[1] + 2 && ss[0].t.split(' ').length > 6) break;
    const first = ss.find((s) => colOf(s) === 0);
    const cont = !first || /^[a-zäöüß(]/.test(first.t) || /[-‑­]$/.test(rows[rows.length - 1]?.[0] ?? '');
    if (!cont || rows.length === 0) {
      if (rows.length === spec.n) break;
      rows.push(xs.map(() => ''));
    }
    const row = rows[rows.length - 1];
    for (const s of ss) {
      const c = colOf(s);
      const prev = row[c];
      row[c] = !prev ? s.t : /[-‑­]$/.test(prev) ? prev.replace(/[‑­]$/, '') + s.t : `${prev} ${s.t}`;
    }
  }
  // erste Zelle, die mit der zweiten verschmolzen ist („Stärke Körperliche Kraft“)
  if (spec.first) {
    const re = new RegExp(spec.first);
    for (const row of rows) {
      const m = re.exec(row[0]);
      if (m && m[2]) {
        row[0] = m[1];
        row[1] = row[1] ? `${m[2]} ${row[1]}` : m[2];
      }
    }
  }
  const head = headSegs.map((h) => h.t);
  if (rows.length !== spec.n) return { error: `„${spec.title}“: ${rows.length} statt ${spec.n} Zeilen`, head, rows };
  return { head, rows };
}
