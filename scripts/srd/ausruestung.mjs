// Umsetzung der Ausrüstung (SRD 5.2.1, deutsch) nach content/srd-5.2.1/de/equipment.json:
// Waffen, Rüstungen, Werkzeug, Abenteurerausrüstung, Reittiere, Sattel und Fuhrwerke, Luft- und Wasserfahrzeuge.
//
//   node scripts/srd/ausruestung.mjs --pdf <DE_SRD_CC_v5.2.1.pdf> [--bits <5e-bits 2024/en>] [--out <ordner>]
//   node scripts/srd/ausruestung.mjs --de <raw.txt> --de-layout <layout.txt> [--bits …] [--out …]
//
// Nur Node-Bordmittel. --bits (Ordner mit 5e-bits „Equipment.json“, MIT) dient nur zum Gegenprüfen von Preis und
// Gewicht. Verweise auf Wertekästen der Tiere kommen aus creatures.json, falls schon umgesetzt.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { args, readDe, readBits, pageLines, paragraphStarts, paragraphs, para, inlines, srdSlug, srdId, writeSrdFile, joinLines, priceCp, weightKg, dash, fixes } from './gegenstaende-lib.mjs';
import { WEAPONS, ARMOR, TOOLS, TOOL_VARIANTS, GEAR, GEAR_HEADING, MOUNTS, TACK, SHIPS, PROPERTIES, MASTERIES } from './gegenstaende-namen.mjs';

const FIRST_PAGE = 101;
const LAST_PAGE = 118;
const G = (slug) => srdId('group', slug);
const E = (en) => srdId('equipment', srdSlug(en));
const RULE = (slug) => srdId('rules', slug);

const report = { warnings: [], notes: [] };
const warn = (at, text) => report.warnings.push(`${at}: ${text}`);

/** Regel-Kennungen der Waffeneigenschaften, wie die Regel-Umsetzung sie vergibt („Reach“ heißt dort reach-property). */
const PROPERTY_SLUG = { Reach: 'reach-property' };
const propertyId = (de) => (PROPERTIES[de] ? RULE(PROPERTY_SLUG[PROPERTIES[de]] ?? srdSlug(PROPERTIES[de])) : null);
const masteryId = (de) => (MASTERIES[de] ? RULE(srdSlug(MASTERIES[de])) : null);

const PRICE = '(?:\\d[\\d.]*|\\d+,\\d+) (?:KM|SM|EM|GM|PM)';
const WEIGHT = '(?:−|Variiert|\\d+(?:,\\d+)? k?g)';

export function convertEquipment({ raw, layout }, bits, creatures = []) {
  const lines = pageLines(raw, FIRST_PAGE, LAST_PAGE);
  const starts = paragraphStarts(layout, FIRST_PAGE, LAST_PAGE);
  const T = lines.map((l) => l.t);
  const at = (text, from = 0) => {
    const i = T.indexOf(text, from);
    if (i < 0) throw new Error(`Zeile „${text}“ nicht gefunden`);
    return i;
  };
  const entries = [];
  const add = (e) => entries.push(e);
  const orderIn = new Map();
  const nextOrder = (parent) => {
    orderIn.set(parent, (orderIn.get(parent) ?? 0) + 1);
    return orderIn.get(parent);
  };
  const base = (name, nameEn, kind, parent, page, extra) => ({
    id: E(nameEn),
    category: 'equipment',
    name,
    nameEn,
    parent,
    order: nextOrder(parent),
    body: [],
    pdfPage: page,
    kind,
    ...extra,
  });

  // ---------------------------------------------------------------- Waffen
  const weaponEn = new Map(WEAPONS);
  const WEAPON_SECTIONS = {
    'Einfache Nahkampfwaffen': ['Einfache Nahkampfwaffe', false, false],
    'Einfache Fernkampfwaffen': ['Einfache Fernkampfwaffe', false, true],
    'Nahkampf-Kriegswaffen': ['Nahkampf-Kriegswaffe', true, false],
    'Fernkampf-Kriegswaffen': ['Fernkampf-Kriegswaffe', true, true],
  };
  const WEAPON_ROW = new RegExp(`^(.+?) (\\d+(?:W\\d+)?) (Hieb|Stich|Wucht) (.+) (${Object.keys(MASTERIES).join('|')}) (${WEIGHT}) (${PRICE})$`);
  {
    let i = at('Name Schaden Eigenschaften Beherrschung Gewicht Kosten') + 1;
    let section = null;
    let buf = '';
    let seen = 0;
    for (; i < T.length && seen < WEAPONS.length; i++) {
      if (WEAPON_SECTIONS[T[i]]) {
        section = WEAPON_SECTIONS[T[i]];
        continue;
      }
      buf = buf ? `${buf} ${T[i]}` : T[i];
      const m = WEAPON_ROW.exec(buf);
      if (!m) continue;
      buf = '';
      seen++;
      const [, name, dmg, type, props, mastery, weight, price] = m;
      const nameEn = weaponEn.get(name);
      if (!nameEn) {
        warn(name, 'Waffe nicht in der Namensliste');
        continue;
      }
      const parts = dash(props) ? splitTop(props) : [];
      const items = [];
      const ids = [];
      for (const p of parts) {
        const word = p.split(' ')[0];
        const id = propertyId(word);
        if (!id) warn(name, `Eigenschaft „${p}“ unbekannt`);
        else {
          ids.push(id);
          items.push(p === word ? { id } : { id, text: p });
        }
        if (/\(Reichweite /.test(p)) ids.push(RULE('range'));
      }
      const mId = masteryId(mastery);
      const [categoryText, martial, ranged] = section;
      const e = base(name, nameEn, 'weapon', G('equipment-weapons'), lines[i].page, {
        categoryText,
        price,
        priceCp: priceCp(price),
        weight: dash(weight),
        weightKg: weightKg(weight),
        weapon: { martial, ranged, damage: `${dmg} ${type}`, propertiesText: dash(props), properties: [...new Set(ids)], masteryText: mastery, mastery: mId },
        effect: '',
      });
      e.body = [
        { type: 'p', c: [{ type: 'b', text: 'Schaden:' }, ` ${dmg} ${type}`] },
        ...(items.length ? [{ type: 'refs', label: 'Eigenschaften', items }] : []),
        ...(mId ? [{ type: 'refs', label: 'Meisterschaft', items: [{ id: mId }] }] : []),
      ];
      add(e);
    }
    if (seen !== WEAPONS.length) warn('Waffen', `${seen} von ${WEAPONS.length} Zeilen gelesen`);
  }

  // ---------------------------------------------------------------- Rüstungen
  const armorEn = new Map(ARMOR);
  const ARMOR_SECTIONS = [
    [/^Leichte Rüstung \(/, 'Leichte Rüstung', 'light', '1 Minute', '1 Minute'],
    [/^Mittelschwere Rüstung \(/, 'Mittelschwere Rüstung', 'medium', '5 Minuten', '1 Minute'],
    [/^Schwere Rüstung \(/, 'Schwere Rüstung', 'heavy', '10 Minuten', '5 Minuten'],
    [/^Schild \(/, 'Schild', 'shield', 'Verwenden-Aktion', 'Verwenden-Aktion'],
  ];
  const ARMOR_ROW = new RegExp(`^(.+?) (\\d+(?: \\+ GES-Modifikator(?: \\(max\\. 2\\))?)?|\\+2) (−|Stä\\. \\d+) (−|Nachteil) (${WEIGHT}) (${PRICE})$`);
  {
    let i = at('Rüstung Rüstungsklasse (RK) Stärke Heimlichkeit Gewicht Kosten') + 1;
    let section = null;
    let seen = 0;
    for (; i < T.length && seen < ARMOR.length; i++) {
      const s = ARMOR_SECTIONS.find(([re]) => re.test(T[i]));
      if (s) {
        section = s;
        continue;
      }
      const m = ARMOR_ROW.exec(T[i]);
      if (!m) {
        warn('Rüstung', `Zeile unlesbar „${T[i]}“`);
        continue;
      }
      seen++;
      const [, name, ac, str, stealth, weight, price] = m;
      const nameEn = armorEn.get(name);
      if (!nameEn) {
        warn(name, 'Rüstung nicht in der Namensliste');
        continue;
      }
      const [, categoryText, kind, don, doff] = section;
      const e = base(name, nameEn, 'armor', G('equipment-armor'), lines[i].page, {
        categoryText,
        price,
        priceCp: priceCp(price),
        weight: dash(weight),
        weightKg: weightKg(weight),
        armor: { kind, ac, strength: str === '−' ? null : Number(str.replace('Stä. ', '')), stealthDisadvantage: stealth === 'Nachteil', don, doff },
        effect: kind === 'shield' ? 'RK +2' : '',
      });
      e.body = [
        { type: 'p', c: [{ type: 'b', text: 'Rüstungsklasse:' }, ` ${ac}`] },
        { type: 'p', c: [{ type: 'b', text: 'Anlegen:' }, ` ${don}`, ' · ', { type: 'b', text: 'Ablegen:' }, ` ${doff}`] },
      ];
      if (str !== '−') e.body.push({ type: 'p', c: [{ type: 'b', text: 'Stärke:' }, ` ${str.replace('Stä. ', '')}`] });
      if (stealth === 'Nachteil') e.body.push({ type: 'p', c: [{ type: 'b', text: 'Heimlichkeit:' }, ' Nachteil'] });
      add(e);
    }
  }

  // ---------------------------------------------------------------- Abenteurerausrüstung: Tabelle (Preis, Gewicht)
  const gearStart = at('Abenteurerausrüstung', at('Verkleidungsausrüstung (25 GM)'));
  const tableTitle = at('Abenteurerausrüstung', gearStart + 1);
  const tableEnd = at('Zunderkästchen 0,5 kg 5 SM', tableTitle);
  const gearRows = new Map();
  {
    const ROW = new RegExp(`^(.+?) (${WEIGHT}(?: \\(voll\\))?) (Variiert|${PRICE})$`);
    let buf = '';
    for (let i = tableTitle + 1; i <= tableEnd; i++) {
      if (T[i] === 'Gegenstand Gewicht Kosten') continue;
      buf = buf ? `${buf} ${T[i]}` : T[i];
      const m = ROW.exec(buf);
      if (!m) continue;
      buf = '';
      if (!GEAR[m[1]]) warn(m[1], 'Abenteurerausrüstung nicht in der Namensliste');
      gearRows.set(m[1], { weight: m[2], price: m[3], page: lines[i].page });
    }
    if (buf) warn('Abenteurerausrüstung', `Tabellenrest „${buf}“`);
    for (const de of Object.keys(GEAR)) if (!gearRows.has(de)) warn(de, 'nicht in der Tabelle „Abenteurerausrüstung“');
  }

  // Bekannte Namen für Verweise im Text (Werkzeug „Herstellen“): Name und Zweitnamen, ohne Groß/klein.
  const knownName = new Map();
  for (const [de, en] of [...WEAPONS, ...ARMOR]) knownName.set(de.toLowerCase(), E(en));
  for (const [de, [en]] of Object.entries(GEAR)) knownName.set(de.toLowerCase(), E(en));
  for (const [h, de] of Object.entries(GEAR_HEADING)) knownName.set(h.toLowerCase(), E(GEAR[de][0]));

  // ---------------------------------------------------------------- Werkzeug
  {
    const from = at('Handwerkszeug', at('Werkzeug'));
    const HEAD = /^(\S+) \((\d[\d.]* GM|Preis variiert)\)$/;
    const heads = [];
    let categoryText = 'Handwerkszeug';
    for (let i = from; i < gearStart; i++) {
      if (T[i] === 'Anderes Werkzeug') categoryText = 'Anderes Werkzeug';
      const m = HEAD.exec(T[i]);
      if (m && TOOLS[m[1]]) heads.push({ i, name: m[1], price: m[2], categoryText });
    }
    for (const de of Object.keys(TOOLS)) if (!heads.some((h) => h.name === de)) warn(de, 'Werkzeug nicht gefunden');
    heads.forEach((h, k) => {
      const end = Math.min(heads[k + 1]?.i ?? gearStart, ...[T.indexOf('Anderes Werkzeug', h.i)].filter((x) => x > h.i));
      const text = joinLines(T.slice(h.i + 1, end));
      const parts = text.split(/ (?=(?:Gewicht|Verwenden|Herstellen|Varianten): )/);
      const field = (label) => parts.find((p) => p.startsWith(`${label}: `))?.slice(label.length + 2) ?? '';
      const weight = field('Gewicht');
      const variants = field('Varianten');
      const aliases = [...variants.matchAll(/(?:^|, )([^,(]+?) \(/g)].map((m) => m[1].trim());
      for (const v of aliases) if (!TOOL_VARIANTS[v]) warn(h.name, `Variante „${v}“ unbekannt`);
      const price = h.price === 'Preis variiert' ? 'Variiert' : h.price;
      const e = base(h.name, TOOLS[h.name], 'tool', G('equipment-tools'), lines[h.i].page, {
        ...(aliases.length ? { aliases } : {}),
        categoryText: h.categoryText,
        price,
        priceCp: priceCp(price),
        weight: weight === 'Variiert' ? 'Variiert' : dash(weight),
        weightKg: weightKg(weight),
        effect: '',
      });
      e.body = [
        { type: 'p', c: [{ type: 'b', text: 'Attribut:' }, ` ${field('Attribut')}`] },
        { type: 'p', c: [{ type: 'b', text: 'Verwenden:' }, ' ', ...inlines(field('Verwenden'))] },
      ];
      const make = field('Herstellen');
      if (make) e.body.push({ type: 'p', c: [{ type: 'b', text: 'Herstellen:' }, ' ', ...linkList(make, knownName)] });
      if (variants) e.body.push({ type: 'p', c: [{ type: 'b', text: 'Varianten:' }, ` ${variants}`] });
      add(e);
    });
  }

  // ---------------------------------------------------------------- Abenteurerausrüstung: Beschreibungen
  {
    const end = at('Reittiere und Fahrzeuge', tableEnd);
    const HEAD = /^(.+) \((?:\d[\d.]* (?:KM|SM|EM|GM|PM)|Preis variiert)\)$/;
    const heads = [];
    for (let i = gearStart + 1; i < end; i++) {
      if (i >= tableTitle && i <= tableEnd) continue;
      if (T[i] === 'Zauberschriftrolle (Zaubertrick: 30 GM,') {
        heads.push({ i, len: 2, names: ['Zauberschriftrolle (Zaubertrick)', 'Zauberschriftrolle (1. Grad)'] });
        continue;
      }
      const m = HEAD.exec(T[i]);
      if (!m) continue;
      const name = GEAR_HEADING[m[1]] ?? m[1];
      if (!GEAR[name]) {
        warn(m[1], 'Beschreibung ohne Eintrag in der Namensliste');
        continue;
      }
      heads.push({ i, len: 1, names: [name], heading: m[1] });
    }
    const described = new Set(heads.flatMap((h) => h.names));
    for (const de of Object.keys(GEAR)) if (!described.has(de)) warn(de, 'keine Beschreibung gefunden');
    const bodies = new Map();
    heads.forEach((h, k) => {
      const stop = heads[k + 1]?.i ?? end;
      const chunk = [];
      for (let i = h.i + h.len; i < stop; i++) if (i < tableTitle || i > tableEnd) chunk.push(lines[i]);
      for (const n of h.names) bodies.set(n, { body: gearBody(chunk, starts, n), heading: h.heading });
    });
    // Reihenfolge wie in der Tabelle (alphabetisch, wie gedruckt).
    for (const [de, row] of gearRows) {
      const g = GEAR[de];
      if (!g) continue;
      const [nameEn, kind] = g;
      const b = bodies.get(de);
      const aliases = [b?.heading && b.heading !== de ? b.heading : null, ...(GEAR_ALIASES[de] ?? [])].filter(Boolean);
      const price = row.price;
      const e = base(de, nameEn, kind, G('equipment-gear'), row.page, {
        ...(aliases.length ? { aliases } : {}),
        categoryText: CATEGORY_TEXT[kind],
        price,
        priceCp: priceCp(price),
        weight: dash(row.weight),
        weightKg: weightKg(row.weight.replace(' (voll)', '')),
        effect: '',
      });
      e.body = b?.body ?? [];
      add(e);
    }
  }

  // ---------------------------------------------------------------- Reittiere
  const creatureByName = new Map(creatures.map((c) => [c.name, c.id]));
  {
    let i = at('Gegenstand Traglast Kosten') + 1;
    const ROW = new RegExp(`^(\\S+) (\\d+(?:,\\d+)? kg) (${PRICE})$`);
    for (; i < T.length; i++) {
      const m = ROW.exec(T[i]);
      if (!m) break;
      const [, name, load, price] = m;
      if (!MOUNTS[name]) {
        warn(name, 'Reittier nicht in der Namensliste');
        continue;
      }
      const e = base(name, MOUNTS[name], 'mount', G('equipment-mounts'), lines[i].page, {
        categoryText: 'Reittiere und andere Tiere',
        price,
        priceCp: priceCp(price),
        weight: '',
        weightKg: null,
        effect: '',
      });
      e.body = [{ type: 'p', c: [{ type: 'b', text: 'Traglast:' }, ` ${load}`] }];
      const cid = creatureByName.get(name);
      if (cid) e.body.push({ type: 'refs', label: 'Wertekasten', items: [{ id: cid }] });
      else report.notes.push(`${name}: kein Wertekasten verlinkt (creatures.json fehlt oder kennt den Namen nicht)`);
      add(e);
    }
  }

  // ---------------------------------------------------------------- Sattel und Zaumzeug, Geschirr und Fuhrwerke
  {
    const title = at('Fuhrwerke');
    let i = at('Gegenstand Gewicht Kosten', title) + 1;
    const ROW = new RegExp(`^(.+?) (${WEIGHT}) (${PRICE})$`);
    const SADDLES = { 'Exotischer Sattel': 'Saddle, Exotic', Militärsattel: 'Saddle, Military', Reitsattel: 'Saddle, Riding' };
    for (; i < T.length; i++) {
      if (T[i] === 'Sattel') continue;
      const m = ROW.exec(T[i]);
      if (!m) break;
      const [, name, weight, price] = m;
      if (/^(Futter|Stallmiete)/.test(name)) {
        report.notes.push(`${name}: keine Ausrüstung (laufende Kosten) – nicht als Eintrag übernommen`);
        continue;
      }
      const nameEn = SADDLES[name] ?? TACK[name];
      if (!nameEn) {
        warn(name, 'Fuhrwerk nicht in der Namensliste');
        continue;
      }
      const saddle = Boolean(SADDLES[name]);
      const e = base(name, nameEn, saddle ? 'gear' : 'vehicle', G('equipment-mounts'), lines[i].page, {
        categoryText: saddle ? 'Sattel und Zaumzeug' : 'Fuhrwerk',
        price,
        priceCp: priceCp(price),
        weight: dash(weight),
        weightKg: weightKg(weight),
        effect: '',
      });
      e.body = saddle
        ? textOf(lines, starts, at('Sättel') + 1, at('Reittiere und andere Tiere', at('Sättel')))
        : textOf(lines, starts, at('Reittiere und Lasten') + 1, at('Rossharnisch'));
      add(e);
    }
  }

  // ---------------------------------------------------------------- Luft- und Wasserfahrzeuge
  {
    const head = at('Luft- und Wasserfahrzeuge', at('Große Fahrzeuge'));
    const SHIP = new RegExp(`^(\\S+) ([\\d,]+ km/h) (\\d+) (−|\\d+) (−|[\\d/]+) (\\d+) (\\d+) (−|\\d+) (${PRICE})$`);
    for (let i = head + 1; i < head + 20 && i < T.length; i++) {
      const m = SHIP.exec(T[i]);
      if (!m) continue;
      const [, name, speed, crew, passengers, cargo, ac, hp, threshold, price] = m;
      if (!SHIPS[name]) {
        warn(name, 'Schiff nicht in der Namensliste');
        continue;
      }
      const e = base(name, SHIPS[name], 'vehicle', G('equipment-mounts'), lines[i].page, {
        categoryText: 'Luft- und Wasserfahrzeug',
        price,
        priceCp: priceCp(price),
        weight: '',
        weightKg: null,
        effect: '',
      });
      const f = (label, v) => ({ type: 'p', c: [{ type: 'b', text: `${label}:` }, ` ${v}`] });
      e.body = [
        f('Bewegungsrate', speed),
        f('Besatzung', crew),
        f('Passagiere', passengers),
        f('Fracht (Tonnen)', cargo),
        f('RK', ac),
        f('TP', hp),
        f('Schadensschwellenwert', threshold),
      ];
      add(e);
    }
  }

  if (bits) crossCheck(entries, bits);
  return { entries, report };
}

// ------------------------------------------------------------------ Hilfen

/** Teilt „A, B (x, y), C“ an Kommas außerhalb von Klammern. */
function splitTop(s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Liste „A, B, C und D“ → Inlines mit Verweisen, wo ein Glied genau einen bekannten Gegenstand nennt. */
function linkList(text, known) {
  const out = [];
  for (const part of text.split(/(, | und )/)) {
    const id = known.get(part.toLowerCase());
    out.push(id ? { type: 'ref', id, text: part } : part);
  }
  return out.filter((p) => p !== '');
}

const CATEGORY_TEXT = { gear: 'Abenteurerausrüstung', pack: 'Ausrüstungspaket', ammunition: 'Geschosse', focus: 'Zauberfokus' };

/** Zweitnamen: Formen der Zauberfokusse und Arten der Geschosse (eigene Einträge in 5e-bits). */
const GEAR_ALIASES = {
  'Arkaner Fokus': ['Kristall', 'Kugel', 'Rute', 'Stab', 'Zauberstab'],
  'Druidischer Fokus': ['Holzstab', 'Mistelzweig', 'Zauberstab aus Eibe'],
  'Heiliges Symbol': ['Amulett', 'Emblem', 'Reliquie'],
  Geschosse: ['Bolzen', 'Munition (Feuerwaffe)', 'Munition (Schleuder)', 'Pfeile (Blasrohr)', 'Pfeile'],
};

/** Absätze aus Zeilen [from, to). */
function textOf(lines, starts, from, to) {
  return paragraphs(lines.slice(from, to), starts).map((p) => para(p));
}

/**
 * Text eines Ausrüstungsgegenstands: Absätze, dazu kleine Tabellen („Arkane Fokusse“, „Geschosse“ …), die als Titel +
 * Kopfzeile „… Gewicht Kosten“ im Text stehen.
 */
function gearBody(chunk, starts, name) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length) out.push(...paragraphs(run, starts).map((p) => para(p)));
    run = [];
  };
  for (let k = 0; k < chunk.length; k++) {
    const t = chunk[k].t;
    const head = chunk[k + 1]?.t ?? '';
    if (/^(Fokus|Symbol) Gewicht Kosten$/.test(head)) {
      flush();
      const rows = [];
      let j = k + 2;
      for (; j < chunk.length; j++) {
        const m = /^(.+?) (−|\d+(?:,\d+)? kg) (\d+ GM)$/.exec(chunk[j].t);
        if (!m) break;
        rows.push([m[1], m[2], m[3]]);
      }
      out.push(table(t, head.split(' '), rows));
      k = j - 1;
      continue;
    }
    if (t === 'Geschosse' && head === 'Typ Anzahl') {
      flush();
      out.push(
        table('Geschosse', ['Typ', 'Anzahl', 'Aufbewahrung', 'Gewicht', 'Kosten'], [
          ['Bolzen', '20', 'Behälter', '0,75 kg', '1 GM'],
          ['Munition (Feuerwaffe)', '10', 'Beutel', '1 kg', '3 GM'],
          ['Munition (Schleuder)', '20', 'Beutel', '0,75 kg', '4 KM'],
          ['Pfeile (Blasrohr)', '50', 'Beutel', '0,5 kg', '1 GM'],
          ['Pfeile', '20', 'Köcher', '0,5 kg', '1 GM'],
        ]),
      );
      const last = chunk.findIndex((l, j) => j > k && l.t === 'Pfeile 20 Köcher 0,5 kg 1 GM');
      if (last < 0) warn(name, 'Tabelle „Geschosse“: Ende nicht gefunden');
      k = last;
      continue;
    }
    run.push(chunk[k]);
  }
  flush();
  return out;
}

const table = (title, head, rows) => ({ type: 'table', title, head: head.map((h) => [h]), rows: rows.map((r) => r.map((c) => (c === '−' ? [] : [c]))) });

// ------------------------------------------------------------------ Gegenprüfung mit 5e-bits

const GROUPED = new Set(['musical-instrument', 'gaming-set', 'arcane-focus', 'druidic-focus', 'holy-symbol']);

function crossCheck(entries, bits) {
  const byIndex = new Map(bits.map((b) => [b.index, b]));
  const ALT = { 'diplomats-pack': 'diplomat-pack', 'dungeoneers-pack': 'dungeoneer-pack', 'cartographers-tools': 'cartographer-tools', ammunition: 'arrows', 'spell-scroll-level-1': 'spell-scroll-level-1' };
  for (const e of entries) {
    const slug = e.id.split(':')[2];
    const b = byIndex.get(slug) ?? byIndex.get(ALT[slug]);
    if (!b) {
      if (GROUPED.has(slug)) report.notes.push(`${e.name}: in 5e-bits nach Varianten/Formen aufgeteilt, hier ein Eintrag mit Zweitnamen`);
      else if (!['mount', 'vehicle'].includes(e.kind) && !/^saddle/.test(slug)) warn(e.name, `5e-bits kennt „${slug}“ nicht`);
      continue;
    }
    if (e.kind === 'ammunition' || e.kind === 'focus') continue;
    if (b.cost && e.priceCp !== null) {
      const cp = b.cost.quantity * { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 }[b.cost.unit];
      if (cp !== e.priceCp) warn(e.name, `Preis ${e.price} ≠ 5e-bits ${b.cost.quantity} ${b.cost.unit}`);
    }
    if (typeof b.weight === 'number' && e.weightKg !== null && Math.abs(b.weight / 2 - e.weightKg) > 0.01) warn(e.name, `Gewicht ${e.weight} ≠ 5e-bits ${b.weight} lb`);
  }
}

// ------------------------------------------------------------------ Aufruf

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/').replace(/^(?=[A-Za-z]:)/, '/')}`) {
  const a = args();
  const de = readDe(a);
  const bits = readBits(a.bits, 'Equipment.json');
  const here = dirname(fileURLToPath(import.meta.url));
  const cPath = a.creatures ?? join(here, '../../content/srd-5.2.1/de/creatures.json');
  const creatures = existsSync(cPath) ? JSON.parse(readFileSync(cPath, 'utf8')).entries : [];
  const { entries } = convertEquipment(de, bits, creatures);
  const out = a.out ?? 'content/srd-5.2.1/de';
  writeSrdFile(join(out, 'equipment.json'), 'equipment', entries);
  const by = {};
  for (const e of entries) by[e.kind] = (by[e.kind] ?? 0) + 1;
  console.log(`equipment: ${entries.length} Einträge (${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', ')}), Trennungen repariert: ${fixes.hyphen}`);
  for (const n of report.notes) console.log(`Hinweis – ${n}`);
  for (const w of report.warnings) console.log(`Warnung – ${w}`);
}
