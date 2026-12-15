// Wesen (Bestiarium) aus dem deutschen SRD 5.2.1 → content/srd-5.2.1/de/creatures.json
//
// Aufruf (nur auf dem Entwicklerrechner; PDF und Textauszüge werden nicht eingecheckt):
//   pdftotext -enc UTF-8 -raw DE_SRD_CC_v5.2.1.pdf de-raw.txt     (Reihenfolge wie gesetzt, Zeilen wie gedruckt)
//   pdftotext -enc UTF-8      DE_SRD_CC_v5.2.1.pdf de.txt         (nur als Hilfe: dort ist jeder Absatz eine Zeile)
//   node scripts/srd/wesen.mjs <de-raw.txt> <de.txt> <5e-bits Monsters.json> [<Open5e Creature.json>]
//
// Text und Namen kommen aus dem deutschen PDF. Die englischen Daten (5e-bits, MIT; Open5e „srd-2024“ als Ersatz)
// liefern nur den englischen Namen (Zweitname, Kennung) und dienen zum Gegenprüfen der Zahlen. Jede Abweichung wird
// gemeldet; die gedruckten deutschen Zahlen gelten.

import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanText, linkStatblockText, num, srdSlug, sortEntries, writeSrdFile } from './wesen-lib.mjs';


const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const outDir = resolve(root, 'content/srd-5.2.1/de');
const [rawTxt, deTxt, bitsJson, o5Json] = process.argv.slice(2);
if (!rawTxt || !deTxt || !bitsJson) {
  console.error('Aufruf: node scripts/srd/wesen.mjs <de-raw.txt> <de.txt> <Monsters.json> [<Open5e Creature.json>]');
  process.exit(2);
}

const report = { fixes: { soft: 0, camel: 0 }, problems: [], mismatches: [], unmatched: [], notes: [] };
const problem = (at, text) => report.problems.push(`${at}: ${text}`);
const mismatch = (at, text) => report.mismatches.push(`${at}: ${text}`);

// Zauber: deutscher Name → Kennung, nur wenn spells.json beim Lauf schon da ist (sonst keine Verweise).
let spellIndex = null;
{
  const p = resolve(outDir, 'spells.json');
  if (existsSync(p)) {
    spellIndex = new Map();
    for (const e of JSON.parse(readFileSync(p, 'utf8')).entries) {
      spellIndex.set(e.name.toLowerCase(), e.id);
      for (const a of e.aliases ?? []) if (!spellIndex.has(a.toLowerCase())) spellIndex.set(a.toLowerCase(), e.id);
    }
  }
}

// ------------------------------------------------------------------ Zeilen vorbereiten

const SECTIONS = { Merkmale: 'traits', Aktionen: 'actions', Bonusaktionen: 'bonusActions', Reaktionen: 'reactions', 'Legendäre Aktionen': 'legendary' };
const FOOTER = /^(\d+) Systemreferenzdokument 5\.2\.1$/;

/** Vergleichsschlüssel für den Anfang eines Absatzes: nur Buchstaben und Ziffern, ohne Trennzeichen. */
const startKey = (s) => s.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 28);

// Hilfe aus dem gewöhnlichen Auszug: dort beginnt jede Zeile einen Absatz.
const paraStarts = new Set();
for (const l of readFileSync(deTxt, 'utf8').replace(/\r/g, '').split('\n')) {
  const k = startKey(l.replace(/­\s*/g, ''));
  if (k.length >= 20) paraStarts.add(k);
}

const rawAll = readFileSync(rawTxt, 'utf8').replace(/\r/g, '').split('\n');
// Der Teil „Monster von A–Z“: erste Zeile „Monster von A–Z“ hinter einer Fußzeile (nicht das Inhaltsverzeichnis).
const start = rawAll.findIndex((l, i) => l === 'Monster von A–Z' && FOOTER.test((rawAll[i - 1] ?? '').replace(/^\f/, '')));
if (start < 0) throw new Error('„Monster von A–Z“ nicht gefunden');

/** @type {{ text: string, page: number }[]} */
const lines = [];
{
  let page = Number(FOOTER.exec(rawAll[start - 1].replace(/^\f/, ''))[1]);
  for (const l of rawAll.slice(start)) {
    const t = l.replace(/^\f/, '').trim();
    const f = FOOTER.exec(t);
    if (f) {
      page = Number(f[1]);
      continue;
    }
    if (t === '' || t === 'Monster von A–Z' || t === 'Tiere') continue;
    lines.push({ text: t, page });
  }
}

const SIZE_WORDS = { winzig: 'tiny', klein: 'small', mittelgroß: 'medium', groß: 'large', riesig: 'huge', gigantisch: 'gargantuan' };
const SIZE_DE = { tiny: 'Winzig', small: 'Klein', medium: 'Mittelgroß', large: 'Groß', huge: 'Riesig', gargantuan: 'Gigantisch' };
const TYPE_RE = /^(Winzig|Klein|Mittelgroß|Groß|Riesig|Gigantisch)(?:e|er|es)?(?: oder (winzig|klein|mittelgroß|groß|riesig|gigantisch)(?:e|er|es)?)? (.+?), (.+)$/;
const TYPE_KEYS = [
  [/^Aberration/, 'aberration'],
  [/^Tier|^Schwarm winziger Tiere/, 'beast'],
  [/^celestisch/i, 'celestial'],
  [/^Konstrukt/, 'construct'],
  [/^Drache/, 'dragon'],
  [/^Elementar/, 'elemental'],
  [/^Feenwesen/, 'fey'],
  [/^Unhold/, 'fiend'],
  [/^Riese/, 'giant'],
  [/^Humanoide/, 'humanoid'],
  [/^Monstrosität/, 'monstrosity'],
  [/^Schlick/, 'ooze'],
  [/^Pflanze/, 'plant'],
  [/^Untote|^Schwarm winziger Untoter/, 'undead'],
];

// Umbrochene Typzeile („… Untoter (Kleriker), rechtschaffen“ / „böse“) wieder zusammenfügen.
for (let i = 0; i + 2 < lines.length; i++) {
  if (/^(Winzig|Klein|Mittelgroß|Groß|Riesig|Gigantisch)\S* .*[,a-zäöü)]$/.test(lines[i].text) && !/^RK \d/.test(lines[i + 1].text) && /^RK \d/.test(lines[i + 2].text) && /^[a-zäöü ]+$/.test(lines[i + 1].text)) {
    lines[i].text += ` ${lines[i + 1].text}`;
    lines.splice(i + 1, 1);
  }
}

const typeIdx = [];
lines.forEach((l, i) => {
  if (TYPE_RE.test(l.text) && lines[i + 1] && /^RK \d/.test(lines[i + 1].text)) typeIdx.push(i);
});

// ------------------------------------------------------------------ Absätze

const TERMINAL = /[.!?:)“”]$/;
const SPELL_USE = /^(Beliebig oft|Je \d+-mal täglich|\d+-mal täglich(?: je)?)(?: \([^)]*\))?:/;

/** Zwei gedruckte Zeilen zusammenfügen: weiches Trennzeichen weg, „Nah-“ + „oder“ mit Leerzeichen. */
function joinLine(a, b) {
  if (a.endsWith('­')) return a.slice(0, -1) + b;
  if (/[A-Za-zÄÖÜäöüß]-$/.test(a)) {
    // „Nah-“ + „oder“: echter Bindestrich mit Leerzeichen; „Zerfetzen-“ + „Angriff“: Bindestrich bleibt;
    // „Reich-“ + „weite“: Trennstrich am Zeilenende, fällt weg.
    if (/^(oder|und|bzw\.|sowie) /.test(b)) return `${a} ${b}`;
    if (/^[a-zäöüß]/.test(b)) return (report.fixes.hyphen = (report.fixes.hyphen ?? 0) + 1), a.slice(0, -1) + b;
    return a + b;
  }
  return `${a} ${b}`;
}

/**
 * Gedruckte Zeilen → Absätze. Ein neuer Absatz beginnt bei einer Abschnittsüberschrift, einer Zauberzeile, einem
 * „Name: …“ nach Satzende oder dort, wo der gewöhnliche Auszug einen Absatz beginnen lässt (nach Satzende).
 */
function paragraphs(ls) {
  // Übliche Zeilenbreite der Spalte: eine deutlich kürzere Zeile mit Satzende schließt eher einen Absatz.
  const widths = ls.map((l) => l.text.length).sort((a, b) => a - b);
  const typical = widths[Math.floor(widths.length * 0.75)] ?? 50;
  const out = [];
  let prevRaw = '';
  for (let i = 0; i < ls.length; i++) {
    const t = ls[i].text;
    const prev = out[out.length - 1];
    let fresh = prev === undefined || t in SECTIONS || prev.text in SECTIONS || SPELL_USE.test(t);
    const open = prev !== undefined && (prev.text.match(/\(/g) ?? []).length > (prev.text.match(/\)/g) ?? []).length;
    if (open && !(t in SECTIONS)) fresh = false;
    const afterSpell = prev !== undefined && SPELL_USE.test(prev.text) && !prev.text.endsWith(',');
    if (!fresh && !open && (TERMINAL.test(prev.text) || afterSpell) && /^[A-ZÄÖÜ0-9„]/.test(t)) {
      const look = startKey(joinLine(t, ls[i + 1]?.text ?? '').replace(/\u00ad/g, ''));
      const headText = t.includes(':') && !t.endsWith(':') ? t : joinLine(t, ls[i + 1]?.text ?? '');
      if (itemHead(cleanText(headText)) || /^\d+(?:–\d+)?: /.test(t)) fresh = true;
      else if (look.length >= 20 && paraStarts.has(look) && prevRaw.length <= typical - 6) fresh = true;
    }
    if (fresh) out.push({ text: t, page: ls[i].page });
    else prev.text = joinLine(prev.text, t);
    prevRaw = t;
  }
  for (const p of out) p.text = cleanText(p.text, report.fixes);
  return out;
}

// ------------------------------------------------------------------ Text im Fluss

/** Gedruckt kursiv: Angriffs- und Rettungswurf-Bezeichnungen, Treffer/Misserfolg/Erfolg … */
const ITALIC = /(Nah- oder Fernkampfangriffswurf|Nahkampfangriffswurf|Fernkampfangriffswurf|(?:Stärke|Geschicklichkeits|Konstitutions|Intelligenz|Weisheits|Charisma)rettungswurf|Treffer oder Fehlschlag|Erfolg oder Misserfolg|Erster Misserfolg|Zweiter Misserfolg|Nachfolgende Misserfolge|Misserfolg|Erfolg|Fehlschlag|Treffer|Auslöser|Antwort):/g;


function inline(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(ITALIC)) {
    const at = m.index;
    // Nur am Anfang oder nach Satzende/Semikolon – sonst ist es gewöhnlicher Text („… der Erfolg: …“ kommt nicht vor).
    const before = text.slice(0, at);
    if (at !== 0 && !/[.;:)] $/.test(before)) continue;
    if (at > last) out.push(text.slice(last, at));
    out.push({ type: 'i', text: `${m[1]}:` });
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  // Zustände klein im Fließtext und Zauber hinter „Zauber“ werden Verweise (gleiche Regel wie wesen-verweise.mjs).
  return out.flatMap((x) => (typeof x === 'string' ? conditionRefs(x) : [x])).flatMap((x) => (typeof x === 'string' ? linkStatblockText(x, spellIndex) : [x]));
}

/** „den Zustand Liegend“: Zustand groß geschrieben hinter „Zustand“ – eindeutig, wird ein Verweis. */
const CONDITIONS = {
  Blind: 'blinded', Bezaubert: 'charmed', Taub: 'deafened', Erschöpfung: 'exhaustion', Verängstigt: 'frightened',
  Gepackt: 'grappled', Kampfunfähig: 'incapacitated', Unsichtbar: 'invisible', Gelähmt: 'paralyzed',
  Versteinert: 'petrified', Vergiftet: 'poisoned', Liegend: 'prone', Festgesetzt: 'restrained', Betäubt: 'stunned',
  Bewusstlos: 'unconscious',
};
function conditionRefs(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/(Zustands?) „?([A-ZÄÖÜ][a-zäöüß]+)“?/g)) {
    const key = CONDITIONS[m[2]];
    if (!key) continue;
    const at = m.index + m[1].length + 1;
    out.push(text.slice(last, at));
    out.push({ type: 'ref', id: `srd-5.2.1:conditions:${key}`, text: m[0].slice(m[1].length + 1) });
    last = m.index + m[0].length;
    report.conditionRefs = (report.conditionRefs ?? 0) + 1;
  }
  out.push(text.slice(last));
  return out.filter((x) => x !== '');
}

/** Wertekästen nennen manche Zauber anders als die Zauberbeschreibung („Fliegen“ = „Flug“, „Körperlosigkeit“ = „Ätherische Gestalten“). */
const SPELL_NAME_IN_STATBLOCK = { fliegen: 'flug', körperlosigkeit: 'ätherische gestalten' };

/** Zauberzeile „Beliebig oft: A, B (Version des 3. Grades)“ → Bezeichnung kursiv, Zauber als Verweise, wenn bekannt. */
function spellLine(text) {
  const m = SPELL_USE.exec(text);
  const label = m[0];
  const rest = text.slice(label.length).trim();
  const out = [{ type: 'i', text: label }, ' '];
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of rest) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  parts.forEach((p, i) => {
    if (i > 0) out.push(', ');
    const pm = /^([^(]+?)(\s*\(.*\))?$/.exec(p);
    const name = pm ? pm[1].trim() : p;
    const id = spellIndex?.get(name.toLowerCase()) ?? spellIndex?.get(SPELL_NAME_IN_STATBLOCK[name.toLowerCase()] ?? '');
    if (id) {
      out.push({ type: 'ref', id, text: name });
      if (pm && pm[2]) out.push(pm[2]);
      report.spellRefs = (report.spellRefs ?? 0) + 1;
    } else {
      out.push(p);
      if (spellIndex) report.notes.push(`Zauber ohne Verweis: „${name}“`);
    }
  });
  return { type: 'p', c: mergeStrings(out) };
}

function mergeStrings(xs) {
  const out = [];
  for (const x of xs) {
    if (typeof x === 'string' && typeof out[out.length - 1] === 'string') out[out.length - 1] += x;
    else if (x !== '') out.push(x);
  }
  return out;
}

// ------------------------------------------------------------------ Textpunkte (Merkmale, Aktionen …)

/** Bezeichnungen, die einen Folgeabsatz einleiten und nie selbst ein Merkmal sind. */
const NOT_ITEM = /^(Auslöser|Antwort|Nachfolgende Misserfolge|Nah- oder Fernkampfangriffswurf|\d+(?:[–-]\d+)?|Misserfolg|Erfolg|Erfolg oder Misserfolg|Erster Misserfolg|Zweiter Misserfolg|Fehlschlag|Treffer|Treffer oder Fehlschlag|Nahkampfangriffswurf|Fernkampfangriffswurf|.*rettungswurf)$/;
const USAGE = /täglich|Aufladung|Rast|Kostet|Hort|pro Runde|je Zug/;

/** „Name (Gebrauch): Text“ → { name, usage, text } oder null. */
function itemHead(text) {
  const m = /^([A-ZÄÖÜ0-9][^:]*?): (.*)$/s.exec(text);
  if (!m) return null;
  let name = m[1].trim();
  if (name.length > 90 || /[.;,]/.test(name.replace(/\([^)]*\)/g, ''))) return null;
  if (name.split(/\s+/).length > 12) return null;
  let usage;
  const um = /^(.*?) \(([^()]*)\)$/.exec(name);
  if (um && USAGE.test(um[2])) {
    name = um[1];
    usage = um[2];
  }
  if (NOT_ITEM.test(name)) return null;
  return { name, usage, text: m[2] };
}

function textItems(paras, at, section) {
  const items = [];
  const intro = [];
  for (const p of paras) {
    if (SPELL_USE.test(p.text)) {
      const cur = items[items.length - 1];
      if (!cur) problem(at, `Zauberzeile ohne Merkmal in ${section}: ${p.text.slice(0, 60)}`);
      else {
        const lastBlock = cur.body[cur.body.length - 1];
        if (lastBlock && lastBlock.type === 'ul') lastBlock.items.push([spellLine(p.text)]);
        else cur.body.push({ type: 'ul', items: [[spellLine(p.text)]] });
      }
      continue;
    }
    if (section === 'legendary' && items.length === 0 && /^Anwendungen legendärer Aktionen/.test(p.text)) {
      const m = /^(Anwendungen legendärer Aktionen:) (.*)$/.exec(p.text);
      intro.push({ type: 'p', c: m ? [{ type: 'b', text: m[1] }, ' ', ...inline(m[2])] : inline(p.text) });
      continue;
    }
    const head = itemHead(p.text);
    if (head) {
      const item = { name: head.name, ...(head.usage ? { usage: head.usage } : {}), body: [{ type: 'p', c: inline(head.text) }] };
      items.push(item);
    } else if (items.length > 0) items[items.length - 1].body.push({ type: 'p', c: inline(p.text) });
    else problem(at, `Absatz ohne Merkmal in ${section}: „${p.text.slice(0, 70)}“`);
  }
  return { items: nestSubItems(items, at), intro };
}

/**
 * Unterpunkte eines Eintrags („Der Vampir hat folgende Schwächen:“ → Zutritt verwehren, Fließendes Wasser …) stehen im
 * PDF als eigene fette Absätze. Sie werden als Liste in den Text des übergeordneten Eintrags gelegt, damit sie nicht als
 * eigene Merkmale oder Aktionen zählen. Die Anzahl je Eintrag steht hier fest (nur diese drei Fälle im SRD 5.2.1).
 */
const SUB_ITEMS = { Vampirschwächen: 4, Brüllen: 3 };
function nestSubItems(items, at) {
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    out.push(it);
    const last = it.body[it.body.length - 1];
    const endsColon = last && last.type === 'p' && typeof last.c[last.c.length - 1] === 'string' && /:$/.test(last.c[last.c.length - 1]);
    if (!endsColon) continue;
    const n = SUB_ITEMS[it.name];
    if (!n) {
      problem(at, `Eintrag „${it.name}“ endet mit Doppelpunkt, Unterpunkte unbekannt`);
      continue;
    }
    const subs = items.slice(i + 1, i + 1 + n);
    if (subs.length !== n) problem(at, `Eintrag „${it.name}“: ${n} Unterpunkte erwartet, ${subs.length} gefunden`);
    it.body.push({
      type: 'ul',
      items: subs.map((x) => {
        const [first, ...more] = x.body;
        const label = { type: 'b', text: `${x.name}${x.usage ? ` (${x.usage})` : ''}:` };
        const head = first && first.type === 'p' ? { type: 'p', c: mergeStrings([label, ' ', ...first.c]) } : { type: 'p', c: [label] };
        return [head, ...(first && first.type !== 'p' ? [first] : []), ...more];
      }),
    });
    i += subs.length;
  }
  return out;
}

// ------------------------------------------------------------------ Kopf des Wertekastens

function parseHeader(head, at) {
  const s = head.join(' ');
  const ac = /RK (\d+)/.exec(s);
  const ini = /Initiative ([+−–-]\d+) \((\d+)\)/.exec(s);
  const hp = /TP (\d+) \(([^)]+)\)/.exec(s) ?? /TP (\d+)/.exec(s);
  const sp = /Bewegungsrate (.+?)(?= RK \d| TP \d| Initiative [+−–-]|$)/.exec(s);
  if (!ac || !ini || !hp || !sp) problem(at, `Kopf unvollständig: ${s}`);
  return {
    ac: ac ? Number(ac[1]) : 0,
    initiative: ini ? { mod: num(ini[1]), score: Number(ini[2]) } : { mod: 0, score: 0 },
    hp: { avg: hp ? Number(hp[1]) : 0, dice: hp && hp[2] ? hp[2].replace(/\s+/g, '').replace(/−/g, '−') : '' },
    speed: sp ? sp[1].trim() : '',
  };
}

const AB = [['Stä', 'str'], ['Ges', 'dex'], ['Kon', 'con'], ['Int', 'int'], ['Wei', 'wis'], ['Cha', 'cha']];
function parseAbilities(s, at) {
  const out = {};
  for (const [de, key] of AB) {
    const m = new RegExp(`${de} ?(\\d+) ([+−–-]\\d+) ([+−–-]?\\d+)`).exec(s);
    if (m && !/^[+−–-]/.test(m[3])) problem(at, `${de}-RW ohne Vorzeichen gedruckt („${m[3]}“), als +${m[3]} gelesen`);
    if (!m) {
      problem(at, `Attribut ${de} fehlt`);
      out[key] = { score: 10, mod: 0, save: 0 };
    } else out[key] = { score: Number(m[1]), mod: num(m[2]), save: num(m[3]) };
  }
  return out;
}

const STAT_KEYS = [
  ['Fertigkeiten', 'skills'],
  ['Anfälligkeiten', 'vulnerabilities'],
  ['Resistenzen', 'resistances'],
  ['Immunitäten', 'immunities'],
  ['Ausrüstung', 'gear'],
  ['Sinne', 'senses'],
  ['Sprachen', 'languages'],
];
function parseStats(s, at) {
  const out = { skills: '', vulnerabilities: '', resistances: '', immunities: '', gear: '', senses: '', languages: '' };
  const hg = /HG (\d+(?:\/\d+)?) \((?:EP ([\d.]+)(?: oder ([\d.]+) im Hort)?|([\d.]+) EP)[;,] ÜB \+(\d+)\)\s*$/.exec(s);
  if (!hg) problem(at, `HG-Zeile unbrauchbar: ${s}`);
  let rest = hg ? s.slice(0, hg.index).trim() : s;
  // Schlüssel in fester Reihenfolge; jeder wird erst hinter dem vorigen gesucht.
  const found = [];
  let from = 0;
  for (const [de, key] of STAT_KEYS) {
    const re = new RegExp(`(?:^| )${de} `, 'g');
    re.lastIndex = from;
    const m = re.exec(rest);
    if (m) {
      found.push({ key, at: m.index, len: m[0].length });
      from = m.index + m[0].length;
    }
  }
  if (found.length === 0 || found[0].at !== 0) problem(at, `Werte-Zeile beginnt unerwartet: ${rest.slice(0, 60)}`);
  found.forEach((f, i) => {
    const end = i + 1 < found.length ? found[i + 1].at : rest.length;
    let v = rest.slice(f.at + f.len, end).trim();
    if (v === '−' || v === '-' || v === '—') v = '';
    out[f.key] = v;
  });
  const cr = hg ? hg[1] : '0';
  const crValue = cr.includes('/') ? Number(cr.split('/')[0]) / Number(cr.split('/')[1]) : Number(cr);
  const xp = hg ? num(hg[2] ?? hg[4]) : 0;
  const xpLair = hg && hg[3] ? num(hg[3]) : undefined;
  return { ...out, cr, crValue, xp, ...(xpLair !== undefined ? { xpLair } : {}), pb: hg ? Number(hg[5]) : 2 };
}

// ------------------------------------------------------------------ Wertekästen lesen

const blocks = [];
for (let b = 0; b < typeIdx.length; b++) {
  const t = typeIdx[b];
  const name = lines[t - 1].text;
  const at = name;
  const tm = TYPE_RE.exec(lines[t].text);
  const s1 = SIZE_WORDS[tm[1].toLowerCase()];
  const s2 = tm[2] ? SIZE_WORDS[tm[2]] : null;
  const sizes = s2 ? [s1, s2] : [s1];
  const size = sizes.map((x) => SIZE_DE[x]).join(' oder ');
  const typeText = tm[3];
  const type = typeText.charAt(0).toUpperCase() + typeText.slice(1);
  const typeKey = TYPE_KEYS.find(([re]) => re.test(typeText))?.[1];
  if (!typeKey) problem(at, `Kreaturentyp unbekannt: ${typeText}`);
  const alignment = tm[4];
  // Kopfzeile unter dem Namen, wörtlich wie gedruckt („Große Aberration, rechtschaffen böse“).
  const header = cleanText(lines[t].text, report.fixes);

  // Ende: Name (und ggf. Familienüberschrift) des nächsten Wertekastens.
  let end = b + 1 < typeIdx.length ? typeIdx[b + 1] - 1 : lines.length;
  let family = null;
  if (b + 1 < typeIdx.length) {
    const cand = lines[end - 1];
    const nextName = lines[end].text;
    if (cand && cand.text.length < 50 && !cand.text.includes(':') && !TERMINAL.test(cand.text) && !(cand.text in SECTIONS)) {
      family = cand.text;
      end -= 1;
    }
    if (family && family !== nextName) report.notes.push(`Familienüberschrift „${family}“ vor „${nextName}“`);
  }

  let i = t + 1;
  const head = [];
  while (i < end && !/^MOD RW/.test(lines[i].text)) head.push(lines[i++].text);
  while (i < end && /^MOD RW/.test(lines[i].text)) i++;
  const abil = [];
  while (i < end && /^(Stä|Int) ?\d/.test(lines[i].text)) abil.push(lines[i++].text);
  const stat = [];
  while (i < end && !(lines[i].text in SECTIONS)) stat.push(lines[i++].text);
  const bodyLines = lines.slice(i, end);

  const h = parseHeader(head, at);
  const abilities = parseAbilities(abil.join(' '), at);
  const st = parseStats(cleanText(stat.reduce((a, x) => (a ? joinLine(a, x) : x), ''), report.fixes), at);

  // Abschnitte
  const paras = paragraphs(bodyLines);
  const sect = { traits: [], actions: [], bonusActions: [], reactions: [], legendary: [] };
  let curSec = null;
  for (const p of paras) {
    if (p.text in SECTIONS) {
      curSec = SECTIONS[p.text];
      continue;
    }
    if (!curSec) problem(at, `Text vor dem ersten Abschnitt: ${p.text.slice(0, 60)}`);
    else sect[curSec].push(p);
  }
  const traits = textItems(sect.traits, at, 'traits').items;
  const actions = textItems(sect.actions, at, 'actions').items;
  const bonusActions = textItems(sect.bonusActions, at, 'bonusActions').items;
  const reactions = textItems(sect.reactions, at, 'reactions').items;
  const leg = sect.legendary.length ? textItems(sect.legendary, at, 'legendary') : null;

  blocks.push({
    name,
    page: lines[t].page,
    header,
    size,
    sizes,
    type,
    typeKey,
    alignment,
    ...h,
    abilities,
    ...st,
    traits,
    actions,
    bonusActions,
    reactions,
    legendary: leg ? { intro: leg.intro, items: leg.items } : null,
  });
}

// ------------------------------------------------------------------ Englische Gegenstücke

const bits = JSON.parse(readFileSync(bitsJson, 'utf8'));
const o5 = o5Json && existsSync(o5Json) ? JSON.parse(readFileSync(o5Json, 'utf8')).map((x) => x.fields ?? x).filter((x) => x.document === 'srd-2024') : [];
const SCORE_EN = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const keyOf = (ac, hp, scores) => `${ac}|${hp}|${scores.join(',')}`;
const bitsBy = new Map();
for (const m of bits) {
  const k = keyOf(m.armor_class?.[0]?.value, m.hit_points, SCORE_EN.map((s) => m[s]));
  bitsBy.set(k, [...(bitsBy.get(k) ?? []), m]);
}
const o5By = new Map();
for (const m of o5) {
  const k = keyOf(m.armor_class, m.hit_points, SCORE_EN.map((s) => m[`ability_score_${s}`]));
  o5By.set(k, [...(o5By.get(k) ?? []), m]);
}
const usedEn = new Set();
const mod = (n) => Math.floor((n - 10) / 2);

function pickByCr(cands, b) {
  if (cands.length <= 1) return cands[0];
  // 5e-bits teilt Gestaltwandler in Gestalten („Werewolf, Human Form“ …); das PDF hat einen Wertekasten.
  const base = new Set(cands.map((m) => String(m.name).replace(/, [^,]+ Form$/, '')));
  if (base.size === 1 && cands.every((m) => / Form$/.test(m.name))) {
    report.notes.push(`${b.name}: ${cands.length} Gestalten in 5e-bits zu einem Wertekasten zusammengefasst`);
    return { ...cands[0], name: [...base][0], forms: cands.map((m) => m.name) };
  }
  const byCr = cands.filter((m) => Math.abs(Number(m.challenge_rating) - b.crValue) < 1e-6 && !usedEn.has(m.name));
  if (byCr.length === 1) return byCr[0];
  const unused = (byCr.length ? byCr : cands).filter((m) => !usedEn.has(m.name));
  if (unused.length > 1) mismatch(b.name, `mehrdeutig: ${unused.map((m) => m.name).join(' / ')} – erster genommen`);
  return unused[0] ?? cands[0];
}

for (const b of blocks) {
  const k = keyOf(b.ac, b.hp.avg, SCORE_EN.map((_, i) => b.abilities[AB[i][1]].score));
  let en = pickByCr(bitsBy.get(k) ?? [], b);
  let src = '5e-bits';
  if (!en) {
    const o = pickByCr(o5By.get(k) ?? [], b);
    if (o) {
      en = o;
      src = 'Open5e';
      report.notes.push(`${b.name}: englischer Name aus Open5e (fehlt in 5e-bits): ${o.name}`);
    }
  }
  if (!en) {
    // Nur ein Attribut weicht ab: gleiche RK, TP und HG, fünf von sechs Attributswerten gleich.
    const de = SCORE_EN.map((_, i) => b.abilities[AB[i][1]].score);
    const near = [
      ...bits.map((m) => ({ m, src: '5e-bits', ac: m.armor_class?.[0]?.value, hp: m.hit_points, s: SCORE_EN.map((x) => m[x]) })),
      ...o5.map((m) => ({ m, src: 'Open5e', ac: m.armor_class, hp: m.hit_points, s: SCORE_EN.map((x) => m[`ability_score_${x}`]) })),
    ].filter((c) => c.ac === b.ac && c.hp === b.hp.avg && Math.abs(Number(c.m.challenge_rating) - b.crValue) < 1e-6 && !usedEn.has(c.m.name) && c.s.filter((v, i) => v === de[i]).length >= 5);
    if (near.length >= 1) {
      en = near[0].m;
      src = near[0].src;
      const diff = SCORE_EN.map((x, i) => (near[0].s[i] !== de[i] ? `${x} ${de[i]} ≠ ${near[0].s[i]}` : '')).filter(Boolean);
      mismatch(`${b.name} / ${en.name}`, `nur ähnlich zugeordnet (${src}): ${diff.join(', ')}`);
    }
  }
  if (!en) {
    report.unmatched.push(`${b.name} (RK ${b.ac}, TP ${b.hp.avg}, HG ${b.cr})`);
    continue;
  }
  usedEn.add(en.name);
  for (const n of en.forms ?? []) usedEn.add(n);
  b.nameEn = en.name;
  b.enSource = src;
  if (src !== '5e-bits') continue;
  // Gegenprüfen
  const at = `${b.name} / ${en.name}`;
  if (Math.abs(en.challenge_rating - b.crValue) > 1e-6) mismatch(at, `HG ${b.cr} ≠ ${en.challenge_rating}`);
  if (en.xp !== undefined && en.xp !== b.xp) mismatch(at, `EP ${b.xp} ≠ ${en.xp}`);
  if (en.xp_in_lair !== undefined && en.xp_in_lair !== b.xpLair) mismatch(at, `EP im Hort ${b.xpLair} ≠ ${en.xp_in_lair}`);
  if (en.proficiency_bonus !== undefined && en.proficiency_bonus !== b.pb) mismatch(at, `ÜB ${b.pb} ≠ ${en.proficiency_bonus}`);
  const typeEn = String(en.type).toLowerCase();
  if (!typeEn.startsWith(b.typeKey) && !(typeEn.includes('swarm') && typeEn.includes(b.typeKey))) mismatch(at, `Typ ${b.typeKey} ≠ ${en.type}`);
  const sizeEn = String(en.size).toLowerCase();
  if (!en.forms && !b.sizes.every((s) => sizeEn.includes(s))) mismatch(at, `Größe ${b.sizes.join('/')} ≠ ${en.size}`);
  const dice = (en.hit_points_roll ?? en.hit_dice ?? '').replace(/\s+/g, '').replace(/d/g, 'W').replace(/-/g, '−');
  if (dice && dice !== b.hp.dice) mismatch(at, `TP-Würfel ${b.hp.dice} ≠ ${dice}`);
  const saves = Object.fromEntries((en.proficiencies ?? []).filter((p) => /^Saving Throw: /.test(p.proficiency?.name ?? '')).map((p) => [p.proficiency.name.slice(14).toLowerCase(), p.value]));
  AB.forEach(([, key], i) => {
    const a = b.abilities[key];
    if (a.mod !== mod(a.score)) mismatch(at, `${key}-Mod ${a.mod} passt nicht zu ${a.score}`);
    const exp = saves[key] ?? mod(en[SCORE_EN[i]]);
    if (exp !== a.save) mismatch(at, `${key}-RW ${a.save} ≠ ${exp}`);
  });
  if (b.initiative.score !== 10 + b.initiative.mod) mismatch(at, `Initiative ${b.initiative.mod} (${b.initiative.score}) in sich unstimmig`);
  const o = (o5By.get(k) ?? []).find((x) => x.name === en.name);
  if (o && o.initiative_bonus !== undefined && o.initiative_bonus !== null && o.initiative_bonus !== b.initiative.mod) mismatch(at, `Initiative ${b.initiative.mod} ≠ Open5e ${o.initiative_bonus}`);
  const cnt = (xs) => (Array.isArray(xs) ? xs.length : 0);
  const pairs = [
    ['Merkmale', b.traits.length, cnt(en.special_abilities)],
    ['Aktionen', b.actions.length, cnt(en.actions)],
    ['Bonusaktionen', b.bonusActions.length, cnt(en.bonus_actions)],
    ['Reaktionen', b.reactions.length, cnt(en.reactions)],
    ['Legendäre Aktionen', b.legendary?.items.length ?? 0, cnt(en.legendary_actions)],
  ];
  if (!en.forms) for (const [label, de, enN] of pairs) if (de !== enN) mismatch(at, `${label}: ${de} deutsch, ${enN} englisch`);
}

// Innere Stimmigkeit der TP: Durchschnitt und Bonus (= Würfelzahl × Kon-Mod).
for (const b of blocks) {
  const m = /^(\d+)W(\d+)(?:([+−-])(\d+))?$/.exec(b.hp.dice);
  if (!m) {
    if (b.hp.dice) problem(b.name, `TP-Würfel unlesbar: ${b.hp.dice}`);
    continue;
  }
  const [n, s] = [Number(m[1]), Number(m[2])];
  const bonus = m[3] ? (m[3] === '+' ? 1 : -1) * Number(m[4]) : 0;
  const avg = Math.floor((n * (s + 1)) / 2 + bonus);
  // Druckfehler im deutschen PDF (Balor 23W12+161, Vampir-Vertrauter 10W8+30): passt der Bonus Würfelzahl × Kon-Mod
  // zum gedruckten Durchschnitt, wird der Würfelausdruck danach berichtigt (wie im englischen SRD; vermerkt in ATTRIBUTION.md).
  const fixed = n * b.abilities.con.mod;
  if (avg !== b.hp.avg && bonus !== fixed && Math.floor((n * (s + 1)) / 2 + fixed) === b.hp.avg) {
    const was = b.hp.dice;
    b.hp.dice = `${n}W${s}${fixed === 0 ? '' : fixed > 0 ? `+${fixed}` : `−${-fixed}`}`;
    report.notes.push(`TP-Würfel berichtigt: ${b.name} ${was} → ${b.hp.dice}`);
    continue;
  }
  if (avg !== b.hp.avg) mismatch(b.name, `TP ${b.hp.avg} passt nicht zu ${b.hp.dice} (Durchschnitt ${avg})`);
  if (bonus !== n * b.abilities.con.mod) mismatch(b.name, `TP-Bonus ${bonus} ≠ ${n} × Kon-Mod ${b.abilities.con.mod}`);
}

// Kopfzeile: beginnt mit der Größe und nennt die Gesinnung (wie srdFormat.ts prüft).
for (const b of blocks) {
  const first = b.size.split(' oder ')[0];
  if (!b.header.startsWith(first) || !b.header.includes(b.alignment)) problem(b.name, `Kopfzeile passt nicht: „${b.header}“`);
}

const enNames = new Set(blocks.map((b) => b.nameEn).filter(Boolean));
for (const m of bits) if (!enNames.has(m.name) && !usedEn.has(m.name)) report.notes.push(`5e-bits ohne deutschen Wertekasten: ${m.name}`);

// ------------------------------------------------------------------ Einträge schreiben

if (!spellIndex) report.notes.push('spells.json fehlt beim Lauf – keine Zauberverweise (nach den Zaubern erneut laufen lassen)');

const byGroup = new Map();
for (const b of blocks.filter((x) => x.nameEn)) byGroup.set(b.typeKey, [...(byGroup.get(b.typeKey) ?? []), b]);
const entries = [];
const seenIds = new Set();
for (const [typeKey, list] of byGroup) {
  list.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  list.forEach((b, order) => {
    let slug = srdSlug(b.nameEn);
    if (seenIds.has(slug)) {
      problem(b.name, `Kennung doppelt: ${slug}`);
      slug = `${slug}-${order}`;
    }
    seenIds.add(slug);
    entries.push({
      id: `srd-5.2.1:creatures:${slug}`,
      category: 'creatures',
      name: b.name,
      nameEn: b.nameEn,
      parent: `srd-5.2.1:group:creatures-${typeKey}`,
      order,
      body: [],
      pdfPage: b.page,
      header: b.header,
      size: b.size,
      sizes: b.sizes,
      type: b.type,
      typeKey: b.typeKey,
      alignment: b.alignment,
      ac: b.ac,
      initiative: b.initiative,
      hp: b.hp,
      speed: b.speed,
      abilities: b.abilities,
      skills: b.skills,
      vulnerabilities: b.vulnerabilities,
      resistances: b.resistances,
      immunities: b.immunities,
      gear: b.gear,
      senses: b.senses,
      languages: b.languages,
      cr: b.cr,
      crValue: b.crValue,
      xp: b.xp,
      ...(b.xpLair !== undefined ? { xpLair: b.xpLair } : {}),
      pb: b.pb,
      traits: b.traits,
      actions: b.actions,
      bonusActions: b.bonusActions,
      reactions: b.reactions,
      legendary: b.legendary,
    });
  });
}

writeSrdFile(resolve(outDir, 'creatures.json'), 'creatures', sortEntries(entries));

const reportOut = {
  germanBlocks: blocks.length,
  entries: entries.length,
  fromOpen5e: blocks.filter((b) => b.enSource === 'Open5e').map((b) => `${b.name} = ${b.nameEn}`),
  byType: Object.fromEntries([...byGroup].map(([k, v]) => [k, v.length])),
  fixes: report.fixes,
  spellRefs: report.spellRefs ?? 0,
  conditionRefs: report.conditionRefs ?? 0,
  unmatched: report.unmatched,
  problems: report.problems,
  mismatches: report.mismatches,
  notes: report.notes,
};
console.log(JSON.stringify(reportOut, null, 1));
