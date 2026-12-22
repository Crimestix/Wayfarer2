/**
 * Regelbausteine des übernommenen SRD 5.2.1. Die 5E-Deutung geschieht zur Bauzeit im Umsetzer
 * scripts/srd/regelbausteine.mjs (Feld `rules` im Datenstand, Format 2, FORMAT.md § 12). Hier wird sie nur noch
 * generisch auf Seiten abgebildet: SRD-Kennungen → Seitenkennungen, Spalten-Schlüssel → Spaltenkennungen.
 *
 * Benutzt von der Übernahme (srdImport: Block `{kind:'rule', id: srdRuleBlockId(...)}` nach dem Werte-Block, Merkmale
 * einer Spezies direkt nach ihrem Absatz) und von „Regelbausteine nachtragen“ (planRuleBackfill: fügt fehlende Blöcke in
 * bestehende Seiten ein, der Text bleibt Byte für Byte; ein zweiter Lauf ändert nichts).
 */
import { emptyRule, reviveRuleBlock, duplicateChoiceIds, isHeadVariant, LANGUAGES, SKILL_KEYS, TOOLS, type Choice, type ChoiceFrom, type Effect, type RuleBlock } from './ruleBlocks';
import { fieldGone } from './ruleGone';
import type { BlockData } from './blocks';
import { pageDocs } from './pages';
import {
  isSrdId, srdColumnId, srdNameSlug, srdPageId, SRD_CATEGORIES, SRD_SOURCE,
  type SrdEntry, type SrdProblem, type SrdRuleOut, type SrdStructure, type SrdTemplateSpec,
} from './srdFormat';
import { srdPageHash, untouchedSinceImport, type SrdSnapshot } from './srdImport';
import { srdEquipmentRule, srdItemRule } from './srdItems';
import { SRD_SUPERSEDED } from './srdSuperseded';
import type { DocNode, Page } from './types';

/** Ein Regelbaustein für eine Seite der Übernahme. */
export interface SrdRuleBlockOut {
  /** Seite (srdPageId der Kennung). */
  pageId: string;
  /** Kennung des Blocks: `<pageId>-rule` bzw. `<pageId>-rule-<slug>` für eingebettete Merkmale (Spezies). */
  blockId: string;
  rule: RuleBlock;
  /** Nur eingebettete Merkmale einer Spezies: Slug und Name des Merkmals (der Block steht nach seinem Absatz). */
  slug?: string;
  trait?: string;
}

/** Kennung des Regelbausteins einer Seite (eingebettet: mit Slug des Merkmals). */
export const srdRuleBlockId = (pageId: string, slug?: string): string => (slug ? `${pageId}-rule-${slug}` : `${pageId}-rule`);

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function mapRefs(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(mapRefs);
  if (isObj(x)) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'column' && typeof v === 'string' ? srdColumnId(v) : mapRefs(v)]));
  return isSrdId(x) ? srdPageId(x) : x;
}

/** Regelbaustein aus dem Datenstand → Baustein einer Seite (Verweise als Seitenkennungen, Spalten als Spaltenkennungen). */
export function srdRuleForPage(rule: RuleBlock): RuleBlock {
  const revived = reviveRuleBlock(mapRefs(rule));
  if (!revived) return emptyRule(rule.variant);
  const { rest, ...clean } = revived;
  void rest;
  return clean;
}

/** Alle Regelbausteine eines Eintrags samt Unterteilen (Klasse: Merkmale, Unterklassen; Spezies: Merkmale). */
export function srdRuleBlocks(entry: SrdEntry): SrdRuleBlockOut[] {
  const out: SrdRuleBlockOut[] = [];
  const add = (id: string, rules: readonly SrdRuleOut[] | undefined, traits: readonly { name: string }[] = []) => {
    const pageId = srdPageId(id);
    let plainCount = 0;
    for (const r of rules ?? []) {
      if (r.slug) {
        const trait = traits.find((t) => srdNameSlug(t.name) === r.slug);
        const b: SrdRuleBlockOut = { pageId, blockId: srdRuleBlockId(pageId, r.slug), rule: srdRuleForPage(r.rule), slug: r.slug };
        if (trait) b.trait = trait.name;
        out.push(b);
      } else {
        plainCount++;
        out.push({ pageId, blockId: plainCount === 1 ? srdRuleBlockId(pageId) : `${srdRuleBlockId(pageId)}-${plainCount}`, rule: srdRuleForPage(r.rule) });
      }
    }
  };
  switch (entry.category) {
    case 'classes':
      add(entry.id, entry.rules);
      for (const f of entry.features) add(f.id, f.rules);
      for (const s of entry.subclasses) {
        add(s.id, s.rules);
        for (const f of s.features) add(f.id, f.rules);
      }
      break;
    case 'species':
      add(entry.id, entry.rules, entry.traits);
      break;
    case 'backgrounds':
    case 'feats':
    case 'spells':
      add(entry.id, entry.rules);
      break;
    case 'equipment':
    case 'magicItems': {
      // Gegenstände: Baustein aus Text und Art-Zeile (domain/srdItems), nicht aus dem Datenstand.
      const rule = entry.category === 'equipment' ? srdEquipmentRule(entry) : srdItemRule(entry);
      if (rule) out.push({ pageId: srdPageId(entry.id), blockId: srdRuleBlockId(srdPageId(entry.id)), rule: srdRuleForPage(rule) });
      break;
    }
    default:
      break;
  }
  return out;
}

/** Leerer Baustein einer Vorlage (structure.json `rule`). */
export function srdTemplateRuleBlock(t: SrdTemplateSpec): SrdRuleBlockOut | null {
  if (!t.rule) return null;
  const pageId = srdPageId(t.id);
  return { pageId, blockId: srdRuleBlockId(pageId), rule: emptyRule(t.rule) };
}

/** Der Block im Text. */
export const ruleBlockNode = (b: Pick<SrdRuleBlockOut, 'blockId' | 'rule'>): DocNode => {
  const data: BlockData = { kind: 'rule', id: b.blockId, rule: b.rule };
  return { type: 'wwBlock', attrs: { data } };
};

// ---------------------------------------------------------------- Prüfung (Umsetzer und Test)

/** Kanonische Form zum Vergleichen (Schlüssel sortiert). */
const stable = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) => (isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

const LANGUAGE_KEYS = new Set(LANGUAGES.map((l) => l.key));
const TOOL_KEYS = new Set(TOOLS.map((t) => t.key));
const SKILLS = new Set(SKILL_KEYS);

/**
 * Prüft die Regelbausteine des Datenstands: jeder Baustein übersteht reviveRuleBlock unverändert (nichts landet in
 * `rest`), höchstens ein Kopf-Baustein je Seite, Kennungen der Wahlen je Seite eindeutig, jeder Slug ist ein Merkmal der
 * Spezies, Spalten gibt es im Stufen-Block der Klasse, Fertigkeiten/Werkzeuge/Sprachen sind bekannte Schlüssel (oder
 * Seiten). Ob Verweise ein Ziel haben, prüft checkSrdLinks (collectSrdRefs sieht auch `rules`).
 */
export function validateSrdRules(snapshot: SrdSnapshot): SrdProblem[] {
  const out: SrdProblem[] = [];
  const keysOk = (at: string, what: string, ids: readonly string[], known: ReadonlySet<string>) => {
    for (const id of ids) if (!known.has(id) && !isSrdId(id)) out.push({ at, text: `${what} „${id}“ unbekannt` });
  };
  const checkEffects = (at: string, list: readonly Effect[]) => {
    for (const e of list) {
      if (e.t === 'prof' && e.what === 'skill') keysOk(at, 'Fertigkeit', e.ids, SKILLS);
      if (e.t === 'prof' && e.what === 'tool') keysOk(at, 'Werkzeug', e.ids, TOOL_KEYS);
      if (e.t === 'prof' && e.what === 'language') keysOk(at, 'Sprache', e.ids, LANGUAGE_KEYS);
      if (e.t === 'expertise') keysOk(at, 'Fertigkeit', e.skills, SKILLS);
    }
  };
  const checkFrom = (at: string, f: ChoiceFrom) => {
    if (f.from === 'skills') keysOk(at, 'Fertigkeit', f.only ?? [], SKILLS);
    if (f.from === 'tools') keysOk(at, 'Werkzeug', f.only ?? [], TOOL_KEYS);
    if (f.from === 'languages') keysOk(at, 'Sprache', f.only ?? [], LANGUAGE_KEYS);
  };
  const checkChoices = (at: string, list: readonly Choice[], columns: ReadonlySet<string> | null) => {
    for (const c of list) {
      if (typeof c.count !== 'number' && 'column' in c.count && !(columns?.has(c.count.column) ?? false)) out.push({ at, text: `Wahl „${c.id}“: Spalte „${c.count.column}“ fehlt im Stufen-Block` });
      checkFrom(`${at}/${c.id}`, c.from);
      if (c.from.from === 'list')
        for (const o of c.from.options) {
          checkEffects(`${at}/${c.id}/${o.id}`, o.effects);
          checkChoices(`${at}/${c.id}/${o.id}`, o.choices ?? [], columns);
        }
    }
  };
  const checkPage = (at: string, rules: readonly SrdRuleOut[] | undefined, columns: ReadonlySet<string> | null, traits?: readonly { name: string }[]) => {
    if (!rules) return;
    const blocks: RuleBlock[] = [];
    for (const r of rules) {
      const revived = reviveRuleBlock(r.rule);
      if (!revived || stable(revived) !== stable(r.rule)) out.push({ at, text: `Baustein ${r.rule.variant} übersteht das Wiederbeleben nicht unverändert` });
      if (r.slug !== undefined && !(traits ?? []).some((t) => srdNameSlug(t.name) === r.slug)) out.push({ at, text: `Merkmal „${r.slug}“ nicht gefunden` });
      blocks.push(r.rule);
      checkEffects(at, r.rule.effects);
      checkChoices(at, r.rule.choices, columns);
    }
    if (blocks.filter((b) => isHeadVariant(b.variant)).length > 1) out.push({ at, text: 'mehrere Kopf-Bausteine' });
    const dup = duplicateChoiceIds(blocks);
    if (dup.length) out.push({ at, text: `Wahlen doppelt: ${dup.join(', ')}` });
  };
  for (const cat of SRD_CATEGORIES) {
    for (const e of (snapshot[cat]?.entries ?? []) as SrdEntry[]) {
      if (e.category === 'classes') {
        const columns = new Set(e.table.columns.map((c) => c.key));
        checkPage(e.id, e.rules, columns);
        for (const f of e.features) checkPage(f.id, f.rules, columns);
        for (const s of e.subclasses) {
          const sub = new Set([...columns, ...(s.table?.columns ?? []).map((c) => c.key)]);
          checkPage(s.id, s.rules, sub);
          for (const f of s.features) checkPage(f.id, f.rules, sub);
        }
      } else if (e.category === 'species') checkPage(e.id, e.rules, null, e.traits);
      else if (e.category === 'backgrounds' || e.category === 'feats' || e.category === 'spells') checkPage(e.id, e.rules, null);
    }
  }
  return out;
}

// ---------------------------------------------------------------- Nachtragen

/** Eine Seite, in die „Regelbausteine nachtragen“ Blöcke einfügt. */
export interface RuleBackfillItem {
  pageId: string;
  title: string;
  /** Die Seite danach: Blöcke direkt nach dem Werte-Block der Seite (sonst ganz oben); sonst nichts verändert. */
  page: Page;
  /** Kennungen der eingefügten Blöcke. */
  added: string[];
  /** Kennungen vorhandener Bausteine, die nur ergänzt werden: Klassen „Bei Klassenkombination“, unbearbeitete frühere
   * SRD-Fassungen ihre heute rechenbaren Wirkungen (Wachsam, Bogenschießen, Einfallsreich, Durchschnaufen, Handauflegen) – sonst unverändert. */
  patched: string[];
}

/**
 * Klassen-Bausteine ohne `multiclass` bekommen nur dieses Feld aus dem Schnappschuss (alles andere bleibt, auch eigene
 * Änderungen des Spielleiters). Rein; liefert die neuen Knoten und die Kennungen der ergänzten Blöcke.
 */
function patchMulticlass(nodes: readonly DocNode[], wanted: readonly SrdRuleBlockOut[]): { nodes: DocNode[]; patched: string[] } {
  const patched: string[] = [];
  const byId = new Map(wanted.filter((b) => b.rule.variant === 'class' && b.rule.multiclass).map((b) => [b.blockId, b.rule]));
  const visit = (n: DocNode): DocNode => {
    const data = n.type === 'wwBlock' ? n.attrs?.['data'] : undefined;
    if (isObj(data) && data['kind'] === 'rule' && typeof data['id'] === 'string' && isObj(data['rule'])) {
      const rule = data['rule'];
      const src = byId.get(data['id']);
      if (src && src.variant === 'class' && src.multiclass && rule['variant'] === 'class' && rule['multiclass'] === undefined && !fieldGone(rule, 'multiclass')) {
        patched.push(data['id']);
        return { ...n, attrs: { ...n.attrs, data: { ...data, rule: { ...rule, multiclass: JSON.parse(JSON.stringify(src.multiclass)) as unknown } } } };
      }
    }
    return n.content ? { ...n, content: n.content.map(visit) } : n;
  };
  const out = nodes.map(visit);
  return { nodes: patched.length ? out : [...nodes], patched };
}

/**
 * Früher ausgelieferte Fassungen einzelner SRD-Bausteine (nur Wahlen und Wirkungen), die heute rechenbar sind. Steht
 * ein Baustein Feld für Feld genau so in der Kampagne, hat ihn niemand bearbeitet – dann bekommt er die neuen Wahlen und
 * Wirkungen aus dem Schnappschuss. Alles andere (auch selbst geänderte Bausteine, Text, Titel) bleibt unverändert.
 */
type RuleParts = { effects: unknown[]; choices: unknown[] };
/**
 * Frühere Fassung von Hand: fest oder abgeleitet – aus der heutigen (`fresh`) bzw. aus den gemerkten früheren Ständen
 * (`earlier`, srdSuperseded.ts, ältester zuerst; lange Optionslisten, in denen sich nur einzelne Optionen änderten).
 * Die gemerkten Stände aus srdSuperseded.ts gelten zusätzlich (supersededOf).
 */
type HandSuperseded = RuleParts | ((fresh: RuleParts, earlier: readonly RuleParts[]) => RuleParts | null);
const SUPERSEDED: Record<string, HandSuperseded> = {
  // Wachsam: Übungsbonus auf die Initiative (bis 0.1.24 nur ein Hinweis).
  [srdRuleBlockId(srdPageId('srd-5.2.1:feats:alert'))]: { effects: [{ t: 'note', text: 'Übungsbonus auf die Initiative.' }], choices: [] },
  // Bogenschießen: +2 auf Fernkampfangriffe (bis 0.1.24 nur ein Hinweis).
  [srdRuleBlockId(srdPageId('srd-5.2.1:feats:archery'))]: { effects: [{ t: 'note', text: '+2 auf Angriffswürfe mit Fernkampfwaffen.' }], choices: [] },
  // Einfallsreich (Mensch): Heldische Inspiration nach der Langen Rast (bis 0.1.24 leer).
  [srdRuleBlockId(srdPageId('srd-5.2.1:species:human'), 'einfallsreich')]: { effects: [], choices: [] },
  // Durchschnaufen: 1W10 + Kämpferstufe heilen (bis 0.1.24 nur Nutzungen).
  [srdRuleBlockId(srdPageId('srd-5.2.1:classes:fighter/second-wind'))]: {
    effects: [
      { t: 'uses', id: 'second-wind', label: 'Durchschnaufen', count: { column: 'srd521-c-second-wind' }, rest: 'long', shortRegain: 1 },
      { t: 'action', activation: 'bonus', uses: 'second-wind' },
    ],
    choices: [],
  },
  // Mystisches Arkanum: je ein Zauber des 6.–9. Grades mit eigener Nutzung (bis 0.1.24 leer).
  [srdRuleBlockId(srdPageId('srd-5.2.1:classes:warlock/mystic-arcanum'))]: { effects: [], choices: [] },
  // Handauflegen: Menge aus dem Vorrat heilen, Vergiftet für 5 entfernen (bis 0.1.24 nur Nutzungen).
  [srdRuleBlockId(srdPageId('srd-5.2.1:classes:paladin/lay-on-hands'))]: {
    effects: [
      { t: 'uses', id: 'lay-on-hands', label: 'Heilvorrat (TP)', count: { perLevel: 5 }, rest: 'long' },
      { t: 'action', activation: 'bonus', uses: 'lay-on-hands' },
    ],
    choices: [],
  },
  // Kletteraffe: Kletterbewegung gleich der Bewegungsrate (bis 0.1.26 leer).
  [srdRuleBlockId(srdPageId('srd-5.2.1:classes:rogue/thief/second-story-work'))]: { effects: [], choices: [] },
  // Vagabund: Klettern und Schwimmen gleich der Bewegungsrate (bis 0.1.26 nur ein Hinweis).
  [srdRuleBlockId(srdPageId('srd-5.2.1:classes:ranger/roving'))]: {
    effects: [{ t: 'speed', mode: 'walk', meters: 3, op: 'add' }, { t: 'note', text: 'Klettern und Schwimmen so schnell wie die Bewegungsrate; nicht in schwerer Rüstung.' }],
    choices: [],
  },
  // Zepter der Auferstehung: eine Ladung je Morgengrauen (bis 0.1.31 ohne Rückgewinn gelesen).
  [srdRuleBlockId(srdPageId('srd-5.2.1:magicItems:rod-of-resurrection'))]: { effects: [{ t: 'uses', id: 'charges', label: 'Ladungen', count: 5, rest: 'long' }], choices: [] },
  // Schauerliche Anrufungen: bis 0.1.26 hatte keine Möglichkeit Wirkungen; danach Gabe der Tiefen mit Schwimmbewegung
  // (der gemerkte Stand in srdSuperseded.ts), heute auch Hexensicht, Teufelssicht, Pakt der Kette … (P2).
  [srdRuleBlockId(srdPageId('srd-5.2.1:classes:warlock/eldritch-invocations'))]: (_fresh, earlier) =>
    earlier[0] ? { effects: earlier[0].effects, choices: optionWithout(earlier[0].choices, 'gabe-der-tiefen') } : null,
  // Zauberwirken des Magiers: Wahl „Zauberbuch“ nach der Spalte Zauberbuch (bis 0.1.21 nur Zaubertricks und vorbereitete
  // Zauber). Die Spalte selbst ergänzt patchLevelColumns im Stufen-Block der Klasse.
  [srdRuleBlockId(srdPageId('srd-5.2.1:classes:wizard/spellcasting'))]: (fresh) => ({
    effects: fresh.effects,
    choices: fresh.choices.filter((c) => !(isObj(c) && c['id'] === 'spellbook')),
  }),
};

/** Alle früheren Fassungen eines Bausteins: von Hand (SUPERSEDED) und gemerkt (srdSuperseded.ts). */
function supersededOf(b: SrdRuleBlockOut, srdKey: string | undefined): RuleParts[] {
  const fresh: RuleParts = { effects: b.rule.effects as unknown[], choices: b.rule.choices as unknown[] };
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  const earlier = (srdKey ? SRD_SUPERSEDED[srdKey] ?? [] : []).map((x) => {
    // Gemerkte Stände sind in SRD-Kennungen: wie bei der Übernahme auf Seiten abbilden (Verweise, Spalten) und
    // wiederbeleben, damit sie Feld für Feld so aussehen wie der damals eingefügte Baustein.
    const mapped = mapRefs(copy(x)) as RuleParts;
    const revived = reviveRuleBlock({ ...copy(b.rule), effects: mapped.effects, choices: mapped.choices });
    return revived ? { effects: revived.effects as unknown[], choices: revived.choices as unknown[] } : mapped;
  });
  const hand = SUPERSEDED[b.blockId];
  const out = [...earlier];
  const own = hand === undefined ? null : typeof hand === 'function' ? hand(copy(fresh), copy(earlier)) : hand;
  if (own) out.unshift(own);
  return out;
}

/** Wahlen mit der Möglichkeit `optionId` ohne Wirkungen (frühere Fassung). */
function optionWithout(choices: unknown[], optionId: string): unknown[] {
  return choices.map((c) => {
    if (!isObj(c) || !isObj(c['from']) || !Array.isArray(c['from']['options'])) return c;
    const options = c['from']['options'].map((o: unknown) => (isObj(o) && o['id'] === optionId ? { ...o, effects: [] } : o));
    return { ...c, from: { ...c['from'], options } };
  });
}

/** Gleich als JSON-Wert (Reihenfolge der Schlüssel egal). */
function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  if (isObj(a) || isObj(b)) {
    if (!isObj(a) || !isObj(b)) return false;
    const ka = Object.keys(a).filter((k) => a[k] !== undefined);
    const kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return ka.length === kb.length && ka.every((k) => sameJson(a[k], b[k]));
  }
  return a === b;
}

/**
 * Ein leerer früherer Stand, nach dem noch ein gefüllter kam: ein leerer Baustein kann dann auch einer sein, den der
 * Spielleiter selbst geleert hat (Hausregel) – nur auf einer unveränderten Seite gilt er als unbearbeitet.
 */
function emptyBeforeFilled(old: readonly RuleParts[], i: number): boolean {
  const empty = (x: RuleParts) => !x.effects.length && !x.choices.length;
  return empty(old[i]!) && old.slice(i + 1).some((x) => !empty(x));
}

/**
 * Unbearbeitete Bausteine in früher ausgelieferter Fassung (SUPERSEDED, srdSuperseded.ts) bekommen Wahlen und Wirkungen
 * aus dem Schnappschuss. Rein; liefert die neuen Knoten und die Kennungen der ergänzten Blöcke.
 */
function patchSuperseded(nodes: readonly DocNode[], wanted: readonly SrdRuleBlockOut[], srdKeyOf: (b: SrdRuleBlockOut) => string | undefined, untouched: boolean): { nodes: DocNode[]; patched: string[] } {
  const patched: string[] = [];
  const byId = new Map<string, { src: SrdRuleBlockOut; old: RuleParts[] }>();
  for (const b of wanted) {
    const old = supersededOf(b, srdKeyOf(b));
    if (old.length || (b.rule.variant === 'item' && b.rule.base)) byId.set(b.blockId, { src: b, old });
  }
  if (!byId.size) return { nodes: [...nodes], patched };
  const visit = (n: DocNode): DocNode => {
    const data = n.type === 'wwBlock' ? n.attrs?.['data'] : undefined;
    if (isObj(data) && data['kind'] === 'rule' && typeof data['id'] === 'string' && isObj(data['rule'])) {
      const rule = data['rule'];
      const hit = byId.get(data['id']);
      const fresh = hit ? { effects: hit.src.rule.effects as unknown[], choices: hit.src.rule.choices as unknown[] } : null;
      // Grundwaffe, die der Datenstand erst später kannte (Stab der Verkümmerung = Kampfstab).
      const base = hit && hit.src.rule.variant === 'item' && hit.src.rule.base && rule['variant'] === 'item' && !rule['base'] ? { base: hit.src.rule.base } : {};
      const same = sameJson({ effects: rule['effects'] ?? [], choices: rule['choices'] ?? [] }, fresh);
      if (
        // Hat der Spielleiter selbst etwas entfernt, ist der Baustein bearbeitet – auch wenn er jetzt einem früheren gleicht.
        hit && fresh && !(Array.isArray(rule['gone']) && rule['gone'].length) && rule['variant'] === hit.src.rule.variant && (same
          ? untouched && 'base' in base
          : hit.old.some((old, i) => sameJson(rule['effects'] ?? [], old.effects) && sameJson(rule['choices'] ?? [], old.choices) && (untouched || !emptyBeforeFilled(hit.old, i))))
      ) {
        patched.push(data['id']);
        const copy = JSON.parse(JSON.stringify(fresh)) as { effects: unknown; choices: unknown };
        return { ...n, attrs: { ...n.attrs, data: { ...data, rule: { ...rule, ...base, effects: copy.effects, choices: copy.choices } } } };
      }
    }
    return n.content ? { ...n, content: n.content.map(visit) } : n;
  };
  const out = nodes.map(visit);
  return { nodes: patched.length ? out : [...nodes], patched };
}

/**
 * Spalten, die der Datenstand nachträglich bekam (Zauberbuch des Magiers): fehlen sie im Stufen-Block der Klasse, werden
 * Spalte und ihre Zahlen angehängt – alle anderen Spalten, Zeilen und Werte bleiben, wie sie sind (auch eigene).
 */
const ADDED_COLUMNS = ['spellbook'];
function patchLevelColumns(nodes: readonly DocNode[], entry: SrdEntry | undefined, pageId: string): { nodes: DocNode[]; patched: string[] } {
  const patched: string[] = [];
  if (entry?.category !== 'classes') return { nodes: [...nodes], patched };
  const cols = entry.table.columns.filter((c) => ADDED_COLUMNS.includes(c.key) && c.type === 'number');
  if (!cols.length) return { nodes: [...nodes], patched };
  const blockId = `${pageId}-levels`;
  const visit = (n: DocNode): DocNode => {
    const data = n.type === 'wwBlock' ? n.attrs?.['data'] : undefined;
    if (isObj(data) && data['kind'] === 'levels' && data['id'] === blockId && isObj(data['levels']) && Array.isArray(data['levels']['columns']) && Array.isArray(data['levels']['rows'])) {
      const levels = data['levels'];
      const columns = levels['columns'] as unknown[];
      const have = new Set(columns.map((c) => (isObj(c) ? c['id'] : null)));
      const add = cols.filter((c) => !have.has(srdColumnId(c.key)));
      if (!add.length) return n;
      const rows = (levels['rows'] as unknown[]).map((r) => {
        if (!isObj(r) || typeof r['level'] !== 'number' || !isObj(r['cells'])) return r;
        const src = entry.table.rows.find((x) => x.level === r['level']);
        const cells: Record<string, unknown> = { ...r['cells'] };
        for (const c of add) {
          const v = src?.cells[c.key];
          if (typeof v === 'number' && cells[srdColumnId(c.key)] === undefined) cells[srdColumnId(c.key)] = v;
        }
        return { ...r, cells };
      });
      patched.push(blockId);
      return { ...n, attrs: { ...n.attrs, data: { ...data, levels: { ...levels, columns: [...columns, ...add.map((c) => ({ id: srdColumnId(c.key), name: c.name, type: c.type }))], rows } } } };
    }
    return n.content ? { ...n, content: n.content.map(visit) } : n;
  };
  const out = nodes.map(visit);
  return { nodes: patched.length ? out : [...nodes], patched };
}

/** Kennungen und Varianten aller Regelbausteine einer Seite (alle Reiter, beliebig tief). */
function ruleBlocksOn(p: Page): { ids: Set<string>; variants: Set<string> } {
  const ids = new Set<string>();
  const variants = new Set<string>();
  const visit = (n: DocNode) => {
    if (n.type === 'wwBlock') {
      const data = n.attrs?.['data'];
      if (isObj(data) && typeof data['id'] === 'string') {
        ids.add(data['id']);
        const rule = data['kind'] === 'rule' && isObj(data['rule']) ? data['rule'] : null;
        if (rule && typeof rule['variant'] === 'string') variants.add(rule['variant']);
      }
    }
    n.content?.forEach(visit);
  };
  pageDocs(p).forEach(visit);
  return { ids, variants };
}

const blockIdOf = (n: DocNode): string | null => {
  const data = n.attrs?.['data'];
  return n.type === 'wwBlock' && isObj(data) && typeof data['id'] === 'string' ? data['id'] : null;
};
const containsBlock = (n: DocNode, id: string): boolean => blockIdOf(n) === id || (n.content ?? []).some((c) => containsBlock(c, id));

/** „**Name:** …“ – Absatz eines Merkmals (erstes Stück fett, endet auf „:“). */
const isTraitPara = (n: DocNode, name: string): boolean => {
  const first = n.type === 'paragraph' ? n.content?.[0] : undefined;
  return first?.type === 'text' && (first.marks ?? []).some((m) => m.type === 'bold') && (first.text ?? '').trim() === `${name}:`;
};

/**
 * „Regelbausteine nachtragen“ für eine Kampagne mit früher übernommenem SRD: für jede Seite mit `origin` aus dem SRD
 * (nicht im Papierkorb), der der Baustein fehlt, wird er eingefügt – ein Kopf- oder Fähigkeits-Baustein nur, wenn die
 * Seite noch keinen Baustein dieser Variante hat (auch keinen selbst eingefügten), ein eingebettetes Merkmal nur, wenn
 * seine Kennung fehlt. Ort: direkt nach dem Werte-Block der Seite (sonst ganz oben); Merkmale einer Spezies direkt nach
 * ihrem Absatz (sonst am Ende). Text, Titel, Reiter und Seitenleiste bleiben sonst Byte für Byte. War die Seite seit der
 * Übernahme unverändert, wird `origin.hash` neu gesetzt, damit eine spätere Übernahme sie weiter auffrischen darf.
 * `origin.had` merkt sich, was die Seite schon bekam: ein danach von Hand gelöschter Baustein kommt nicht zurück.
 * Vorlagen bekommen einen leeren Baustein ihrer Variante. Ein zweiter Lauf liefert eine leere Liste.
 */
export function planRuleBackfill(pages: readonly Page[], snapshot: SrdSnapshot, structure: SrdStructure | null, now: number): RuleBackfillItem[] {
  const wanted = new Map<string, SrdRuleBlockOut[]>();
  /** Blockkennung → Schlüssel in srdSuperseded.ts (SRD-Kennung, bei Merkmalen einer Spezies mit „#<slug>“). */
  const srdKeys = new Map<string, string>();
  const entries = new Map<string, SrdEntry>();
  const push = (b: SrdRuleBlockOut) => wanted.set(b.pageId, [...(wanted.get(b.pageId) ?? []), b]);
  for (const cat of SRD_CATEGORIES)
    for (const e of (snapshot[cat]?.entries ?? []) as SrdEntry[]) {
      entries.set(srdPageId(e.id), e);
      const ids = [e.id, ...(e.category === 'classes' ? [...e.features.map((f) => f.id), ...e.subclasses.flatMap((s) => [s.id, ...s.features.map((f) => f.id)])] : [])];
      for (const id of ids) srdKeys.set(srdRuleBlockId(srdPageId(id)), id);
      for (const b of srdRuleBlocks(e)) {
        if (b.slug !== undefined) srdKeys.set(b.blockId, `${e.id}#${b.slug}`);
        push(b);
      }
    }
  for (const t of structure?.templates ?? []) {
    const b = srdTemplateRuleBlock(t);
    if (b) push(b);
  }
  const out: RuleBackfillItem[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null || p.origin?.source !== SRD_SOURCE) continue;
    const list = wanted.get(srdPageId(p.origin.id));
    if (!list?.length) continue;
    const have = ruleBlocksOn(p);
    const embedded = (b: SrdRuleBlockOut) => b.slug !== undefined;
    const had = new Set(p.origin.had ?? []);
    const missing = list.filter((b) => !have.ids.has(b.blockId) && !had.has(b.blockId) && (embedded(b) || !have.variants.has(b.rule.variant)));
    const mc = patchMulticlass(p.content.content ?? [], list);
    const sup = patchSuperseded(mc.nodes, list, (b) => srdKeys.get(b.blockId), untouchedSinceImport(p));
    const cols = patchLevelColumns(sup.nodes, entries.get(srdPageId(p.origin.id)), srdPageId(p.origin.id));
    if (!missing.length && !mc.patched.length && !sup.patched.length && !cols.patched.length) continue;
    const nodes = cols.nodes;
    const statsId = `${srdPageId(p.origin.id)}-stats`;
    let at = nodes.findIndex((n) => containsBlock(n, statsId)) + 1;
    for (const b of missing.filter((x) => !embedded(x))) nodes.splice(at++, 0, ruleBlockNode(b));
    for (const b of missing.filter(embedded)) {
      const i = nodes.findIndex((n) => isTraitPara(n, b.trait ?? ''));
      // Nach dem Absatz des Merkmals; ein schon nachgetragener Baustein direkt dahinter bleibt davor.
      if (i < 0) nodes.push(ruleBlockNode(b));
      else {
        let j = i + 1;
        while (j < nodes.length && (blockIdOf(nodes[j]!) ?? '').startsWith(`${b.pageId}-rule-`)) j++;
        nodes.splice(j, 0, ruleBlockNode(b));
      }
    }
    const untouched = untouchedSinceImport(p);
    const page: Page = { ...p, content: { ...p.content, content: nodes }, updatedAt: now };
    page.origin = { ...p.origin, ...(untouched ? { hash: srdPageHash(page) } : {}), had: [...new Set([...had, ...list.filter((b) => have.ids.has(b.blockId) || missing.includes(b)).map((b) => b.blockId)])] };
    out.push({ pageId: p.id, title: p.title, page, added: missing.map((b) => b.blockId), patched: [...mc.patched, ...sup.patched, ...cols.patched] });
  }
  return out;
}
