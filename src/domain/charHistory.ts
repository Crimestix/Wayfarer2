/**
 * Der Verlauf einer Figur zum Lesen: Seitentitel und Namen statt Kennungen („Elf“, „Magier, TP-Wurf 5“), und ein
 * entfernter Gegenstand ist eine Zeile, die sich als Ganzes zurückholen lässt. Rein – gezeigt in editor/CharacterBlock.
 */
import { ABILITY_METHODS, parseBuildPath } from './build';
import { equipLabel } from './character';
import { parseCharPath, sameJson, type CharEntries, type Json, type LostValue, type Stamp } from './charDoc';
import { itemNameOf, pathLabel, valueText, type PathLabelCtx } from './charLink';
import { restoreEntries } from './charPage';
import type { Choice, ProfKind } from './ruleBlocks';
import { profLabel } from './ruleForm';
import type { RulesLookup } from './rulesPackage';
import type { StatField } from './stats';

export interface HistoryCtx extends PathLabelCtx {
  rules?: RulesLookup;
}

export interface HistoryRow {
  key: string;
  what: string;
  value: string;
  /** Neuester Eintrag der Zeile (für „wer, wann“). */
  first: LostValue;
  lost: LostValue[];
  /** Steht gerade alles so auf dem Bogen? */
  same: boolean;
}

/** Zusammen entfernt heißt: im selben Zug (derselbe Stempel, höchstens eine Sekunde auseinander). */
const TOGETHER_MS = 1000;
const KINDS: readonly ProfKind[] = ['skill', 'armor', 'weapon', 'tool', 'language'];

const isGone = (e: CharEntries, item: string): boolean => (['name', 'ref'] as const).every((k) => (e[`inv/${item}/${k}`]?.v ?? null) === null);

const isNow = (e: CharEntries, l: LostValue): boolean => {
  const now = e[l.path];
  return now !== undefined && sameJson(now.v, l.v);
};

export function historyRows(history: readonly LostValue[], fields: readonly StatField[], e: CharEntries, ctx: HistoryCtx = {}): HistoryRow[] {
  const full: HistoryCtx = { ...ctx, history: ctx.history ?? history };
  const used = new Set<LostValue>();
  const out: HistoryRow[] = [];
  for (const l of history) {
    if (used.has(l)) continue;
    const item = itemOf(l.path);
    if (item) {
      const group = history.filter((x) => !used.has(x) && itemOf(x.path) === item && Math.abs(x.replacedAt - l.replacedAt) <= TOGETHER_MS);
      // Schon wieder da: die Zeile bleibt eine, der Knopf ist dann aus.
      const back = group.length > 1 && group.every((x) => isNow(e, x));
      if ((back || isGone(e, item)) && group.some((x) => x.path === `inv/${item}/name` || x.path === `inv/${item}/ref`)) {
        for (const x of group) used.add(x);
        const qty = group.find((x) => x.path === `inv/${item}/qty`)?.v;
        const name = itemNameOf(e, item, full);
        out.push({ key: rowKey(l), what: 'Inventar', value: `${typeof qty === 'number' && qty !== 1 ? `${valueText(qty)} × ` : ''}${name} entfernt`, first: l, lost: group, same: back });
        continue;
      }
    }
    used.add(l);
    out.push({ key: rowKey(l), what: pathLabel(l.path, fields, e, full), value: historyValue(l, e, full), first: l, lost: [l], same: isNow(e, l) });
  }
  return out;
}

const rowKey = (l: LostValue): string => `${l.path}:${l.s.at}:${l.s.n}:${l.s.by}`;

function itemOf(path: string): string | null {
  const p = parseCharPath(path);
  return p?.kind === 'item' || p?.kind === 'itemPick' ? p.item : null;
}

/** „zurückholen“: alles, was die Zeile trägt, mit einem Stempel. */
export function restoreRow(row: HistoryRow, s: Stamp, ctx: { history: readonly LostValue[]; entries: CharEntries }): CharEntries {
  return Object.assign({}, ...[...row.lost].reverse().map((l) => restoreEntries(l, s, ctx))) as CharEntries;
}

/** Ein früherer Wert mit Namen statt Kennungen. */
export function historyValue(l: LostValue, e: CharEntries, ctx: HistoryCtx): string {
  const { v } = l;
  if (v === null || typeof v === 'boolean') return valueText(v);
  const title = (id: string): string | undefined => ctx.pageTitle?.(id)?.trim() || ctx.rules?.page(id)?.title;
  const page = (x: Json): string => (typeof x === 'string' ? title(x) ?? 'Seite fehlt' : valueText(x));
  const c = parseCharPath(l.path);
  if (c?.kind === 'item') {
    if (c.key === 'ref' || c.key === 'base') return page(v);
    if (c.key === 'in' && typeof v === 'string') return itemNameOf(e, v, ctx);
  }
  if (c?.kind === 'itemPick') {
    const ref = e[`inv/${c.item}/ref`]?.v ?? ctx.history?.find((x) => x.path === `inv/${c.item}/ref`)?.v;
    return list(v, (id) => title(id) ?? pickLabel(ctx.rules, typeof ref === 'string' ? ref : '', c.choice, id));
  }
  const b = parseBuildPath(l.path);
  switch (b?.kind) {
    case 'species':
    case 'background':
    case 'subclass':
      return page(Array.isArray(v) ? v[v.length - 1] ?? '' : v);
    case 'level':
      if (typeof v === 'object' && !Array.isArray(v)) return `${page(v['cls'] ?? '')}, ${typeof v['hp'] === 'number' ? `TP-Wurf ${v['hp']}` : 'TP-Wurf offen'}`;
      break;
    case 'abilityMethod':
      return ABILITY_METHODS.find((m) => m.key === v)?.label ?? valueText(v);
    case 'choice':
      return list(v, (id) => title(id) ?? pickLabel(ctx.rules, b.source, b.choice, id));
    case 'equip': {
      if (typeof v !== 'string') break;
      if (v === 'gold') return 'Nur Gold';
      const head = ctx.rules?.page(b.source)?.rules.map((r) => r.rule).find((r) => r.variant === 'class' || r.variant === 'background');
      const o = head && 'equipment' in head ? head.equipment.find((x) => x.id === v) : undefined;
      return o ? equipLabel(o, title) : v;
    }
  }
  if (Array.isArray(v)) return list(v, (id) => title(id) ?? id);
  const text = valueText(v);
  // Mehrteiliges ohne eigene Kurzform: nie rohe Daten zeigen.
  return typeof v === 'object' && /^[{[]/.test(text) ? 'frühere Angaben' : text;
}

const list = (v: Json, name: (id: string) => string): string =>
  Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? name(x) : valueText(x))).join(', ') || '(leer)' : typeof v === 'string' ? name(v) : valueText(v);

/** Name einer gewählten Möglichkeit: aus der Liste der Wahl, sonst eine feste Kennung (Fertigkeit, Sprache …). */
function pickLabel(rules: RulesLookup | undefined, source: string, choiceId: string, id: string): string {
  const all: Choice[] = (rules?.page(source)?.rules ?? []).flatMap((r) => r.rule.choices).flatMap((c) => [c, ...(c.from.from === 'list' ? c.from.options.flatMap((o) => o.choices ?? []) : [])]);
  for (const c of all) {
    if (c.id !== choiceId) continue;
    if (c.from.from === 'list') {
      const o = c.from.options.find((x) => x.id === id);
      if (o?.label.trim()) return o.label.trim();
    }
    if (c.from.from === 'abilities') return profLabel('save', id);
  }
  for (const k of KINDS) {
    const name = profLabel(k, id);
    if (name !== id) return name;
  }
  const ab = profLabel('save', id);
  // Eine Seite, die es nicht mehr gibt – eine eigene Angabe (eigene Sprache) bleibt, wie sie geschrieben ist.
  return ab === id && /^(?:srd521-|[0-9a-f]{8}-[0-9a-f-]{20,}$)/.test(id) ? 'Seite fehlt' : ab;
}
