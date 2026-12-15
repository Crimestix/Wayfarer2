// Umsetzung der magischen Gegenstände (SRD 5.2.1, deutsch) nach content/srd-5.2.1/de/magicItems.json.
//
//   node scripts/srd/magische-gegenstaende.mjs --pdf <DE_SRD_CC_v5.2.1.pdf> [--bits <5e-bits 2024/en>] [--out <ordner>]
//   node scripts/srd/magische-gegenstaende.mjs --de <raw.txt> --de-layout <layout.txt> [--bits …] [--out …]
//
// Nur Node-Bordmittel. --bits (Ordner mit 5e-bits „Magic-Items.json“, MIT) dient nur zum Gegenprüfen.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { args, readDe, readBits, pageLines, paragraphStarts, paragraphs, para, inlines, isStart, srdSlug, srdId, writeSrdFile, joinLines, fixes } from './gegenstaende-lib.mjs';
import { MAGIC, MAGIC_SLUG, MAGIC_CATEGORY_FIX, WEAPONS, ARMOR } from './gegenstaende-namen.mjs';
import { MAGIC_TABLES } from './magische-gegenstaende-tabellen.mjs';

const FIRST_PAGE = 242;
const LAST_PAGE = 294;

const CATEGORY = {
  Rüstung: 'armor',
  Trank: 'potion',
  Ring: 'ring',
  Zepter: 'rod',
  Schriftrolle: 'scroll',
  Stab: 'staff',
  Zauberstab: 'wand',
  Waffe: 'weapon',
  'Wundersamer Gegenstand': 'wondrous',
};
const CAT_START = /^(Rüstung|Trank|Ring|Zepter|Schriftrolle|Stab|Zauberstab|Waffe|Wundersamer Gegenstand)( \(|,)/;
const RARITY_WORD = /(gewöhnlich|ungewöhnlich|selten|legendär|Artefakt|Seltenheit variiert)/;

/**
 * Verweise auf Zauber: „Zauber Fluch brechen“ → Verweis auf die Zauberseite. Die Namen kommen aus der fertigen
 * spells.json (Umsetzung der Zauber); fehlt sie, bleiben die Namen einfacher Text.
 */
let EXTRA = [];
export function spellLinks(spells) {
  const byName = new Map(spells.map((e) => [e.name, e.id]));
  const esc = [...byName.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!esc.length) return [];
  const names = esc.join('|');
  const after = '(?![A-Za-zÄÖÜäöüß])';
  return [
    { re: new RegExp(`(?<=\\bZauber(?:s|n)? „?)(${names})${after}`, 'g'), id: (m) => byName.get(m[1]) },
    { re: new RegExp(`^(${names})(?= \\(|$)`, 'g'), id: (m) => byName.get(m[1]) },
  ];
}

/** Problemliste für den Bericht. */
const report = { warnings: [], notes: [] };
const warn = (at, text) => report.warnings.push(`${at}: ${text}`);

export function convertMagicItems({ raw, layout }, bits, spells = []) {
  EXTRA = spellLinks(spells);
  const lines = pageLines(raw, FIRST_PAGE, LAST_PAGE);
  const starts = paragraphStarts(layout, FIRST_PAGE, LAST_PAGE);
  const known = new Map(MAGIC.map(([de, en]) => [de, en]));
  const bal = (s) => (s.match(/\(/g) ?? []).length - (s.match(/\)/g) ?? []).length;

  // 1. Einträge finden: Kopfzeile(n) + Kategoriezeile(n).
  const heads = [];
  for (let i = 0; i < lines.length; i++) {
    if (!CAT_START.test(lines[i].t)) continue;
    let j = i;
    let cat = lines[i].t;
    while ((bal(cat) > 0 || /(,| oder| und| sehr)$/.test(cat) || /^\(erfordert/.test(lines[j + 1].t)) && j < i + 4) cat += ` ${lines[++j].t}`;
    if (!RARITY_WORD.test(cat)) continue;
    let h = [lines[i - 1]];
    if (/^[a-zäöü]/.test(lines[i - 1].t) || /(-| und| oder| der| des)$/.test(lines[i - 2].t)) h = [lines[i - 2], lines[i - 1]];
    const name = joinLines(h.map((x) => x.t));
    if (!known.has(name)) {
      warn(name, 'Überschrift nicht in der Namensliste – übersprungen');
      continue;
    }
    heads.push({ name, cat: joinLines(cat.split(/(?<=-)\s/)), headAt: i - h.length, bodyAt: j + 1, page: lines[i].page });
  }
  for (const [de] of MAGIC) if (!heads.some((h) => h.name === de)) warn(de, 'im PDF nicht gefunden');

  // 2. Tabellen herauslösen (Zeilen markieren), ihrem Eintrag zuordnen.
  const taken = new Set();
  const tablesOf = new Map();
  for (const spec of MAGIC_TABLES) {
    const owner = heads.find((h) => h.name === spec.in);
    if (!owner) {
      warn(spec.in, 'Tabelle: Eintrag fehlt');
      continue;
    }
    const nextHead = heads[heads.indexOf(owner) + 1]?.headAt ?? lines.length;
    const at = findLine(lines, spec.from, owner.bodyAt, spec.before ? owner.headAt : null, taken);
    if (at < 0) {
      warn(spec.in, `Tabelle „${spec.from}“ nicht gefunden`);
      continue;
    }
    let end;
    if (spec.to) {
      end = findLine(lines, spec.to, at, null, taken);
      if (end < 0) {
        warn(spec.in, `Tabellenende „${spec.to}“ nicht gefunden`);
        continue;
      }
    } else end = (at < owner.headAt ? heads.find((h) => h.headAt > at).headAt : nextHead) - 1;
    let first = at;
    if (spec.titleLine) {
      if (lines[at - 1]?.t !== spec.titleLine) warn(spec.in, `Tabellentitel „${spec.titleLine}“ steht nicht vor „${spec.from}“`);
      else first = at - 1;
    }
    const block = buildTable(spec, lines.slice(at, end + 1).map((l) => l.t));
    for (let k = first; k <= end; k++) taken.add(k);
    const list = tablesOf.get(owner.name) ?? [];
    list.push({ at: at >= owner.bodyAt && at < nextHead ? first : Infinity, block });
    tablesOf.set(owner.name, list);
  }

  // 3. Einträge bauen.
  const bitsByIndex = new Map((bits ?? []).map((b) => [b.index, b]));
  const equipmentByName = new Map([...WEAPONS, ...ARMOR].map(([de, en]) => [de.toLowerCase(), srdId('equipment', srdSlug(en))]));
  const entries = [];
  const orderIn = new Map();
  heads.forEach((h, k) => {
    const nameEn = known.get(h.name);
    const slug = MAGIC_SLUG[nameEn] ?? srdSlug(nameEn);
    const end = heads[k + 1]?.headAt ?? lines.length;
    const c = parseCategory(h.cat, h.name);
    const categoryKey = MAGIC_CATEGORY_FIX[h.name] ?? c.key;
    if (MAGIC_CATEGORY_FIX[h.name]) report.notes.push(`${h.name}: Kategorie im PDF „${c.text}“, nach dem englischen SRD als ${categoryKey} eingeordnet`);
    const tables = (tablesOf.get(h.name) ?? []).sort((x, y) => x.at - y.at);
    const inside = tables.filter((t) => t.at !== Infinity);
    const fullBody = [];
    let chunk = [];
    let ti = 0;
    for (let i = h.bodyAt; i < end; i++) {
      while (ti < inside.length && inside[ti].at === i) {
        fullBody.push(...textBlocks(chunk, starts), inside[ti++].block);
        chunk = [];
      }
      if (!taken.has(i)) chunk.push(lines[i]);
    }
    fullBody.push(...textBlocks(chunk, starts), ...tables.filter((t) => t.at === Infinity).map((t) => t.block));
    const parent = srdId('group', `magic-items-${categoryKey}`);
    orderIn.set(parent, (orderIn.get(parent) ?? 0) + 1);
    const entry = {
      id: srdId('magicItems', slug),
      category: 'magicItems',
      name: h.name,
      nameEn,
      parent,
      order: orderIn.get(parent),
      body: fullBody,
      pdfPage: h.page,
      categoryText: c.text,
      categoryKey,
      rarityText: c.rarityText,
      rarity: c.rarity,
      attunement: c.attunement,
      ...(c.attunementNote ? { attunementNote: c.attunementNote } : {}),
      attunementText: c.attunement ? (c.attunementNote ? `Ja (${c.attunementNote})` : 'Ja') : 'Nein',
      effect: effectOf(h.name, fullBody, c.rarity),
    };
    const base = baseOf(c.text, equipmentByName);
    if (base) entry.base = base;
    entries.push(entry);
    if (bits) crossCheck(entry, bitsByIndex.get(slug));
  });
  return { entries, report };
}

/** Sucht eine Zeile mit genau diesem Text ab `from` (sonst rückwärts ab `back`), die noch nicht vergeben ist. */
function findLine(lines, text, from, back, taken) {
  if (back !== null && back !== undefined) {
    for (let i = back; i >= 0; i--) if (lines[i].t === text && !taken.has(i)) return i;
    return -1;
  }
  for (let i = from; i < lines.length; i++) if (lines[i].t === text && !taken.has(i)) return i;
  return -1;
}

// ------------------------------------------------------------------ Kategorie, Seltenheit, Einstimmung

const RARITY = [
  ['sehr selten', 'very-rare'],
  ['ungewöhnlich', 'uncommon'],
  ['gewöhnlich', 'common'],
  ['selten', 'rare'],
  ['legendär', 'legendary'],
  ['Artefakt', 'artifact'],
];

function parseCategory(s, at) {
  const m = /^(Rüstung|Trank|Ring|Zepter|Schriftrolle|Stab|Zauberstab|Waffe|Wundersamer Gegenstand)(?: \(([^)]*)\))?, (.*)$/.exec(s);
  if (!m) {
    warn(at, `Kategoriezeile unlesbar: ${s}`);
    return { key: 'wondrous', text: s, rarityText: '', rarity: 'varies', attunement: false };
  }
  let rest = m[3];
  let attunement = false;
  let attunementNote;
  const att = /\s*\(erfordert Einstimmung(?: ([^)]*))?\)$/.exec(rest);
  if (att) {
    attunement = true;
    attunementNote = att[1]?.trim() || undefined;
    rest = rest.slice(0, att.index);
  }
  const rarityText = rest.trim();
  const single = RARITY.find(([w]) => rarityText === w);
  const rarity = single ? single[1] : 'varies';
  const text = m[2] ? `${m[1]} (${m[2]})` : m[1];
  return { key: CATEGORY[m[1]], text, rarityText: rarityText.charAt(0).toUpperCase() + rarityText.slice(1), rarity, attunement, attunementNote };
}

/** Grundgegenstand, wenn die Kategorie genau eine Waffe/Rüstung nennt („Waffe (Dolch)“). */
function baseOf(text, equipmentByName) {
  const m = /^(?:Waffe|Rüstung) \(([^),]+)\)$/.exec(text);
  if (!m || / oder |beliebig/.test(m[1])) return undefined;
  return equipmentByName.get(m[1].toLowerCase());
}

// ------------------------------------------------------------------ Wirkung

/** „Wirkung“ in fester Schreibweise aus eindeutigen Boni ohne Bedingung; Varianten („+1, +2 oder +3“) bleiben leer. */
function effectOf(name, body, rarity) {
  if (/\+1, \+2/.test(name) || rarity === 'varies') return '';
  const text = body
    .filter((b) => b.type === 'p')
    .map((b) => b.c.map((c) => (typeof c === 'string' ? c : c.text)).join(''))
    .join(' ');
  const out = [];
  for (const whole of text.split(/(?<=\.)\s+/)) {
    // Nur der Satzteil mit dem Bonus zählt; eine Bedingung darin oder direkt dahinter („, sofern …“) schließt ihn aus.
    const at = whole.search(/Bonus von \+\d/);
    if (at < 0) continue;
    const from = whole.lastIndexOf(', ', at) + 1;
    const sentence = whole.slice(from);
    if (/gegen |sofern|solange du keine|wenn du keine/.test(sentence.split(/, (?!sofern)/)[0]) || /^[^,]*, sofern/.test(sentence)) continue;
    let m;
    if ((m = /Bonus von \+(\d) auf (?:deine )?(?:Rüstungsklasse|RK) und (?:auf )?(?:alle )?Rettungswürfe/.exec(sentence))) out.push(`RK +${m[1]}`, `Rettungswürfe +${m[1]}`);
    else if ((m = /Bonus von \+(\d) auf (?:deine )?(?:Rüstungsklasse|RK)\b/.exec(sentence))) out.push(`RK +${m[1]}`);
    if ((m = /Bonus von \+(\d) auf Angriffs- und Schadenswürfe/.exec(sentence))) out.push(`Angriffswürfe +${m[1]}`, `Schadenswürfe +${m[1]}`);
  }
  return [...new Set(out)].join('; ');
}

// ------------------------------------------------------------------ Text

/**
 * Zeilen eines Eintrags → Bausteine: Zwischenüberschriften (kurze Zeile ohne Satzzeichen zwischen zwei
 * Absatzanfängen), Aufzählungen („• …“), Absätze mit fettem Vorspann.
 */
function textBlocks(chunk, starts) {
  const out = [];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    let list = null;
    for (const p of paragraphs(run, starts)) {
      if (p.startsWith('• ')) {
        if (!list) out.push((list = { type: 'ul', items: [] }));
        list.items.push([{ type: 'p', c: inlines(p.slice(2), EXTRA) }]);
      } else {
        list = null;
        out.push(para(p, EXTRA));
      }
    }
    run = [];
  };
  chunk.forEach((l, i) => {
    const prev = chunk[i - 1];
    const next = chunk[i + 1];
    const heading =
      !/[.,;:!?“]/.test(l.t) &&
      l.t.length < 40 &&
      /^[A-ZÄÖÜ]/.test(l.t) &&
      (!prev || /[.!?:)“]$/.test(prev.t)) &&
      next &&
      isStart(starts, l) &&
      isStart(starts, next);
    if (heading) {
      flush();
      out.push({ type: 'h', level: 2, c: [l.t] });
    } else run.push(l);
  });
  flush();
  return out;
}

// ------------------------------------------------------------------ Tabellen

const RANGE = /^(\d+)(?:–(\d+))?$/;

/** Baut einen Tabellenbaustein nach seiner Beschreibung (siehe magische-gegenstaende-tabellen.mjs). */
export function buildTable(spec, raw) {
  const cell = (s) => inlines(s.trim(), EXTRA);
  const head = spec.head.map((h) => [h]);
  let rows = [];
  const body = raw.filter((t) => t !== spec.from && !(spec.skip ?? []).includes(t));
  if (spec.rows === 'statblock') return statBlock(spec, raw);
  if (spec.rows === 'dice') {
    // Würfeltabelle: Zeilen beginnen mit dem nächsten Bereich („2–10 …“); andere Zeilen setzen die Zelle fort.
    let next = 1;
    for (const t of body) {
      const m = /^(\d+)(?:–(\d+))? (.*)$/.exec(t);
      if (m && Number(m[1]) === next) {
        next = Number(m[2] ?? m[1]) + 1;
        rows.push([m[2] ? `${m[1]}–${m[2]}` : m[1], m[3]]);
      } else if (rows.length) rows[rows.length - 1][1] = joinLines([rows[rows.length - 1][1], t]);
      else warn(spec.in, `Tabelle: Zeile vor der ersten Zeile „${t}“`);
    }
    if (spec.cols) rows = rows.map(([r, rest]) => [r, ...splitCols(spec, rest)]);
  } else if (spec.rows === 'pairs') {
    // Zwei Tabellenhälften nebeneinander: erst alle linken, dann alle rechten Zeilen.
    const left = [];
    const right = [];
    for (const t of body) {
      const m = spec.pair.exec(t);
      if (!m) {
        warn(spec.in, `Tabelle: Zeile unlesbar „${t}“`);
        continue;
      }
      const n = (m.length - 1) / 2;
      left.push(m.slice(1, 1 + n));
      right.push(m.slice(1 + n));
    }
    rows = [...left, ...right];
  } else if (spec.rows === 'charges') {
    // „Zauber Ladungskosten“: Zeile endet mit einer Zahl (oder „… Ladung …“); kleingeschriebene/Klammer-Zeilen setzen fort.
    for (const t of body) {
      const m = /^(.+?) (\d+(?: Ladung.*)?)$/.exec(t);
      if (m && !/^[a-z(]/.test(t)) rows.push([m[1], m[2]]);
      else if (rows.length) rows[rows.length - 1][1] = joinLines([rows[rows.length - 1][1], t]);
    }
  } else if (spec.rows instanceof RegExp) {
    for (const t of body) {
      const m = spec.rows.exec(t);
      if (m) rows.push(m.slice(1));
      else warn(spec.in, `Tabelle: Zeile unlesbar „${t}“`);
    }
  } else rows = spec.rows;
  for (const r of rows) if (r.length !== head.length) warn(spec.in, `Tabelle „${spec.title ?? spec.from}“: Zeile mit ${r.length} statt ${head.length} Zellen`);
  const block = { type: 'table', head: head.map((h) => cell(h[0])), rows: rows.map((r) => r.map((c) => cell(String(c)))) };
  return spec.title ? { type: 'table', title: spec.title, head: block.head, rows: block.rows } : block;
}

/** Kleiner Wertekasten im Text eines Gegenstands (Riesenfliege, Avatar des Todes) → Hinweiskasten. */
function statBlock(spec, raw) {
  const c = [{ type: 'p', c: [{ type: 'b', text: raw[0] }] }, { type: 'p', c: [{ type: 'i', text: raw[1] }] }];
  const LABELS = /^(RK|Initiative|TP|Bewegungsrate|Fertigkeiten|Resistenzen|Immunitäten|Anfälligkeiten|Ausrüstung|Sinne|Sprachen|HG)\b/;
  let i = 2;
  const labelled = (text) => {
    const out = [];
    for (const part of text.split(/ (?=(?:Initiative|TP) )/)) {
      const m = LABELS.exec(part);
      if (out.length) out.push(' · ');
      if (m) out.push({ type: 'b', text: m[1] }, ...inlines(part.slice(m[1].length)));
      else out.push(...inlines(part));
    }
    return { type: 'p', c: out };
  };
  for (; i < raw.length && raw[i] !== 'MOD RW MOD RW MOD RW'; i++) c.push(labelled(raw[i]));
  const rows = [];
  for (i++; i < raw.length && /^Stä|^Int/.test(raw[i]); i++)
    for (const m of raw[i].matchAll(/(Stä|Ges|Kon|Int|Wei|Cha) (\d+) (\S+) (\S+)/g)) rows.push([m[1], m[2], m[3], m[4]].map((x) => [x]));
  c.push({ type: 'table', head: [[''], ['Wert'], ['MOD'], ['RW']], rows });
  const rest = [];
  for (; i < raw.length; i++) {
    if (LABELS.test(raw[i]) || raw[i] === 'Merkmale' || raw[i] === 'Aktionen' || !rest.length) rest.push([raw[i]]);
    else rest[rest.length - 1].push(raw[i]);
  }
  for (const group of rest) {
    const text = joinLines(group);
    if (text === 'Merkmale' || text === 'Aktionen') c.push({ type: 'p', c: [{ type: 'b', text }] });
    else if (LABELS.test(text)) c.push(labelled(text));
    else for (const p of paragraphs(group.map((t) => ({ t, page: 0 })), new Map())) c.push(para(p, EXTRA));
  }
  return { type: 'note', c };
}

function splitCols(spec, rest) {
  const m = spec.cols.exec(rest);
  if (!m) {
    warn(spec.in, `Tabelle: Spalten unlesbar „${rest}“`);
    return [rest];
  }
  return m.slice(1);
}

// ------------------------------------------------------------------ Gegenprüfung mit 5e-bits

const BITS_RARITY = { common: 'common', uncommon: 'uncommon', rare: 'rare', 'very rare': 'very-rare', legendary: 'legendary', artifact: 'artifact' };
const BITS_CATEGORY = { armor: ['armor'], weapons: ['weapon'], potions: ['potion'], rings: ['ring'], staffs: ['staff'], wands: ['wand'], 'wondrous-items': ['wondrous', 'rod', 'scroll'] };

function crossCheck(e, b) {
  if (!b) return warn(e.name, `5e-bits kennt „${e.id}“ nicht`);
  const r = BITS_RARITY[b.rarity.name.toLowerCase()] ?? 'varies';
  if (r !== e.rarity) warn(e.name, `Seltenheit ${e.rarity} ≠ 5e-bits ${b.rarity.name}`);
  if (b.attunement !== e.attunement) warn(e.name, `Einstimmung ${e.attunement} ≠ 5e-bits ${b.attunement}`);
  const cats = BITS_CATEGORY[b.equipment_category.index] ?? [];
  if (!cats.includes(e.categoryKey)) warn(e.name, `Kategorie ${e.categoryKey} ≠ 5e-bits ${b.equipment_category.index}`);
}

// ------------------------------------------------------------------ Aufruf

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/').replace(/^(?=[A-Za-z]:)/, '/')}`) {
  const a = args();
  const de = readDe(a);
  const bits = readBits(a.bits, 'Magic-Items.json');
  const here = dirname(fileURLToPath(import.meta.url));
  const spellsPath = a.spells ?? join(here, '../../content/srd-5.2.1/de/spells.json');
  const spells = existsSync(spellsPath) ? JSON.parse(readFileSync(spellsPath, 'utf8')).entries : [];
  if (!spells.length) console.log('Hinweis – keine spells.json gefunden, Zaubernamen bleiben ohne Verweis');
  const { entries } = convertMagicItems(de, bits, spells);
  const out = a.out ?? 'content/srd-5.2.1/de';
  writeSrdFile(join(out, 'magicItems.json'), 'magicItems', entries);
  console.log(`magicItems: ${entries.length} Einträge, ${MAGIC_TABLES.length} Tabellen, Trennungen repariert: ${fixes.hyphen}`);
  for (const n of report.notes) console.log(`Hinweis – ${n}`);
  for (const w of report.warnings) console.log(`Warnung – ${w}`);
  if (!bits) console.log('Hinweis – ohne --bits keine Gegenprüfung mit 5e-bits');
}
