/**
 * Vorschau des Zeitleisten-Imports (docs/zeitleiste.md § 5), rein: die Zeilen des Plans in Abschnitte ordnen, suchen und
 * sagen, was der Knopf tut. Zuerst steht, wozu der Spielleiter etwas sagen muss.
 */
import { displayTitle } from './pages';
import { normalize } from './search';
import type { ImportDecisions, ImportRow, PageOption, TargetChoice, TimelineImportPlan } from './timelineImport';
import { ancestors, type TreeIndex } from './tree';
import type { Page } from './types';

export type SectionKey = 'ask' | 'conflict' | 'overwrite' | 'banner' | 'new' | 'link' | 'change' | 'same';

export interface ImportSection {
  key: SectionKey;
  title: string;
  note: string;
  rows: ImportRow[];
}

/** Worum es bei einer Frage ging – der Plan kennt sie nach der Antwort nicht mehr. */
export type AskedRow = Pick<ImportRow, 'options' | 'offers' | 'problem'>;

const SECTIONS: [SectionKey, string, string][] = [
  ['ask', 'Zu klären', ''],
  ['conflict', 'Deins oder Datei?', 'Hier steht schon etwas von dir. Ohne Wahl bleibt es.'],
  ['overwrite', 'Wird überschrieben', 'Etwas von dir wird ersetzt.'],
  ['new', 'Neu', ''],
  ['link', 'Wird verknüpft', 'Die Karte kommt dazu – Text und Felder der Seite bleiben.'],
  ['change', 'Wird geändert', ''],
  ['banner', 'Banner anders als im ZIP', 'Deins bleibt, außer du hakst es an.'],
  ['same', 'Schon da', ''],
];

const sectionOfRow = (r: ImportRow, asked: Readonly<Record<string, AskedRow>>): SectionKey =>
  r.home === 'question' || r.home === 'error' || asked[r.entry.id] !== undefined ? 'ask' : r.home === 'same' && r.banner?.offer ? 'banner' : r.home;

/** Zeitlich geordnet, auch wenn die Datei es nicht ist. */
const byTime = (a: ImportRow, b: ImportRow): number =>
  a.entry.start.year - b.entry.start.year || (a.entry.order ?? Infinity) - (b.entry.order ?? Infinity) || a.entry.n - b.entry.n || 0;

export function importSections(rows: readonly ImportRow[], asked: Readonly<Record<string, AskedRow>>, query = ''): ImportSection[] {
  const q = normalize(query.trim());
  const hit = (r: ImportRow) => q === '' || [r.entry.title, r.entry.place, r.when, r.page?.title ?? ''].some((t) => normalize(t).includes(q));
  const groups = new Map<SectionKey, ImportRow[]>();
  for (const r of [...rows].sort(byTime)) {
    if (!hit(r)) continue;
    const key = sectionOfRow(r, asked);
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }
  return SECTIONS.flatMap(([key, title, note]) => {
    const list = groups.get(key);
    return list ? [{ key, title, note, rows: list }] : [];
  });
}

/** Setzt oder löst Häkchen für mehrere Einträge. */
export function withSkipped(decisions: ImportDecisions, ids: readonly string[], on: boolean): ImportDecisions {
  const skip = new Set(decisions.skip);
  for (const id of ids) {
    if (on) skip.delete(id);
    else skip.add(id);
  }
  return { ...decisions, skip };
}

/** Häkchen einer Gruppe: alle, keine oder einige. */
export function groupCheck(rows: readonly ImportRow[], skip: ReadonlySet<string> | undefined): 'all' | 'none' | 'some' {
  const off = rows.filter((r) => skip?.has(r.entry.id)).length;
  return off === 0 ? 'all' : off === rows.length ? 'none' : 'some';
}

/** Die Zeilen, deren vorhandenes Banner sich ersetzen ließe – für den Schalter über allen. */
export const replaceable = (rows: readonly ImportRow[]): string[] => rows.flatMap((r) => (r.selected && r.banner?.offer === 'replace' ? [r.entry.id] : []));

/** „3 Seiten haben ein anderes Banner als im ZIP“ – was sich ändern ließe, obwohl sonst alles da ist. */
export function bannerOffer(rows: readonly ImportRow[]): string | null {
  const n = rows.filter((r) => r.banner?.offer).length;
  if (n === 0) return null;
  return n === 1 ? '1 Banner ist bei dir anders als im ZIP.' : `${n.toLocaleString('de-DE')} Banner sind bei dir anders als im ZIP.`;
}

/** Ist wirklich alles da – nicht nur abgewählt oder noch offen? */
export const nothingToDo = (plan: Pick<TimelineImportPlan, 'rows' | 'target'>): boolean => plan.target.options.length === 0 && plan.rows.every((r) => r.status === 'same');

/** Der Satz unter „Alles ist schon da.“ – was von Hand anders ist als in der Datei, wird genannt. */
export function alreadyText(plan: Pick<TimelineImportPlan, 'rows' | 'target'>): string {
  const n = plan.rows.length;
  const own = plan.rows.filter((r) => r.own).length;
  const where = `${n === 1 ? 'Der Eintrag steht' : `Alle ${n.toLocaleString('de-DE')} Einträge stehen`} in „${plan.target.pageTitle} › ${plan.target.tabName}“.`;
  if (own === 0) return where;
  return `${where} ${n === 1 ? 'Du hast ihn geändert' : own === 1 ? 'Einen davon hast du geändert' : `${own.toLocaleString('de-DE')} davon hast du geändert`} – das bleibt.`;
}

const cards = (n: number): string => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Karte' : 'Karten'}`;
export const applyLabel = (work: number): string => (work === 0 ? 'Übernehmen' : `${cards(work)} übernehmen`);

/** Meldung nach dem Import. */
export function doneText(plan: Pick<TimelineImportPlan, 'work' | 'created' | 'banners'>): string {
  const n = plan.created.length;
  return `${cards(plan.work)} übernommen${n ? `, ${n.toLocaleString('de-DE')} ${n === 1 ? 'Seite' : 'Seiten'} angelegt` : ''}${plan.banners ? `, ${plan.banners.toLocaleString('de-DE')} Banner gesetzt` : ''}.`;
}

/** Bilder, die fehlen oder sich nicht lesen lassen: ein Satz und die Liste mit den Gründen. `done` = nach dem Import. */
export function warningText(plan: Pick<TimelineImportPlan, 'warnings'>, done = false): { text: string; list: string[] } | null {
  const n = plan.warnings.length;
  if (n === 0) return null;
  return { text: n === 1 ? `1 Bild ${done ? 'kam' : 'kommt'} nicht mit` : `${n.toLocaleString('de-DE')} Bilder ${done ? 'kamen' : 'kommen'} nicht mit`, list: plan.warnings.map((w) => `Eintrag ${w.n} „${w.title}“: ${w.text}`) };
}

/** Was neben dem Knopf steht: offene Einträge, die nicht mitkommen. */
export function openText(plan: Pick<TimelineImportPlan, 'rows' | 'target' | 'work'>): string {
  if (plan.target.options.length) return 'Erst die Zeitleiste wählen.';
  const open = plan.rows.filter((r) => r.selected && !r.included).length;
  if (open) return `${open === 1 ? '1 Eintrag ist noch offen und kommt' : `${open.toLocaleString('de-DE')} Einträge sind noch offen und kommen`} nicht mit.`;
  return plan.work === 0 ? 'Nichts ausgewählt.' : '';
}

export interface TargetEntry {
  /** Wert der Auswahl. */
  key: string;
  label: string;
  choice: TargetChoice;
}

/** Alle Zeitleisten der Welt als Ziele, dazu „neue Seite“. Die einer Vorlage nur, wenn sie gerade das Ziel ist (`current`). */
export function importTargets(pages: readonly Page[], tree: TreeIndex, freshName: string, current: string | null = null): TargetEntry[] {
  const list = pages
    .filter((p) => p.deletedAt === null && (!p.isTemplate || p.id === current))
    .flatMap((p) => p.tabs.filter((t) => t.timeline).map((t): TargetEntry => ({ key: `${p.id}|${t.id}`, label: `${displayTitle(p)} › ${t.name || 'Zeitleiste'}`, choice: { kind: 'tab', pageId: p.id, tabId: t.id } })));
  // Gleiche Namen unterscheidet der Weg im Baum.
  const seen = new Map<string, number>();
  for (const t of list) seen.set(t.label, (seen.get(t.label) ?? 0) + 1);
  const named = list.map((t) => {
    if ((seen.get(t.label) ?? 0) < 2 || t.choice.kind !== 'tab') return t;
    const path = ancestors(tree, t.choice.pageId).reverse().map(displayTitle).join(' / ');
    return path ? { ...t, label: `${t.label} (${path})` } : t;
  });
  return [...named.sort((a, b) => a.label.localeCompare(b.label, 'de')), { key: 'new', label: `Neue Seite „${freshName}“`, choice: { kind: 'new' } }];
}

/** Ein Satz zu einer möglichen Seite: wo sie liegt und wie sie anfängt. */
export const optionText = (o: PageOption): string => [o.path ? `in ${o.path}` : 'ganz oben im Baum', o.excerpt || 'noch leer'].join(' · ');
