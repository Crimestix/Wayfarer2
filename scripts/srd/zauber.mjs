#!/usr/bin/env node
// Wandler „Zauber“: deutsches SRD 5.2.1 (pdftotext -layout) + englische 5e-bits-Daten → content/srd-5.2.1/de/spells.json
//
// Aufruf (Entwicklerrechner, nur Node-Bordmittel):
//   pdftotext -enc UTF-8 -layout DE_SRD_CC_v5.2.1.pdf de_layout.txt
//   pdftotext -enc UTF-8 -raw    DE_SRD_CC_v5.2.1.pdf de_raw.txt
//   node scripts/srd/zauber.mjs --de de_layout.txt --raw de_raw.txt --en <5e-bits 2024>/Spells.json [--out content/srd-5.2.1/de/spells.json] [--debug dump.txt]
//
// Der deutsche Text kommt aus dem PDF (Zweispaltensatz, Absätze an der Einrückung erkannt). Die englischen Daten liefern
// nur den englischen Namen (→ Kennung und Zweitname) und dienen zum Gegenprüfen von Grad, Schule, Klassen, Komponenten,
// Ritual und Konzentration. PDF und Textauszug werden nicht eingecheckt.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// ------------------------------------------------------------------ Aufruf

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
if (!args.de || !args.en || !args.raw) {
  console.error('Aufruf: node scripts/srd/zauber.mjs --de <de_layout.txt> --raw <de_raw.txt> --en <Spells.json> [--out <spells.json>] [--debug <datei>]');
  process.exit(2);
}
const OUT = resolve(args.out ?? 'content/srd-5.2.1/de/spells.json');

// ------------------------------------------------------------------ Vertrag (Spiegel von src/domain/srdFormat.ts)

const SOURCE = 'srd-5.2.1';
function srdSlug(nameEn) {
  return nameEn
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
const spellId = (nameEn) => `${SOURCE}:spells:${srdSlug(nameEn)}`;
const classId = (slug) => `${SOURCE}:classes:${slug}`;

const SCHOOLS = {
  Bann: 'abjuration', Banns: 'abjuration', Bannmagie: 'abjuration',
  Beschwörung: 'conjuration', Beschwörungs: 'conjuration',
  Erkenntnis: 'divination',
  Verzauberung: 'enchantment', Verzauberungs: 'enchantment',
  Hervorrufung: 'evocation', Hervorrufungs: 'evocation',
  Illusion: 'illusion', Illusions: 'illusion',
  Nekromantie: 'necromancy',
  Verwandlung: 'transmutation', Verwandlungs: 'transmutation',
};
// Name der Schule, wie sie im Werte-Feld „Schule“ stehen soll (deutsche Bezeichnung der Schule der Magie).
const SCHOOL_NAME = {
  abjuration: 'Bannmagie', conjuration: 'Beschwörungsmagie', divination: 'Erkenntnismagie', enchantment: 'Verzauberungsmagie',
  evocation: 'Hervorrufungsmagie', illusion: 'Illusionsmagie', necromancy: 'Nekromantie', transmutation: 'Verwandlungsmagie',
};
const CLASSES = {
  Barde: 'bard', Druide: 'druid', Hexenmeister: 'warlock', Kleriker: 'cleric', Magier: 'wizard', Paladin: 'paladin',
  Waldläufer: 'ranger', Zauberer: 'sorcerer',
};

// ------------------------------------------------------------------ 1. Seiten und Spalten

const FOOTER = /^\s*(\d+\s+Systemreferenzdokument 5\.2\.1|Systemreferenzdokument 5\.2\.1\s+\d+)\s*$/;

// -raw hält die Spalten sauber getrennt, verliert aber die Einrückung; er dient nur als Wache beim Spaltenschnitt.
const norm = (x) => x.replace(/\s+/g, ' ').trim();
const RAW_LIST = readFileSync(args.raw, 'utf8').split(/\r?\n/).map(norm).filter((x) => x.length > 0);
const RAW_LINES = new Set(RAW_LIST);
const RAW_STARTS = RAW_LIST;

/** Teilt eine Seite in linke und rechte Spalte: [{t, lead}] je Zeile (lead = Startspalte), leere Zeilen fallen weg. */
function splitColumns(page) {
  const lines = page.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => !FOOTER.test(l));
  // Spaltengrenze = senkrechte Lücke (zwei Leerzeichen breit), durch die möglichst keine Zeile läuft.
  const wide = lines.filter((l) => l.trim() !== '' && l.length > 40);
  let C = 0;
  let best = -1;
  for (let p = 44; p <= 66; p++) {
    let score = 0;
    for (const l of wide) {
      if (l.length <= p || (l[p - 1] === ' ' && l[p - 2] === ' ')) score += 2;
      if (l[p] !== ' ' && l[p - 1] === ' ') score += 1;
    }
    if (score > best) [C, best] = [p, score];
  }
  const left = [];
  const right = [];
  const push = (col, s) => {
    if (s.trim() === '') return;
    col.push({ t: s.trim(), lead: s.length - s.trimStart().length });
  };
  for (const l of lines) {
    if (C === 0 || l.length <= C) {
      push(left, l);
      continue;
    }
    let cut = C;
    if (l[C - 1] !== ' ') {
      // Wort reicht über die Spaltengrenze: nächste Lücke aus mindestens zwei Leerzeichen suchen.
      let found = -1;
      for (let d = 0; d <= 14 && found < 0; d++)
        for (const q of [C + d, C - d]) if (q > 2 && q < l.length && l[q] !== ' ' && l[q - 1] === ' ' && l[q - 2] === ' ') { found = q; break; }
      // Spalten stoßen mit nur einem Leerzeichen aneinander (z. B. „in Höhe bestehen, um …“): Schnitt dort, wo der
      // linke Teil im -raw-Auszug eine ganze Zeile ist und der rechte Teil dort eine Zeile beginnt.
      for (let d = 0; d <= 14 && found < 0; d++)
        for (const q of [C + d, C - d]) {
          if (!(q > 2 && q < l.length && l[q] !== ' ' && l[q - 1] === ' ')) continue;
          const a = norm(l.slice(0, q));
          const b = norm(l.slice(q));
          if (RAW_LINES.has(a) && (RAW_LINES.has(b) || RAW_STARTS.some((x) => x.startsWith(b)))) { found = q; break; }
        }
      if (found < 0) {
        push(left, l);
        continue;
      }
      cut = found;
    }
    push(left, l.slice(0, cut));
    const r = l.slice(cut);
    // Einrückung rechts relativ zur Spaltengrenze messen.
    if (r.trim() !== '') right.push({ t: r.trim(), lead: cut + (r.length - r.trimStart().length) });
  }
  return [left, right];
}

/**
 * Einrückung je Zeile, gemessen an den Nachbarzeilen derselben Spalte (die Spaltengrenze schwankt im Textauszug um
 * ein bis zwei Zeichen): Grundlinie = kleinste Startstelle, die im Fenster mindestens zweimal vorkommt.
 */
function markIndent(col) {
  return col.map((x, i) => {
    const win = col.slice(Math.max(0, i - 30), i + 31).map((y) => y.lead);
    const counts = new Map();
    for (const v of win) counts.set(v, (counts.get(v) ?? 0) + 1);
    const base = Math.min(...[...counts].filter(([, n]) => n >= 2).map(([v]) => v), x.lead);
    const d = x.lead - base;
    return { t: x.t, ind: d >= 1 && d <= 6, deep: d > 6, gap: /\S {3,}\S/.test(x.t) };
  });
}

const text = readFileSync(args.de, 'utf8');
const pages = text.split('\f');
const first = pages.findIndex((p) => /^Beschreibungen der Zauber/m.test(p));
const last = pages.findIndex((p, k) => k > first && /^Regelglossar/m.test(p));
if (first < 0 || last < 0) throw new Error('Zauberkapitel im Textauszug nicht gefunden');

/** Zeilenstrom des Zauberkapitels in Lesereihenfolge (Seite für Seite, links vor rechts). */
const stream = [];
for (let k = first; k < last; k++) {
  for (const col of splitColumns(pages[k])) for (const x of markIndent(col)) stream.push({ ...x, page: k + 1 });
}
const s0 = stream.findIndex((x) => x.t === 'Beschreibungen der Zauber');
stream.splice(0, s0 + 1);


// ------------------------------------------------------------------ 2. Text-Hilfen

/** Fügt umbrochene Zeilen zusammen und repariert Trennungen (weiches Trennzeichen, geschützter Bindestrich). */
function joinText(parts) {
  let s = '';
  for (const raw of parts) {
    const t = raw.trim();
    if (t === '') continue;
    if (s === '') s = t;
    else if (/[­‑]$/.test(s)) s = s.slice(0, -1) + t;
    else if (/[A-Za-zÄÖÜäöüß]-$/.test(s)) s += (/^(und|oder|sowie|bzw\.|als|noch|wie)\b/.test(t) ? ' ' : '') + t;
    else s += ' ' + t;
  }
  return s.replace(/­\s?/g, '').replace(/‑/g, '-').replace(/\s{2,}/g, ' ').trim();
}

const SMALL = new Set(['der', 'die', 'das', 'des', 'dem', 'den', 'von', 'vom', 'mit', 'und', 'oder', 'im', 'in', 'am', 'an', 'zu', 'zum', 'zur', 'auf', 'für', 'gegen', 'nach', 'ohne', 'über', 'aus', 'bei', 'eines', 'einer', 'ein']);
/** „Bezeichnung:“ am Absatzanfang (fett gedruckt im PDF): kurz, Wörter großgeschrieben (Füllwörter und ein Verb am Ende erlaubt). */
function labelOf(t) {
  const m = /^([A-ZÄÖÜ„][^:.!?]{0,60}?):(\s|$)/.exec(t);
  if (!m) return null;
  const label = m[1];
  if ((label.match(/\(/g) ?? []).length !== (label.match(/\)/g) ?? []).length) return null;
  const words = label.replace(/\([^)]*\)/g, '').trim().split(/\s+/);
  if (words.length > 6) return null;
  const ok = words.every((w, i) => /^[A-ZÄÖÜ„0-9]/.test(w) || SMALL.has(w) || (i === words.length - 1 && i > 0 && i <= 2));
  return ok ? label : null;
}

/** Absatz mit fetter Bezeichnung am Anfang. */
function para(t) {
  const fixed = /^(Verwenden von Zauberplätzen höheren Grades|Zaubertrick-Aufwertung):/.exec(t);
  const label = fixed ? fixed[1] : labelOf(t);
  if (!label) return { type: 'p', c: [t] };
  const rest = t.slice(label.length + 1).trim();
  return { type: 'p', c: rest ? [{ type: 'b', text: `${label}:` }, ` ${rest}`] : [{ type: 'b', text: `${label}:` }] };
}

const cell = (t) => (t === '' ? [] : [t]);

// ------------------------------------------------------------------ 3. Sonderfälle: Tabellen und Wertekästen
//
// Tabellen sind im Textauszug verschoben (Zeilen der zweiten Spalte rutschen um eine Zeile), darum stehen sie hier
// von Hand nach dem PDF. Bereich = von der Zeile, die mit `from` beginnt, bis vor die Zeile, die mit `to` beginnt
// (to = null: bis zum Ende des Zaubers).

const t2 = (head, rows, title) => ({ type: 'table', ...(title ? { title } : {}), head: head.map(cell), rows: rows.map((r) => r.map(cell)) });

const ZONES = {
  Ausspähung: [
    {
      from: 'Dein Wissen über das Ziel ist',
      to: 'Bei einem erfolgreichen Rettungswurf ist das Ziel',
      blocks: [
        t2(['Dein Wissen über das Ziel ist …', 'Rettungswurf-Modifikator'], [
          ['… aus zweiter Hand (du hast von dem Ziel gehört)', '+5'],
          ['… aus erster Hand (du bist dem Ziel begegnet)', '+0'],
          ['… umfassend (du kennst das Ziel gut)', '−5'],
        ]),
        t2(['Du hast etwas vom Ziel, und zwar …', 'Rettungswurf-Modifikator'], [
          ['… ein Abbild oder Porträt', '−2'],
          ['… ein Kleidungsstück oder anderen Besitz', '−4'],
          ['… ein Körperteil, eine Haarlocke oder ein Nagelstück', '−10'],
        ]),
      ],
    },
  ],
  Erschaffung: [
    {
      from: 'Materialien ',
      to: 'Verwenden von Zauberplätzen höheren Grades:',
      blocks: [
        t2(['Material', 'Dauer'], [
          ['Pflanzliches Material', '24 Stunden'],
          ['Stein oder Kristall', '12 Stunden'],
          ['Edelmetalle', '1 Stunde'],
          ['Edelsteine', '10 Minuten'],
          ['Adamant oder Mithral', '1 Minute'],
        ], 'Materialien'),
      ],
    },
  ],
  Teleportieren: [
    {
      from: 'Ergebnis der Teleportation',
      to: 'Vertrautheit: Hier werden',
      blocks: [
        t2(['Vertrautheit', 'Missgeschick', 'Ähnliches Gebiet', 'Abseits des Zielorts', 'Am Zielort'], [
          ['Dauerhafter Kreis', '−', '−', '−', '1–100'],
          ['Bezugsgegenstand', '−', '−', '−', '1–100'],
          ['Sehr vertraut', '1–5', '6–13', '14–24', '25–100'],
          ['Mehrfach gesehen', '1–33', '34–43', '44–53', '54–100'],
          ['Einmal gesehen oder Beschreibung erhalten', '1–43', '44–53', '54–73', '74–100'],
          ['Falscher Zielort', '1–50', '51–100', '−', '−'],
        ], 'Ergebnis der Teleportation'),
      ],
    },
  ],
  Vorahnung: [
    {
      from: 'Omen  ',
      to: 'Der Zauber berücksichtigt keinerlei',
      blocks: [
        t2(['Omen', 'Ergebnis des Vorhabens'], [
          ['Wohl', 'Gut'],
          ['Wehe', 'Schlecht'],
          ['Wohl und Wehe', 'Gut und schlecht'],
          ['Gleichgültig', 'Weder gut noch schlecht'],
        ], 'Omen'),
      ],
    },
  ],
  Wetterkontrolle: [
    {
      from: 'Niederschlag',
      to: null,
      blocks: [
        t2(['Stufe', 'Bedingung'], [
          ['1', 'Wolkenlos'],
          ['2', 'Leicht bewölkt'],
          ['3', 'Bewölkt oder Bodennebel'],
          ['4', 'Regen, Hagel oder Schnee'],
          ['5', 'Starkregen, Hagelsturm oder Schneesturm'],
        ], 'Niederschlag'),
        t2(['Stufe', 'Bedingung'], [
          ['1', 'Extrem heiß'],
          ['2', 'Heiß'],
          ['3', 'Warm'],
          ['4', 'Kühl'],
          ['5', 'Kalt'],
          ['6', 'Eisig'],
        ], 'Temperatur'),
        t2(['Stufe', 'Bedingung'], [
          ['1', 'Flaute'],
          ['2', 'Mäßiger Wind'],
          ['3', 'Starker Wind'],
          ['4', 'Starke Böen'],
          ['5', 'Sturm'],
        ], 'Wind'),
      ],
    },
  ],
  Wiedergeburt: [
    {
      from: '1W10 Spezies',
      to: 'Die reinkarnierte Kreatur',
      blocks: [
        t2(['1W10', 'Spezies'], [
          ['1', 'Drachenblütiger'],
          ['2', 'Elf'],
          ['3', 'Erneut würfeln'],
          ['4', 'Gnom'],
          ['5', 'Goliath'],
          ['6', 'Halblingisch'],
          ['7', 'Mensch'],
          ['8', 'Orkisch'],
          ['9', 'Tiefling'],
          ['10', 'Zwerg'],
        ]),
      ],
    },
  ],
  // Nummerierte Tabellen mit mehrzeiligen Zellen: Zeilen werden aus dem Text gelesen.
  Verwirrung: [{ from: '1W10 Verhalten im Zug', to: 'Ein betroffenes Ziel wiederholt', rows: { head: ['1W10', 'Verhalten im Zug'], skip: ['1W10 Verhalten im Zug'] } }],
  Regenbogenwand: [{ from: 'Regenbogenschichten', to: null, rows: { title: 'Regenbogenschichten', head: ['Reihenfolge', 'Effekte'], skip: ['Reihen-', 'folge Effekte'] } }],
  Regenbogenspiel: [{ from: 'Regenbogenstrahlen', to: null, rows: { title: 'Regenbogenstrahlen', head: ['1W8', 'Strahl'], skip: ['1W8 Strahl'] } }],
  'Göttliches Wort': [{ from: 'Effekte von Göttliches Wort', to: null, rows: { title: 'Effekte von Göttliches Wort', head: ['Trefferpunkte', 'Effekt'], skip: ['Treffer\u00AD', 'Treffer', 'punkte Effekt'], start: 0 } }],
  // Wertekästen herbeigerufener Kreaturen.
  'Drachen herbeirufen': [{ from: 'Drakonischer Geist', to: null, statblock: true }],
  'Gegenstände beleben': [{ from: 'Belebter Gegenstand', to: null, statblock: true }],
  'Reittier finden': [{ from: 'Außerweltliches Reittier', to: null, statblock: true }],
  Rieseninsekt: [{ from: 'Rieseninsekt', to: null, statblock: true }],
};

/** Nummerierte Tabelle: eine Zeile beginnt mit der erwarteten Nummer („1“, „2–6“ …), alles andere setzt die Zelle fort. */
function rowsTable(lines, spec) {
  const rows = [];
  let next = spec.start ?? 1;
  for (const x of lines) {
    if (spec.skip.includes(x.t) || (spec.title && x.t === spec.title)) continue;
    const m = /^(\d+)((?:–\d+)?)\s+(.*)$/.exec(x.t);
    if (m && Number(m[1]) === next) {
      rows.push([`${m[1]}${m[2]}`, [m[3]]]);
      next = (m[2] ? Number(m[2].slice(1)) : Number(m[1])) + 1;
    } else if (rows.length) rows[rows.length - 1][1].push(x.t);
    else problems.push({ at: spec.title ?? spec.head.join('/'), text: `Tabellenzeile ohne Nummer: ${x.t}` });
  }
  return {
    type: 'table',
    ...(spec.title ? { title: spec.title } : {}),
    head: spec.head.map(cell),
    rows: rows.map(([n, parts]) => [[n], para(joinText(parts)).c]),
  };
}

const ABIL = /^(Stä|Ges|Kon|Int|Wei|Cha) (\d+) ([+−-]\d+) ([+−-]\d+) (Stä|Ges|Kon|Int|Wei|Cha) (\d+) ([+−-]\d+) ([+−-]\d+) (Stä|Ges|Kon|Int|Wei|Cha) (\d+) ([+−-]\d+) ([+−-]\d+)$/;
const STAT_KEYS = ['RK', 'TP', 'Bewegungsrate', 'Fertigkeiten', 'Resistenzen', 'Immunitäten', 'Anfälligkeiten', 'Sinne', 'Sprachen', 'HG'];
const SECTIONS = ['Merkmale', 'Aktionen', 'Bonusaktionen', 'Reaktionen'];
const NOT_ITEM = /^(Treffer|Misserfolg|Erfolg|Fehlschlag|Der SG|Dein Zauberrettungswurf)/;

/** Wertekasten einer herbeigerufenen Kreatur → Kasten (callout) mit Name, Art, Werten, Attributstabelle und Einträgen. */
function statBlock(lines, at) {
  const out = [{ type: 'p', c: [{ type: 'b', text: lines[0].t }] }];
  let i = 1;
  const typeLines = [];
  while (i < lines.length && !/^RK /.test(lines[i].t)) typeLines.push(lines[i++].t);
  out.push({ type: 'p', c: [{ type: 'i', text: joinText(typeLines) }] });
  let field = null;
  const abil = [];
  let item = null;
  const flushField = () => {
    if (field) out.push({ type: 'p', c: [{ type: 'b', text: field.key }, ` ${joinText(field.parts)}`] });
    field = null;
  };
  const flushItem = () => {
    if (item) out.push(para(joinText(item)));
    item = null;
  };
  let inSections = false;
  for (; i < lines.length; i++) {
    const t = lines[i].t;
    if (/^MOD RW/.test(t)) continue;
    const a = ABIL.exec(t);
    if (a) {
      flushField();
      for (let k = 0; k < 3; k++) abil.push([a[1 + 4 * k], a[2 + 4 * k], a[3 + 4 * k], a[4 + 4 * k]]);
      if (abil.length === 6) out.push({ type: 'table', head: [[], [], ['MOD'], ['RW']], rows: abil.map((r) => r.map((v) => [v.replace(/^-/, '−')])) });
      continue;
    }
    if (SECTIONS.includes(t)) {
      flushField();
      flushItem();
      inSections = true;
      out.push({ type: 'p', c: [{ type: 'b', text: t }] });
      continue;
    }
    if (!inSections) {
      const key = STAT_KEYS.find((k) => t === k || t.startsWith(`${k} `));
      if (key) {
        flushField();
        field = { key, parts: [t.slice(key.length)] };
      } else if (field) field.parts.push(t);
      else problems.push({ at, text: `Wertekasten: Zeile ohne Feld „${t}“` });
      continue;
    }
    const prev = lines[i - 1].t;
    const starts = /^[A-ZÄÖÜ]/.test(t) && !NOT_ITEM.test(t) && /[.)]$/.test(prev) && (/^[^:]{1,40}:/.test(t) || /^[^:(]{1,30}\(/.test(t));
    if (starts || !item) {
      flushItem();
      item = [t];
    } else item.push(t);
  }
  flushField();
  flushItem();
  if (abil.length !== 6) problems.push({ at, text: 'Wertekasten: Attributswerte unvollständig' });
  return [{ type: 'note', c: out }];
}

// ------------------------------------------------------------------ 4. Zauber lesen

const SUB = /^(?:(Bann|Beschwörungs|Erkenntnis|Verzauberungs|Hervorrufungs|Illusions|Nekromantie|Verwandlungs)zauber ([1-9])\. Grades|Zaubertrick (?:der|des) (Bannmagie|Banns|Beschwörung|Erkenntnis|Verzauberung|Hervorrufung|Illusion|Nekromantie|Verwandlung)) \((.*)$/;
const FIELDS = { 'Zeitaufwand:': 'castingTime', 'Reichweite:': 'range', 'Komponenten:': 'componentsText', 'Wirkungsdauer:': 'duration' };
const fieldOf = (t) => Object.keys(FIELDS).find((k) => t.startsWith(k));
const balanced = (s) => (s.match(/\(/g) ?? []).length <= (s.match(/\)/g) ?? []).length;
const endsSentence = (t) => /[.!?:]["“)]?$/.test(t);
/** Diese Absätze beginnen immer neu (im PDF fett, nicht überall eingerückt). */
const FORCE_PARA = /^(Verwenden von Zauberplätzen höheren Grades:|Zaubertrick-Aufwertung:)/;
/** Absätze, deren Einrückung im Textauszug fehlt (gegen das englische SRD geprüft). */
const SPLITS = {
  'Massen-Einflüsterung': ['Jedes Ziel muss einen Weisheitsrettungswurf'],
};

/** Druckfehler im Zaubertitel des deutschen PDFs (der Zauber heißt an allen anderen Stellen so). */
const NAME_FIX = { Leicht: 'Licht' };

const problems = [];
const starts = [];
stream.forEach((x, i) => {
  if (SUB.test(x.t)) starts.push(i - 1);
});

function parseSpell(lines, name, page) {
  const at = name;
  // Untertitel: Schule, Grad, Klassen (kann umbrechen, endet mit „)“).
  let i = 0;
  const sub = [lines[i++].t];
  while (!balanced(sub.join(' ')) && i < lines.length) sub.push(lines[i].t), i++;
  const subtitle = joinText(sub);
  const m = SUB.exec(subtitle);
  const schoolWord = m[1] ?? m[3];
  const level = m[2] ? Number(m[2]) : 0;
  const school = SCHOOLS[schoolWord];
  const classNames = m[4].replace(/\)\s*$/, '').split(/,\s*/);
  const classes = classNames.map((c) => {
    if (!CLASSES[c]) problems.push({ at, text: `unbekannte Klasse „${c}“` });
    return classId(CLASSES[c]);
  });
  // Kopf: vier Felder, Fortsetzungszeilen hängend eingerückt oder in offener Klammer.
  const head = {};
  let cur = null;
  for (; i < lines.length; i++) {
    const x = lines[i];
    const f = fieldOf(x.t);
    if (f) {
      cur = FIELDS[f];
      head[cur] = [x.t.slice(f.length)];
      continue;
    }
    if (!cur) {
      problems.push({ at, text: `Kopfzeile unbekannt: ${x.t}` });
      continue;
    }
    const open = !balanced(head[cur].join(' '));
    if (cur !== 'duration' && !head.duration) head[cur].push(x.t);
    else if (open || x.ind || /[,‑­-]$/.test(head[cur].at(-1))) head[cur].push(x.t);
    else break;
  }
  for (const k of Object.values(FIELDS)) if (!head[k]) problems.push({ at, text: `Feld fehlt: ${k}` });
  const castingTime = joinText(head.castingTime ?? []);
  const range = joinText(head.range ?? []);
  const componentsText = joinText(head.componentsText ?? []);
  const duration = joinText(head.duration ?? []);
  const cm = /^([VGSM](?:, [VGSM])*)(?: \((.*)\))?$/.exec(componentsText);
  if (!cm) problems.push({ at, text: `Komponenten unlesbar: ${componentsText}` });
  const letters = cm ? cm[1].split(', ') : [];
  const components = { v: letters.includes('V'), s: letters.includes('G') || letters.includes('S'), m: letters.includes('M'), ...(cm?.[2] ? { material: cm[2] } : {}) };

  // Rumpf: Sonderbereiche heraustrennen.
  let rest = lines.slice(i);
  const items = []; // Zeilen oder { blocks }
  const zones = ZONES[name] ?? [];
  for (const z of zones) {
    const a = rest.findIndex((x) => x.t.startsWith(z.from) && (z.from.endsWith(' ') || x.t.length === z.from.length || !z.statblock));
    const exact = z.statblock || z.rows ? rest.findIndex((x) => x.t === z.from || (z.rows && !z.rows.title && x.t.startsWith(z.from))) : a;
    const s = exact;
    if (s < 0) {
      problems.push({ at, text: `Sonderbereich nicht gefunden: ${z.from}` });
      continue;
    }
    const e = z.to === null ? rest.length : rest.findIndex((x, k) => k > s && x.t.startsWith(z.to));
    if (e < 0) {
      problems.push({ at, text: `Ende des Sonderbereichs nicht gefunden: ${z.to}` });
      continue;
    }
    const zoneLines = rest.slice(s, e);
    const blocks = z.blocks ?? (z.rows ? [rowsTable(zoneLines, z.rows)] : statBlock(zoneLines, at));
    rest = [...rest.slice(0, s), { blocks }, ...rest.slice(e)];
  }
  for (const x of rest) items.push(x);

  // Absätze: neuer Absatz bei Einrückung; „•“ = Listenpunkt; „Bezeichnung:“ mit hängender Einrückung = eigener Absatz.
  const body = [];
  let curB = null; // { kind: 'p'|'item'|'hang', parts }
  let list = null;
  const flush = () => {
    if (!curB) return;
    const t = joinText(curB.parts);
    if (curB.kind === 'item') {
      if (!list) body.push((list = { type: 'ul', items: [] }));
      list.items.push([para(t)]);
    } else {
      list = null;
      body.push(para(t));
    }
    curB = null;
  };
  for (let k = 0; k < items.length; k++) {
    const x = items[k];
    if (x.blocks) {
      flush();
      list = null;
      body.push(...x.blocks);
      continue;
    }
    const prev = items[k - 1];
    const next = items[k + 1];
    // Ein Absatz endet nur nach Satzende, ein neuer beginnt nie klein.
    const canBreak = !prev || prev.blocks || (endsSentence(prev.t) && /^[A-ZÄÖÜ„0-9•]/.test(x.t));
    const nextNormal = next && !next.blocks && !next.ind && !/^•/.test(next.t) && !(labelOf(next.t) && items[k + 2]?.ind);
    const forced = canBreak && (FORCE_PARA.test(x.t) || (SPLITS[name] ?? []).some((s) => x.t.startsWith(s)));
    if (/^•/.test(x.t)) {
      flush();
      curB = { kind: 'item', parts: [x.t.replace(/^•\s*/, '')] };
      continue;
    }
    if (forced) {
      flush();
      curB = { kind: 'p', parts: [x.t] };
      continue;
    }
    if (!x.ind && canBreak && labelOf(x.t) && next && !next.blocks && next.ind) {
      flush();
      curB = { kind: 'hang', parts: [x.t] };
      continue;
    }
    if (curB && curB.kind !== 'p') {
      // Hängende Einrückung: eingerückte Zeilen setzen fort, außer ein normaler Absatz beginnt (eingerückt, dann bündig).
      const newPara = x.ind ? canBreak && nextNormal : curB.kind === 'item' || canBreak;
      if (!newPara) {
        curB.parts.push(x.t);
        continue;
      }
      flush();
      curB = { kind: 'p', parts: [x.t] };
      continue;
    }
    if (!curB || (x.ind && canBreak)) {
      flush();
      curB = { kind: 'p', parts: [x.t] };
      continue;
    }
    curB.parts.push(x.t);
  }
  flush();
  if (list) list = null;

  return {
    name,
    page,
    level,
    school,
    classes,
    castingTime,
    ritual: /\boder Ritual\b/.test(castingTime),
    range,
    components,
    componentsText,
    duration,
    concentration: /^Konzentration\b/.test(duration),
    body,
  };
}

const de = starts.map((nameAt, n) => {
  const end = n + 1 < starts.length ? starts[n + 1] : stream.length;
  const printed = joinText([stream[nameAt].t]);
  const name = NAME_FIX[printed] ?? printed;
  if (NAME_FIX[printed]) problems.push({ at: name, text: `Name im PDF „${printed}“, berichtigt zu „${name}“ (so im übrigen PDF verwendet)` });
  return parseSpell(stream.slice(nameAt + 1, end), name, stream[nameAt].page);
});

if (args.debug) {
  writeFileSync(
    args.debug,
    starts
      .map((nameAt, n) => {
        const end = n + 1 < starts.length ? starts[n + 1] : stream.length;
        return `### ${stream[nameAt].t} (S. ${stream[nameAt].page})\n` + stream.slice(nameAt + 1, end).map((x) => (x.deep ? '>>' : x.ind ? '> ' : '  ') + (x.gap ? '|' : '') + x.t).join('\n');
      })
      .join('\n\n'),
  );
}

// ------------------------------------------------------------------ 5. Englische Namen zuordnen

const en = JSON.parse(readFileSync(args.en, 'utf8'));
const EN_LETTER = { V: 'v', S: 's', M: 'm' };
const dice = (s) => (s.match(/\d+[dW]\d+/g) ?? []).map((d) => d.replace('W', 'd'));
const nums = (s) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => Number(n.replace('.', '').replace(',', '.')));
// Meter → Fuß wie im deutschen SRD (1,5 m = 5 ft).
const toFeet = (m) => Math.round((m / 1.5) * 5);
const plain = (blocks) => JSON.stringify(blocks);

function signature(x) {
  return [x.level, x.school, [...x.classes].sort().join(','), x.components.v, x.components.s, x.components.m, x.ritual, x.concentration].join('|');
}
const enSig = (e) =>
  [e.level, e.school.index, e.classes.map((c) => classId(c.index)).sort().join(','), ...['V', 'S', 'M'].map((l) => e.components.includes(l)), e.ritual, e.concentration].join('|');

function score(d, e) {
  let s = 0;
  const dd = dice(plain(d.body));
  const ed = dice(`${e.description} ${e.higher_level ?? ''}`);
  s += dd.filter((x) => ed.includes(x)).length * 2 - Math.abs(dd.length - ed.length);
  const dr = nums(d.range).map(toFeet);
  const er = nums(e.range);
  if (dr.length && er.length && dr[0] === er[0]) s += 3;
  if (/Selbst/.test(d.range) === /^Self/.test(e.range)) s += 1;
  if (/Berührung/.test(d.range) === /^Touch/.test(e.range)) s += 1;
  const dn = nums(d.duration);
  const enn = nums(e.duration);
  if (dn.join() === enn.join()) s += 2;
  if (/Unmittelbar/.test(d.duration) === /Instantaneous/.test(e.duration)) s += 1;
  if (/Bonusaktion/.test(d.castingTime) === /Bonus Action/.test(e.casting_time)) s += 1;
  if (/Reaktion/.test(d.castingTime) === /Reaction/.test(e.casting_time)) s += 1;
  if (nums(d.castingTime).join() === nums(e.casting_time).join()) s += 1;
  // Länge des Textes als schwacher Hinweis.
  const dl = plain(d.body).length;
  const el = (e.description + (e.higher_level ?? '')).length;
  s -= Math.abs(Math.log((dl + 1) / (el + 1)));
  return s;
}

const bySig = new Map();
for (const e of en) bySig.set(enSig(e), [...(bySig.get(enSig(e)) ?? []), e]);
const pairs = [];
for (const d of de) {
  const cands = bySig.get(signature(d)) ?? [];
  for (const e of cands) pairs.push({ d, e, s: score(d, e) });
}
pairs.sort((a, b) => b.s - a.s);
const match = new Map();
const usedEn = new Set();
for (const p of pairs) {
  if (match.has(p.d) || usedEn.has(p.e)) continue;
  match.set(p.d, p.e);
  usedEn.add(p.e);
}
// Zweiter Durchgang ohne Komponenten/Ritual/Konzentration (das deutsche PDF weicht vereinzelt ab).
const loose = (lvl, school, classes) => `${lvl}|${school}|${[...classes].sort().join(',')}`;
for (const d of de) {
  if (match.has(d)) continue;
  const cands = en.filter((e) => !usedEn.has(e) && loose(e.level, e.school.index, e.classes.map((c) => classId(c.index))) === loose(d.level, d.school, d.classes));
  const best = cands.map((e) => ({ e, s: score(d, e) })).sort((a, b) => b.s - a.s)[0];
  if (!best) continue;
  match.set(d, best.e);
  usedEn.add(best.e);
  pairs.push({ d, e: best.e, s: best.s });
  problems.push({ at: d.name, text: `zugeordnet zu ${best.e.name} trotz abweichender Grunddaten (deutsch ${signature(d)})` });
}
// Knappe Zuordnungen melden (zweitbester Kandidat fast gleich gut).
for (const d of de) {
  const e = match.get(d);
  if (!e) {
    problems.push({ at: d.name, text: 'kein englischer Name zugeordnet' });
    continue;
  }
  // Knapp ist eine Zuordnung nur, wenn der fast gleich gute andere Kandidat nicht selbst besser zu einem anderen passt.
  const mine = pairs.find((p) => p.d === d && p.e === e).s;
  const owner = new Map([...match].map(([dd, ee]) => [ee, dd]));
  for (const p of pairs.filter((q) => q.d === d && q.e !== e && q.s > mine - 1)) {
    const d2 = owner.get(p.e);
    const theirs = d2 ? pairs.find((q) => q.d === d2 && q.e === p.e)?.s ?? -Infinity : -Infinity;
    if (theirs < p.s) problems.push({ at: d.name, text: `Zuordnung knapp: ${e.name} (${mine.toFixed(1)}) gegen ${p.e.name} (${p.s.toFixed(1)})` });
  }
}
for (const e of en) if (!usedEn.has(e)) problems.push({ at: e.name, text: 'englischer Zauber ohne deutsches Gegenstück' });

// ------------------------------------------------------------------ 6. Verweise auf andere Zauber im Text

const nameToId = new Map();
for (const d of de) if (match.get(d)) nameToId.set(d.name, spellId(match.get(d).name));
const names = [...nameToId.keys()].sort((a, b) => b.length - a.length);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const REF = new RegExp(`(\\b(?:Zaubers?|Zaubern) )(${names.map(esc).join('|')})(?![\\wäöüßÄÖÜ-])`, 'g');

function linkInlines(c, self) {
  const out = [];
  for (const x of c) {
    if (typeof x !== 'string') {
      out.push(x);
      continue;
    }
    let last = 0;
    for (const m of x.matchAll(REF)) {
      const id = nameToId.get(m[2]);
      if (id === self) continue;
      const startName = m.index + m[1].length;
      out.push(x.slice(last, startName), { type: 'ref', id, text: m[2] });
      last = startName + m[2].length;
    }
    out.push(x.slice(last));
  }
  return out.filter((x) => x !== '');
}
function linkBlocks(blocks, self) {
  return blocks.map((b) => {
    if (b.type === 'p' || b.type === 'h') return { ...b, c: linkInlines(b.c, self) };
    if (b.type === 'ul' || b.type === 'ol') return { ...b, items: b.items.map((it) => linkBlocks(it, self)) };
    if (b.type === 'note') return { ...b, c: linkBlocks(b.c, self) };
    if (b.type === 'table') return { ...b, rows: b.rows.map((r) => r.map((c) => linkInlines(c, self))) };
    return b;
  });
}

// ------------------------------------------------------------------ 7. Gegenprüfung und Ausgabe

const count = (blocks) => blocks.filter((b) => b.type === 'p').length;
const entries = [];
const byLevel = new Map();
for (const d of de) {
  const e = match.get(d);
  if (!e) continue;
  const id = spellId(e.name);
  const enClasses = e.classes.map((c) => classId(c.index)).sort();
  if (enClasses.join() !== [...d.classes].sort().join()) problems.push({ at: d.name, text: `Klassen weichen ab: ${d.classes.join(', ')} / ${enClasses.join(', ')}` });
  if ((e.material ?? '') !== '' && !d.components.material) problems.push({ at: d.name, text: 'Material fehlt' });
  const enParas = e.description.split(/\n/).filter((s) => s.trim()).length + (e.higher_level ? 1 : 0);
  const deParas = count(d.body) + d.body.filter((b) => b.type === 'ul').length;
  if (deParas < enParas && !ZONES[d.name]) problems.push({ at: d.name, text: `Absatzzahl prüfen: deutsch ${deParas}, englisch ${enParas}` });
  const entry = {
    id,
    category: 'spells',
    name: d.name,
    nameEn: e.name,
    parent: `${SOURCE}:group:spells-${d.level}`,
    order: 0,
    body: linkBlocks(d.body, id),
    pdfPage: d.page,
    level: d.level,
    school: d.school,
    schoolName: SCHOOL_NAME[d.school],
    castingTime: d.castingTime,
    ritual: d.ritual,
    range: d.range,
    components: d.components,
    componentsText: d.componentsText,
    duration: d.duration,
    concentration: d.concentration,
    classes: [...d.classes].sort(),
  };
  entries.push(entry);
  byLevel.set(d.level, [...(byLevel.get(d.level) ?? []), entry]);
}
const ids = new Set();
for (const x of entries) {
  if (ids.has(x.id)) problems.push({ at: x.id, text: 'Kennung doppelt' });
  ids.add(x.id);
}
for (const list of byLevel.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'de')).forEach((x, k) => (x.order = k + 1));
entries.sort((a, b) => (a.parent < b.parent ? -1 : a.parent > b.parent ? 1 : a.order - b.order || (a.id < b.id ? -1 : 1)));

const file = { format: 1, source: SOURCE, lang: 'de', category: 'spells', entries };
writeFileSync(OUT, JSON.stringify(file, null, 1) + '\n');

const perLevel = [...byLevel].sort((a, b) => a[0] - b[0]).map(([l, xs]) => `${l}: ${xs.length}`).join(', ');
console.log(`Zauber: ${entries.length} (deutsch gelesen ${de.length}, englisch ${en.length}) – je Grad ${perLevel}`);
console.log(`Verweise im Text: ${JSON.stringify(entries.map((x) => x.body)).split('"type":"ref"').length - 1}`);
if (problems.length) {
  console.log(`Hinweise (${problems.length}):`);
  for (const p of problems) console.log(`  ${p.at}: ${p.text}`);
}
