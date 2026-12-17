/**
 * Regeln aus Open5e (api.open5e.com, v2) – frei lizenzierte Inhalte (SRD, OGL 1.0a, CC-BY) von Drittverlagen wie
 * Kobold Press, EN Publishing, Green Ronin. Vertrag: docs/einfuege-import.md § 13.
 *
 * Ein Datensatz wird zu einer kleinen Markdown-Datei mit genau den englischen Kopfzeilen, die der Einfüge-Import
 * schon liest („*Level 4 Illusion (Bard, Wizard)*“, „**Casting Time:** Action“ …). Danach läuft alles durch dieselbe
 * Kette wie der Großimport aus Dateien (bulkEntries → entriesToPages → planPasteImport): dieselben Regelbausteine,
 * Doppel-Prüfung über Titel und Zweitnamen (die deutschen SRD-Seiten tragen den englischen Namen als Zweitnamen),
 * dieselbe Vorschau. Jede Seite endet mit der Quellenangabe (Buch, Verlag, Lizenz) – Pflicht bei OGL und CC-BY.
 * Rein; ungültige Datensätze werden übersprungen und gezählt. Abgerufen wird zur Laufzeit (src/ui/open5eClient.ts),
 * nie ins Repository.
 */
import type { BulkFile } from './pasteBulk';

/** Arten, die Weltwerk aus Open5e holt (Pfad der v2-Schnittstelle). */
export type O5Kind = 'spells' | 'magicitems' | 'feats';

export const O5_KINDS: readonly O5Kind[] = ['spells', 'magicitems', 'feats'];
export const O5_KIND_NAMES: Record<O5Kind, string> = { spells: 'Zauber', magicitems: 'Magische Gegenstände', feats: 'Talente' };

/** Einziger Host, mit dem gesprochen wird. */
export const OPEN5E_ORIGIN = 'https://api.open5e.com';

export interface O5Named {
  name: string;
  key: string;
}

export interface O5Document {
  key: string;
  name: string;
  display_name?: string;
  publisher?: O5Named | null;
  gamesystem?: O5Named | null;
  licenses?: O5Named[];
  author?: string | null;
  permalink?: string | null;
}

export interface O5Spell {
  key: string;
  name: string;
  desc: string;
  level: number;
  school: O5Named | null;
  classes: O5Named[];
  casting_time: string;
  range_text: string | null;
  verbal: boolean;
  somatic: boolean;
  material: boolean;
  material_specified: string | null;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  higher_level: string | null;
  document: O5Document | null;
}

export interface O5MagicItem {
  key: string;
  name: string;
  desc: string;
  category: O5Named | null;
  rarity: O5Named | null;
  requires_attunement: boolean;
  attunement_detail: string | null;
  document: O5Document | null;
}

export interface O5Feat {
  key: string;
  name: string;
  desc: string;
  prerequisite: string | null;
  type: string | null;
  benefits: { desc: string }[];
  document: O5Document | null;
}

export type O5Record = O5Spell | O5MagicItem | O5Feat;

// ---------------------------------------------------------------- Prüfen

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): string | null => (typeof x === 'string' ? x : null);
const bool = (x: unknown): boolean => x === true;
const named = (x: unknown): O5Named | null => (isObj(x) && typeof x.name === 'string' ? { name: x.name, key: str(x.key) ?? '' } : null);
const namedList = (x: unknown): O5Named[] => (Array.isArray(x) ? x.map(named).filter((n): n is O5Named => n !== null) : []);

export function o5Document(x: unknown): O5Document | null {
  if (!isObj(x) || typeof x.key !== 'string' || typeof x.name !== 'string') return null;
  return {
    key: x.key,
    name: x.name,
    ...(typeof x.display_name === 'string' ? { display_name: x.display_name } : {}),
    publisher: named(x.publisher),
    gamesystem: named(x.gamesystem),
    licenses: namedList(x.licenses),
    author: str(x.author),
    permalink: str(x.permalink),
  };
}

const base = (x: unknown): { key: string; name: string; desc: string; document: O5Document | null } | null => {
  if (!isObj(x) || typeof x.key !== 'string' || typeof x.name !== 'string' || x.name.trim() === '') return null;
  return { key: x.key, name: x.name.trim(), desc: str(x.desc) ?? '', document: o5Document(x.document) };
};

export function o5Spell(x: unknown): O5Spell | null {
  const b = base(x);
  if (!b || !isObj(x) || typeof x.level !== 'number') return null;
  return {
    ...b,
    level: x.level,
    school: named(x.school),
    classes: namedList(x.classes),
    casting_time: str(x.casting_time) ?? '',
    range_text: str(x.range_text),
    verbal: bool(x.verbal),
    somatic: bool(x.somatic),
    material: bool(x.material),
    material_specified: str(x.material_specified),
    duration: str(x.duration) ?? '',
    concentration: bool(x.concentration),
    ritual: bool(x.ritual),
    higher_level: str(x.higher_level),
  };
}

export function o5MagicItem(x: unknown): O5MagicItem | null {
  const b = base(x);
  if (!b || !isObj(x)) return null;
  return { ...b, category: named(x.category), rarity: named(x.rarity), requires_attunement: bool(x.requires_attunement), attunement_detail: str(x.attunement_detail) };
}

export function o5Feat(x: unknown): O5Feat | null {
  const b = base(x);
  if (!b || !isObj(x)) return null;
  const benefits = Array.isArray(x.benefits) ? x.benefits.filter(isObj).map((y) => ({ desc: str(y.desc) ?? '' })).filter((y) => y.desc.trim() !== '') : [];
  return { ...b, prerequisite: str(x.prerequisite), type: str(x.type), benefits };
}

const PARSERS: Record<O5Kind, (x: unknown) => O5Record | null> = { spells: o5Spell, magicitems: o5MagicItem, feats: o5Feat };

/** Rohe Antwort-Datensätze prüfen: gültige und Zahl der übersprungenen. */
export function o5Records(kind: O5Kind, raw: readonly unknown[]): { records: O5Record[]; invalid: number } {
  const records: O5Record[] = [];
  let invalid = 0;
  for (const x of raw) {
    const r = PARSERS[kind](x);
    if (r) records.push(r);
    else invalid++;
  }
  return { records, invalid };
}

/** Eine Seite der Antwort (`count`, `next`, `results`); null = kein solcher Aufbau. */
export function o5Page(x: unknown): { count: number; next: string | null; results: unknown[] } | null {
  if (!isObj(x) || !Array.isArray(x.results)) return null;
  return { count: typeof x.count === 'number' ? x.count : x.results.length, next: str(x.next), results: x.results };
}

// ---------------------------------------------------------------- Markdown

const cap = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** „bonus_action“ → „Bonus Action“, „1minute“ → „1 minute“, „action“ → „Action“. */
export function o5CastingTime(t: string): string {
  const s = t.trim().replace(/_/g, ' ').replace(/^(\d+)([a-z])/i, '$1 $2');
  return s.split(' ').map((w, i) => (i === 0 || /^(?:action|reaction)$/i.test(w) ? cap(w) : w)).join(' ');
}

/** Quellenzeile am Ende jeder Seite (Pflicht bei OGL/CC-BY). */
export function o5SourceLine(doc: O5Document | null): string {
  if (!doc) return '*Quelle: Open5e*';
  const who = doc.publisher?.name ? ` (${doc.publisher.name}${doc.author ? `, ${doc.author}` : ''})` : '';
  const lic = doc.licenses?.length ? ` – ${doc.licenses.map((l) => l.name).join(', ')}` : '';
  return `*Quelle: ${doc.name}${who}${lic}; über Open5e*`;
}

/** Text eines Datensatzes: Leerzeilen zwischen Absätzen sichern, Überschriften im Text eine Ebene tiefer. */
const body = (desc: string): string => desc.replace(/\r\n?/g, '\n').replace(/^(#{1,5})\s/gm, '#$1 ').trim();

export function spellMarkdown(s: O5Spell): string {
  const school = s.school?.name ?? '';
  const classes = s.classes.map((c) => c.name).join(', ');
  const level = s.level === 0 ? `${school} Cantrip` : `Level ${s.level} ${school}`.trim();
  const comps = [s.verbal ? 'V' : '', s.somatic ? 'S' : '', s.material ? `M${s.material_specified ? ` (${s.material_specified})` : ''}` : ''].filter((x) => x !== '');
  let duration = cap(s.duration.trim());
  if (s.concentration && !/^concentration/i.test(duration)) duration = `Concentration, ${duration.replace(/^Up to/, 'up to')}`;
  const lines = [
    `# ${s.name}`,
    `*${level}${classes ? ` (${classes})` : ''}*`,
    '',
    `**Casting Time:** ${o5CastingTime(s.casting_time)}${s.ritual ? ' or Ritual' : ''}`,
    `**Range:** ${cap(s.range_text ?? '')}`,
    `**Components:** ${comps.join(', ')}`,
    `**Duration:** ${duration}`,
    '',
    body(s.desc),
  ];
  if (s.higher_level?.trim()) lines.push('', `**_${s.level === 0 ? 'Cantrip Upgrade.' : 'Using a Higher-Level Spell Slot.'}_** ${s.higher_level.trim()}`);
  lines.push('', o5SourceLine(s.document));
  return lines.join('\n');
}

export function magicItemMarkdown(m: O5MagicItem): string {
  const category = m.category?.name ?? 'Wondrous Item';
  const rarity = (m.rarity?.name ?? '').toLowerCase();
  const att = m.requires_attunement ? ` (requires attunement${m.attunement_detail ? ` ${m.attunement_detail.replace(/^\(|\)$/g, '').replace(/^requires attunement\s*/i, '')}` : ''})` : '';
  return [`# ${m.name}`, `*${category}${rarity ? `, ${rarity}` : ''}${att}*`, '', body(m.desc), '', o5SourceLine(m.document)].join('\n');
}

export function featMarkdown(f: O5Feat): string {
  const type = f.type ? `${cap(f.type.toLowerCase().replace(/_/g, ' '))} Feat` : 'Feat';
  const pre = f.prerequisite?.replace(/^\*+|\*+$/g, '').trim();
  const lines = [`# ${f.name}`, `*${type}${pre ? ` (Prerequisite: ${pre})` : ''}*`, '', body(f.desc)];
  if (f.benefits.length) lines.push('', ...f.benefits.map((b) => `- ${b.desc.replace(/\n+/g, ' ').trim()}`));
  lines.push('', o5SourceLine(f.document));
  return lines.join('\n');
}

const KIND_OF_KEY: Record<O5Kind, string> = { spells: 'Zauber', magicitems: 'Gegenstände', feats: 'Talente' };

/** Datensätze → virtuelle Markdown-Dateien für bulkEntries („Open5e/<Buch>/<Art>/<Name>.md“). */
export function open5eFiles(kind: O5Kind, records: readonly O5Record[]): BulkFile[] {
  return records.map((r) => {
    const text = kind === 'spells' ? spellMarkdown(r as O5Spell) : kind === 'magicitems' ? magicItemMarkdown(r as O5MagicItem) : featMarkdown(r as O5Feat);
    return { name: `Open5e/${r.document?.name ?? 'Open5e'}/${KIND_OF_KEY[kind]}/${r.name}.md`, format: 'markdown', html: null, text };
  });
}

/** Satz zu einem Dokument für die Auswahl: Verlag, Regelstand, Lizenz. */
export function o5DocumentNote(doc: O5Document): string {
  const sys = doc.gamesystem?.key === '5e-2024' ? 'D&D 2024' : doc.gamesystem?.key === 'a5e' ? 'Level Up (A5E, eigene Regeln)' : 'für 5e 2014 geschrieben';
  const parts = [doc.publisher?.name ?? '', sys, (doc.licenses ?? []).map((l) => l.name).join(', ')].filter((x) => x !== '');
  return parts.join(' · ');
}

/** SRD-Dokumente: der Inhalt liegt schon deutsch im Regelwerk – abgewählt vorbelegt (wählbar bleiben sie). */
export const O5_SRD_DOCS: ReadonlySet<string> = new Set(['srd-2014', 'srd-2024']);

/** Abfrage-Adresse einer Art in einem Dokument (Seiten zu `limit`). */
export function o5Url(kind: O5Kind, documentKey: string, limit = 500): string {
  return `${OPEN5E_ORIGIN}/v2/${kind}/?document__key=${encodeURIComponent(documentKey)}&limit=${limit}`;
}

/** Nur Adressen von api.open5e.com folgen (der `next`-Verweis kommt aus der Antwort). */
export function o5SafeUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.hostname !== 'api.open5e.com') return null;
    u.protocol = 'https:';
    return u.toString();
  } catch {
    return null;
  }
}
