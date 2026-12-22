/**
 * „Eingefügte Talente nachbessern“: früher per „Aus Text übernehmen“ eingefügte Talentseiten bekommen, was die
 * Erkennung heute aus ihrem eigenen Seitentext liest (TP je Stufe, Attribut mit Rettungswurf-Übung, Schadensart,
 * Waffenmeisterschaft, Werkzeugwahl, feste und gewählte Zauber …). Vorhandene Wahlen und Wirkungen bleiben, wie sie
 * sind (auch alles, was der Spielleiter selbst geändert hat) – zurückgenommen wird nur, was eine frühere Fassung falsch
 * las und seither unverändert dasteht (pasteRetract). Fehlendes kommt dazu, und an einer
 * vorhandenen Wahl mit gleicher Kennung und gleicher Quelle nur neue, bisher fehlende Zusatzangaben (z. B.
 * „mit Rettungswurf-Übung“). Kennungen vorhandener Wahlen ändern sich nie – gespeicherte Wahlen der Figuren bleiben
 * gültig. SRD-Seiten sind ausgenommen (dafür gibt es „Regelbausteine nachtragen“). Ein zweiter Lauf findet nichts mehr.
 */
import { SRD_SOURCE } from './srdFormat';
import { pasteEntries, retypeEntry } from './pasteEntries';
import { detectLanguage } from './pasteParse';
import { blockSources } from './blocks';
import { srdFieldId } from './srdFormat';
import { inferRules, pastedItemRule } from './pasteRules';
import { retractOutdated } from './pasteRetract';
import { withoutGone } from './ruleGone';
import { EFFECT_NAMES, ITEM_BASE_KINDS, ITEM_NEEDS, reviveRuleBlockData, type Choice, type ChoiceFrom, type Effect, type RuleBlock, type RuleBlockData } from './ruleBlocks';
import type { HeadingLevel, InferredRule, PasteBlock, PasteInline } from './pasteTypes';
import type { DocNode, Page } from './types';

// ---------------------------------------------------------------- Seite → Gliederung

const hasMark = (n: DocNode, type: string): boolean => (n.marks ?? []).some((m) => m.type === type);

function inlineOf(nodes: readonly DocNode[] | undefined): PasteInline[] {
  const out: PasteInline[] = [];
  for (const n of nodes ?? []) {
    if (n.type === 'text' && n.text) {
      const x: PasteInline = { text: n.text };
      if (hasMark(n, 'bold')) x.b = true;
      if (hasMark(n, 'italic')) x.i = true;
      out.push(x);
    } else if (n.type === 'hardBreak') out.push({ text: ' ' });
    else if (n.content) out.push(...inlineOf(n.content));
  }
  return out;
}

const plain = (c: readonly PasteInline[]): string => c.map((x) => x.text).join('').trim();

/**
 * Gegenrichtung zu pasteBlocksToDoc: Absätze (fett/kursiv), Überschriften, Listen und Tabellen. Bausteine (`wwBlock`)
 * und leere Absätze fallen weg; Überschriften kommen mindestens auf Ebene 3, damit sie den Eintrag nicht teilen.
 */
export function docToPasteBlocks(nodes: readonly DocNode[]): PasteBlock[] {
  const out: PasteBlock[] = [];
  for (const n of nodes) {
    switch (n.type) {
      case 'paragraph': {
        const c = inlineOf(n.content);
        if (plain(c)) out.push({ type: 'p', c });
        break;
      }
      case 'heading': {
        const c = inlineOf(n.content);
        const lvl = typeof n.attrs?.['level'] === 'number' ? n.attrs['level'] : 3;
        if (plain(c)) out.push({ type: 'h', level: Math.min(6, Math.max(3, lvl)) as HeadingLevel, c });
        break;
      }
      case 'bulletList':
      case 'orderedList': {
        const items = (n.content ?? []).map((it) => docToPasteBlocks(it.content ?? [])).filter((x) => x.length);
        if (items.length) out.push({ type: n.type === 'bulletList' ? 'ul' : 'ol', items });
        break;
      }
      case 'table': {
        const rows = (n.content ?? []).filter((r) => r.type === 'tableRow');
        const cells = rows.map((r) => (r.content ?? []).map((c) => inlineOf(c.content)));
        const headed = rows[0] !== undefined && (rows[0].content ?? []).length > 0 && (rows[0].content ?? []).every((c) => c.type === 'tableHeader');
        if (!cells.length) break;
        out.push({ type: 'table', head: headed ? cells[0]! : null, rows: headed ? cells.slice(1) : cells });
        break;
      }
      case 'wwBlock':
      // Geheimnisse (`??`) bleiben draußen: was daraus erkannt würde, landete im Regelbaustein und so bei den Spielern.
      case 'secret':
        break;
      default:
        if (n.content) out.push(...docToPasteBlocks(n.content));
    }
  }
  return out;
}

// ---------------------------------------------------------------- Zusammenführen

/** JSON mit sortierten Schlüsseln (Vergleich von Wirkungen und Wahlen unabhängig von der Reihenfolge der Angaben). */
export const stable = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]])) : v));

/** Zusatzangaben einer Wahl, die eine neuere Erkennung an einer vorhandenen Wahl ergänzen darf (nie überschreiben). */
const EXTRA_KEYS: Partial<Record<ChoiceFrom['from'], string[]>> = {
  abilities: ['saveProf'],
  // „Übung, schon geübt: Expertise“ (seit 0.1.27): an der alten Expertisewahl gleicher Kennung – gespeicherte Wahlen bleiben.
  skills: ['profOrExpertise'],
  spells: ['anyClass', 'schools', 'ritual', 'uses', 'abilityChoice', 'alsoClasses', 'alsoFrom', 'always', 'owned'],
};
const SPELL_EXTRA = ['abilityChoice', 'uses'];

/** Was das Nachbessern an einem Baustein tut. */
export interface RuleMerge {
  rule: RuleBlock;
  /** Neue Wahlen und Wirkungen, als kurze Beschreibung (für die Vorschau). */
  added: { choices: Choice[]; effects: Effect[]; extended: string[] };
}

/**
 * `fresh` (neu erkannt) in `old` einfügen, rein additiv. Wirkungen: nur, wenn es dieselbe noch nicht gibt; Nutzungen
 * nur mit freier Kennung; TP je Stufe nur, wenn noch keine; ein Zauber, der schon da ist, bekommt höchstens fehlende
 * Zusatzangaben (Attribut aus der Wahl, Nutzung). Wahlen: nur mit freier Kennung; gleiche Kennung und Quelle → nur
 * fehlende Zusatzangaben. null = nichts zu tun.
 */
/**
 * Platz einer Wirkung im Baustein: gibt es dort schon eine Wirkung mit demselben Platz (gleiche Art und gleiches Ziel),
 * aber anderem Wert, hat der Spielleiter sie geändert (Hausregel) oder ein älterer Erkenner schrieb sie anders – die neu
 * erkannte käme sonst obendrauf und zählte doppelt. null = Wirkungen, die nebeneinander stehen dürfen (Zauber, Aktionen …).
 */
export function effectSlot(e: Effect): string | null {
  const at = `@${e.level ?? ''}`;
  switch (e.t) {
    case 'ability':
    case 'abilitySet':
      return `${e.t}|${e.ability}${at}`;
    case 'acBonus':
      return `acBonus|${e.armored === true}${at}`;
    case 'acBonusUnarmored':
      return `acBonusUnarmored${at}`;
    case 'spellDc':
      return `spellDc|${e.spell}${at}`;
    case 'speed':
      return `speed|${e.mode}|${e.op}${at}`;
    case 'speedEqual':
      return `speedEqual|${e.mode}${at}`;
    case 'sense':
      return `sense|${e.sense}${at}`;
    case 'weaponBonus':
      return `weaponBonus|${e.to}|${e.weapons}${at}`;
    case 'saveBonus':
      return `saveBonus|${e.abilities === 'all' ? 'all' : [...e.abilities].sort().join(',')}${at}`;
    case 'resist':
      return `resist|${e.immune === true}|${e.vulnerable === true}${at}`;
    case 'prof':
      return `prof|${e.what}${at}`;
    case 'columnValue':
      return `columnValue|${e.column}${at}`;
    case 'tempHp':
    case 'healFrom':
      return `${e.t}|${e.label ?? ''}${at}`;
    case 'refill':
    case 'onInitiative':
      return `${e.t}|${e.target}${at}`;
    case 'slotRecovery':
      return `slotRecovery|${e.uses ?? ''}|${e.cost?.uses ?? ''}${at}`;
    case 'convert':
      return `convert|${e.from}${at}`;
    case 'optionAction':
      return `optionAction|${e.name}${at}`;
    case 'checkBonus':
    case 'advantage':
      return `${e.t}|${e.on}|${[...(e.ids ?? [])].sort().join(',')}${at}`;
    case 'rollFloor':
      return `rollFloor|${e.on}|${[...(e.ids ?? [])].sort().join(',')}${at}`;
    case 'saveBonusAbility':
      return `saveBonusAbility|${e.saves === 'all' ? 'all' : [...e.saves].sort().join(',')}${at}`;
    case 'extraDamage':
      return `extraDamage|${e.on}|${e.label ?? ''}${at}`;
    case 'spellBonus':
      return `spellBonus|${e.to}|${e.cantrips === true}|${e.school ?? ''}|${e.choice ?? ''}${at}`;
    case 'spellCast':
      return `spellCast|${e.spell ?? ''}|${e.choice ?? ''}${at}`;
    case 'speedUnarmored':
      return `speedUnarmored|${e.armor}${at}`;
    case 'senseAdd':
      return `senseAdd|${e.sense}${at}`;
    case 'attackStyle':
    case 'critRange':
    case 'damageFloor':
    case 'attunement':
    case 'weaponTraits':
    case 'acBase':
    case 'saveDc':
    case 'initiative':
    case 'itemWeapon':
    case 'extraAttack':
    case 'expertise':
    case 'conditionImmune':
      return `${e.t}${at}`;
    default:
      return null;
  }
}

export function mergeRuleAdditive(old: RuleBlock, read: RuleBlock): RuleMerge | null {
  const fresh = withoutGone(read, old);
  const rule: RuleBlock = { ...old, choices: old.choices.map((c) => ({ ...c, from: { ...c.from } as ChoiceFrom })), effects: old.effects.map((e) => ({ ...e })) };
  const added: RuleMerge['added'] = { choices: [], effects: [], extended: [] };
  const allIds = new Set(rule.choices.map((c) => c.id));
  for (const c of fresh.choices) {
    const same = rule.choices.find((x) => x.id === c.id);
    if (!same) {
      if (allIds.has(c.id)) continue;
      rule.choices.push(c);
      allIds.add(c.id);
      added.choices.push(c);
      continue;
    }
    if (same.from.from !== c.from.from) continue;
    const from = same.from as unknown as Record<string, unknown>;
    const src = c.from as unknown as Record<string, unknown>;
    for (const k of EXTRA_KEYS[c.from.from] ?? []) {
      if (from[k] !== undefined || src[k] === undefined) continue;
      from[k] = src[k];
      added.extended.push(`${same.label || same.id}: ${k}`);
    }
  }
  const usesIds = new Set(rule.effects.flatMap((e) => (e.t === 'uses' ? [e.id] : [])));
  const have = new Set(rule.effects.map(stable));
  // Plätze, die der Baustein vor dem Nachbessern schon belegt (neu hinzugekommene dürfen nebeneinander stehen).
  const taken = new Set(old.effects.map(effectSlot).filter((x): x is string => x !== null));
  const kept: string[] = [];
  for (const e of fresh.effects) {
    if (have.has(stable(e))) continue;
    const slot = effectSlot(e);
    if (slot !== null && taken.has(slot)) {
      kept.push(EFFECT_NAMES[e.t]);
      continue;
    }
    if (e.t === 'uses' && usesIds.has(e.id)) continue;
    if (e.t === 'hpPerLevel' && rule.effects.some((x) => x.t === 'hpPerLevel')) continue;
    if (e.t === 'note' && rule.effects.some((x) => x.t === 'note' && x.text === e.text)) continue;
    if (e.t === 'spell') {
      const was = rule.effects.find((x): x is Extract<Effect, { t: 'spell' }> => x.t === 'spell' && x.spell === e.spell);
      if (was) {
        const w = was as unknown as Record<string, unknown>;
        const n = e as unknown as Record<string, unknown>;
        for (const k of SPELL_EXTRA) {
          if (w[k] !== undefined || n[k] === undefined) continue;
          w[k] = n[k];
          added.extended.push(`Zauber: ${k}`);
        }
        continue;
      }
    }
    // Eine Nutzung, auf die sich neu erkannte Zauber beziehen, muss es geben (sonst zählt ihr Zähler nicht).
    rule.effects.push(e);
    have.add(stable(e));
    if (e.t === 'uses') usesIds.add(e.id);
    added.effects.push(e);
  }
  if (!added.choices.length && !added.effects.length && !added.extended.length) return null;
  // Nur ein Hinweis: die Wirkung im Baustein bleibt, wie sie ist.
  for (const k of new Set(kept)) added.extended.push(`schon anders gesetzt, bleibt: ${k}`);
  return { rule, added };
}

// ---------------------------------------------------------------- Seiten

/** Ein Vorschlag des Nachbesserns für eine Seite. */
export interface PasteRefreshItem {
  pageId: string;
  title: string;
  /** Die Seite danach (nur der Talent-Baustein ist ergänzt, Text und alles andere Byte für Byte gleich). */
  page: Page;
  added: RuleMerge['added'];
  /** Zurückgenommen: Wirkungen, die eine frühere Fassung falsch las und die unverändert dastanden (fehlt = keine). */
  removed?: Effect[];
  /** Übungen, die nach Satzresten aussehen („three different … of your choice“) – nur genannt, nie entfernt. */
  suspicious: string[];
  /** Seite, ohne deren Ergänzung dieser Vorschlag nicht stimmt (wird sie abgewählt, fällt er mit weg). */
  needs?: string;
}

/** Regelbausteine einer Seite (Text und Reiter, auch eingebettet), in Reihenfolge. */
function ruleBlocksOf(page: Pick<Page, 'content' | 'tabs'>): RuleBlock[] {
  const out: RuleBlock[] = [];
  const visit = (n: DocNode) => {
    if (n.type === 'wwBlock') {
      const d = reviveRuleBlockData(n.attrs?.['data']);
      if (d) out.push(d.rule);
    }
    n.content?.forEach(visit);
  };
  [page.content, ...page.tabs.map((t) => t.content)].forEach(visit);
  return out;
}

/**
 * Nachbarn für die Vorschau einer Ergänzung (effectText/choiceText): alle Wirkungen des Bausteins, in dem das
 * Ergänzte jetzt steht – so heißt ein Zähler, der schon vorher im Baustein stand, mit seinem Namen statt „u3“.
 * Ohne passenden Baustein: das Ergänzte und alle Wirkungen der Seite.
 */
export function refreshSiblings(item: { page: Pick<Page, 'content' | 'tabs'>; added: Pick<RuleMerge['added'], 'choices' | 'effects'> }): Effect[] {
  const blocks = ruleBlocksOf(item.page);
  const effects = item.added.effects.map(stable);
  const choices = item.added.choices.map(stable);
  const hit = blocks.find((r) => {
    const haveE = new Set(r.effects.map(stable));
    const haveC = new Set(r.choices.map(stable));
    return effects.every((x) => haveE.has(x)) && choices.every((x) => haveC.has(x));
  });
  return hit ? [...hit.effects] : [...item.added.effects, ...blocks.flatMap((r) => r.effects)];
}

/** Übung, die nach einem Satzrest statt nach einem Namen aussieht („three different … of your choice from the … table“). */
export const isSuspicious = (id: string): boolean =>
  /\s/.test(id) && /\bof your choice\b|\bdeiner Wahl\b|\bif you\b|\bif you don\W?t\b|\bfalls du\b|\btable\b|\bTabelle\b|^(?:the|this|that|these|dieses?|diese[nmr]?)\s/i.test(id);

/** Baustein ohne Übungen, die nur ein Satzrest sind (leere Übungen fallen weg). */
function withoutSuspicious(rule: RuleBlock): RuleBlock {
  return {
    ...rule,
    effects: rule.effects.flatMap((e) => {
      if (e.t !== 'prof' || !e.ids.some(isSuspicious)) return [e];
      const ids = e.ids.filter((id) => !isSuspicious(id));
      return ids.length ? [{ ...e, ids }] : [];
    }),
  };
}

const isSrdPage = (p: Page): boolean => p.origin?.source === SRD_SOURCE || p.id.startsWith('srd521-');

/**
 * Talent-Baustein, den der Einfüge-Import angelegt hat (Kennung `<Seite>-rule`, oben oder eingebettet). Von Hand
 * eingefügte Bausteine (andere Kennung) fasst das Nachbessern nie an – dort hat der Spielleiter selbst entschieden.
 */
function featBlockOf(nodes: readonly DocNode[], id: string): RuleBlockData | null {
  for (const n of nodes) {
    if (n.type === 'wwBlock') {
      const d = reviveRuleBlockData(n.attrs?.['data']);
      if (d && d.rule.variant === 'feat' && d.id === id) return d;
    }
    if (n.content) {
      const inner = featBlockOf(n.content, id);
      if (inner) return inner;
    }
  }
  return null;
}

function replaceBlock(nodes: readonly DocNode[], id: string, data: RuleBlockData): DocNode[] {
  return nodes.map((n) => {
    if (n.type === 'wwBlock') {
      const raw = n.attrs?.['data'];
      if (typeof raw === 'object' && raw !== null && (raw as Record<string, unknown>)['id'] === id) return { ...n, attrs: { ...n.attrs, data } };
    }
    return n.content ? { ...n, content: replaceBlock(n.content, id, data) } : n;
  });
}

/** Ergänztes samt dem, was an die Stelle von Zurückgenommenem kam (Vorschau). */
export const withRetraction = (added: RuleMerge['added'], back: { added: Effect[]; choices: Choice[] } | null): RuleMerge['added'] =>
  back ? { choices: [...back.choices, ...added.choices], effects: [...back.added, ...added.effects], extended: added.extended } : added;

/** Neu erkannter Talent-Baustein aus dem Seitentext; null = der Text ergibt kein Talent. */
export function featRuleFromPage(page: Page, pages: readonly Page[]): RuleBlock | null {
  return featFromPage(page, pages)?.rule ?? null;
}

function featFromPage(page: Page, pages: readonly Page[]): InferredRule | null {
  const blocks = docToPasteBlocks(page.content.content ?? []);
  if (!blocks.length) return null;
  const text = blocks.map((b) => (b.type === 'p' || b.type === 'h' ? plain(b.c) : '')).join(' ');
  const lang = detectLanguage(text).lang;
  const [first] = pasteEntries({ source: 'html', lang, langSure: 'sure', blocks: [{ type: 'h', level: 1, c: [{ text: page.title }] }, ...blocks], hints: [] });
  if (!first) return null;
  const entry = first.kind === 'feat' ? first : retypeEntry(first, 'feat');
  const head = inferRules(entry, pages).head;
  return head?.rule.variant === 'feat' ? head : null;
}

/**
 * Vorschau und Plan des Nachbesserns: jede lebende, eingefügte (nicht SRD-)Seite mit Talent-Baustein, deren Text heute
 * mehr ergibt, als ihr Baustein hat. `now` = neuer Zeitstempel der Seite. Rein; ein zweiter Lauf liefert [].
 */
export function planPasteRefresh(pages: readonly Page[], now: number, opts: { removeSuspicious?: boolean } = {}): PasteRefreshItem[] {
  const out: PasteRefreshItem[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null || p.isTemplate || isSrdPage(p)) continue;
    const nodes = p.content.content ?? [];
    const block = featBlockOf(nodes, `${p.id}-rule`);
    if (!block) continue;
    const found = featFromPage(p, pages);
    if (!found) continue;
    const fresh = withoutGone(found.rule, block.rule);
    const back = retractOutdated(block.rule, fresh, found.outdated ?? [], p.title);
    const stored = back?.rule ?? block.rule;
    const suspicious = block.rule.effects.flatMap((e) => (e.t === 'prof' ? e.ids.filter(isSuspicious) : []));
    // Satzreste als Übung nur auf ausdrücklichen Wunsch entfernen (der Spielleiter hakt es an) – vor dem Ergänzen,
    // damit das saubere Gegenstück („the Poisoner's Kit“ → Giftmischerausrüstung) seinen Platz bekommt.
    const base = opts.removeSuspicious && suspicious.length ? withoutSuspicious(stored) : stored;
    const merged = mergeRuleAdditive(base, fresh) ?? (base !== block.rule ? { rule: base, added: { choices: [], effects: [], extended: [] } } : null);
    if (!merged) {
      // Nichts zu ergänzen, aber Satzreste: nur nennen (die Seite bleibt, bis der Haken gesetzt ist).
      if (suspicious.length) out.push({ pageId: p.id, title: p.title, page: p, added: { choices: [], effects: [], extended: [] }, suspicious });
      continue;
    }
    const data: RuleBlockData = { kind: 'rule', id: block.id, rule: merged.rule };
    const page: Page = { ...p, content: { ...p.content, content: replaceBlock(nodes, block.id, data) }, updatedAt: now };
    out.push({ pageId: p.id, title: p.title, page, added: withRetraction(merged.added, back), ...(back?.removed.length ? { removed: back.removed } : {}), suspicious });
  }
  return out;
}

// ---------------------------------------------------------------- Gegenstände

/**
 * Früher eingefügte Gegenstände (bis 0.1.27 ohne Baustein): bekommen den Gegenstand-Baustein, den das Einfügen heute
 * anlegen würde – Bedingung aus der Einstimmung, Grundgegenstand aus der Kategorie (beides aus dem Werte-Block bzw. den
 * Feldern der Seitenleiste), Wirkungen aus dem Seitentext. Nur eingefügte Seiten (Werte-Block `<Seite>-stats` bzw.
 * Felder `<Seite>-fields`) im Bereich Gegenstände ohne jeden Regelbaustein; SRD-Seiten nie. Der Baustein kommt direkt
 * nach den Werten, Text und alles andere bleiben Byte für Byte. Ein zweiter Lauf findet nichts mehr. Rein.
 */
export function planItemRefresh(pages: readonly Page[], now: number): PasteRefreshItem[] {
  const out: PasteRefreshItem[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null || p.isTemplate || isSrdPage(p) || p.area !== 'items') continue;
    const sources = blockSources(p);
    if (sources.some((b) => b.kind === 'rule')) continue;
    const line = itemLineOfPage(p, sources);
    if (!line) continue;
    const nodes = p.content.content ?? [];
    const found = pastedItemRule(docToPasteBlocks(nodes), new Set(), line, pages);
    if (!found) continue;
    const id = `${p.id}-rule`;
    const node: DocNode = { type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule: found.rule } } };
    const at = nodes.findIndex((n) => n.type === 'wwBlock' && (n.attrs?.['data'] as { id?: unknown } | undefined)?.id === `${p.id}-stats`) + 1;
    const page: Page = { ...p, content: { ...p.content, content: [...nodes.slice(0, at), node, ...nodes.slice(at)] }, updatedAt: now };
    out.push({ pageId: p.id, title: p.title, page, added: { choices: [...found.rule.choices], effects: [...found.rule.effects], extended: newItemBlockText(found.rule, pages) }, suspicious: [] });
  }
  return out;
}

/** Kurz für die Vorschau: „Neuer Gegenstand-Baustein (wirkt: angelegt und eingestimmt)“, Grundgegenstand. */
export function newItemBlockText(rule: RuleBlock, pages: readonly Page[]): string[] {
  if (rule.variant !== 'item') return [];
  const needs = ITEM_NEEDS.find((n) => n.key === rule.needs)?.label ?? rule.needs;
  const out = [`Neuer Gegenstand-Baustein (wirkt: ${needs})`];
  const b = rule.base;
  if (b && 'page' in b) out.push(`Grundgegenstand: ${pages.find((x) => x.id === b.page)?.title ?? '?'}`);
  else if (b) out.push(`Grundgegenstand: je Exemplar wählbar (${ITEM_BASE_KINDS.find((k) => k.key === b.pick)?.label ?? b.pick})`);
  return out;
}

/** Kategorie und Einstimmung einer eingefügten Gegenstandsseite (Werte-Block bzw. Felder der Seitenleiste). */
export function itemLineOfPage(p: Page, sources: ReturnType<typeof blockSources> = blockSources(p)): { category: string; attunement: string } | null {
  for (const b of sources) {
    if (b.kind === 'stats' && b.id === `${p.id}-stats`) {
      const v = b.stats.values;
      const category = v[srdFieldId('item-category')];
      if (typeof category === 'string' && category.trim()) {
        const att = v[srdFieldId('attunement')];
        return { category, attunement: typeof att === 'string' ? att : 'Nein' };
      }
    }
    if (b.kind === 'fields' && b.id === `${p.id}-fields`) {
      const row = (name: string) => b.rows.find((r) => r.name === name)?.value;
      const category = row('Kategorie');
      if (category?.trim()) return { category, attunement: row('Einstimmung') ?? 'Nein' };
    }
  }
  return null;
}
