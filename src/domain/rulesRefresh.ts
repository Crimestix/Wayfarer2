/**
 * „Regeln auffrischen“: alles, was ältere Regelseiten heute besser rechnen lassen kann, in einem Schritt – fehlende
 * Regelbausteine des SRD nachtragen (srdRules), dann Eingefügtes neu lesen (pasteRepair: Talente, Hintergründe,
 * Klassen, Merkmale, Gegenstände). Nur Bausteine kommen dazu oder werden ergänzt; der Seitentext und Selbstgeändertes
 * bleiben. Hier wird nur geplant; geschrieben wird in ui/PasteRefresh, und nur auf Klick.
 */
import type { PasteRefreshItem } from './pasteRefresh';
import { pickRepairItems, rulesRepairSteps, undoRulesRepair } from './pasteRepair';
import { RULES_AREAS } from './rulesPackage';
import { SRD_SOURCE, type SrdStructure } from './srdFormat';
import type { SrdSnapshot } from './srdImport';
import { planRuleBackfill, type RuleBackfillItem } from './srdRules';
import type { Page } from './types';

/** Datenstand des SRD (liegt der App bei); ohne ihn wird nur Eingefügtes geprüft. */
export interface SrdData {
  snapshot: SrdSnapshot;
  structure: SrdStructure | null;
}

/** Ein Vorschlag je Seite. */
export interface RulesRefreshItem {
  pageId: string;
  title: string;
  /** Die Seite danach. */
  page: Page;
  /** Ändert der Vorschlag die Seite (sonst nennt er nur etwas zum selbst Prüfen)? */
  changes: boolean;
  backfill: RuleBackfillItem | null;
  repair: PasteRefreshItem | null;
}

export interface RefreshOptions {
  removeSuspicious?: boolean;
  /** Abgewählte Seiten: sie bleiben, und was auf ihnen aufbaut, auch. */
  skipped?: ReadonlySet<string>;
}

/** Braucht die Prüfung den Datenstand des SRD (gibt es übernommene Seiten)? */
export const needsSrdData = (pages: readonly Page[]): boolean => pages.some((p) => p.deletedAt === null && p.origin?.source === SRD_SOURCE);

const sameContent = (a: Page, b: Page): boolean => a === b || JSON.stringify([a.content, a.tabs]) === JSON.stringify([b.content, b.tabs]);

/** Die Planung in Häppchen: nach jedem Schritt darf der Aufrufer die Oberfläche arbeiten lassen. */
export function* rulesRefreshSteps(pages: readonly Page[], srd: SrdData | null, now: number, opts: RefreshOptions = {}): Generator<undefined, RulesRefreshItem[], undefined> {
  const skipped = opts.skipped ?? new Set<string>();
  const backfill = new Map((srd ? planRuleBackfill(pages, srd.snapshot, srd.structure, now) : []).filter((i) => !skipped.has(i.pageId)).map((i) => [i.pageId, i]));
  yield undefined;
  const base = backfill.size ? pages.map((p) => backfill.get(p.id)?.page ?? p) : pages;
  const repair = new Map(pickRepairItems(yield* rulesRepairSteps(base, now, opts.removeSuspicious ? { removeSuspicious: true } : {}), skipped).map((i) => [i.pageId, i]));
  const before = new Map(pages.map((p) => [p.id, p]));
  const out: RulesRefreshItem[] = [];
  for (const id of new Set([...backfill.keys(), ...repair.keys()])) {
    const b = backfill.get(id) ?? null;
    const r = repair.get(id) ?? null;
    const page = r?.page ?? b?.page;
    const old = before.get(id);
    if (!page || !old) continue;
    out.push({ pageId: id, title: r?.title ?? b?.title ?? '', page, changes: !sameContent(old, page), backfill: b, repair: r });
  }
  return out;
}

/** Alles in einem Zug (Fenster und „Auffrischen“). Ein zweiter Lauf danach ändert nichts mehr. */
export function planRulesRefresh(pages: readonly Page[], srd: SrdData | null, now: number, opts: RefreshOptions = {}): RulesRefreshItem[] {
  const run = rulesRefreshSteps(pages, srd, now, opts);
  for (;;) {
    const r = run.next();
    if (r.done) return r.value;
  }
}

/** Kurze Kennung der Vorschläge: gleich = derselbe Hinweis, den der Spielleiter schon weggetippt hat. */
export function refreshKey(items: readonly RulesRefreshItem[]): string {
  const text = items
    .filter((i) => i.changes)
    .map((i) => JSON.stringify([i.pageId, i.backfill?.added ?? [], i.backfill?.patched ?? [], i.repair?.added ?? null]))
    .sort()
    .join('\n');
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${items.filter((i) => i.changes).length}-${h.toString(36)}`;
}

/** Seiten, an denen sich das Auffrischen entscheidet. */
export const rulePages = (pages: readonly Page[]): Page[] => pages.filter((p) => p.area !== null && RULES_AREAS.includes(p.area));

/** Sind es noch genau die Regelseiten (dieselben Stände) wie bei der letzten Prüfung? */
export function sameRulePages(checked: readonly Page[], pages: readonly Page[]): boolean {
  const now = rulePages(pages);
  return now.length === checked.length && now.every((p, i) => p === checked[i]);
}

/** „163 Regelseiten können besser rechnen“. */
export const refreshText = (n: number): string => (n === 1 ? 'Eine Regelseite kann besser rechnen' : `${n.toLocaleString('de-DE')} Regelseiten können besser rechnen`);

/**
 * Zurücknehmen: Seiten, die seither unverändert sind, bekommen ihren Stand davor (Text, Reiter und Merker der
 * SRD-Herkunft); später Geändertes bleibt und wird gezählt.
 */
export function undoRulesRefresh(before: readonly Page[], applied: readonly Page[], get: (id: string) => Page | undefined, now: number): { pages: Page[]; kept: number } {
  const back = undoRulesRepair(before, applied, get, now);
  const old = new Map(before.map((p) => [p.id, p]));
  return {
    kept: back.kept,
    pages: back.pages.map((p) => {
      const origin = old.get(p.id)?.origin;
      return origin ? { ...p, origin } : p;
    }),
  };
}
