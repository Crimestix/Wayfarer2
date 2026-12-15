// Regeln, Zustände, Spezies, Hintergründe und Talente aus dem deutschen SRD 5.2.1 → content/srd-5.2.1/de/
//   rules.json, conditions.json, species.json, backgrounds.json, feats.json
//
// Aufruf (nur auf dem Entwicklerrechner; PDF und Zwischenstände werden nicht eingecheckt, pdftotext im PATH):
//   node scripts/srd/rest.mjs --de DE_SRD_CC_v5.2.1.pdf --bits <Ordner mit 5e-bits 2024: Conditions.json, Species.json,
//        Backgrounds.json, Feats.json> [--out content/srd-5.2.1/de] [--report bericht.txt]
//
// Text und deutsche Namen kommen aus dem deutschen PDF; englische Namen (Kennung, Zweitname) aus dem englischen SRD
// bzw. den 5e-bits-Daten (MIT), die auch zum Gegenprüfen der Anzahlen dienen. Tabellen, die im Textauszug zerfallen,
// stehen in rest-tables.mjs (abgeschrieben aus dem deutschen PDF).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { args, clean, hyphenRepairs, inlineRefs, layoutTable, lines, pages, pdfText, splitAtKnownLabels, splitLabel, srdId, srdSlug, writeSrdFile } from './rest-lib.mjs';
import { ABILITIES, BACKGROUNDS, CHAPTERS, FEAT_GROUPS, FEATS, GLOSSARY, SPECIES, SPECIES_TABLES } from './rest-data.mjs';
import { PATCHES, TABLES } from './rest-tables.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const a = args();
const outDir = resolve(a.out ?? join(here, '../../content/srd-5.2.1/de'));
const report = [];
const warn = (at, text) => report.push(`${at}: ${text}`);

const plain = pdfText(a.de, []);
const raw = a.raw ? readFileSync(a.raw, 'utf8') : pdfText(a.de, ['-raw']);
const repairs = hyphenRepairs(raw);
const layout = (a.layout ? readFileSync(a.layout, 'utf8') : pdfText(a.de, ['-layout'])).split('\f');
/** Tabellen (aus der Layout-Fassung gelesen oder von Hand), Stelle im Text = Platzhalterzeile „\u0001T<n>“. */
const tables = [];
const rawLines = raw.replace(/\r/g, '').split('\n').map((l) => clean(l.replace(/[\u00AD\u2011]\s*$/, '\u0002')));
/** Überschriften, die das Aufräumen verstreuter Tabellenreste nie entfernt. */
const HEADINGS = new Set([
  ...CHAPTERS.flatMap((c) => [c.de, ...c.sections.flatMap((s) => [s.de, ...(s.sub ?? [])])]),
  ...GLOSSARY.map(([de]) => de),
  ...BACKGROUNDS.map(([de]) => de),
  ...SPECIES.map((x) => x.de),
  ...FEATS.map(([de]) => de),
  'Charakterspezies', 'Furcht und psychischer Stress',
]);
function wordsOf(t) {
  return clean(t).split(/\s+/).map((w) => w.replace(/^[„(\[]+|[“)\].,;:]+$/g, '')).filter(Boolean);
}
const pageList = applyTables(applyPatches(pages(plain)));
const bits = (f) => (a.bits && existsSync(join(a.bits, f)) ? JSON.parse(readFileSync(join(a.bits, f), 'utf8')) : null);

/**
 * Inhalt eines anderen Teils des Datenstands (Gegenstände) herausschneiden: ab der `nth`-ten Zeile auf `page`, die auf
 * `from` passt, bis vor die erste Zeile auf `toPage` (Vorgabe: dieselbe Seite), die auf `until` passt; ohne `until` bis
 * zum Seitenende.
 */
function cutRange(list, p) {
  const page = list[p.page - 1];
  let i = -1;
  for (let j = 0, k = 0; j < page.length; j++) if (p.from.test(clean(page[j])) && k++ === (p.nth ?? 0)) {
    i = j;
    break;
  }
  if (i < 0) {
    warn(`Seite ${p.page}`, `Schnitt nicht anwendbar: ${p.from}`);
    return;
  }
  const toPage = p.toPage ?? p.page;
  const target = list[toPage - 1];
  const start = toPage === p.page ? i + 1 : 0;
  const end = p.until ? target.findIndex((l, j) => j >= start && p.until.test(clean(l))) : target.length;
  if (end < 0) {
    warn(`Seite ${p.page}`, `Schnitt: Ende ${p.until} auf Seite ${toPage} nicht gefunden`);
    return;
  }
  if (toPage === p.page) {
    page.splice(i, end - i);
    return;
  }
  page.splice(i);
  for (let q = p.page; q < toPage - 1; q++) list[q].length = 0;
  target.splice(0, end);
}

/** Ausbesserungen vor dem Zerlegen: zerfallene Zeilen (Tabellen mitten im Fließtext) ersetzen. */
function applyPatches(list) {
  for (const p of PATCHES) {
    if (p.fn) {
      // Ausbesserung über mehrere Seiten (z. B. Kopfzeilen der Beispielfallen)
      p.fn(list, (text) => warn(`Seite ${p.page ?? '?'}`, text));
      continue;
    }
    if (p.before) {
      // Kasten mitten im Satz: Zeilen ab `match` bis vor `until` (ohne `until`: bis Seitenende) vor die Zeile `before`
      // auf `toPage` stellen; `replace` darf die verschobenen Zeilen ordnen (Wortlaut unverändert).
      const page = list[p.page - 1];
      const i = page.findIndex((l) => p.match.test(l));
      const e = i < 0 ? -1 : p.until ? page.findIndex((l, j) => j > i && p.until.test(l)) : page.length;
      const target = list[(p.toPage ?? p.page) - 1];
      if (i < 0 || e < 0) {
        warn(`Seite ${p.page}`, `Verschieben nicht anwendbar: ${p.match}`);
        continue;
      }
      const moved = page.splice(i, e - i);
      const k = target.findIndex((l) => p.before.test(l));
      if (k < 0) {
        page.splice(i, 0, ...moved);
        warn(`Seite ${p.toPage ?? p.page}`, `Verschieben: Ziel ${p.before} nicht gefunden`);
        continue;
      }
      target.splice(k, 0, ...(p.replace ? p.replace(moved.filter((l) => l.trim() !== '')) : moved), '');
      continue;
    }
    if (p.from) {
      cutRange(list, p);
      continue;
    }
    if (p.toPage) {
      // Kasten mitten im Text (z. B. „Ein Monster spielen“): Zeilen ab `match` bis vor `until` ans Ende von `toPage`
      const page = list[p.page - 1];
      const i = page.findIndex((l) => p.match.test(l));
      const e = i < 0 ? -1 : page.findIndex((l, j) => j > i && p.until.test(l));
      if (i < 0 || e < 0) {
        warn(`Seite ${p.page}`, `Verschieben nicht anwendbar: ${p.match}`);
        continue;
      }
      list[p.toPage - 1].push('', ...page.splice(i, e - i));
      continue;
    }
    const page = list[p.page - 1];
    const i = page.findIndex((l) => p.match.test(l));
    if (i < 0) {
      warn(`Seite ${p.page}`, `Ausbesserung nicht anwendbar: ${p.match}`);
      continue;
    }
    const count = p.count === 'page' ? page.length - i : (p.count ?? 1);
    page.splice(i, count, ...p.replace(page.slice(i, i + count).join('\n')));
  }
  return list;
}

/** Wörter einer Zeile, ohne Satzzeichen (für den Abgleich mit Tabelleninhalt). */

/** Tabelle aus der -raw-Fassung: ab dem Titel (`rnth`-ter Treffer) `n` Zeilen, die auf `raw` passen; `skip` wird übergangen. */
function rawTable(spec) {
  let at = -1;
  for (let i = 0, k = 0; i < rawLines.length; i++) if (rawLines[i] === (spec.rtitle ?? spec.title) && k++ === (spec.rnth ?? 0)) {
    at = i;
    break;
  }
  if (at < 0) return { error: `„${spec.rtitle ?? spec.title}“ nicht in der -raw-Fassung` };
  const re = new RegExp(`^${spec.raw}$`);
  const skip = spec.skip ? new RegExp(`^(?:${spec.skip})$`) : null;
  const rows = [];
  for (let i = at + 1; i < rawLines.length && rows.length < spec.n; i++) {
    const l = rawLines[i];
    if (!l || (skip && skip.test(l)) || /^Systemreferenzdokument 5\.2\.1$|^\d{1,3}$/.test(l)) continue;
    const m = re.exec(l);
    if (!m && spec.cont && rows.length) {
      const row = rows[rows.length - 1];
      const c = spec.contCol ?? row.length - 1;
      row[c] = /\u0002$/.test(row[c]) ? row[c].slice(0, -1) + (/^[a-zäöüß]/.test(l) ? '' : '-') + l : /-$/.test(row[c]) ? row[c] + l : `${row[c]} ${l}`;
      continue;
    }
    if (!m) return { error: `„${spec.title}“: Zeile passt nicht: „${l}“` };
    rows.push(m.slice(1).map((c) => c ?? ''));
  }
  // `tail`: so viele Folgezeilen gehören nach der letzten Zeile noch zur letzten Zelle
  for (let i = at + 1, seen = 0, t = 0; i < rawLines.length && t < (spec.tail ?? 0); i++) {
    if (seen < spec.n) {
      if (re.test(rawLines[i])) seen++;
      continue;
    }
    const row = rows[rows.length - 1];
    const c = row.length - 1;
    if (!rawLines[i]) continue;
    row[c] = /\u0002$/.test(row[c]) ? row[c].slice(0, -1) + rawLines[i] : `${row[c]} ${rawLines[i]}`;
    t++;
  }
  for (const row of rows) for (let c = 0; c < row.length; c++) row[c] = row[c].replace(/\u0002$/, '-');
  if (rows.length < spec.n) return { error: `„${spec.title}“: nur ${rows.length} Zeilen` };
  // `pairs`: Tabelle in zwei Spaltenhälften gesetzt („HG EP HG EP“) → erst alle linken, dann alle rechten Hälften
  if (spec.pairs) {
    const k = rows[0].length / 2;
    return { rows: [...rows.map((r) => r.slice(0, k)), ...rows.map((r) => r.slice(k))] };
  }
  return { rows };
}

/**
 * Tabellen: Inhalt aus der Layout-Fassung (oder `rows` von Hand); in der Absatzfassung ersetzt eine Platzhalterzeile
 * den Titel, und die folgenden Zeilen, die nur aus Wörtern der Tabelle bestehen, fallen weg.
 */
function applyTables(list) {
  for (const spec of TABLES) {
    if (spec.drop) continue;
    let head = spec.head ?? null;
    let rows = spec.rows;
    if (!rows && spec.raw) {
      // Zeilen aus der -raw-Fassung (eine Tabellenzeile je Zeile) mit einem Muster je Zeile
      const r = rawTable(spec);
      if (r.error) {
        warn(`Seite ${spec.page}`, `Tabelle: ${r.error}`);
        continue;
      }
      rows = r.rows;
    }
    if (!rows) {
      const r = layoutTable(layout[spec.page - 1], spec);
      if (r.error) {
        warn(`Seite ${spec.page}`, `Tabelle: ${r.error}`);
        continue;
      }
      head = spec.noHead ? null : r.head;
      rows = r.rows;
    }
    head = head?.map((c) => clean(c)) ?? null;
    rows = rows.map((r) => r.map((c) => clean(String(c))));
    const words = new Set([spec.title ?? spec.ptitle, ...(head ?? []), ...rows.flat(), ...(spec.extra ?? [])].flatMap(wordsOf));
    const page = list[(spec.at ?? spec.page) - 1];
    let titleAt = -1;
    for (let i = 0, k = 0; i < page.length; i++) if (clean(page[i]) === (spec.ptitle ?? spec.title) && k++ === (spec.pnth ?? 0)) {
      titleAt = i;
      break;
    }
    if (titleAt < 0) {
      warn(`Seite ${spec.page}`, `Tabelle „${spec.title ?? spec.ptitle}“: Titel im Absatztext nicht gefunden`);
      continue;
    }
    let end = titleAt + 1;
    // `eat: false`: der Absatztext ist schon sauber (Ausbesserung), nur der Titel wird ersetzt
    if (spec.eat !== false) for (; end < page.length; end++) {
      const ws = wordsOf(page[end]);
      if (spec.junk && new RegExp(`^(?:${spec.junk})$`).test(clean(page[end]))) continue;
      if (ws.length && !ws.every((w) => words.has(w))) break;
    }
    while (end > titleAt + 1 && page[end - 1].trim() === '') end--;
    page.splice(titleAt, end - titleAt, `\u0001T${tables.length}`);
    // verstreute Reste (Tabellen über eine Spalte oder Seite hinweg): kurze Zeilen nur aus Tabellenwörtern
    for (const pg of spec.sweep ?? []) {
      const pl = list[pg - 1];
      for (let i = pl.length - 1; i >= 0; i--) {
        if (pl[i].startsWith('\u0001') || pl[i].trim() === '' || (HEADINGS.has(clean(pl[i])) && !spec.force?.includes(clean(pl[i])))) continue;
        const ws = wordsOf(pl[i]);
        if (ws.length && ws.every((w) => words.has(w)) && (pl[i].length <= (spec.sweepLen ?? 60) || spec.sweepAll)) pl.splice(i, 1);
      }
    }
    tables.push(spec.title ? { type: 'table', title: spec.title.replace(/:$/, ''), head, rows } : { type: 'table', head, rows });
  }
  return list;
}

// ------------------------------------------------------------------ Kennungen und Namen

const G = (slug) => srdId('group', slug);
const R = (en) => srdId('rules', srdSlug(en));

/** Alle Einträge der Regeln (mit Namen für Verweise). */
const rules = [];
const conditions = [];
/** deutscher Name → [Kennung, Kapitel-Kennung] für Verweise in „…“. */
const names = new Map();
const addName = (de, id, chapter) => {
  const list = names.get(de) ?? [];
  list.push({ id, chapter });
  names.set(de, list);
};
const conditionIds = new Map();
for (const [de, en] of GLOSSARY) {
  const m = /^(.*) \((.*)\)$/.exec(de);
  if (m && m[2] === 'Zustand') {
    conditionIds.set(m[1], srdId('conditions', srdSlug(en)));
    addName(m[1], srdId('conditions', srdSlug(en)), R('Rules Glossary'));
  } else addName(m ? m[1] : de, R(en), R('Rules Glossary'));
}
for (const ch of CHAPTERS) {
  addName(ch.de, R(ch.en), R(ch.en));
  for (const s of ch.sections) addName(s.de, srdId('rules', `${srdSlug(ch.en)}-${srdSlug(s.en)}`), R(ch.en));
}
addName('Charakterhintergründe', srdId('rules', 'character-origins-character-backgrounds'), R('Character Origins'));

/** Verweis für „Name“: eindeutig, sonst das Ziel im Kapitel, das im Umfeld genannt ist. */
function resolveQuoted(name, around) {
  const list = names.get(name);
  if (!list) return null;
  if (list.length === 1) return list[0].id;
  for (const ch of CHAPTERS) if (around.includes(`„${ch.de}“`) && ch.de !== name) {
    const hit = list.find((x) => x.chapter === R(ch.en) && x.id !== R(ch.en));
    if (hit) return hit.id;
  }
  if (/Glossar/.test(around)) {
    const hit = list.find((x) => x.chapter === R('Rules Glossary') && x.id !== R('Rules Glossary'));
    if (hit) return hit.id;
  }
  return null;
}

const text = (s) => inlineRefs(s, resolveQuoted, conditionIds);

// ------------------------------------------------------------------ Absätze → Bausteine

const ENDS = /[.!?:;,“)…]$/;
const isShort = (t) => t.length <= 70 && !ENDS.test(t) && /^[A-ZÄÖÜ„0-9]/.test(t);

/** Absatz mit fettem Label am Anfang. */
function para(t, known) {
  // bekannte Labels zuerst (auch solche mit Punkt, die splitLabel nicht erkennt: „Zauber des 1. Grades:“)
  const k = known && [...known].find((x) => t.startsWith(`${x}: `));
  const l = k ? [k, t.slice(k.length + 2)] : splitLabel(t);
  if (!l) return { type: 'p', c: text(t) };
  return { type: 'p', c: [{ type: 'b', text: `${l[0]}:` }, ...text(` ${l[1]}`)] };
}

/** Listenpunkte einer Zeile („• a • b“). */
const bullets = (t) => t.split(/\s*•\s+/).map((x) => x.trim()).filter(Boolean);

/**
 * Zeilen → Bausteine. `opts.h2`: Überschriften, die Stufe 2 bekommen (andere Stufe 3, ohne `h2` alle Stufe 2).
 * `opts.where` für Meldungen. Tabellen: siehe rest-tables.mjs (Titel + Seite); unbekannte Tabellenreste werden gemeldet.
 */
function blocks(ls, opts = {}) {
  const out = [];
  const where = opts.where ?? '?';
  const known = opts.labels;
  let list = null;
  const flush = () => {
    if (list) out.push(list);
    list = null;
  };
  for (let i = 0; i < ls.length; i++) {
    const { t, page } = ls[i];
    if (t === '') continue;
    if (t.startsWith('\u0001T')) {
      flush();
      const tb = tables[Number(t.slice(2))];
      out.push({ ...tb, head: tb.head ? tb.head.map((c) => text(c)) : null, rows: tb.rows.map((r) => r.map((c) => text(c))) });
      continue;
    }
    // Tabelle eines anderen Teils (Gegenstände): nur überspringen
    const spec = TABLES.find((x) => x.drop && x.page === page && x.title === t);
    if (spec) {
      flush();
      const end = ls.findIndex((x, j) => j > i && x.t !== '' && spec.until.some((u) => x.t.startsWith(u)));
      if (end < 0) {
        warn(where, `Tabelle „${spec.title}“: Ende „${spec.until.join('|')}“ nicht gefunden`);
        continue;
      }
      i = end - 1;
      continue;
    }
    if (/^•\s/.test(t)) {
      if (!list || list.type !== 'ul') {
        flush();
        list = { type: 'ul', items: [] };
      }
      // Aufzählung über mehrere Zeilen umbrochen: Folgezeilen, die klein beginnen oder weitere Punkte enthalten, gehören dazu
      let all = t;
      for (let j = i + 1; j < ls.length && ls[j].t && !/^•/.test(ls[j].t) && (/^[a-zäöüß]/.test(ls[j].t) || / • /.test(ls[j].t)); j++) {
        all = `${all} ${ls[j].t}`;
        i = j;
      }
      for (const b of bullets(all)) list.items.push([para(b)]);
      continue;
    }
    const num = /^(\d{1,2})\.\s+(?=[A-ZÄÖÜ„])/.exec(t);
    if (num && !/^\d+\. (?:Stufe|Grad|Grades)/.test(t)) {
      if (!list || list.type !== 'ol') {
        flush();
        list = { type: 'ol', items: [] };
      }
      list.items.push([para(t.slice(num[0].length))]);
      continue;
    }
    flush();
    if (ls[i].own) {
      out.push(para(t, known));
      continue;
    }
    let j = i + 1;
    while (j < ls.length && ls[j].t === '') j++;
    const next = ls[j]?.t ?? '';
    if (isShort(t) && next && !(isShort(next) && j > i + 1)) {
      const level = !opts.h2 ? 2 : opts.h2.includes(t) ? 2 : 3;
      out.push({ type: 'h', level, c: [t] });
      continue;
    }
    if (isShort(t)) {
      warn(where, `Seite ${page}: Tabellenrest oder lose Zeile „${t}“`);
      out.push({ type: 'p', c: text(t) });
      continue;
    }
    const parts = ls[i].joined || opts.splitAll ? splitAtKnownLabels(t, known) : [t];
    for (const p of parts) out.push(para(p, known));
  }
  flush();
  return out;
}

// ------------------------------------------------------------------ Kapitel und Abschnitte

/** Stelle einer Überschrift (Zeile = Text, auch auf zwei Zeilen umbrochen). */
function findHeading(ls, name, from) {
  for (let i = from; i < ls.length; i++) {
    if (ls[i].t === name) return i;
    if (i + 1 < ls.length && `${ls[i].t} ${ls[i + 1].t}` === name) return i;
  }
  return -1;
}
const headingLen = (ls, i, name) => (ls[i].t === name ? 1 : 2);

// Waffeneigenschaften und Meisterschaften: eigene Seiten unter den Abschnitten „Eigenschaften“ und
// „Meisterschaftseigenschaft“ von „Waffen“ (englische Namen aus dem englischen SRD).
const PROPERTIES = [
  ['Fernkampfreichweite', 'Range'], ['Finesse', 'Finesse'], ['Geschosse', 'Ammunition'], ['Laden', 'Loading'], ['Leicht', 'Light'],
  ['Nahkampfreichweite', 'Reach', 'reach-property'], ['Schwer', 'Heavy'], ['Vielseitig', 'Versatile'], ['Wurfwaffe', 'Thrown'], ['Zweihändig', 'Two-Handed'],
];
const MASTERIES = [
  ['Auslaugen', 'Sap'], ['Einkerben', 'Nick'], ['Plagen', 'Vex'], ['Spalten', 'Cleave'], ['Stoßen', 'Push'], ['Streifen', 'Graze'],
  ['Umstoßen', 'Topple'], ['Verlangsamen', 'Slow'],
];

/** Einträge (Überschrift + Text) aus Zeilen schneiden: `names` in Druckreihenfolge. */
function cutEntries(ls, list, where) {
  const res = [];
  let pos = 0;
  const idx = list.map(([de]) => {
    const i = ls.findIndex((l, j) => j >= pos && l.t === de);
    if (i < 0) warn(where, `Eintrag „${de}“ nicht gefunden`);
    else pos = i + 1;
    return i;
  });
  list.forEach((e, k) => {
    if (idx[k] < 0) return;
    const end = idx.slice(k + 1).find((x) => x >= 0) ?? ls.length;
    res.push({ e, page: ls[idx[k]].page, lines: ls.slice(idx[k] + 1, end) });
  });
  return { res, first: idx.find((x) => x >= 0) ?? ls.length };
}

const sectionHooks = {
  [srdId('rules', 'equipment-weapons')]: (entry, ls) => {
    const p = findHeading(ls, 'Eigenschaften', 0);
    const m = findHeading(ls, 'Meisterschaftseigenschaft', p + 1);
    entry.body = blocks(ls.slice(0, p), { where: 'Waffen', h2: ['Übung im Umgang mit Waffen'], labels: SPLIT_LABELS, splitAll: true });
    const sub = (de, en, order, part, kind, list) => {
      const id = srdId('rules', `equipment-weapons-${srdSlug(en)}`);
      const cut = cutEntries(part, list, de);
      rules.push({ id, category: 'rules', name: de, nameEn: en, parent: entry.id, order, body: blocks(part.slice(0, cut.first), { where: de }), pdfPage: part[0]?.page, kind: 'chapter' });
      cut.res.forEach(({ e: [pde, pen, slug], page, lines: body }, k) => {
        rules.push({ id: srdId('rules', slug ?? srdSlug(pen)), category: 'rules', name: pde, nameEn: pen, parent: id, order: k, body: blocks(body, { where: pde }), pdfPage: page, kind });
      });
    };
    sub('Eigenschaften', 'Properties', 0, ls.slice(p + 1, m), 'property', PROPERTIES);
    sub('Meisterschaftseigenschaft', 'Mastery Properties', 1, ls.slice(m + 1), 'mastery', MASTERIES);
    entry.done = true;
  },
};

/** Labels, die im Auszug mitten in einem Absatz stehen („… beschrieben. Beherrschung: …“) und dort einen neuen beginnen. */
const SPLIT_LABELS = new Set(['Beherrschung', 'Spezialfähigkeiten', 'Magische Gegenstände']);

let chapterOrder = 10;
for (const ch of CHAPTERS) {
  const ls = lines(pageList, ch.from, ch.to, repairs, HEADINGS);
  const chId = R(ch.en);
  let start = findHeading(ls, ch.de, 0);
  if (start < 0) {
    warn(ch.de, 'Kapitelüberschrift nicht gefunden');
    start = -1;
  }
  const bodyStart = start < 0 ? 0 : start + headingLen(ls, start, ch.de);
  const starts = [];
  let pos = bodyStart;
  for (const s of ch.sections) {
    const i = findHeading(ls, s.de, pos);
    if (i < 0) {
      warn(ch.de, `Abschnitt „${s.de}“ nicht gefunden`);
      starts.push(-1);
      continue;
    }
    starts.push(i);
    pos = i + 1;
  }
  const firstSection = starts.find((x) => x >= 0) ?? ls.length;
  let chEnd = firstSection;
  if (ch.stopAt) {
    const s = findHeading(ls, ch.stopAt, bodyStart);
    if (s >= 0 && s < chEnd) chEnd = s;
  }
  const order = chapterOrder++;
  const chapter = {
    id: chId, category: 'rules', name: ch.de, nameEn: ch.en, parent: G(ch.parent ?? 'root-rules'), order: ch.order ?? order,
    body: blocks(ls.slice(bodyStart, chEnd), { where: ch.de }), pdfPage: ch.from, kind: 'chapter',
  };
  rules.push(chapter);
  ch.sections.forEach((s, k) => {
    const i = starts[k];
    if (i < 0) return;
    let end = starts.slice(k + 1).find((x) => x >= 0) ?? ls.length;
    if (s.stopAt) {
      const e = findHeading(ls, s.stopAt, i + 1);
      if (e >= 0 && e < end) end = e;
    }
    const id = srdId('rules', `${srdSlug(ch.en)}-${srdSlug(s.en)}`);
    const body = ls.slice(i + headingLen(ls, i, s.de), end);
    const entry = {
      id, category: 'rules', name: s.de, nameEn: s.en, parent: chId, order: k, body: [], pdfPage: ls[i].page, kind: 'chapter',
    };
    rules.push(entry);
    sectionHooks[id]?.(entry, body);
    if (!entry.done) entry.body = blocks(body, { where: s.de, h2: s.sub, labels: SPLIT_LABELS, splitAll: true });
    delete entry.done;
  });
}

// ------------------------------------------------------------------ Regelglossar und Zustände

{
  const ls = lines(pageList, 203, 221, repairs, HEADINGS);
  const gid = R('Rules Glossary');
  const cut = cutEntries(ls, GLOSSARY, 'Regelglossar');
  if (cut.res.length !== GLOSSARY.length) warn('Regelglossar', `${cut.res.length} von ${GLOSSARY.length} Einträgen gefunden`);
  let cond = 0;
  // Zustände: mehrere Effekte stehen im Auszug teils in einer Zeile („… erhöht werden. Beeinträchtigte Angriffe: …“);
  // geteilt wird an Labels, die in einem Zustand als Absatzanfang vorkommen (plus die Labels, die nur so vorkommen).
  const isCondition = (de) => / \(Zustand\)$/.test(de);
  const condLabels = new Set(['Überrascht', 'Resistenz gegen Schaden', 'Immunität gegen Gift']);
  for (const { e: [de], lines: body } of cut.res) if (isCondition(de)) for (const l of body) {
    const lb = splitLabel(l.t);
    if (lb) condLabels.add(lb[0]);
  }
  cut.res.forEach(({ e: [de, en], page, lines: body }, k) => {
    const m = /^(.*) \((.*)\)$/.exec(de);
    const name = m ? m[1] : de;
    const opts = isCondition(de) ? { where: de, labels: condLabels, splitAll: true } : { where: de };
    const base = { name, nameEn: en, body: blocks(body, opts), pdfPage: page };
    if (m && m[2] === 'Zustand') {
      conditions.push({ id: srdId('conditions', srdSlug(en)), category: 'conditions', ...base, parent: G('conditions'), order: cond++ });
      return;
    }
    rules.push({ id: R(en), category: 'rules', ...base, aliases: m ? [de] : undefined, parent: gid, order: k, kind: 'glossary', tag: m ? m[2] : undefined });
  });
}

// ------------------------------------------------------------------ Verweise auf andere Teile (nur wenn vorhanden)

/** Deutsche Namen → Kennung aus einer schon erzeugten Datei eines anderen Umsetzers (z. B. spells.json). */
function otherNames(category) {
  const p = join(outDir, `${category}.json`);
  if (!existsSync(p)) return new Map();
  const m = new Map();
  for (const e of JSON.parse(readFileSync(p, 'utf8')).entries) m.set(e.name, e.id);
  return m;
}
const spellIds = otherNames('spells');

/** Zaubernamen im Text („den Zaubertrick Tanzende Lichter“) als Verweise, wenn es spells.json schon gibt. */
function spellRefs(inl) {
  if (spellIds.size === 0) return inl;
  const sorted = [...spellIds.keys()].sort((x, y) => y.length - x.length);
  const out = [];
  for (const x of inl) {
    if (typeof x !== 'string') {
      out.push(x);
      continue;
    }
    let rest = x;
    for (;;) {
      const m = /\b(Zaubertricks?|Zaubers?) /.exec(rest);
      if (!m) break;
      const after = rest.slice(m.index + m[0].length);
      const name = sorted.find((n) => after.startsWith(n) && !/^[\p{L}]/u.test(after.slice(n.length)));
      if (!name) {
        out.push(rest.slice(0, m.index + m[0].length));
        rest = after;
        continue;
      }
      out.push(rest.slice(0, m.index + m[0].length), { type: 'ref', id: spellIds.get(name), text: name });
      rest = after.slice(name.length);
    }
    out.push(rest);
  }
  const merged = [];
  for (const x of out) {
    if (x === '') continue;
    if (typeof x === 'string' && typeof merged[merged.length - 1] === 'string') merged[merged.length - 1] += x;
    else merged.push(x);
  }
  return merged;
}
const spellCell = (s) => (spellIds.has(s) ? [{ type: 'ref', id: spellIds.get(s), text: s }] : text(s));
const withSpells = (bs) =>
  bs.map((b) => {
    if (b.type === 'p' || b.type === 'h') return { ...b, c: spellRefs(b.c) };
    if (b.type === 'ul' || b.type === 'ol') return { ...b, items: b.items.map(withSpells) };
    return b;
  });

// ------------------------------------------------------------------ Hintergründe

const backgrounds = [];
{
  const ls = lines(pageList, 93, 93, repairs, HEADINGS);
  const i = ls.findIndex((l) => l.t === 'Beschreibungen der Hintergründe');
  const j = ls.findIndex((l) => l.t.startsWith('Charakterspezies') || /\bCharakterspezies Wenn du/.test(l.t));
  const all = ls.slice(i + 1, j < 0 ? undefined : j + 1).map((l) => l.t).filter(Boolean).join(' ').replace(/ ?Charakterspezies( Wenn du.*)?$/, '');
  const fromBits = bits('Backgrounds.json');
  BACKGROUNDS.forEach(([de, en], k) => {
    const next = BACKGROUNDS[k + 1]?.[0];
    const s = all.indexOf(`${de} Attributswerte:`);
    const e = next ? all.indexOf(`${next} Attributswerte:`) : all.length;
    const t = all.slice(s + de.length + 1, e).trim();
    const m = /^Attributswerte: (.*?) Talent: (.*?) \(siehe „Talente“\) Fertigkeiten, in denen du geübt bist: (.*?) Übung im Umgang mit Werkzeug: (.*?) Ausrüstung: (.*)$/.exec(t);
    if (s < 0 || !m) return warn(de, `Hintergrund nicht lesbar: ${t.slice(0, 80)}`);
    const abilities = m[1].split(/, | und /).map((x) => ABILITIES[x.trim()]);
    if (abilities.some((x) => !x)) warn(de, `Attribut unbekannt: ${m[1]}`);
    const fm = /^(.*?) \((.*)\)$/.exec(m[2]);
    const featName = fm ? fm[1] : m[2];
    const feat = FEATS.find(([fde]) => fde === featName);
    if (!feat) warn(de, `Talent unbekannt: ${m[2]}`);
    const b = fromBits?.find((x) => x.name === en);
    if (fromBits && !b) warn(de, `5e-bits kennt „${en}“ nicht`);
    if (b && b.ability_scores.map((x) => x.index).join() !== abilities.join()) warn(de, `Attribute weichen von 5e-bits ab: ${abilities} / ${b.ability_scores.map((x) => x.index)}`);
    if (b && feat && b.feat.name !== feat[1]) warn(de, `Talent weicht von 5e-bits ab: ${feat[1]} / ${b.feat.name}`);
    backgrounds.push({
      id: srdId('backgrounds', srdSlug(en)), category: 'backgrounds', name: de, nameEn: en, parent: G('backgrounds'), order: k, body: [], pdfPage: 93,
      abilities, abilitiesText: m[1], feat: { id: srdId('feats', srdSlug(feat?.[1] ?? featName)), ...(fm ? { note: fm[2] } : {}) },
      skills: m[3], tool: m[4], equipment: m[5],
    });
  });
}

// ------------------------------------------------------------------ Spezies

const species = [];
{
  const ls = lines(pageList, 94, 97, repairs, HEADINGS);
  const start = ls.findIndex((l) => l.t === 'Beschreibungen der Spezies');
  const fromBits = bits('Species.json');
  const cut = cutEntries(ls.slice(start + 1), SPECIES.map((s) => [s.de, s.en]), 'Spezies');
  cut.res.forEach(({ e: [de, en], page, lines: body }, k) => {
    const sp = SPECIES.find((s) => s.de === de);
    const tables = SPECIES_TABLES.filter((x) => x.species === de);
    // zerfallene Tabellenzeilen entfernen (auch Reste der Tabelle einer vorigen Spezies, die auf die Seite überlaufen)
    const cells = SPECIES_TABLES.flatMap((x) => [x.title, ...x.head, ...x.rows.flat()]).sort((x, y) => y.length - x.length);
    const consumed = (t) => cells.reduce((r, c) => r.split(c).join(' '), t).replace(/[\s:.,]/g, '') === '';
    const paras = body.map((l) => l.t).filter((t) => t && !consumed(t));
    const head = /^Kreaturentyp: (.*?) Größe: (.*?) Bewegungsrate: (\S+ m) (Als .*? Merkmale:)\s*(.*)$/.exec(paras[0] ?? '');
    if (!head) return warn(de, `Kopf nicht lesbar: ${(paras[0] ?? '').slice(0, 90)}`);
    const flow = [...(head[5] ? [head[5]] : []), ...paras.slice(1)].flatMap((t) => splitAtKnownLabels(t, new Set([...sp.traits, ...(sp.sub ?? [])])));
    const traits = [];
    for (const t of flow) {
      const l = splitLabel(t);
      if (l && sp.traits.includes(l[0])) traits.push({ name: l[0], body: [{ type: 'p', c: text(l[1]) }] });
      else if (traits.length) traits[traits.length - 1].body.push(para(t));
      else warn(de, `Text vor dem ersten Merkmal: ${t.slice(0, 60)}`);
    }
    const missing = sp.traits.filter((n) => !traits.some((x) => x.name === n));
    if (missing.length) warn(de, `Merkmale fehlen: ${missing.join(', ')}`);
    for (const tb of tables) {
      const tr = traits.find((x) => x.name === tb.trait);
      tr?.body.push({ type: 'table', title: tb.title, head: tb.head.map((c) => text(c)), rows: tb.rows.map((r) => r.map((c, ci) => (ci >= 2 ? spellCell(c) : spellRefs(text(c))))) });
    }
    for (const tr of traits) tr.body = withSpells(tr.body);
    const b = fromBits?.find((x) => x.name === en);
    if (fromBits && !b) warn(de, `5e-bits kennt „${en}“ nicht`);
    species.push({
      id: srdId('species', srdSlug(en)), category: 'species', name: de, nameEn: en, parent: G('species'), order: k, pdfPage: page,
      body: [{ type: 'p', c: text(head[4]) }], creatureType: head[1], size: head[2], speed: head[3], traits,
    });
  });
  if (species.length !== SPECIES.length) warn('Spezies', `${species.length} von ${SPECIES.length}`);
}

// ------------------------------------------------------------------ Talente

const feats = [];
{
  const ls = lines(pageList, 98, 100, repairs, HEADINGS);
  const start = ls.findIndex((l) => l.t === 'Herkunftstalente');
  const groupNames = Object.values(FEAT_GROUPS);
  const part = ls.slice(start).filter((l) => !groupNames.includes(l.t));
  const fromBits = bits('Feats.json');
  const labels = new Set([
    'Kann wiederholt werden', 'Zwei Zaubertricks', 'Zauber des 1. Grades', 'Zauberwechsel', 'Initiative-Übung', 'Initiativetausch',
    'Attributswerterhöhung', 'Zuschlagen und packen', 'Angriffsvorteil', 'Flinker Ringer', 'Flimmerschritte', 'Unübertroffenes Zielen',
    'Schattentarnung', 'Schattige Gestalt', 'Schicksal verbessern', 'Verteidigung überwinden', 'Überwältigender Schlag', 'Wahrer Blick',
    'Freies Zauberwirken',
  ]);
  const order = {};
  const cut = cutEntries(part, FEATS, 'Talente');
  cut.res.forEach(({ e: [de, en, cat], page, lines: body }) => {
    const first = body.find((l) => l.t)?.t ?? '';
    const m = /^(Herkunftstalent|Allgemeines Talent|Kampfstil-Talent|Epische-Gabe-Talent)(?: \(Voraussetzung: (.*?)\))?\s*(.*)$/.exec(first);
    if (!m) return warn(de, `Kategoriezeile nicht lesbar: ${first}`);
    const rest = body.slice(body.findIndex((l) => l.t) + 1);
    const ls2 = [...(m[3] ? [{ t: m[3], page, joined: true }] : []), ...rest].map((l) => ({ ...l, joined: true }));
    const fbody = blocks(ls2, { where: de, labels });
    const repeatable = fbody.some((b) => b.type === 'p' && typeof b.c[0] === 'object' && b.c[0].text === 'Kann wiederholt werden:');
    const b = fromBits?.find((x) => x.name === en);
    if (fromBits && !b) warn(de, `5e-bits kennt „${en}“ nicht`);
    if (b && b.type !== cat) warn(de, `Kategorie weicht von 5e-bits ab: ${cat} / ${b.type}`);
    if (b && Boolean(b.repeatable) !== repeatable) warn(de, `„Kann wiederholt werden“ weicht von 5e-bits ab`);
    order[cat] = (order[cat] ?? -1) + 1;
    feats.push({
      id: srdId('feats', srdSlug(en)), category: 'feats', name: de, nameEn: en, parent: G(`feats-${cat}`), order: order[cat], pdfPage: page,
      body: withSpells(fbody), featCategory: cat, categoryText: m[1], prerequisite: m[2] ?? '', repeatable,
    });
  });
  if (fromBits && fromBits.length !== feats.length) warn('Talente', `${feats.length} umgesetzt, 5e-bits: ${fromBits.length}`);
}

// Zustände gegen 5e-bits
{
  const fromBits = bits('Conditions.json');
  if (fromBits) {
    for (const c of conditions) if (!fromBits.some((x) => x.name === c.nameEn)) warn(c.name, `5e-bits kennt „${c.nameEn}“ nicht`);
    if (fromBits.length !== conditions.length) warn('Zustände', `${conditions.length} umgesetzt, 5e-bits: ${fromBits.length}`);
  }
}

// ------------------------------------------------------------------ Prüfen und schreiben

/** Verweise einer Seite auf sich selbst („In der Tabelle „Waffen“ …“ auf der Seite „Waffen“) werden zu Text. */
function noSelfRefs(x, id) {
  if (Array.isArray(x)) {
    // nur Text, aus dem ein Verweis wurde, mit dem Text daneben verbinden (andere Listen bleiben, wie sie sind)
    const out = [];
    let glue = false;
    for (const v of x) {
      const y = noSelfRefs(v, id);
      const replaced = typeof y === 'string' && typeof v !== 'string';
      if (typeof y === 'string' && typeof out[out.length - 1] === 'string' && (replaced || glue)) out[out.length - 1] += y;
      else out.push(y);
      glue = replaced;
    }
    return out;
  }
  if (x && typeof x === 'object') {
    if (x.type === 'ref' && x.id === id) return x.text;
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'id' ? v : noSelfRefs(v, id)]));
  }
  return x;
}
const strip = (e) => JSON.parse(JSON.stringify(noSelfRefs(e, e.id)));
const files = { rules, conditions, species, backgrounds, feats };
const own = new Set(Object.values(files).flat().map((e) => e.id));
const structure = JSON.parse(readFileSync(join(outDir, 'structure.json'), 'utf8'));
for (const k of ['groups', 'pages', 'fieldSets', 'templates']) for (const x of structure[k]) own.add(x.id);
for (const id of spellIds.values()) own.add(id);
const seen = new Set();
for (const e of Object.values(files).flat()) {
  if (seen.has(e.id)) warn(e.id, 'Kennung doppelt');
  seen.add(e.id);
  const refs = JSON.stringify(e).match(/srd-5\.2\.1:[a-zA-Z]+:[a-z0-9/-]+/g) ?? [];
  for (const r of refs) if (!own.has(r)) warn(e.id, `Verweis ins Leere: ${r}`);
}
for (const [cat, list] of Object.entries(files)) writeSrdFile(join(outDir, `${cat}.json`), cat, list.map(strip));
const counts = Object.entries(files).map(([k, v]) => `${k} ${v.length}`).join(', ');
const kinds = ['chapter', 'glossary', 'property', 'mastery'].map((k) => `${k} ${rules.filter((r) => r.kind === k).length}`).join(', ');
const summary = `Geschrieben: ${counts} (rules: ${kinds}); Verweise auf Zauber: ${spellIds.size ? 'ja' : 'nein (spells.json fehlt)'}`;
if (a.report) writeFileSync(a.report, `${summary}\n${report.join('\n')}\n`, 'utf8');
console.log(summary);
console.log(`${report.length} Meldungen${a.report ? ` in ${a.report}` : ''}`);
if (!a.report) for (const r of report) console.log(`  ${r}`);
