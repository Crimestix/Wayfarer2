// Umsetzer „Regelbausteine“: liest den fertigen Datenstand content/srd-5.2.1/de (ohne PDF) und trägt in Klassen,
// Unterklassen, Merkmale, Spezies, Hintergründe und Talente die Regelbausteine für den Charakterbau ein (Feld
// `rules`, Vertrag: FORMAT.md § 12). Danach steht in jeder Datei `format: 2`.
//
// Aufruf (nach den anderen Umsetzern, beliebig oft – der zweite Lauf ändert nichts):
//   node scripts/srd/regelbausteine.mjs [--check]
//   --check: nur prüfen, nichts schreiben (Rückgabe 1, wenn sich etwas ändern würde).
//
// Gedeutet werden nur sichere Zuordnungen aus den Feldern der Einträge (Trefferwürfel, Rettungswürfe, Fertigkeiten,
// Rüstung, Waffen, Werkzeuge, Startausrüstung, Zauberattribut, Stufe der Unterklasse, Stufen der Merkmale, Größe,
// Bewegung, Dunkelsicht, Attribute und Talent des Hintergrunds, Kategorie und Voraussetzung der Talente) und die von
// Hand gelesenen Angaben in regelbausteine-daten.mjs. Was nicht aufgeht, wird ein Hinweis (`note`) mit dem gedruckten
// Text – und steht im Bericht (stderr). Nur Node-Bordmittel.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARTISAN_TOOLS, CLS, DAMAGE, DRAGON_ANCESTRY, FEATS, FEATURES, FEAT_PARAM_CLASS, ITEM_ALIASES, LINEAGES, MASTERY_COUNT, MULTICLASS,
  MAGICAL_SECRETS, OPTION_EFFECTS, OPTION_FEATURES, PARAGRAPH_OPTIONS, PARAGRAPH_TRAITS, SKILLS, SPELL_RULES, SRC, TABLE_SPELL_OPTIONS, TEMPLATE_RULES, TRAITS,
} from './regelbausteine-daten.mjs';

export const FORMAT = 2;
const here = dirname(fileURLToPath(import.meta.url));
const DIR = resolve(here, '../../content/srd-5.2.1/de');
/** Klassen, deren Waffenmeisterschaft nur Nahkampfwaffen erlaubt (SRD 5.2.1: Barbar). */
const MASTERY_MELEE = new Set(['barbarian']);
/** Klassen, deren Waffenmeisterschaft nur Waffen mit bestimmten Eigenschaften nennt (SRD 5.2.1: Schurke). */
const MASTERY_PROPS = { rogue: ['Finesse', 'Leicht'] };
const CATEGORIES = ['rules', 'conditions', 'classes', 'species', 'backgrounds', 'feats', 'spells', 'creatures', 'magicItems', 'equipment'];
const CHECK = process.argv.includes('--check');

const report = [];
const note = (at, text) => report.push(`${at}: ${text}`);

// ---------------------------------------------------------------- Lesen

const read = (name) => JSON.parse(readFileSync(resolve(DIR, `${name}.json`), 'utf8'));
const files = Object.fromEntries(CATEGORIES.map((c) => [c, read(c)]));
const structure = read('structure');

/**
 * Slug eines deutschen Namens für Kennungen von Möglichkeiten und Merkmalen einer Spezies (Umlaute ausgeschrieben).
 * Gleich wie `srdNameSlug` in src/domain/srdFormat.ts (ein Test prüft, dass jedes Merkmal so gefunden wird).
 */
export function optionSlug(name) {
  return name
    .replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
}

const plain = (c) => (c ?? []).map((x) => (typeof x === 'string' ? x : x.text)).join('');
const refsIn = (c) => (c ?? []).filter((x) => typeof x !== 'string' && x.type === 'ref').map((x) => x.id);
const isBoldLabel = (b) => b.type === 'p' && typeof b.c[0] === 'object' && b.c[0]?.type === 'b' && /:\s*$/.test(b.c[0].text);

// Ausrüstung nach deutschem Namen.
const equipmentByName = new Map();
for (const e of files.equipment.entries) equipmentByName.set(e.name.toLowerCase(), e);
for (const [name, slug] of Object.entries(ITEM_ALIASES)) {
  const e = files.equipment.entries.find((x) => x.id === `${SRC}:equipment:${slug}`);
  if (e) equipmentByName.set(name.toLowerCase(), e);
}
const tools = files.equipment.entries.filter((e) => e.kind === 'tool');
const toolByName = new Map(tools.map((e) => [e.name.toLowerCase(), e.id.split(':')[2]]));
const propertyByName = new Map(files.rules.entries.filter((e) => e.kind === 'property').map((e) => [e.name.toLowerCase(), e.id]));
const classByName = new Map(files.classes.entries.map((c) => [c.name, c.id]));

// ---------------------------------------------------------------- Zahlen und Listen im Text

const NUMBER_WORDS = { ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12, zwanzig: 20 };

/** „A, B und C“ / „A, B oder C“ → [A, B, C]; Kommas in Klammern zählen nicht. */
function splitList(text) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '„') depth++;
    if (ch === ')' || ch === '“') depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === ',') {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts
    .flatMap((p) => p.split(/ (?:und|oder|sowie) (?![^(]*\))/))
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Fertigkeiten im Text → Kennungen; unbekannte Namen kommen in den Bericht. */
function skillsIn(text, at) {
  const out = [];
  for (const name of splitList(text)) {
    const key = SKILLS[name];
    if (key) out.push(key);
    else note(at, `Fertigkeit „${name}“ unbekannt`);
  }
  return out;
}

function singular(word) {
  const w = word.toLowerCase();
  for (const cut of ['', 'e', 'n', 'en', 's', 'er']) {
    if (cut && !w.endsWith(cut)) continue;
    const hit = equipmentByName.get(cut ? w.slice(0, -cut.length) : w);
    if (hit) return hit;
  }
  return null;
}

/** Ein Gegenstand der Startausrüstung: Menge, Name wie gedruckt (Einzahl, wenn die Seite bekannt ist), Seite. */
function equipItem(raw, at) {
  let text = raw.replace(/\s*\((?:wie oben|im Rahmen[^)]*)\)/g, '').replace(/ deiner Wahl$/, '').trim();
  let qty = 1;
  const m = /^(\d+|[A-Za-zÄÖÜäöü]+)\s+(.+)$/.exec(text);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()];
    if (n !== undefined) {
      qty = n;
      text = m[2];
    }
  }
  const base = text.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const exact = equipmentByName.get(text.toLowerCase()) ?? equipmentByName.get(base.toLowerCase()) ?? null;
  const hit = exact ?? (qty > 1 ? singular(base) : null);
  if (!hit) {
    note(at, `Gegenstand „${text}“ ohne Seite (nur Name)`);
    return { name: text, qty };
  }
  return { page: hit.id, name: exact && text !== base ? text : hit.name, qty };
}

/** „Wähle A oder B aus: (A) …, 15 GM oder (B) 75 GM“ → Möglichkeiten; null = nicht lesbar. */
function equipmentOptions(text, at) {
  if (!text) return [];
  const parts = text.split(/\(([A-Z])\)\s*/).slice(1);
  if (parts.length < 2) {
    note(at, `Startausrüstung nicht lesbar: „${text}“`);
    return null;
  }
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const id = parts[i];
    let body = parts[i + 1].trim().replace(/\s+oder$/, '').trim();
    let gold = 0;
    const g = /(?:^|,? und |, )(\d+) GM$/.exec(body);
    if (g) {
      gold = Number(g[1]);
      body = body.slice(0, g.index).trim();
    } else if (/^\d+ GM$/.test(body)) {
      gold = Number(body.split(' ')[0]);
      body = '';
    }
    const items = body ? splitItems(body).map((x) => equipItem(x, at)) : [];
    out.push({ id, items, gold });
  }
  return out;
}

/** Wie splitList, aber „X oder Y (im Rahmen …)“ bleibt ein Gegenstand. */
function splitItems(text) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '„') depth++;
    if (ch === ')' || ch === '“') depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === ',') {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts.flatMap((p) => p.split(/ und (?![^(]*\))/)).map((p) => p.trim()).filter(Boolean);
}

// ---------------------------------------------------------------- Übungen der Klasse

function armorIds(text) {
  if (!text || /^keine$/i.test(text.trim())) return [];
  const t = text.toLowerCase();
  const out = [];
  if (/leicht/.test(t)) out.push('light');
  if (/mittelschwer/.test(t)) out.push('medium');
  if (/(^|[\s,])schwere/.test(t)) out.push('heavy');
  if (/schild/.test(t)) out.push('shield');
  return out;
}

/** Waffen: Kategorien; „Kriegswaffen mit der Eigenschaft X oder Y“ → genau diese Kriegswaffen (Seiten). */
function weaponProfs(text, at) {
  const out = [];
  const t = text.trim();
  if (/einfache waffen/i.test(t)) out.push('simple');
  const m = /Kriegswaffen mit der Eigenschaft (.+)$/.exec(t);
  if (m) {
    const props = splitList(m[1]).map((n) => propertyByName.get(n.toLowerCase()));
    if (props.some((p) => !p)) {
      note(at, `Waffen nicht lesbar: „${t}“`);
      return { ids: out, note: t };
    }
    for (const w of files.equipment.entries) if (w.weapon?.martial && w.weapon.properties.some((p) => props.includes(p))) out.push(w.id);
  } else if (/kriegswaffen/i.test(t)) out.push('martial');
  if (!out.length && t) {
    note(at, `Waffen nicht lesbar: „${t}“`);
    return { ids: out, note: t };
  }
  return { ids: out };
}

function toolEffects(text, at) {
  const t = text.trim();
  if (!t) return { effects: [], choices: [] };
  const key = toolByName.get(t.toLowerCase());
  if (key) return { effects: [{ t: 'prof', what: 'tool', ids: [key] }], choices: [] };
  if (/^Wähle eine Art von Handwerkszeug oder ein Musikinstrument/.test(t))
    return { effects: [], choices: [{ id: 'tools', label: 'Werkzeug', count: 1, from: { from: 'tools', only: [...ARTISAN_TOOLS, 'musical-instrument'] } }] };
  if (/^Wähle eine Art von Spielset/.test(t)) {
    // Wahl einer Variante des Spielsets (Kennungen in domain/ruleBlocks TOOLS).
    const only = ['gaming-set-dragonchess', 'gaming-set-three-dragon-ante', 'gaming-set-playing-cards', 'gaming-set-dice'];
    return { effects: [], choices: [{ id: 'gaming-set', label: 'Spielset', count: 1, from: { from: 'tools', only } }] };
  }
  if (/^Drei Musikinstrumente deiner Wahl/.test(t))
    return { effects: [{ t: 'prof', what: 'tool', ids: ['musical-instrument'] }, { t: 'note', text: 'Drei Musikinstrumente deiner Wahl.' }], choices: [] };
  note(at, `Werkzeug nicht lesbar: „${t}“`);
  return { effects: [{ t: 'note', text: `Werkzeuge: ${t}` }], choices: [] };
}

// ---------------------------------------------------------------- Bausteine

const common = (x) => ({ choices: x?.choices ?? [], effects: x?.effects ?? [] });

function classRule(c) {
  const at = c.id;
  const effects = [];
  if (c.saves.length) effects.push({ t: 'prof', what: 'save', ids: [...c.saves] });
  const armor = armorIds(c.armor);
  if (armor.length) effects.push({ t: 'prof', what: 'armor', ids: armor });
  const weapons = weaponProfs(c.weapons, at);
  if (weapons.ids.length) effects.push({ t: 'prof', what: 'weapon', ids: weapons.ids });
  if (weapons.note) effects.push({ t: 'note', text: `Waffen: ${weapons.note}` });
  const tl = toolEffects(c.tools, at);
  effects.push(...tl.effects);
  const choices = [];
  const only = /:/.test(c.skills) ? skillsIn(c.skills.split(':').slice(1).join(':'), at) : [];
  choices.push({ id: 'skills', label: 'Fertigkeiten', count: c.skillChoose, from: only.length ? { from: 'skills', only } : { from: 'skills' } });
  choices.push(...tl.choices);
  const marker = c.features.find((f) => f.id === `${c.id}/${c.id.split(':')[2]}-subclass`);
  if (!marker) note(at, 'Merkmal der Unterklasse fehlt – Stufe 3 angenommen');
  const equipment = equipmentOptions(c.equipment, at);
  if (equipment === null) effects.push({ t: 'note', text: `Startausrüstung: ${c.equipment}` });
  return {
    variant: 'class',
    choices,
    effects,
    hitDie: c.hitDieSize,
    primary: [...c.primaryAbilities],
    spellcasting: c.spellcasting,
    subclassLevel: marker?.levels[0] ?? 3,
    equipment: equipment ?? [],
    ...multiclassRule(c, only),
  };
}

/** „Bei Klassenkombination“ aus MULTICLASS (Übungen, Wahlen) und den Feldern der Klasse (Voraussetzung). */
function multiclassRule(c, only) {
  const slug = c.id.split(':')[2];
  const mc = MULTICLASS[slug];
  if (!mc) {
    note(c.id, 'Klassenkombination fehlt in MULTICLASS');
    return {};
  }
  const choices = [];
  if (mc.skill) choices.push({ id: 'mc-skills', label: 'Fertigkeit', count: 1, from: mc.skill === 'class' && only.length ? { from: 'skills', only } : { from: 'skills' } });
  if (mc.tools) choices.push({ id: 'mc-tools', label: 'Werkzeug', count: 1, from: { from: 'tools', only: [...mc.tools] } });
  return {
    multiclass: {
      requires: [...c.primaryAbilities],
      requiresAny: / oder /.test(c.primaryAbilityText ?? ''),
      minimum: 13,
      effects: mc.effects.map((e) => ({ ...e, ids: [...e.ids] })),
      choices,
    },
  };
}

/** Höchster Zaubergrad mit Plätzen in der Tabelle (Hexenmeister: Spalte „Grad der Plätze“). */
function maxSpellLevel(c) {
  let max = 0;
  for (const r of c.table.rows)
    for (const [k, v] of Object.entries(r.cells)) {
      const m = /^slot-(\d)$/.exec(k);
      if (m && typeof v === 'number' && v > 0) max = Math.max(max, Number(m[1]));
      if (k === 'slot-level' && typeof v === 'number') max = Math.max(max, v);
    }
  return max;
}

/** Optionen als Überschriften (Stufe 3) nach der ersten Überschrift Stufe 2; Text = „Voraussetzung: …“, falls da. */
function headingOptions(body) {
  const start = body.findIndex((b) => b.type === 'h' && b.level === 2);
  const out = [];
  for (let i = start + 1; start >= 0 && i < body.length; i++) {
    const b = body[i];
    if (b.type === 'h' && b.level === 2) break;
    if (b.type !== 'h' || b.level !== 3) continue;
    const label = plain(b.c).trim();
    const o = { id: optionSlug(label), label, effects: [] };
    const next = body[i + 1];
    const pre = next?.type === 'p' ? plain(next.c).trim() : '';
    if (/^Voraussetzung/.test(pre)) o.text = pre;
    // „Kann wiederholt werden: Du kannst diese Anrufung mehr als einmal erhalten.“
    for (let j = i + 1; j < body.length && body[j].type !== 'h'; j++) if (body[j].type === 'p' && /\bmehr als einmal erhalten\b/.test(plain(body[j].c))) o.repeatable = true;
    out.push(o);
  }
  return out;
}

/** Optionen als Absätze „**Name:** …“ (fett oder schlicht „Name: …“ am Anfang). */
function paragraphOptions(body, at) {
  const out = [];
  for (const b of body) {
    if (b.type !== 'p') continue;
    const label = isBoldLabel(b) ? b.c[0].text.replace(/:\s*$/, '').trim() : /^([A-ZÄÖÜ][^:.]{1,40}):\s/.exec(plain(b.c))?.[1]?.trim();
    if (!label) continue;
    out.push({ id: optionSlug(label), label, effects: [] });
  }
  if (!out.length) note(at, 'keine Optionen gefunden');
  return out;
}

function featureRule(f, c, sub) {
  const key = f.id.slice(`${SRC}:classes:`.length);
  const last = key.split('/').pop();
  const hand = FEATURES[key] ?? FEATURES[last];
  const rule = { variant: 'feature', ...common(hand), levels: [...f.levels] };
  rule.choices = [...rule.choices];
  rule.effects = [...rule.effects];
  const cols = new Set(c.table.columns.map((x) => x.key));
  if (last === 'weapon-mastery' && !sub) {
    const cls = c.id.split(':')[2];
    const count = cols.has('weapon-mastery') ? { column: 'weapon-mastery' } : MASTERY_COUNT[cls];
    if (count === undefined) note(f.id, 'Anzahl der Waffenmeisterschaften unbekannt');
    // Barbar: nur Nahkampfwaffen (einfache oder Kriegswaffen).
    else rule.choices.push({ id: 'mastery', label: 'Waffenmeisterschaft', count, from: { from: 'weapons', mastery: true, ...(MASTERY_MELEE.has(cls) ? { melee: true } : {}), ...(MASTERY_PROPS[cls] ? { properties: [...MASTERY_PROPS[cls]] } : {}) } });
  }
  if ((last === 'spellcasting' || last === 'pact-magic') && !sub && c.spellcasting) {
    if (cols.has('cantrips')) rule.choices.push({ id: 'cantrips', label: 'Zaubertricks', count: { column: 'cantrips' }, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known' } });
    if (cols.has('prepared')) rule.choices.push({ id: 'prepared', label: 'Vorbereitete Zauber', count: { column: 'prepared' }, from: { from: 'spells', minLevel: 1, maxLevel: maxSpellLevel(c), mode: 'prepared', ...(MAGICAL_SECRETS[c.id.split(':')[2]] ?? {}) } });
    if (cols.has('spellbook')) rule.choices.push({ id: 'spellbook', label: 'Zauberbuch', count: { column: 'spellbook' }, from: { from: 'spells', minLevel: 1, maxLevel: maxSpellLevel(c), mode: 'known' } });
  }
  const opt = OPTION_FEATURES[key];
  if (opt) {
    const options = headingOptions(f.body);
    if (!options.length) note(f.id, 'keine Optionen gefunden');
    for (const [oid, hand] of Object.entries(OPTION_EFFECTS[key] ?? {})) {
      const o = options.find((x) => x.id === oid);
      // Wert: Liste der Wirkungen oder { effects, choices }.
      const { effects, choices } = Array.isArray(hand) ? { effects: hand, choices: [] } : common(hand);
      if (o) {
        o.effects = effects.map((e) => ({ ...e }));
        if (choices.length) o.choices = choices.map((c) => ({ ...c }));
      } else note(f.id, `Option ${oid} fehlt`);
    }
    rule.choices.push({ id: opt.id, label: opt.label, count: opt.count, from: { from: 'list', options } });
  }
  const par = PARAGRAPH_OPTIONS[key];
  if (par) {
    const options = paragraphOptions(f.body, f.id);
    for (const [oid, effects] of Object.entries(par.effects ?? {})) {
      const o = options.find((x) => x.id === oid);
      if (o) o.effects = effects.map((e) => ({ ...e }));
      else note(f.id, `Möglichkeit ${oid} fehlt`);
    }
    rule.choices.push({ id: par.id, label: par.label, count: 1, from: { from: 'list', options } });
  }
  const tab = TABLE_SPELL_OPTIONS[key];
  if (tab) {
    const options = f.body
      .filter((b) => b.type === 'table')
      .map((t) => {
        const label = (t.title ?? '').trim();
        const effects = t.rows.flatMap((row) => {
          const level = Number(plain(row[0]));
          return refsIn(row[1]).map((spell) => ({ t: 'spell', spell, mode: 'prepared', level }));
        });
        return { id: optionSlug(label), label, effects };
      });
    if (!options.length) note(f.id, 'keine Tabellen gefunden');
    rule.choices.push({ id: tab.id, label: tab.label, count: 1, from: { from: 'list', options } });
    if (tab.note) rule.effects.push({ t: 'note', text: tab.note });
  }
  // Ungerüstete Bewegung: Zuwachs je Stufe aus der Spalte („+3 m“ …).
  if (last === 'unarmored-movement' && cols.has('unarmored-movement')) {
    let prev = 0;
    for (const r of [...c.table.rows].sort((a, b) => a.level - b.level)) {
      const v = r.cells['unarmored-movement'];
      const m = typeof v === 'string' ? /^\+\s*(\d+(?:,\d+)?)\s*m$/.exec(v.trim()) : null;
      if (!m) continue;
      const total = Number(m[1].replace(',', '.'));
      if (total > prev) rule.effects.push({ t: 'speedUnarmored', meters: Math.round((total - prev) * 10) / 10, armor: 'none', ...(r.level > f.levels[0] ? { level: r.level } : {}) });
      prev = total;
    }
  }
  return rule;
}

function speciesRules(s) {
  const at = s.id;
  const out = [];
  const t = s.size.toLowerCase();
  const size = [];
  for (const [word, key] of [['winzig', 'tiny'], ['klein', 'small'], ['mittelgroß', 'medium'], ['groß', 'large']]) {
    const re = new RegExp(`(^|[^a-zäöü])${word}`);
    if (re.test(t)) size.push(key);
  }
  if (!size.length) note(at, `Größe nicht lesbar: „${s.size}“`);
  const sp = /^(\d+(?:,\d+)?)\s*m$/.exec(s.speed.trim());
  if (!sp) note(at, `Bewegungsrate nicht lesbar: „${s.speed}“`);
  out.push({ rule: { variant: 'species', choices: [], effects: [], size: size.length ? size : ['medium'], speed: sp ? Number(sp[1].replace(',', '.')) : 9, creatureType: s.creatureType } });
  const slugOf = s.id.split(':')[2];
  for (const trait of s.traits) {
    const key = `${slugOf}#${trait.name}`;
    const hand = TRAITS[key];
    const rule = { variant: 'feature', ...common(hand), levels: hand?.levels ?? [1] };
    rule.choices = [...rule.choices];
    rule.effects = [...rule.effects];
    const text = trait.body.map((b) => (b.type === 'p' ? plain(b.c) : '')).join(' ');
    const dv = /Du hast Dunkelsicht mit einer Reichweite von (\d+) Metern/.exec(text);
    if (dv) rule.effects.push({ t: 'sense', sense: 'darkvision', meters: Number(dv[1]) });
    if (key === `${slugOf}#${DRAGON_ANCESTRY.split('#')[1]}` && DRAGON_ANCESTRY.startsWith(`${slugOf}#`)) {
      const table = trait.body.find((b) => b.type === 'table');
      const options = (table?.rows ?? []).map((row) => {
        const label = plain(row[0]).trim();
        const dmg = DAMAGE[plain(row[1]).trim()];
        if (!dmg) note(key, `Schadensart „${plain(row[1])}“ unbekannt`);
        return { id: optionSlug(label), label, text: plain(row[1]).trim(), effects: dmg ? [{ t: 'resist', damage: [dmg] }] : [] };
      });
      rule.choices.push({ id: 'ancestry', label: 'Drakonische Abstammung', count: 1, from: { from: 'list', options } });
    }
    const lin = LINEAGES[key];
    if (lin) {
      const table = trait.body.find((b) => b.type === 'table');
      const options = (table?.rows ?? []).map((row) => {
        const label = plain(row[0]).trim();
        // Alle Zauber der Abstammung nutzen das dort gewählte Attribut.
        const id = optionSlug(label);
        const abilityChoice = `${id}-ability`;
        const effects = [...(lin.rows[label] ?? []), ...(lin.also ?? []).map((slug) => ({ t: 'spell', spell: `${SRC}:spells:${slug}`, mode: 'known', abilityChoice }))];
        if (!lin.rows[label]) note(key, `Abstammung „${label}“ ohne Angaben`);
        refsIn(row[1]).forEach((spell) => effects.push({ t: 'spell', spell, mode: 'known', abilityChoice }));
        [3, 5].forEach((level, i) =>
          refsIn(row[2 + i]).forEach((spell) => {
            // `free`: einmal je Langer Rast ohne Zauberplatz (eigene Nutzung je Stufe).
            if (!lin.free) return effects.push({ t: 'spell', spell, mode: 'prepared', level, abilityChoice });
            const use = `${lin.id}-${level}`;
            effects.push({ t: 'spell', spell, mode: 'prepared', level, uses: use, abilityChoice }, { t: 'uses', id: use, label: `Ohne Zauberplatz (${level}. Stufe)`, count: 1, rest: 'long', level });
          }),
        );
        return { id, label, effects, choices: [{ id: abilityChoice, label: 'Zauberattribut', count: 1, from: { from: 'list', options: [{ id: 'int', label: 'Intelligenz', effects: [] }, { id: 'wis', label: 'Weisheit', effects: [] }, { id: 'cha', label: 'Charisma', effects: [] }] } }] };
      });
      rule.choices.push({ id: lin.id, label: trait.name, count: 1, from: { from: 'list', options } });
    }
    const pt = PARAGRAPH_TRAITS[key];
    if (pt) {
      const options = paragraphOptions(trait.body.slice(1), key);
      for (const [oid, effects] of Object.entries(pt.effects ?? {})) {
        const o = options.find((x) => x.id === oid);
        if (o) o.effects = effects.map((e) => ({ ...e }));
        else note(key, `Möglichkeit ${oid} fehlt`);
      }
      rule.choices.push({ id: pt.id, label: pt.label, count: 1, from: { from: 'list', options } });
    }
    out.push({ slug: optionSlug(trait.name), rule });
  }
  for (const k of Object.keys({ ...TRAITS, ...LINEAGES, ...PARAGRAPH_TRAITS })) {
    const [sl, name] = k.split('#');
    if (sl === slugOf && !s.traits.some((tr) => tr.name === name)) note(k, 'Merkmal nicht gefunden');
  }
  return out;
}

function backgroundRule(b) {
  const at = b.id;
  const effects = [{ t: 'prof', what: 'skill', ids: skillsIn(b.skills, at) }];
  const tl = toolEffects(b.tool, at);
  effects.push(...tl.effects);
  const feat = { page: b.feat.id };
  if (b.feat.note) {
    const cls = FEAT_PARAM_CLASS[b.feat.note];
    if (cls) feat.param = CLS(cls);
    else note(at, `Zusatz zum Talent „${b.feat.note}“ unbekannt`);
  }
  const equipment = equipmentOptions(b.equipment, at);
  if (equipment === null) effects.push({ t: 'note', text: `Ausrüstung: ${b.equipment}` });
  return { variant: 'background', choices: [...tl.choices], effects, abilities: [...b.abilities], feat, equipment: equipment ?? [] };
}

function featRule(f) {
  const hand = FEATS[f.id.split(':')[2]];
  const rule = { variant: 'feat', ...common(hand), category: f.featCategory, prerequisite: f.prerequisite, repeatable: f.repeatable };
  const m = /min\. (\d+)\. Stufe/.exec(f.prerequisite);
  if (m) rule.minLevel = Number(m[1]);
  return rule;
}

// ---------------------------------------------------------------- Zusammensetzen

/** Einträge mit Regelbausteinen; alles andere bleibt, wie es ist (der zweite Lauf ergibt dasselbe). */
function withRules(entry, rules) {
  const { rules: _old, ...rest } = entry;
  void _old;
  return { ...rest, rules };
}

/**
 * Zauberbuch des Magiers (5E 2024: sechs Zauber auf Stufe 1, je weitere Stufe zwei dazu) als Spalte „Zauberbuch“ der
 * Klassentabelle – eigene Daten, kein Buchtext; die Wahl `spellbook` am Merkmal Zauberwirken zählt nach ihr.
 */
function withSpellbook(c) {
  if (c.id !== CLS('wizard')) return c;
  const columns = c.table.columns.some((x) => x.key === 'spellbook') ? c.table.columns : [...c.table.columns, { key: 'spellbook', name: 'Zauberbuch', type: 'number' }];
  const rows = c.table.rows.map((r) => ({ ...r, cells: { ...r.cells, spellbook: 6 + 2 * (r.level - 1) } }));
  return { ...c, table: { ...c.table, columns, rows } };
}

files.classes.entries = files.classes.entries.map((raw) => {
  const c = withSpellbook(raw);
  const features = c.features.map((f) => withRules(f, [{ rule: featureRule(f, c, null) }]));
  const subclasses = c.subclasses.map((s) => {
    const subFeatures = s.features.map((f) => withRules(f, [{ rule: featureRule(f, c, s) }]));
    return withRules({ ...s, features: subFeatures }, [{ rule: { variant: 'subclass', choices: [], effects: [] } }]);
  });
  return withRules({ ...c, features, subclasses }, [{ rule: classRule(c) }]);
});
files.species.entries = files.species.entries.map((s) => withRules(s, speciesRules(s)));
files.backgrounds.entries = files.backgrounds.entries.map((b) => withRules(b, [{ rule: backgroundRule(b) }]));
files.feats.entries = files.feats.entries.map((f) => withRules(f, [{ rule: featRule(f) }]));
// Zauber: nur die mit fester Wirkung auf den Bogen (Wirkung 'while') oder längerer Dauer bei höherem Grad.
files.spells.entries = files.spells.entries.map((s) => {
  const effects = SPELL_RULES[s.id.split(':')[2]];
  if (effects) return withRules(s, [{ rule: { variant: 'feature', choices: [], effects, levels: [1] } }]);
  const { rules: _old, ...rest } = s;
  void _old;
  return rest;
});
for (const key of Object.keys(SPELL_RULES)) if (!files.spells.entries.some((s) => s.id === `${SRC}:spells:${key}`)) note(key, 'Zauber nicht gefunden');

for (const key of Object.keys(FEATURES)) {
  if (key.includes('/') && !files.classes.entries.some((c) => [...c.features, ...c.subclasses.flatMap((s) => s.features)].some((f) => f.id === `${SRC}:classes:${key}`)))
    note(key, 'Merkmal nicht gefunden');
}
for (const key of Object.keys(FEATS)) if (!files.feats.entries.some((f) => f.id === `${SRC}:feats:${key}`)) note(key, 'Talent nicht gefunden');

structure.templates = structure.templates.map((t) => {
  const { rule: _old, ...rest } = t;
  void _old;
  return TEMPLATE_RULES[t.id] ? { ...rest, rule: TEMPLATE_RULES[t.id] } : rest;
});

// ---------------------------------------------------------------- Schreiben

/** Feld `format` vorn lassen (Reihenfolge der Schlüssel wie bisher). */
const withFormat = (file) => ({ ...file, format: FORMAT });
let changed = 0;
const write = (name, data) => {
  const path = resolve(DIR, `${name}.json`);
  const next = `${JSON.stringify(withFormat(data), null, 1)}\n`;
  if (readFileSync(path, 'utf8') === next) return;
  changed++;
  if (!CHECK) writeFileSync(path, next, 'utf8');
};
for (const c of CATEGORIES) write(c, files[c]);
write('structure', structure);

const count = (list) => list.reduce((n, e) => n + (e.rules?.length ?? 0), 0);
const nFeat = files.classes.entries.reduce((n, c) => n + count(c.features) + c.subclasses.reduce((m, s) => m + count(s.features) + (s.rules?.length ?? 0), 0), 0);
console.error(
  `Regelbausteine: ${count(files.classes.entries)} Klassen, ${nFeat} Unterklassen und Merkmale, ${count(files.species.entries)} Spezies samt Merkmalen, ` +
    `${count(files.backgrounds.entries)} Hintergründe, ${count(files.feats.entries)} Talente – ${changed} Dateien ${CHECK ? 'würden sich ändern' : 'geändert'}`,
);
if (report.length) console.error(`\nBericht (${report.length}):\n- ${report.join('\n- ')}`);
if (CHECK && changed) process.exit(1);
