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
import type { BlockData } from './blocks';
import { pageDocs } from './pages';
import {
  isSrdId, srdColumnId, srdNameSlug, srdPageId, SRD_CATEGORIES, SRD_SOURCE,
  type SrdEntry, type SrdProblem, type SrdRuleOut, type SrdStructure, type SrdTemplateSpec,
} from './srdFormat';
import { srdPageHash, untouchedSinceImport, type SrdSnapshot } from './srdImport';
import { srdItemRule } from './srdItems';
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
      add(entry.id, entry.rules);
      break;
    case 'magicItems': {
      // Gegenstände: Baustein aus Text und Art-Zeile (domain/srdItems), nicht aus dem Datenstand.
      const rule = srdItemRule(entry);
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
      else if (e.category === 'backgrounds' || e.category === 'feats') checkPage(e.id, e.rules, null);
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
      if (src && src.variant === 'class' && src.multiclass && rule['variant'] === 'class' && rule['multiclass'] === undefined) {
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
const SUPERSEDED: Record<string, { effects: unknown[]; choices: unknown[] }> = {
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
};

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
 * Unbearbeitete Bausteine in früher ausgelieferter Fassung (SUPERSEDED) bekommen Wahlen und Wirkungen aus dem
 * Schnappschuss. Rein; liefert die neuen Knoten und die Kennungen der ergänzten Blöcke.
 */
function patchSuperseded(nodes: readonly DocNode[], wanted: readonly SrdRuleBlockOut[]): { nodes: DocNode[]; patched: string[] } {
  const patched: string[] = [];
  const byId = new Map(wanted.filter((b) => SUPERSEDED[b.blockId] !== undefined).map((b) => [b.blockId, b.rule]));
  if (!byId.size) return { nodes: [...nodes], patched };
  const visit = (n: DocNode): DocNode => {
    const data = n.type === 'wwBlock' ? n.attrs?.['data'] : undefined;
    if (isObj(data) && data['kind'] === 'rule' && typeof data['id'] === 'string' && isObj(data['rule'])) {
      const rule = data['rule'];
      const old = SUPERSEDED[data['id']];
      const src = byId.get(data['id']);
      const fresh = src ? { effects: src.effects, choices: src.choices } : null;
      if (
        old && src && fresh && rule['variant'] === src.variant &&
        sameJson(rule['effects'] ?? [], old.effects) && sameJson(rule['choices'] ?? [], old.choices) &&
        !sameJson(fresh, old)
      ) {
        patched.push(data['id']);
        const copy = JSON.parse(JSON.stringify(fresh)) as { effects: unknown; choices: unknown };
        return { ...n, attrs: { ...n.attrs, data: { ...data, rule: { ...rule, effects: copy.effects, choices: copy.choices } } } };
      }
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
 * Vorlagen bekommen einen leeren Baustein ihrer Variante. Ein zweiter Lauf liefert eine leere Liste.
 */
export function planRuleBackfill(pages: readonly Page[], snapshot: SrdSnapshot, structure: SrdStructure | null, now: number): RuleBackfillItem[] {
  const wanted = new Map<string, SrdRuleBlockOut[]>();
  const push = (b: SrdRuleBlockOut) => wanted.set(b.pageId, [...(wanted.get(b.pageId) ?? []), b]);
  for (const cat of SRD_CATEGORIES) for (const e of (snapshot[cat]?.entries ?? []) as SrdEntry[]) srdRuleBlocks(e).forEach(push);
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
    const missing = list.filter((b) => !have.ids.has(b.blockId) && (embedded(b) || !have.variants.has(b.rule.variant)));
    const mc = patchMulticlass(p.content.content ?? [], list);
    const sup = patchSuperseded(mc.nodes, list);
    if (!missing.length && !mc.patched.length && !sup.patched.length) continue;
    const nodes = sup.nodes;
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
    if (untouched && p.origin) page.origin = { ...p.origin, hash: srdPageHash(page) };
    out.push({ pageId: p.id, title: p.title, page, added: missing.map((b) => b.blockId), patched: [...mc.patched, ...sup.patched] });
  }
  return out;
}
