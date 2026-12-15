// Helfer für die Umsetzung von Ausrüstung und magischen Gegenständen aus dem deutschen SRD 5.2.1.
// Nur Node-Bordmittel. Läuft nur beim Erzeugen des Datenstands (Entwicklerrechner), nie in der App.
//
// Eingabe: Text aus `pdftotext -enc UTF-8 -raw DE_SRD_CC_v5.2.1.pdf <datei>` (Seiten durch \f getrennt).
// Wird statt einer Textdatei das PDF selbst angegeben, ruft das Skript pdftotext auf (muss im PATH liegen).

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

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

// ------------------------------------------------------------------ Eingabe lesen

/** Liest Argumente `--name wert`. */
export function args(argv = process.argv.slice(2)) {
  const out = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1];
  return out;
}

/**
 * Text des deutschen PDFs in zwei Fassungen: `raw` (Lesereihenfolge) und `layout` (Lage auf der Seite – liefert
 * Absatzanfänge über Einzug und Leerzeilen). Entweder `--pdf <DE_SRD_CC_v5.2.1.pdf>` (ruft pdftotext auf) oder
 * `--de <raw.txt> --de-layout <layout.txt>` (beide mit `pdftotext -enc UTF-8 -raw|-layout` erzeugt).
 */
export function readDe(a) {
  if (a.pdf) {
    if (!existsSync(a.pdf)) throw new Error(`PDF fehlt: ${a.pdf}`);
    const run = (mode) => execFileSync('pdftotext', ['-enc', 'UTF-8', mode, a.pdf, '-'], { encoding: 'utf8', maxBuffer: 64 << 20 });
    return { raw: run('-raw'), layout: run('-layout') };
  }
  for (const k of ['de', 'de-layout']) if (!a[k] || !existsSync(a[k])) throw new Error(`Eingabe fehlt: --${k} (oder --pdf)`);
  return { raw: readFileSync(a.de, 'utf8'), layout: readFileSync(a['de-layout'], 'utf8') };
}

/** Schlüssel einer Zeile zum Vergleich zwischen raw und layout (ohne Leerraum und Trennzeichen). */
const lineKey = (s) => s.replace(/[\s­‑\-‑]/g, '').slice(0, 28);

/**
 * Absatzanfänge aus der layout-Fassung: je Seite die Schlüssel der Zeilen, die eingerückt sind oder (auf Seiten ohne
 * doppelte Zeilenabstände) nach einer Leerzeile ihrer Spalte stehen.
 */
export function paragraphStarts(layout, from, to) {
  const pages = layout.replace(/\r/g, '').split('\f');
  const out = new Map();
  for (let p = from; p <= to; p++) {
    const lines = (pages[p - 1] ?? '').split('\n');
    // Spalten trennen: rechter Teil beginnt nach einer Lücke von mindestens 3 Leerzeichen ab Stelle 35.
    const segs = lines.map((l) => {
      const m = /^(.*?\S)?(\s{3,})(\S.*)$/.exec(l);
      if (m && m[1] && m[1].length + m[2].length >= 35) return [{ x: 0, t: m[1] }, { x: m[1].length + m[2].length, t: m[3] }];
      const lead = /^\s*/.exec(l)[0].length;
      if (l.trim() === '') return [null, null];
      return lead >= 35 ? [null, { x: lead, t: l.trim() }] : [{ x: lead, t: l.trim() }, null];
    });
    const xs = segs.map((s) => s[1]?.x).filter((x) => x !== undefined);
    const base1 = mode(xs);
    const keys = new Set();
    for (const col of [0, 1]) {
      const base = col === 0 ? 0 : base1;
      const seq = segs.map((s) => s[col]);
      const texts = seq.filter(Boolean).length;
      const blanksAfter = seq.filter((s, i) => s && !seq[i + 1]).length;
      const useBlanks = texts > 0 && blanksAfter / texts < 0.5;
      let seen = false;
      seq.forEach((s, i) => {
        if (!s) return;
        const indented = s.x - base >= 2 && s.x - base <= 6;
        const afterBlank = useBlanks && seen && !seq[i - 1];
        if (indented || afterBlank) keys.add(lineKey(s.t));
        seen = true;
      });
    }
    out.set(p, keys);
  }
  return out;
}

function mode(xs) {
  const c = new Map();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  let best = 60;
  let n = 0;
  for (const [x, k] of c) if (k > n) [best, n] = [x, k];
  return best;
}

/** Ist die raw-Zeile der Anfang eines Absatzes (laut layout)? */
export const isStart = (starts, line) => {
  const k = lineKey(line.t);
  return k.length >= 6 && (starts.get(line.page)?.has(k) ?? false);
};

/** 5e-bits-Daten (2024, englisch), nur zum Gegenprüfen von Namen und Werten. Fehlt die Datei: null. */
export function readBits(dir, file) {
  if (!dir) return null;
  const p = join(dir, file);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

/**
 * Zeilen der Seiten `from`–`to` (Seitenzahl wie gedruckt = Stelle im PDF), ohne Kopfzeile
 * („Systemreferenzdokument 5.2.1“ + Seitenzahl). Jede Zeile: { t, page }.
 */
export function pageLines(text, from, to) {
  const pages = text.replace(/\r/g, '').split('\f');
  const out = [];
  for (let p = from; p <= to; p++) {
    const lines = (pages[p - 1] ?? '').split('\n');
    let i = 0;
    while (i < lines.length && lines[i].trim() === '') i++;
    if (lines[i]?.trim() === 'Systemreferenzdokument 5.2.1') i++;
    if (lines[i]?.trim() === String(p)) i++;
    for (; i < lines.length; i++) {
      const t = tidy(lines[i]);
      if (t !== '') out.push({ t, page: p });
    }
  }
  return out;
}

/** Zeichen glätten: Unicode NFC (zerlegte Umlaute im PDF), geschütztes Trennzeichen (U+2011) mitten in der Zeile → „-“, Leerraum. Weiches Trennzeichen bleibt fürs Zusammenfügen. */
function tidy(s) {
  return s
    .normalize("NFC")
    .replace(/‑(?!$)/g, '-')
    .replace(/[ \t ]+/g, ' ')
    .trim();
}

// ------------------------------------------------------------------ Zeilen zu Text

const HYPH_END = /[­‑]$/;
/** Wörter, vor denen ein Trennstrich am Zeilenende ein Ergänzungsstrich ist („Nahkampf- oder Fernkampfwaffe“). */
const KEEP_SPACE_AFTER_DASH = /^(oder|und|bzw\.|sowie|bis)\b/;

/** Zählt Reparaturen für den Bericht. */
export const fixes = { hyphen: 0, softInner: 0 };

/** Fügt Zeilen eines Absatzes zusammen und repariert die Silbentrennung. */
export function joinLines(lines) {
  let s = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (s === '') {
      s = line;
      continue;
    }
    if (HYPH_END.test(s)) {
      fixes.hyphen++;
      s = s.slice(0, -1);
      // Trennstrich vor großem Wortteil („Verwenden‑\nAktion“) bleibt als Bindestrich.
      s += /^[A-ZÄÖÜ]/.test(line) && !/[a-zäöüß]$/.test(s) ? line : /^[A-ZÄÖÜ]/.test(line) ? `-${line}` : line;
    } else if (/[A-Za-zÄÖÜäöüß0-9]-$/.test(s)) {
      // Gewöhnlicher Strich am Zeilenende: Bindestrich-Wort („Verwenden-Aktion“, „SG-25-Stärkewurf“),
      // Ergänzungsstrich („Nahkampf- oder“) oder Trennung („Zauber-\nschriftrolle“).
      if (KEEP_SPACE_AFTER_DASH.test(line)) s += ` ${line}`;
      else if (/^[a-zäöüß]/.test(line)) {
        fixes.hyphen++;
        s = s.slice(0, -1) + line;
      } else s += line;
    } else s += ` ${line}`;
  }
  const before = s;
  s = s.replace(/­\s*/g, '');
  if (s !== before) fixes.softInner++;
  return s.replace(/\s+/g, ' ').trim();
}

/** Fett gedruckter Vorspann eines Absatzes („Lebenserhaltung: Wann immer …“). */
export const LABEL = /^([A-ZÄÖÜ„][^.:;!?()]{0,48}?(?:\s?\([^)]{1,40}\))?):\s/;

const SENTENCE_END = /(?:[.!?:“”]|\.\))$/;

/**
 * Zeilen ({ t, page }) → Absätze (Strings). Ein Absatz beginnt, wo das layout einen Einzug oder eine Leerzeile zeigt,
 * nach einer kurzen Zeile mit Satzende, oder bei einem fetten Vorspann direkt nach einem Satzende.
 */
export function paragraphs(lines, starts) {
  const out = [];
  let cur = [];
  lines.forEach((l, i) => {
    const prev = lines[i - 1]?.t;
    const fresh =
      i > 0 &&
      (/^• /.test(l.t) ||
        (prev !== undefined && SENTENCE_END.test(prev) && (prev.length < 36 || isStart(starts, l) || LABEL.test(l.t))));
    if (fresh && cur.length) {
      out.push(joinLines(cur));
      cur = [];
    }
    cur.push(l.t);
  });
  if (cur.length) out.push(joinLines(cur));
  return out.filter((p) => p !== '');
}

// ------------------------------------------------------------------ Werte

const COIN = { KM: 1, SM: 10, EM: 50, GM: 100, PM: 1000 };

/** „1.500 GM“ → 150000 (Kupfer); „−“/„Variiert“ → null. */
export function priceCp(s) {
  const m = /^([\d.]+(?:,\d+)?)\s*(KM|SM|EM|GM|PM)\b/.exec(s.trim());
  if (!m) return null;
  return Math.round(Number(m[1].replace(/\./g, '').replace(',', '.')) * COIN[m[2]]);
}

/** „0,5 kg“ → 0.5; „125 g“ → 0.125; sonst null. */
export function weightKg(s) {
  const m = /^([\d.]+(?:,\d+)?)\s*(kg|g)\b/.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, '').replace(',', '.'));
  return m[2] === 'g' ? n / 1000 : n;
}

/** Leerer Wert der Tabellen („−“, „—“) → „“. */
export const dash = (s) => (/^[−–—-]$/.test(s.trim()) ? '' : s.trim());

// ------------------------------------------------------------------ Verweise im Text

/** Zustände (deutscher Name wie im Regelglossar → englischer Slug). Gehören zu `conditions.json`. */
export const CONDITIONS = {
  Blind: 'blinded',
  Bezaubert: 'charmed',
  Taub: 'deafened',
  Erschöpfung: 'exhaustion',
  Verängstigt: 'frightened',
  Gepackt: 'grappled',
  Kampfunfähig: 'incapacitated',
  Unsichtbar: 'invisible',
  Gelähmt: 'paralyzed',
  Versteinert: 'petrified',
  Vergiftet: 'poisoned',
  Liegend: 'prone',
  Festgesetzt: 'restrained',
  Betäubt: 'stunned',
  Bewusstlos: 'unconscious',
};

const COND_NAMES = Object.keys(CONDITIONS).join('|');
const COND_RE = new RegExp(`(Zustand |Zustände |Zustands |Zuständen )((?:(?:${COND_NAMES})(?:, | und | oder | sowie ))*(?:${COND_NAMES}))(?![a-zäöüß])`, 'g');
const ONE_COND = new RegExp(`(${COND_NAMES})(?![a-zäöüß])`, 'g');

/**
 * Text → Inlines: Zustandsnamen direkt hinter „Zustand/Zustände“ werden Verweise; weitere Ersetzer (`extra`) können
 * eigene Verweise setzen: Liste von { re, id(match) → SrdId|null }.
 */
export function inlines(text, extra = []) {
  const parts = [];
  const marks = [];
  for (const m of text.matchAll(COND_RE)) {
    const start = m.index + m[1].length;
    for (const c of m[2].matchAll(ONE_COND)) marks.push({ from: start + c.index, to: start + c.index + c[1].length, id: srdId('conditions', CONDITIONS[c[1]]), text: c[1] });
  }
  for (const { re, id } of extra) {
    for (const m of text.matchAll(re)) {
      const target = id(m);
      if (!target) continue;
      const g = m[1] ?? m[0];
      const from = m.index + m[0].indexOf(g);
      marks.push({ from, to: from + g.length, id: target, text: g });
    }
  }
  marks.sort((a, b) => a.from - b.from);
  let at = 0;
  for (const mk of marks) {
    if (mk.from < at) continue;
    if (mk.from > at) parts.push(text.slice(at, mk.from));
    parts.push({ type: 'ref', id: mk.id, text: mk.text });
    at = mk.to;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts.filter((p) => p !== '');
}

/** Absatz mit fettem Vorspann, falls vorhanden. */
export function para(text, extra) {
  const m = LABEL.exec(text);
  if (m && !/^\d/.test(m[1])) {
    const rest = text.slice(m[0].length);
    return { type: 'p', c: [{ type: 'b', text: `${m[1]}:` }, ' ', ...inlines(rest, extra)] };
  }
  return { type: 'p', c: inlines(text, extra) };
}

// ------------------------------------------------------------------ Ausgabe

/** Sortierung laut Vertrag: parent, dann order, dann id. */
export function sortEntries(entries) {
  return entries.sort((a, b) => (a.parent < b.parent ? -1 : a.parent > b.parent ? 1 : a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
}

/** Schreibt eine Datei des Datenstands: JSON mit Einrückung 1, LF, ohne BOM, mit Zeilenende. */
export function writeSrdFile(path, category, entries) {
  const file = { format: 1, source: 'srd-5.2.1', lang: 'de', category, entries: sortEntries(entries) };
  writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`, 'utf8');
}

/** Deutscher Vergleich für die Reihenfolge („order“) nach Namen. */
export const byGerman = (a, b) => a.localeCompare(b, 'de');
