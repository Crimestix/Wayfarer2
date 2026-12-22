/**
 * „Dateien importieren …“, Statblocks: eine JSON-Datei → Wesen in einheitlicher Form (`CreatureDraft`).
 *
 * Es gibt kein eines Format. Gelesen wird deshalb nach Bedeutung: Schlüssel ohne Rücksicht auf Groß-/Kleinschreibung
 * und Trennzeichen, englisch oder deutsch, Werte als Zahl, Text, Liste oder Objekt. Das deckt die Formate der
 * verbreiteten Programme ab (Homebrew-Sammlungen mit `monster`, Open5e und die 5e-API, Improved Initiative,
 * Fantasy Statblocks, Tetra-Cube, Foundry) und selbst geschriebene Dateien.
 *
 * Kurze Begriffe (Größe, Typ, Gesinnung, Fertigkeiten, Schadensarten, Zustände, Sinne) werden deutsch, Texte bleiben,
 * wie sie sind. Was nicht verstanden wurde, wird genannt (`hints`). Rein und deterministisch, ohne DOM.
 */
import { markdownInline } from './pasteMarkdown';
import type { PasteBlock, PasteInline } from './pasteTypes';
import { DAMAGE_TYPES } from './ruleBlocks';
import { SKILLS } from './sheet';
import { SRD_ABILITIES, type SrdAbility } from './srdFormat';

export interface CreatureText {
  /** Name mit Gebrauch, wie er da steht: „Feuerodem (Recharge 5–6)“. Leer = Text ohne Namen. */
  name: string;
  body: PasteBlock[];
}

export const CREATURE_SECTIONS = ['traits', 'actions', 'bonusActions', 'reactions', 'legendary', 'mythic', 'lair', 'regional'] as const;
export type CreatureSection = (typeof CREATURE_SECTIONS)[number];

export interface CreatureDraft {
  name: string;
  /** Werte nach den Schlüsseln der Feldliste „Wesen (5E)“ (`ac`, `str`, `str-save` …). */
  values: Record<string, string | number>;
  /** Kreaturentyp als Schlüssel des SRD („dragon“), wenn erkannt. */
  typeKey: string | null;
  sections: Partial<Record<CreatureSection, CreatureText[]>>;
  /** Text unter dem Wertekasten: Beschreibung, Zusätze zu Werten, Quelle. */
  notes: PasteBlock[];
  hints: string[];
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isText = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '';

const keyOf = (s: string): string =>
  s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[^a-z0-9]/g, '');

// ---------------------------------------------------------------- Wörter

const SIZE_WORDS: [RegExp, string][] = [
  [/^(?:t|tiny|winzig)$/, 'Winzig'], [/^(?:s|sm|small|klein)$/, 'Klein'], [/^(?:m|med|medium|mittelgross|mittel)$/, 'Mittelgroß'],
  [/^(?:l|lg|large|gross)$/, 'Groß'], [/^(?:h|huge|riesig)$/, 'Riesig'], [/^(?:g|grg|gargantuan|gigantisch)$/, 'Gigantisch'],
];
const TYPES: Record<string, string> = {
  aberration: 'Aberration', beast: 'Tier', celestial: 'Celestisches Wesen', construct: 'Konstrukt', dragon: 'Drache', elemental: 'Elementar', fey: 'Feenwesen',
  fiend: 'Unhold', giant: 'Riese', humanoid: 'Humanoide', monstrosity: 'Monstrosität', ooze: 'Schlick', plant: 'Pflanze', undead: 'Untoter',
};
const MOVES: Record<string, string> = { walk: '', burrow: 'Graben', climb: 'Klettern', fly: 'Fliegen', swim: 'Schwimmen' };
const SENSE_WORDS: Record<string, string> = { darkvision: 'Dunkelsicht', blindsight: 'Blindsicht', tremorsense: 'Erschütterungssinn', truesight: 'Wahrer Blick' };
const CONDITIONS: Record<string, string> = {
  stunned: 'Betäubt', unconscious: 'Bewusstlos', charmed: 'Bezaubert', blinded: 'Blind', exhaustion: 'Erschöpfung', restrained: 'Festgesetzt', paralyzed: 'Gelähmt',
  grappled: 'Gepackt', incapacitated: 'Kampfunfähig', prone: 'Liegend', deafened: 'Taub', invisible: 'Unsichtbar', frightened: 'Verängstigt', poisoned: 'Vergiftet', petrified: 'Versteinert',
};
const WORDS = new Map<string, string>([
  ...DAMAGE_TYPES.map((d): [string, string] => [d.key, d.label]),
  ...Object.entries(CONDITIONS),
]);
const SKILL_WORDS = new Map(SKILLS.map((s) => [keyOf(s.key), s]));
/** Kürzel der Fertigkeiten in Foundry. */
const FOUNDRY_SKILLS: Record<string, string> = {
  acr: 'acrobatics', ani: 'animal-handling', arc: 'arcana', ath: 'athletics', dec: 'deception', his: 'history', ins: 'insight', itm: 'intimidation', inv: 'investigation',
  med: 'medicine', nat: 'nature', prc: 'perception', prf: 'performance', per: 'persuasion', rel: 'religion', slt: 'sleight-of-hand', ste: 'stealth', sur: 'survival',
};
const ABILITY_KEYS: Record<SrdAbility, string[]> = {
  str: ['str', 'strength', 'staerke', 'stae', 'st'], dex: ['dex', 'dexterity', 'geschicklichkeit', 'ges', 'ge'], con: ['con', 'constitution', 'konstitution', 'kon', 'ko'],
  int: ['int', 'intelligence', 'intelligenz', 'in'], wis: ['wis', 'wisdom', 'weisheit', 'wei', 'we'], cha: ['cha', 'charisma', 'ch'],
};
const abilityOf = (name: string): SrdAbility | null => {
  const k = keyOf(name);
  return SRD_ABILITIES.find((a) => ABILITY_KEYS[a].includes(k)) ?? null;
};
const ABILITY_EN: Record<SrdAbility, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

const XP: Record<string, number> = {
  '0': 10, '1/8': 25, '1/4': 50, '1/2': 100, '1': 200, '2': 450, '3': 700, '4': 1100, '5': 1800, '6': 2300, '7': 2900, '8': 3900, '9': 5000, '10': 5900,
  '11': 7200, '12': 8400, '13': 10000, '14': 11500, '15': 13000, '16': 15000, '17': 18000, '18': 20000, '19': 22000, '20': 25000, '21': 33000, '22': 41000,
  '23': 50000, '24': 62000, '25': 75000, '26': 90000, '27': 105000, '28': 120000, '29': 135000, '30': 155000,
};

const signed = (n: number): string => (n < 0 ? `−${-n}` : `+${n}`);
const modOf = (score: number): number => Math.floor((score - 10) / 2);

/** Zahl am Anfang eines Werts („15 (natural armor)“, „+5“, „30 ft.“, „1,800“). */
function num(x: unknown): number | null {
  if (isNum(x)) return x;
  if (typeof x !== 'string') return null;
  const m = /^\s*([+\-−–]?)\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)/.exec(x);
  if (!m) return null;
  const raw = m[2]!;
  const n = Number(/^\d{1,3}(?:[.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, '') : raw.replace(',', '.'));
  return m[1] && m[1] !== '+' ? -n : n;
}

// ---------------------------------------------------------------- Text

const ordinal = (n: string): string => (n === '1' ? '1st' : n === '2' ? '2nd' : n === '3' ? '3rd' : `${n}th`);

/** Auszeichnungen der Form `{@name Inhalt|…}` auflösen, von innen nach außen. */
function untag(s: string): string {
  let out = s;
  for (let i = 0; i < 20 && out.includes('{@'); i++) {
    const next = out.replace(/\{@(\w+)(?:\s+([^{}]*))?\}/g, (_m, tag: string, raw: string | undefined) => {
      const arg = (raw ?? '').trim();
      const parts = arg.split('|');
      const first = parts[0] ?? '';
      const save = abilityOf(first);
      switch (tag) {
        case 'b': case 'bold': return `**${arg}**`;
        case 'i': case 'italic': return `*${arg}*`;
        case 'h': return '*Hit:* ';
        case 'm': return '*Miss:* ';
        case 'hom': return '*Hit or Miss:* ';
        case 'hit': case 'd20': return parts[1] || (/^[+-]/.test(first) ? first : `+${first}`);
        case 'dc': return `DC ${parts[1] || first}`;
        case 'chance': return parts[1] || `${first} percent`;
        case 'recharge': return first && first !== '6' ? `(Recharge ${first}–6)` : '(Recharge 6)';
        case 'atk': {
          const kinds = first.split(',').map((k) => k.trim());
          const reach = [kinds.some((k) => k.startsWith('m')) ? 'Melee' : '', kinds.some((k) => k.startsWith('r')) ? 'Ranged' : ''].filter(Boolean).join(' or ');
          return `*${reach} ${kinds.some((k) => k.endsWith('s')) ? 'Spell' : 'Weapon'} Attack:*`;
        }
        case 'atkr': {
          const reach = [/m/.test(first) ? 'Melee' : '', /r/.test(first) ? 'Ranged' : ''].filter(Boolean).join(' or ');
          return `*${reach} Attack Roll:*`;
        }
        case 'actSave': return `*${save ? ABILITY_EN[save] : first} Saving Throw:*`;
        case 'actSaveFail': return first ? `*${/^\d$/.test(first) ? ordinal(first) : first} Failure:*` : '*Failure:*';
        case 'actSaveSuccess': return '*Success:*';
        case 'actSaveSuccessOrFail': return '*Failure or Success:*';
        case 'actTrigger': return '*Trigger:*';
        case 'actResponse': return '*Response:*';
        case 'damage': case 'dice': case 'scaledice': case 'scaledamage': case 'autodice': case 'filter': case 'link': case 'note': case 'footnote': case 'area': case '5etools':
          return (tag === 'dice' || tag === 'damage') && parts[1] ? parts[1] : first;
        // Verweise auf anderes: der angezeigte Text steht an dritter Stelle, sonst der Name.
        default: return parts[2] || first;
      }
    });
    if (next === out) break;
    out = next;
  }
  return out;
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', times: '×', minus: '−' };

/** HTML (Foundry und andere) → Zeilen mit Markdown-Marken. */
function unhtml(s: string): string {
  if (!/<\/?[a-z][^>]*>|&#?\w+;/i.test(s)) return s;
  return s
    .replace(/\s*\n\s*/g, ' ')
    .replace(/<li[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>|<\/(?:p|div|h\d|li|tr|ul|ol|section|blockquote)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<\/?(?:strong|b)(?:\s[^>]*)?>/gi, '**')
    .replace(/<\/?(?:em|i)(?:\s[^>]*)?>/gi, '*')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
    .replace(/&(\w+);/g, (m, n: string) => ENTITIES[n] ?? m)
    .replace(/\*{4,}/g, '');
}

/** Rechen- und Verweiszeichen von Foundry. */
const unfoundry = (s: string): string =>
  s
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/@\w+\[([^\]]*)\]/g, '$1')
    .replace(/&(?:amp;)?Reference\[([^\]=]*=)?([^\]]*)\](?:\{([^}]*)\})?/gi, (_m, _k, name: string, label?: string) => label ?? name.split(/\s+\w+=/)[0]!)
    .replace(/\[\[\/?([^\]]*)\]\](?:\{([^}]*)\})?/g, (_m, inner: string, label?: string) =>
      label ?? inner.replace(/^(?:r|roll|damage|attack|save|check|lookup|gmr|br)\s+/i, '').replace(/\s*\b(?:type|average|extended|format)=?\S*/gi, '').replace(/^@name$/i, 'the creature').trim());

const clean = (s: string): string => untag(unfoundry(unhtml(s))).replace(/[ \t]+/g, ' ').trim();
const inline = (s: string): PasteInline[] => markdownInline(clean(s));
const plain = (s: string): string => inline(s).map((x) => x.text).join('');

const TABLE_KEYS = ['rows', 'colLabels'];

/** Beliebig verschachtelter Text → Absätze (und Tabellen). */
function bodyOf(x: unknown, hints: Set<string>): PasteBlock[] {
  if (x === null || x === undefined || typeof x === 'boolean') return [];
  if (isNum(x)) return [{ type: 'p', c: [{ text: String(x) }] }];
  if (typeof x === 'string') {
    return clean(x).split(/\n+/).flatMap((line): PasteBlock[] => {
      const c = markdownInline(line.replace(/^\s*(?:[-*•]\s+|#{1,6}\s+)/, ''));
      return c.length ? [{ type: 'p', c }] : [];
    });
  }
  if (Array.isArray(x)) return x.flatMap((y) => bodyOf(y, hints));
  if (!isObj(x)) return [];
  if (TABLE_KEYS.every((k) => Array.isArray(x[k]))) {
    const cells = (r: unknown): PasteInline[][] => {
      const row = Array.isArray(r) ? r : isObj(r) && Array.isArray(r['row']) ? r['row'] : [];
      return row.map((c) => bodyOf(isObj(c) && isObj(c['roll']) ? rollText(c['roll']) : c, hints).flatMap((b) => (b.type === 'p' ? b.c : [])));
    };
    const table: PasteBlock = { type: 'table', head: cells(x['colLabels']), rows: (x['rows'] as unknown[]).map(cells) };
    if (isText(x['caption'])) table.caption = plain(x['caption']);
    return [table];
  }
  const inner = [x['headerEntries'], x['entry'], x['entries'], x['items'], x['desc'], x['description'], x['text'], x['content'], x['value'], x['footerEntries']].flatMap((y) => bodyOf(y, hints));
  if (!inner.length) {
    if (typeof x['type'] === 'string') hints.add(`Textbaustein „${x['type']}“ nicht verstanden`);
    return [];
  }
  const name = isText(x['name']) ? plain(x['name']).replace(/[.:]$/, '') : '';
  if (name === '') return inner;
  const [first, ...rest] = inner;
  const head: PasteInline = { text: `${name}:`, i: true };
  return first?.type === 'p' ? [{ type: 'p', c: [head, { text: ' ' }, ...first.c] }, ...rest] : [{ type: 'p', c: [head] }, ...inner];
}

const rollText = (r: Obj): string => (isNum(r['exact']) ? String(r['exact']) : `${String(r['min'] ?? '')}–${String(r['max'] ?? '')}`);

/** Gebrauch eines Eintrags, wenn er in eigenen Feldern steht. */
function usageOf(o: Obj): string {
  const u = o['usage'] ?? o['usage_limits'] ?? o['limit'];
  if (isText(u)) return u.trim().replace(/^\((.*)\)$/, '$1');
  if (!isObj(u)) return '';
  const type = keyOf(String(u['type'] ?? ''));
  const n = num(u['times'] ?? u['param'] ?? u['min_value']);
  if (/recharge/.test(type)) {
    if (/roll/.test(type) && n !== null) return n >= 6 ? 'Recharge 6' : `Recharge ${n}–6`;
    if (/rest/.test(type)) return 'Recharges after a Rest';
  }
  return /perday|day/.test(type) && n !== null ? `${n}/Day` : '';
}

const ITEM_TEXT = ['desc', 'description', 'text', 'content', 'entries', 'entry', 'body', 'effect', 'beschreibung', 'wirkung'];

/** Liste benannter Texte, in jeder Schreibweise: `[{ name, desc }]`, `{ Name: Text }`, `[Text]` oder ein Text. */
function textsOf(x: unknown, hints: Set<string>): CreatureText[] {
  if (x === null || x === undefined) return [];
  if (typeof x === 'string') {
    const body = bodyOf(x, hints);
    return body.length ? [{ name: '', body }] : [];
  }
  if (Array.isArray(x)) return x.flatMap((y) => textsOf(y, hints));
  if (!isObj(x)) return [];
  const read = reader(x);
  const name = read.get('name', 'title', 'titel');
  if (isText(name)) {
    const usage = usageOf(x);
    const label = plain(name).replace(/[.:]$/, '');
    const textParts = ITEM_TEXT.map((k) => read.get(k)).filter((v) => v !== undefined && v !== null);
    const body = textParts.length ? textParts.flatMap((t) => bodyOf(t, hints)) : bodyOf(x['items'], hints);
    return [{ name: usage && !label.includes('(') ? `${label} (${usage})` : label, body }];
  }
  const text = ITEM_TEXT.map((k) => read.get(k)).find((v) => v !== undefined && v !== null);
  if (text !== undefined) return [{ name: '', body: bodyOf(text, hints) }];
  return Object.entries(x).flatMap(([k, v]) => (v === null || v === '' ? [] : [{ name: plain(k), body: bodyOf(v, hints) }]));
}

/** Zauberwirken als eigener Aufbau (`will`, `daily`, `spells` …). */
function spellcastingOf(x: unknown, hints: Set<string>): { actions: boolean; text: CreatureText }[] {
  if (!Array.isArray(x)) return isObj(x) ? spellcastingOf([x], hints) : [];
  return x.filter(isObj).map((s) => {
    const body = bodyOf(s['headerEntries'], hints);
    const hidden = new Set(Array.isArray(s['hidden']) ? s['hidden'].map(String) : []);
    const line = (label: string, list: unknown) => {
      if (!Array.isArray(list) || !list.length) return;
      const names = list.map((n) => (isObj(n) ? (n['hidden'] ? '' : String(n['entry'] ?? n['name'] ?? '')) : String(n))).filter((n) => n !== '');
      if (names.length) body.push({ type: 'p', c: markdownInline(`*${label}:* ${clean(names.join(', '))}`) });
    };
    if (!hidden.has('constant')) line('Constant', s['constant']);
    if (!hidden.has('will')) line('At Will', s['will']);
    const uses: [string, string][] = [['daily', '/Day'], ['restLong', '/Long Rest'], ['rest', '/Rest'], ['weekly', '/Week'], ['charges', ' Charges'], ['legendary', ' Legendary Actions']];
    for (const [key, unit] of uses) {
      const group = s[key];
      if (!isObj(group) || hidden.has(key)) continue;
      for (const [k, list] of Object.entries(group).sort((a, b) => (num(b[0]) ?? 0) - (num(a[0]) ?? 0))) line(`${k.replace(/e$/, '')}${unit}${k.endsWith('e') ? ' Each' : ''}`, list);
    }
    if (isObj(s['recharge'])) for (const [k, list] of Object.entries(s['recharge'])) line(k === '6' ? 'Recharge 6' : `Recharge ${k}–6`, list);
    if (isObj(s['spells']))
      for (const [k, g] of Object.entries(s['spells'])) {
        if (!isObj(g)) continue;
        line(k === '0' ? 'Cantrips' : `${ordinal(k)} Level${isNum(g['slots']) ? ` (${g['slots']} slots)` : ''}`, g['spells']);
      }
    line('Rituals', s['ritual']);
    body.push(...bodyOf(s['footerEntries'], hints));
    return { actions: s['displayAs'] === 'action', text: { name: isText(s['name']) ? plain(s['name']) : 'Spellcasting', body } };
  });
}

// ---------------------------------------------------------------- Werte

/** Liest Schlüssel nach Bedeutung und merkt sich, welche benutzt wurden. */
function reader(o: Obj) {
  const byKey = new Map<string, string>();
  for (const k of Object.keys(o)) if (!byKey.has(keyOf(k))) byKey.set(keyOf(k), k);
  const used = new Set<string>();
  const get = (...names: string[]): unknown => {
    let found: unknown;
    for (const n of names) {
      const k = byKey.get(n);
      if (k === undefined) continue;
      used.add(k);
      if (found === undefined && o[k] !== null && o[k] !== '') found = o[k];
    }
    return found;
  };
  return { get, use: (...names: string[]) => void get(...names), unused: () => Object.keys(o).filter((k) => !used.has(k)) };
}

const translate = (s: string): string => WORDS.get(s.trim().toLowerCase()) ?? s.trim();

/** Aufzählung (Resistenzen, Sprachen …) als Text; einzelne bekannte Wörter deutsch. */
function listText(x: unknown): string {
  if (x === null || x === undefined || typeof x === 'boolean') return '';
  if (isNum(x)) return String(x);
  if (typeof x === 'string') return plain(x).split(/\s*;\s*/).map((part) => part.split(/\s*,\s*/).map(translate).filter((t) => t !== '').join(', ')).filter((t) => t !== '').join('; ');
  if (Array.isArray(x)) {
    const parts = x.map(listText).filter((t) => t !== '');
    // Teile mit eigenem Zusatz („… von nichtmagischen Angriffen“) stehen nach einem Strichpunkt.
    return parts.reduce((s, p, i) => (i === 0 ? p : `${s}${isObj(x[i]) && /,/.test(p) ? '; ' : ', '}${p}`), '');
  }
  if (!isObj(x)) return '';
  if (isText(x['special'])) return plain(x['special']);
  for (const k of ['resist', 'immune', 'vulnerable', 'conditionImmune']) {
    if (Array.isArray(x[k])) return [x['preNote'], listText(x[k]), x['note']].filter(isText).map((t) => plain(t)).join(' ');
  }
  if (Array.isArray(x['value'])) return [listText(x['value']), listText(x['custom'])].filter((t) => t !== '').join(', ');
  const name = x['name'];
  if (isText(name)) return x['speaks'] === false ? `versteht ${translate(name)}, spricht es aber nicht` : translate(name);
  for (const k of ['as_string', 'desc', 'data']) if (x[k] !== undefined) return listText(x[k]);
  return Object.entries(x).filter(([, v]) => v !== false && v !== null && v !== '' && v !== 0).map(([k, v]) => (v === true ? translate(k) : `${translate(k)} ${listText(v)}`)).join(', ');
}

/** Namen mit Zahl (Rettungswürfe, Fertigkeiten): `{ dex: "+5" }`, `[{ Name, Modifier }]`, `[{ dexterity: 5 }]`, „Dex +5, Wis +3“. */
function pairs(x: unknown): [string, number][] {
  if (typeof x === 'string') return [...plain(x).matchAll(/([\p{L}][\p{L} ]*?)\s*:?\s*([+\-−–]?\s*\d+)/gu)].map((m) => [m[1]!.trim(), num(m[2]!.replace(/\s/g, ''))!]);
  if (Array.isArray(x)) return x.flatMap(pairs);
  if (!isObj(x)) return [];
  const read = reader(x);
  const name = read.get('name');
  if (isText(name)) {
    const n = num(read.get('modifier', 'mod', 'value', 'bonus', 'wert'));
    return n === null ? [] : [[name, n]];
  }
  return Object.entries(x).flatMap(([k, v]): [string, number][] => {
    const n = num(isObj(v) ? (v['value'] ?? v['mod']) : v);
    return n === null ? (Array.isArray(v) || isObj(v) ? pairs(v) : []) : [[k, n]];
  });
}

function sizeText(x: unknown): string {
  if (Array.isArray(x)) return x.map(sizeText).filter((s) => s !== '').join(' oder ');
  if (isObj(x)) return sizeText(x['name'] ?? x['value']);
  if (!isText(x)) return '';
  const parts = x.split(/\s+(?:or|oder)\s+/i);
  if (parts.length > 1) return parts.map(sizeText).join(' oder ');
  return SIZE_WORDS.find(([re]) => re.test(keyOf(x)))?.[1] ?? x.trim();
}

function typeText(x: unknown): { text: string; key: string | null } {
  if (isObj(x)) {
    const base = typeText(x['type'] ?? x['value'] ?? x['name']);
    const tags = [...(Array.isArray(x['tags']) ? x['tags'] : []), x['subtype']].map((t) => (isObj(t) ? [t['prefix'], t['tag']].filter(isText).join(' ') : isText(t) ? t.trim() : '')).filter((t) => t !== '');
    const swarm = x['swarmSize'] ?? x['swarm'];
    const text = isText(swarm) && base.text ? `Schwarm (${sizeText(swarm)}, ${base.text})` : base.text;
    return { text: tags.length ? `${text} (${tags.join(', ')})` : text, key: base.key };
  }
  if (!isText(x)) return { text: '', key: null };
  const s = plain(x);
  const m = /^([\p{L} ]+?)(\s*\(.*\))?$/u.exec(s);
  const word = (m?.[1] ?? s).trim();
  const key = TYPES[word.toLowerCase()] !== undefined ? word.toLowerCase() : (Object.entries(TYPES).find(([, de]) => de.toLowerCase() === word.toLowerCase())?.[0] ?? null);
  return { text: key ? `${TYPES[key]}${m?.[2] ?? ''}` : s, key };
}

function alignmentText(x: unknown): string {
  if (Array.isArray(x)) {
    if (x.some(isObj)) return x.map(alignmentText).filter((t) => t !== '').join(' oder ');
    const c = x.map((s) => String(s).toUpperCase());
    const has = (k: string) => c.includes(k);
    if (c.some((k) => k.length > 2)) return alignmentText(x.join(' '));
    if (has('U')) return 'gesinnungslos';
    if (has('A')) return 'jede Gesinnung';
    if (c.length > 2) return c.join(' ');
    const law = has('L') ? 'rechtschaffen' : has('C') ? 'chaotisch' : has('N') || has('NX') ? 'neutral' : '';
    const good = has('G') ? 'gut' : has('E') ? 'böse' : (has('N') || has('NY')) && law !== 'neutral' ? 'neutral' : '';
    return [law, good].filter((t) => t !== '').join(' ');
  }
  if (isObj(x)) return isText(x['special']) ? plain(x['special']) : `${alignmentText(x['alignment'])}${isNum(x['chance']) ? ` (${x['chance']} %)` : ''}`;
  if (!isText(x)) return '';
  const known: Record<string, string> = { unaligned: 'gesinnungslos', neutral: 'neutral', 'true neutral': 'neutral', any: 'jede Gesinnung', 'any alignment': 'jede Gesinnung' };
  const s = plain(x);
  const low = s.toLowerCase();
  const m = /^(lawful|chaotic|neutral) (good|evil|neutral)$/.exec(low);
  if (m) return `${{ lawful: 'rechtschaffen', chaotic: 'chaotisch', neutral: 'neutral' }[m[1] as 'lawful']} ${{ good: 'gut', evil: 'böse', neutral: 'neutral' }[m[2] as 'good']}`;
  return known[low] ?? s;
}

function speedText(x: unknown): string {
  if (isNum(x)) return `${x} ft.`;
  const words = (s: string): string => s.replace(/\b(burrow|climb|fly|swim|walk)\b\s*/gi, (_m, w: string) => (MOVES[w.toLowerCase()] ? `${MOVES[w.toLowerCase()]} ` : '')).replace(/\bhover\b/gi, 'schweben');
  if (typeof x === 'string') return words(/^\s*\d+\s*$/.test(x) ? `${x.trim()} ft.` : plain(x));
  if (Array.isArray(x)) return x.map(speedText).filter((s) => s !== '').join(', ');
  if (!isObj(x)) return '';
  if (isText(x['special'])) return plain(x['special']);
  const unit = isText(x['units']) ? x['units'] : isText(x['unit']) ? x['unit'] : 'ft.';
  const short = /^f(?:ee)?t\.?$/i.test(unit) ? 'ft.' : unit;
  const hover = x['hover'] === true || x['canHover'] === true;
  const out: string[] = [];
  for (const [k, v] of Object.entries(x)) {
    const move = MOVES[k.toLowerCase()];
    if (move === undefined || v === null || v === false || v === '' || v === 0) continue;
    const n = isObj(v) ? v['number'] : v;
    const amount = v === true ? 'wie zu Fuß' : isNum(n) || (typeof n === 'string' && /^\d+$/.test(n)) ? `${n} ${short}` : isText(n) ? plain(n) : '';
    if (amount === '' || num(n) === 0) continue;
    const cond = isObj(v) && isText(v['condition']) ? ` ${words(plain(v['condition']))}` : '';
    out.push(`${move ? `${move} ` : ''}${amount}${cond}${k.toLowerCase() === 'fly' && hover && !/schweb/.test(cond) ? ' (schweben)' : ''}`);
  }
  return out.join(', ');
}

function sensesText(x: unknown, passive: unknown): string {
  const word = (s: string): string => s.replace(/\b(darkvision|blindsight|tremorsense|truesight)\b/gi, (w) => SENSE_WORDS[w.toLowerCase()]!).replace(/\bpassive perception\b/gi, 'Passive Wahrnehmung');
  let text = '';
  let pas = num(passive);
  if (typeof x === 'string') text = word(plain(x));
  else if (Array.isArray(x)) text = x.map((s) => word(isText(s) ? plain(s) : listText(s))).filter((s) => s !== '').join(', ');
  else if (isObj(x)) {
    const parts: string[] = [];
    const src = isObj(x['ranges']) ? { ...x, ...x['ranges'] } : x;
    for (const [k, v] of Object.entries(src)) {
      if (/^passiveperception$|^passive$/.test(keyOf(k))) pas ??= num(v);
      else if (SENSE_WORDS[k.toLowerCase()] && (isText(v) || (isNum(v) && v > 0))) parts.push(`${SENSE_WORDS[k.toLowerCase()]} ${isNum(v) ? `${v} ft.` : plain(String(v))}`);
      else if (k === 'special' && isText(v)) parts.push(word(plain(v)));
    }
    text = parts.join(', ');
  }
  return pas !== null && !/passiv/i.test(text) ? [text, `Passive Wahrnehmung ${pas}`].filter((s) => s !== '').join('; ') : text;
}

function crText(x: unknown): string {
  if (isObj(x)) return crText(x['cr'] ?? x['rating'] ?? x['value']);
  if (isNum(x)) return x === 0.125 ? '1/8' : x === 0.25 ? '1/4' : x === 0.5 ? '1/2' : String(x);
  if (!isText(x)) return '';
  const m = /^\s*(\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?|½|¼|⅛)/.exec(x);
  if (!m) return plain(x);
  const s = m[1]!.replace(/\s/g, '').replace(',', '.');
  return { '½': '1/2', '¼': '1/4', '⅛': '1/8' }[s] ?? (s.includes('/') ? s : crText(Number(s)));
}

const DICE = /(\d+)\s*[dDwW]\s*(\d+)(?:\s*([+\-−–])\s*(\d+))?/;

// ---------------------------------------------------------------- Besondere Programme → allgemeine Form

const sizeDie: Record<string, number> = { tiny: 4, small: 6, medium: 8, large: 10, huge: 12, gargantuan: 20 };

/** Tetra-Cube (`.monster`): Werte als Punkte und Kürzel, Rettungswürfe und TP werden gerechnet. */
function fromTetraCube(o: Obj): Obj {
  const score = (a: SrdAbility): number => num(o[`${a}Points`]) ?? 10;
  const cr = crText(o['cr']);
  const pb = num(o['customProf']) && cr === '*' ? num(o['customProf'])! : Math.max(2, Math.ceil((cr.includes('/') ? 1 : num(cr) ?? 1) / 4) + 1);
  const mod = (a: SrdAbility): number => modOf(score(a));
  const dice = num(o['hitDice']) ?? 1;
  const die = sizeDie[String(o['size'] ?? '').toLowerCase()] ?? 8;
  const hpMod = dice * mod('con');
  const list = (x: unknown): Obj[] => (Array.isArray(x) ? x.filter(isObj) : []);
  const damage = list(o['damagetypes']).concat(list(o['specialdamage']));
  const of = (type: string): string => damage.filter((d) => String(d['type'] ?? '') === type).map((d) => translate(String(d['name'] ?? ''))).join(', ');
  const moves: Obj = { walk: num(o['speed']), burrow: num(o['burrowSpeed']), climb: num(o['climbSpeed']), fly: num(o['flySpeed']), swim: num(o['swimSpeed']), hover: o['hover'] };
  const armor = String(o['armorName'] ?? 'none');
  const fixed: Record<string, [number, number]> = {
    none: [10, 99], 'natural armor': [10 + (num(o['natArmorBonus']) ?? 0), 99], 'mage armor': [13, 99], padded: [11, 99], leather: [11, 99], 'studded leather': [12, 99], hide: [12, 2],
    'chain shirt': [13, 2], 'scale mail': [14, 2], breastplate: [14, 2], 'half plate': [15, 2], 'ring mail': [14, 0], 'chain mail': [16, 0], splint: [17, 0], plate: [18, 0],
  };
  const base = fixed[armor];
  const ac = base ? `${base[0] + Math.min(mod('dex'), base[1]) + (num(o['shieldBonus']) ?? 0)}${armor === 'none' ? '' : ` (${armor})`}` : o['otherArmorDesc'];
  const passive = 10 + mod('wis') + list(o['skills']).filter((s) => keyOf(String(s['name'])) === 'perception').reduce((n, s) => n + pb * (/ex/.test(String(s['note'] ?? '')) ? 2 : 1), 0);
  return {
    name: o['name'], size: o['size'], type: isText(o['tag']) ? `${String(o['type'])} (${o['tag']})` : o['type'], alignment: o['alignment'],
    ac, hp: o['customHP'] ? o['hpText'] : `${Math.max(1, Math.floor((dice * (die + 1)) / 2) + hpMod)} (${dice}d${die}${hpMod ? (hpMod > 0 ? `+${hpMod}` : hpMod) : ''})`,
    speed: o['customSpeed'] ? o['speedDesc'] : moves,
    ...Object.fromEntries(SRD_ABILITIES.map((a) => [a, score(a)])),
    saves: list(o['sthrows']).map((s) => ({ name: s['name'], value: (abilityOf(String(s['name'])) ? mod(abilityOf(String(s['name']))!) : 0) + pb })),
    skills: list(o['skills']).map((s) => ({ name: s['name'], value: (abilityOf(String(s['stat'])) ? mod(abilityOf(String(s['stat']))!) : 0) + pb * (/ex/.test(String(s['note'] ?? '')) ? 2 : 1) })),
    vulnerabilities: of('v'), resistances: of('r'), immunities: of('i'), condition_immunities: o['conditions'],
    senses: { darkvision: num(o['darkvision']), blindsight: num(o['blindsight']), tremorsense: num(o['tremorsense']), truesight: num(o['truesight']), passive },
    languages: [listText(o['languages']), num(o['telepathy']) ? `Telepathie ${num(o['telepathy'])} ft.` : ''].filter((t) => t !== '').join(', '),
    cr, traits: o['abilities'], actions: o['actions'], bonus_actions: o['bonusActions'], reactions: o['reactions'],
    legendary_desc: o['isLegendary'] ? o['legendariesDescription'] : null, legendary_actions: o['isLegendary'] ? o['legendaries'] : null,
    mythic_desc: o['isMythic'] ? o['mythicDescription'] : null, mythic_actions: o['isMythic'] ? o['mythics'] : null,
    lair_desc: o['isLair'] ? o['lairDescription'] : null, lair_actions: o['isLair'] ? o['lairs'] : null,
    regional_desc: o['isRegional'] ? o['regionalDescription'] : null, regional_effects: o['isRegional'] ? o['regionals'] : null,
  };
}

/** Foundry (System „dnd5e“): Werte unter `system` (früher `data`), Merkmale und Aktionen als Gegenstände. */
function fromFoundry(o: Obj): Obj {
  const sys = (isObj(o['system']) ? o['system'] : o['data']) as Obj;
  const at = (path: string): unknown => path.split('.').reduce<unknown>((cur, k) => (isObj(cur) ? cur[k] : undefined), sys);
  const cr = crText(at('details.cr'));
  const pb = Math.max(2, Math.ceil((cr.includes('/') ? 1 : num(cr) ?? 1) / 4) + 1);
  const score = (a: SrdAbility): number | null => num(at(`abilities.${a}.value`));
  const saves = SRD_ABILITIES.filter((a) => num(at(`abilities.${a}.proficient`))).map((a) => ({ name: a, value: modOf(score(a) ?? 10) + pb }));
  const skillObj = at('skills');
  const skills = Object.entries(isObj(skillObj) ? skillObj : {}).flatMap(([k, v]) => {
    const skill = SKILLS.find((s) => s.key === FOUNDRY_SKILLS[k]);
    const level = isObj(v) ? num(v['value']) : null;
    return skill && level ? [{ name: skill.key, value: modOf(score(skill.ability) ?? 10) + Math.floor(pb * level) }] : [];
  });
  const groups: Record<string, unknown[]> = {};
  const spells: string[] = [];
  const gear: string[] = [];
  for (const item of Array.isArray(o['items']) ? o['items'].filter(isObj) : []) {
    const s = (isObj(item['system']) ? item['system'] : isObj(item['data']) ? item['data'] : {}) as Obj;
    const name = String(item['name'] ?? '');
    if (item['type'] === 'spell') {
      spells.push(name);
      continue;
    }
    const act = isObj(s['activation']) && s['activation']['type'] ? s['activation'] : isObj(s['activities']) ? Object.values(s['activities']).filter(isObj).map((a) => a['activation']).find(isObj) : null;
    const kind = String((isObj(act) ? act['type'] : '') || 'traits');
    const html = isObj(s['description']) ? s['description']['value'] : s['description'];
    if (!isText(html)) {
      if (item['type'] !== 'feat') gear.push(name);
      if (item['type'] !== 'weapon' && item['type'] !== 'feat') continue;
    }
    (groups[{ action: 'action', bonus: 'bonus', reaction: 'reaction', legendary: 'legendary', mythic: 'mythic', lair: 'lair' }[kind] ?? 'traits'] ??= []).push({ name, desc: html ?? '' });
  }
  if (spells.length) (groups['traits'] ??= []).push({ name: 'Spells', desc: spells.join(', ') });
  const languages = at('traits.languages');
  return {
    name: o['name'], size: at('traits.size'), type: at('details.type'), alignment: at('details.alignment'),
    ac: at('attributes.ac.flat') ?? at('attributes.ac.value'), hp: { value: at('attributes.hp.max') ?? at('attributes.hp.value'), formula: at('attributes.hp.formula') },
    speed: at('attributes.movement'), ...Object.fromEntries(SRD_ABILITIES.map((a) => [a, score(a)])), saves, skills,
    vulnerabilities: at('traits.dv'), resistances: at('traits.dr'), immunities: at('traits.di'), condition_immunities: at('traits.ci'),
    senses: at('attributes.senses'), languages: isObj(languages) ? { value: Array.isArray(languages['value']) ? languages['value'] : [], custom: languages['custom'] } : languages,
    cr, gear: gear.join(', '), traits: groups['traits'], actions: groups['action'], bonus_actions: groups['bonus'], reactions: groups['reaction'],
    legendary_actions: groups['legendary'], mythic_actions: groups['mythic'], lair_actions: groups['lair'], description: at('details.biography.value'),
  };
}

// ---------------------------------------------------------------- Ein Wesen

/** Schlüssel, die nichts über das Wesen sagen und deshalb nicht genannt werden. */
const SILENT = /^(?:id|uid|_.*|slug|url|key|index|image|images|img|img_?main|token.*|sound.*|has.*|is.*|srd.*|basicrules.*|other ?sources|additional ?sources|reprinted.*|.*tags(?:legendary|spell)?|tags.*|environments?.*|environments|document.*|v2_.*|legacy.*|page.*|updated_at|created_at|version|lastupdate.*|path|player|initiativeadvantage|initiativespecialroll|imageurl|layout|statblock|columns|dicerolling|group|variant|alt.*|summoned.*|languagetags|trait_?tags|proficiency.*|dragoncastingcolor|treasure|experience.*|xp.*|source.*|familiar|soundclip|attached.*|referencesources|folder|flags|effects|prototypetoken|ownership|sort|forms|monster_catalog|hover|subtype|swarm|challenge_rating_decimal|cr_decimal|damage_.*_display|category|modifiers|.*_all|normal_sight_range|crossreferences)$/i;

const looksFoundry = (o: Obj): boolean => ['system', 'data'].some((k) => isObj(o[k]) && isObj((o[k] as Obj)['abilities']) && isObj((o[k] as Obj)['attributes']));
const looksTetra = (o: Obj): boolean => o['strPoints'] !== undefined && o['name'] !== undefined;

/** Hat das Objekt einen Namen und wenigstens zwei Angaben, wie sie nur ein Wertekasten hat? */
export function looksLikeCreature(x: unknown): x is Obj {
  if (!isObj(x)) return false;
  if (looksFoundry(x) || looksTetra(x)) return true;
  const { get } = reader(x);
  if (!isText(get('name', 'titel', 'title'))) return false;
  const signs = [
    get('ac', 'armorclass', 'armourclass', 'rk', 'ruestungsklasse'), get('hp', 'hitpoints', 'tp', 'trefferpunkte'), get('cr', 'challengerating', 'challenge', 'hg', 'herausforderungsgrad'),
    get('str', 'strength', 'staerke', 'stae', 'abilities', 'abilityscores', 'attributes', 'attribute', 'stats'), get('actions', 'action', 'aktionen'),
  ];
  return signs.filter((s) => s !== undefined).length >= 2;
}

export function readCreature(raw: Obj): CreatureDraft {
  const special = looksFoundry(raw) ? 'Foundry' : looksTetra(raw) ? 'Tetra-Cube' : null;
  const o = special === 'Foundry' ? fromFoundry(raw) : special ? fromTetraCube(raw) : raw;
  const { get, use, unused } = reader(o);
  const values: Record<string, string | number> = {};
  const hints = new Set<string>();
  const notes: PasteBlock[] = [];
  const note = (label: string, text: string) => {
    if (text.trim() !== '') notes.push({ type: 'p', c: [{ text: `${label}:`, b: true }, { text: ` ${text.trim()}` }] });
  };
  const put = (key: string, v: string | number | null) => {
    if (v !== null && v !== '') values[key] = v;
  };

  const name = plain(String(get('name', 'titel', 'title') ?? 'Ohne Namen'));

  // Kopf. Steht alles in einer Zeile („Medium humanoid, neutral evil“), wird sie zerlegt.
  let size = get('size', 'groesse');
  let type = get('type', 'typ', 'creaturetype', 'kreaturentyp');
  let alignment = get('alignment', 'gesinnung');
  const subtype = get('subtype', 'unterart');
  const meta = get('meta', 'header', 'kopfzeile');
  if (type === undefined && isText(meta)) type = meta;
  if (size === undefined && isText(type)) {
    const m = /^((?:tiny|small|medium|large|huge|gargantuan|winzig|klein|mittelgroß|groß|riesig|gigantisch)(?:\s+(?:or|oder)\s+\w+)?)\s+([^,]+(?:\([^)]*\))?)(?:,\s*(.+))?$/i.exec(plain(type));
    if (m) {
      size = m[1];
      type = m[2];
      alignment ??= m[3];
    }
  }
  const t = typeText(isText(subtype) && !isObj(type) ? { type, subtype } : type);
  put('size', sizeText(size));
  put('type', t.text);
  put('alignment', alignmentText(alignment));

  // RK
  const ac = get('ac', 'armorclass', 'armourclass', 'rk', 'ruestungsklasse');
  const acNote = get('armordesc', 'acnote', 'armordetail');
  const acs = (Array.isArray(ac) ? ac : [ac]).map((a): { n: number | null; more: string } => {
    if (isObj(a)) {
      const r = reader(a);
      const from = r.get('from', 'notes', 'note', 'desc', 'armor');
      const more = [listText(from), r.get('condition')].filter(isText).map((s) => plain(s)).join(' ');
      return { n: num(r.get('ac', 'value', 'flat')), more: more || (isText(a['special']) ? plain(a['special']) : '') };
    }
    return { n: num(a), more: isText(a) ? plain(a).replace(/^\s*\d+\s*,?\s*/, '').replace(/^\((.*)\)$/, '$1') : '' };
  });
  put('ac', acs[0]?.n ?? null);
  const acMore = [acs[0]?.more ?? '', isText(acNote) ? plain(acNote) : '', ...acs.slice(1).map((a) => `${a.n ?? ''} ${a.more}`.trim())].filter((s) => s !== '');
  if (acMore.length) note('RK', `${acs[0]?.n ?? ''} (${acMore.join('; ').replace(/^\((.*)\)$/, '$1')})`.trim());

  // TP
  const hp = get('hp', 'hitpoints', 'tp', 'trefferpunkte');
  const hpObj = isObj(hp) ? reader(hp) : null;
  const roll = [get('hitpointsroll', 'hpformula'), hpObj?.get('formula', 'notes', 'dice', 'roll', 'wuerfel'), get('hitdice', 'hpdice', 'trefferpunktewuerfel', 'trefferwuerfel'), hp].map((x) => (isText(x) ? DICE.exec(x) : null)).find((m) => m) ?? null;
  const special0 = hpObj?.get('special');
  let avg = num(hpObj ? (hpObj.get('average', 'avg', 'max', 'value') ?? special0) : hp);
  if (isText(hp) && /^\s*\d+\s*[dDwW]\s*\d/.test(hp)) avg = null;
  if (roll) {
    const bonus = roll[4] ? (roll[3] === '+' ? 1 : -1) * Number(roll[4]) : 0;
    put('hit-dice', `${roll[1]}W${roll[2]}${bonus ? (bonus > 0 ? `+${bonus}` : `−${-bonus}`) : ''}`);
    avg ??= Math.max(1, Math.floor((Number(roll[1]) * (Number(roll[2]) + 1)) / 2) + bonus);
  }
  put('hp', avg);
  if (isText(special0) && !/^\s*\d+\s*$/.test(special0)) note('TP', plain(special0));

  put('speed', speedText(get('speed', 'bewegungsrate', 'bewegung', 'movement', 'speedall')));

  // Attribute und Rettungswürfe
  const nested = get('abilityscores', 'attributes', 'attribute', 'stats', 'attributswerte', 'scores');
  let abilities = get('abilities');
  const traitsInAbilities = Array.isArray(abilities) && abilities.some((a) => isObj(a) && isText(a['name']) && !abilityOf(String(a['name'])));
  if (traitsInAbilities) abilities = undefined;
  const scores: Partial<Record<SrdAbility, number>> = {};
  const saves = new Map<SrdAbility, number>();
  SRD_ABILITIES.forEach((a, i) => {
    let v: unknown = get(...ABILITY_KEYS[a]);
    for (const group of [abilities, nested]) {
      if (v !== undefined) break;
      if (Array.isArray(group)) v = isObj(group[i]) ? group.filter(isObj).find((g) => abilityOf(String(g['name'] ?? '')) === a) : group[i];
      else if (isObj(group)) v = reader(group).get(...ABILITY_KEYS[a]);
    }
    if (isObj(v)) {
      const save = num(v['save']);
      if (save !== null) saves.set(a, save);
      v = v['score'] ?? v['value'] ?? v['wert'];
    }
    const n = num(v);
    if (n !== null) {
      scores[a] = n;
      put(a, n);
    }
  });
  const skills: [string, number][] = [];
  for (const p of Array.isArray(o['proficiencies']) ? (use('proficiencies'), o['proficiencies'].filter(isObj)) : []) {
    const label = isObj(p['proficiency']) ? String(p['proficiency']['name'] ?? '') : '';
    const n = num(p['value']);
    const m = /^(Saving Throw|Skill):\s*(.+)$/i.exec(label);
    if (!m || n === null) continue;
    if (/^saving/i.test(m[1]!)) {
      const a = abilityOf(m[2]!);
      if (a) saves.set(a, n);
    } else skills.push([m[2]!, n]);
  }
  for (const [k, n] of pairs(get('save', 'saves', 'savingthrows', 'savingthrow', 'rettungswuerfe', 'rw'))) {
    const a = abilityOf(k);
    if (a) saves.set(a, n);
  }
  for (const a of SRD_ABILITIES) {
    const own = num(get(...ABILITY_KEYS[a].slice(0, 2).map((k) => `${k}save`)));
    if (own !== null) saves.set(a, own);
    if (saves.has(a)) put(`${a}-save`, saves.get(a)!);
  }

  const skillRaw = get('skill', 'skills', 'skillsaves', 'skillbonuses', 'fertigkeiten');
  skills.push(...pairs(skillRaw));
  use('perception');
  const skillText = skills.map(([k, n]) => `${SKILL_WORDS.get(keyOf(k))?.name ?? k} ${signed(n)}`).join(', ');
  put('skills', skillText || (isText(skillRaw) ? plain(skillRaw) : ''));

  // Schaden und Zustände. Open5e (v2) legt alles in ein eigenes Objekt.
  const rai = get('resistancesandimmunities');
  const inner = isObj(rai) ? reader(rai) : null;
  const both = (...names: string[]): unknown => get(...names) ?? inner?.get(...names);
  put('vulnerabilities', listText(both('vulnerable', 'vulnerabilities', 'damagevulnerabilities', 'anfaelligkeiten', 'schadensanfaelligkeiten')));
  put('resistances', listText(both('resist', 'resistances', 'damageresistances', 'resistenzen', 'schadensresistenzen')));
  const immune = listText(both('immune', 'immunities', 'damageimmunities', 'immunitaeten', 'schadensimmunitaeten'));
  const condImmune = listText(both('conditionimmune', 'conditionimmunities', 'zustandsimmunitaeten'));
  put('immunities', [immune, condImmune].filter((s) => s !== '').join('; '));
  put('gear', listText(get('gear', 'equipment', 'ausruestung')));
  // Open5e (v2) nennt jede Reichweite in einem eigenen Feld.
  const ranges = Object.fromEntries(Object.keys(SENSE_WORDS).map((k) => [k, num(get(`${k}range`))]).filter(([, n]) => n !== null));
  put('senses', sensesText(get('senses', 'sinne') ?? ranges, get('passive', 'passiveperception', 'passivewahrnehmung')));
  const telepathy = num(get('telepathy'));
  put('languages', [listText(get('languages', 'sprachen')), telepathy && !special ? `Telepathie ${telepathy} ft.` : ''].filter((s) => s !== '').join(', '));

  // HG, EP, Übungsbonus, Initiative
  const crRaw = get('cr', 'challengeratingtext', 'challengerating', 'challenge', 'hg', 'herausforderungsgrad');
  const cr = crText(crRaw);
  put('cr', cr);
  const xp = num(get('xp', 'ep', 'experiencepoints', 'erfahrungspunkte')) ?? (isObj(crRaw) ? num(crRaw['xp']) : null) ?? (isText(crRaw) ? num(/([\d.,]+)\s*(?:XP|EP)/i.exec(crRaw)?.[1]) : null) ?? XP[cr] ?? null;
  put('xp', xp);
  const lairXp = num(get('xplair')) ?? (isObj(crRaw) ? (num(crRaw['xpLair']) ?? (crRaw['lair'] !== undefined ? XP[crText(crRaw['lair'])] ?? null : null)) : null);
  put('xp-lair', lairXp);
  const pbOwn = num(get('pb', 'proficiencybonus', 'uebungsbonus', 'pbnote'));
  put('pb', pbOwn);
  const pb = pbOwn ?? Math.max(2, Math.ceil((cr.includes('/') ? 1 : num(cr) ?? 1) / 4) + 1);
  const init = get('initiative', 'initiativebonus', 'initiativemodifier');
  if (isObj(init)) {
    const prof = num(init['proficiency']);
    const own = num(init['mod'] ?? init['bonus'] ?? init['initiative']);
    put('initiative', own ?? (prof !== null && scores.dex !== undefined ? modOf(scores.dex) + prof * pb : null));
  } else put('initiative', num(init));

  // Texte
  const sections: Partial<Record<CreatureSection, CreatureText[]>> = {};
  const add = (s: CreatureSection, items: CreatureText[]) => {
    const list = items.filter((x) => x.name !== '' || x.body.length > 0);
    if (list.length) (sections[s] ??= []).push(...list);
  };
  // Ein Zähler („legendaryActions: 3“) ist kein Text.
  const texts = (...names: string[]): CreatureText[] => names.flatMap((n) => {
    const v = get(n);
    return isNum(v) || typeof v === 'boolean' ? [] : textsOf(v, hints);
  });
  if (traitsInAbilities) add('traits', textsOf(o[Object.keys(o).find((k) => keyOf(k) === 'abilities')!], hints));
  add('traits', texts('trait', 'traits', 'specialabilities', 'merkmale', 'eigenschaften', 'features'));
  const actionList = get('action', 'actions', 'aktionen');
  const ROUTE: Record<string, CreatureSection> = { bonusaction: 'bonusActions', reaction: 'reactions', legendaryaction: 'legendary', mythicaction: 'mythic', lairaction: 'lair' };
  const routed: [CreatureSection, unknown][] = Array.isArray(actionList)
    ? actionList.map((a) => [(isObj(a) && ROUTE[keyOf(String(a['action_type'] ?? ''))]) || 'actions', a])
    : [['actions', actionList]];
  for (const [s, a] of routed) if (s === 'actions') add(s, textsOf(a, hints));
  for (const s of spellcastingOf(get('spellcasting'), hints)) add(s.actions ? 'actions' : 'traits', [s.text]);
  const spells = get('spells', 'zauber');
  if (spells !== undefined) add('traits', [{ name: 'Spells', body: Array.isArray(spells) ? spells.flatMap((s) => bodyOf(isObj(s) && !isText(s['name']) ? Object.entries(s).map(([k, v]) => `*${k}:* ${listText(v)}`) : s, hints)) : bodyOf(spells, hints) }]);
  add('bonusActions', texts('bonus', 'bonusactions', 'bonusaction', 'bonusaktionen'));
  add('reactions', texts('reaction', 'reactions', 'reaktionen'));
  const group = (s: CreatureSection, intro: string[], items: string[]) => {
    const introText = intro.flatMap((n) => bodyOf(get(n), hints));
    if (introText.length) add(s, [{ name: '', body: introText }]);
    for (const n of items) {
      const v = get(n);
      // `{ intro, items }` oder `{ description, actions }`
      if (isObj(v) && (Array.isArray(v['items']) || Array.isArray(v['actions']) || Array.isArray(v['entries']))) {
        add(s, textsOf(v['intro'] ?? v['desc'] ?? v['description'], hints));
        add(s, textsOf(v['items'] ?? v['actions'] ?? v['entries'], hints));
      } else if (!isNum(v)) add(s, textsOf(v, hints));
    }
  };
  group('legendary', ['legendaryheader', 'legendarydesc', 'legendarydescription', 'legendaryintro'], ['legendary', 'legendaryactions', 'legendaereaktionen']);
  const legendaryCount = num(isNum(get('legendaryactions')) ? get('legendaryactions') : undefined);
  if (legendaryCount !== null && sections.legendary && sections.legendary[0]!.name !== '')
    sections.legendary.unshift({ name: '', body: [{ type: 'p', c: [{ text: 'Anwendungen legendärer Aktionen:', b: true }, { text: ` ${legendaryCount}.` }] }] });
  group('mythic', ['mythicheader', 'mythicdesc', 'mythicdescription'], ['mythic', 'mythicactions', 'mythischeaktionen']);
  group('lair', ['lairdesc', 'lairdescription', 'lairheader'], ['lair', 'lairactions', 'hortaktionen']);
  group('regional', ['regionaldesc', 'regionaldescription'], ['regional', 'regionaleffects', 'regionaleeffekte']);
  for (const [s, a] of routed) if (s !== 'actions') add(s, textsOf(a, hints));

  notes.push(...bodyOf(get('description', 'desc', 'beschreibung', 'flavor', 'lore', 'fluff'), hints));
  const source = get('source', 'quelle');
  const page = num(get('page'));
  if (isText(source)) note('Quelle', `${plain(source)}${page !== null ? `, S. ${page}` : ''}`);

  const missing = unused().filter((k) => !SILENT.test(k) && o[k] !== null && o[k] !== '' && o[k] !== false && !(Array.isArray(o[k]) && o[k].length === 0));
  if (missing.length) hints.add(`Nicht übernommen: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ` und ${missing.length - 8} weitere` : ''}`);
  if (special === 'Foundry') hints.add('Aus Foundry: bitte Angriffe und gerechnete Werte prüfen');
  if (values['ac'] === undefined) hints.add('Keine RK gefunden');
  if (values['hp'] === undefined) hints.add('Keine TP gefunden');
  return { name, values, typeKey: t.key, sections, notes, hints: [...hints] };
}

/** Alle Wesen einer JSON-Datei – einzeln, als Liste oder in einer Sammlung beliebiger Form. */
export function readCreatures(text: string): { creatures: CreatureDraft[]; problem: string | null } {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\ufeff/, ''));
  } catch (e) {
    return { creatures: [], problem: `kein gültiges JSON (${e instanceof Error ? e.message : String(e)})` };
  }
  const found: Obj[] = [];
  const walk = (x: unknown, depth: number) => {
    if (looksLikeCreature(x)) {
      found.push(x);
      return;
    }
    if (depth > 5) return;
    if (Array.isArray(x)) for (const y of x) walk(y, depth + 1);
    else if (isObj(x)) for (const y of Object.values(x)) walk(y, depth + 1);
    else if (typeof x === 'string' && /^\s*[[{]/.test(x)) {
      // Improved Initiative sichert jedes Wesen als Text im Text.
      try {
        walk(JSON.parse(x), depth + 1);
      } catch {
        // Gewöhnlicher Text, der nur so beginnt.
      }
    }
  };
  walk(json, 0);
  return { creatures: found.map(readCreature), problem: found.length ? null : 'kein Statblock darin gefunden' };
}
