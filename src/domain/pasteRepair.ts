/**
 * „Eingefügte Regeln nachbessern“, Teil Klassen und Unterklassen: früher per „Aus Text übernehmen“ eingefügte
 * Unterklassen (vor 0.1.24) haben ihre Zaubertabelle nur als Text-Tabelle im Merkmal „Spellcasting“ – der Stufen-Block
 * kennt keine Plätze, das Merkmal keine Zauberwahl, die Figur bekommt keinen Schritt „Zauber“. Hier kommt dazu, was
 * der Einfüge-Import heute erzeugen würde:
 * - der Stufen-Block der Unterklasse bekommt die Spalten der Zaubertabelle (Plätze, vorbereitete Zauber …),
 * - das Merkmal „Spellcasting/Zauberwirken“ die Wahlen „Zaubertricks“ und „Vorbereitete Zauber“ (gleiche Kennungen wie
 *   beim neuen Einfügen, damit gespeicherte Wahlen `choice/<Seite>/spells/<Stufe>` in beiden Fällen gelten).
 * Rein additiv: der Seitentext bleibt Byte für Byte (auch die Tabelle im Merkmal), vorhandene Spalten, Wahlen und
 * Wirkungen bleiben, wie sie sind. Erkannt werden eingefügte Seiten am Aufbau (Spalten-Kennungen `paste-c-…`); SRD-Seiten
 * sind ausgenommen. Ein zweiter Lauf findet nichts mehr.
 *
 * Dazu (E1): eingefügte Hintergründe (und Klassen) bekommen Talent und Startausrüstung fest in den Baustein, die das
 * Regelpaket bisher nur aus dem Text las; Unterklassen aus dem ersten Einfüge-Stand (0.1.22) bekommen ihren Stufen-Block
 * („Merkmale“ mit Verweisen auf die Merkmal-Unterseiten), damit sie wie die späteren aussehen und Zaubertabellen einen
 * Ort haben. Eingefügte Seiten erkennt man an der Kennung ihres Regelbausteins `<Seite>-rule` (von Hand eingefügte
 * Bausteine haben eine zufällige Kennung und bleiben unberührt).
 */
import { blockSources, replaceInlineBlockInPage } from './blocks';
import { equipLabel } from './character';
import type { LevelLink, LevelRow, Levels } from './levels';
import { slotColumns } from './multiclass';
import { isLevelTable, isSpellTable, levelsFrom, mergeLevels, SPELLCASTING_PART, spellChoices } from './pastePages';
import { detectLanguage } from './pasteParse';
import { docToPasteBlocks, mergeRuleAdditive, planPasteRefresh, type PasteRefreshItem, type RuleMerge } from './pasteRefresh';
import { blockTexts, inferRules } from './pasteRules';
import type { PasteBlock, PasteEntry, PasteHint, PastePart } from './pasteTypes';
import { isHeadVariant, reviveRuleBlockData, type Effect, type FeatureRule, type RuleBlock, type RuleBlockData } from './ruleBlocks';
import { buildRulesPackage, RULES_AREAS, textCompletion } from './rulesPackage';
import { SRD_SOURCE, srdNameSlug } from './srdFormat';
import type { DocNode, Page } from './types';

const isSrdPage = (p: Page): boolean => p.origin?.source === SRD_SOURCE || p.id.startsWith('srd521-');
const alive = (p: Page): boolean => p.deletedAt === null && !p.isTemplate;

/** Erster Regelbaustein der Seite (Text oder Reiter), gelesen über reviveRuleBlockData. */
function ruleOf(p: Page): RuleBlockData | null {
  for (const b of blockSources({ ...p, blocks: [] })) {
    if (b.kind !== 'rule') continue;
    const d = reviveRuleBlockData(b);
    if (d) return d;
  }
  return null;
}

function levelsOf(p: Page): { id: string; levels: Levels } | null {
  for (const b of blockSources({ ...p, blocks: [] })) if (b.kind === 'levels') return { id: b.id, levels: b.levels };
  return null;
}

/** Hat der Stufen-Block schon Spalten zum Zauberwirken? */
const hasSpellColumns = (l: Levels): boolean =>
  slotColumns(l).length > 0 || l.columns.some((c) => c.type === 'number' && (c.name === 'Zaubertricks' || c.name === 'Vorbereitete Zauber'));

/** Stufentabelle mit Spalten zum Zauberwirken im Text einer Seite. */
function spellTableIn(p: Page): Extract<PasteBlock, { type: 'table' }> | null {
  const t = docToPasteBlocks(p.content.content ?? []).find((b) => isLevelTable(b) && isSpellTable(b));
  return t && t.type === 'table' ? t : null;
}

const textOf = (p: Page): string => docToPasteBlocks(p.content.content ?? []).flatMap(blockTexts).join(' ');

/** Kurze Beschreibung neuer Spalten für die Vorschau („Zauberplätze 1.–4. Grad, Vorbereitete Zauber“). */
function columnsText(added: readonly { name: string }[]): string {
  const grades = added.map((c) => /^Zauberplätze (\d)\. Grad$/.exec(c.name)?.[1]).filter((x): x is string => !!x).map(Number);
  const rest = added.filter((c) => !/^Zauberplätze \d\. Grad$/.test(c.name)).map((c) => c.name);
  const slots = grades.length ? [grades.length === 1 ? `Zauberplätze ${grades[0]}. Grad` : `Zauberplätze ${Math.min(...grades)}.–${Math.max(...grades)}. Grad`] : [];
  return [...slots, ...rest].join(', ');
}

/**
 * Vorschau und Plan für eingefügte Klassen und Unterklassen. `now` = neuer Zeitstempel geänderter Seiten. Rein.
 */
export function planClassRepair(pages: readonly Page[], now: number): PasteRefreshItem[] {
  const out: PasteRefreshItem[] = [];
  for (const p of pages) {
    if (!alive(p) || isSrdPage(p)) continue;
    const head = ruleOf(p);
    if (!head || (head.rule.variant !== 'subclass' && head.rule.variant !== 'class')) continue;
    const lv = levelsOf(p);
    if (!lv || !lv.levels.columns.some((c) => c.id.startsWith('paste-c-'))) continue;
    const children = pages.filter((c) => c.parentId === p.id && alive(c)).sort((a, b) => a.order - b.order);

    // 1. Stufen-Block: Spalten der Zaubertabelle ergänzen (nur, wenn noch keine Spalte zum Zauberwirken da ist).
    let levels = lv.levels;
    let grew = false;
    let tablePage: Page | null = null;
    for (const src of [p, ...children]) {
      if (spellTableIn(src)) {
        tablePage = src;
        break;
      }
    }
    if (tablePage && !hasSpellColumns(levels)) {
      const hints: PasteHint[] = [];
      const spell = levelsFrom(p.id, spellTableIn(tablePage)!, [], hints);
      const taken = new Set(levels.columns.map((c) => c.id));
      const fresh = spell.columns.filter((c) => !taken.has(c.id));
      if (fresh.length && hasSpellColumns(spell)) {
        const merged = mergeLevels(levels, { ...spell, columns: fresh });
        levels = { ...levels, columns: merged.columns, rows: merged.rows, first: Math.min(levels.first, merged.first) };
        const page = replaceInlineBlockInPage(p, lv.id, { kind: 'levels', id: lv.id, levels });
        if (page) {
          out.push({ pageId: p.id, title: p.title, page: { ...page, updatedAt: now }, added: { choices: [], effects: [], extended: [`Stufen-Block: ${columnsText(fresh)}`] }, suspicious: [] });
          grew = true;
        } else levels = lv.levels;
      }
    }
    if (!hasSpellColumns(levels)) continue;

    // 2. Merkmal „Spellcasting“: Wahlen nach den Spalten (nur fehlende Kennungen).
    const cast = children.find((c) => SPELLCASTING_PART.test(c.title.trim())) ?? (tablePage && tablePage !== p ? tablePage : null);
    if (!cast) continue;
    const block = ruleOf(cast);
    // Nur der vom Einfüge-Import angelegte Baustein (`<Seite>-rule`), nie ein von Hand eingefügter.
    if (!block || block.rule.variant !== 'feature' || block.id !== `${cast.id}-rule`) continue;
    const choices = spellChoices(levels, textOf(cast), { pages }, [], block.rule.levels[0] ?? null);
    if (!choices.length) continue;
    const merged = mergeRuleAdditive(block.rule, { ...block.rule, choices, effects: [] });
    if (!merged) continue;
    const page = replaceInlineBlockInPage(cast, block.id, { kind: 'rule', id: block.id, rule: merged.rule });
    if (!page) continue;
    out.push({ pageId: cast.id, title: `${p.title} › ${cast.title}`, page: { ...page, updatedAt: now }, added: merged.added, suspicious: [], ...(grew ? { needs: p.id } : {}) });
  }
  return out;
}

/**
 * Merkmal-Baustein rein additiv ergänzen – nur Wahlen (neue Kennungen), Nutzungen (nur wenn das Merkmal noch keine
 * hat; Kennung aus dem Namen statt der Teil-Nummer) und Aktionen (eine vorhandene Aktion gleicher Art bekommt nur
 * fehlende Angaben: Nutzung, Heilwirkung). Alles andere bleibt, wie es ist. null = nichts zu tun.
 */
export function mergeFeatureAdditive(old: FeatureRule, fresh: FeatureRule, name: string): RuleMerge | null {
  const rule: FeatureRule = { ...old, choices: [...old.choices], effects: old.effects.map((e) => ({ ...e })) };
  const added: RuleMerge['added'] = { choices: [], effects: [], extended: [] };
  for (const c of fresh.choices) {
    if (rule.choices.some((x) => x.id === c.id)) continue;
    rule.choices.push(c);
    added.choices.push(c);
  }
  const rename = new Map<string, string>();
  const slug = srdNameSlug(name) || 'nutzung';
  if (!rule.effects.some((e) => e.t === 'uses')) {
    for (const e of fresh.effects) {
      if (e.t !== 'uses') continue;
      const id = /^u\d+[a-z]?$/.test(e.id) ? (rename.get(e.id) ?? slug) : e.id;
      rename.set(e.id, id);
      const eff: Effect = { ...e, id };
      rule.effects.push(eff);
      added.effects.push(eff);
    }
  }
  const usesIds = new Set(rule.effects.flatMap((e) => (e.t === 'uses' ? [e.id] : [])));
  for (const e of fresh.effects) {
    if (e.t !== 'action') continue;
    const uses = e.uses ? (rename.get(e.uses) ?? e.uses) : undefined;
    const same = rule.effects.find((x): x is Extract<Effect, { t: 'action' }> => x.t === 'action' && x.activation === e.activation);
    if (same) {
      if (!same.uses && uses && usesIds.has(uses)) {
        same.uses = uses;
        added.extended.push('Aktion: Nutzung');
      }
      if (!same.heal && e.heal) {
        same.heal = e.heal;
        added.extended.push('Aktion: Heilen');
      }
      continue;
    }
    if (rule.effects.some((x) => x.t === 'action')) continue;
    const eff: Effect = { ...e, ...(uses && usesIds.has(uses) ? { uses } : {}) };
    if (!(uses && usesIds.has(uses))) delete (eff as { uses?: string }).uses;
    rule.effects.push(eff);
    added.effects.push(eff);
  }
  if (!added.choices.length && !added.effects.length && !added.extended.length) return null;
  return { rule, added };
}

/**
 * Merkmale eingefügter Klassen und Unterklassen neu lesen (alle Merkmale zusammen, damit Bezüge zwischen ihnen
 * aufgehen: Manöver, Würfelvorrat, Heilvorrat „1 + Stufe“). Rein additiv über mergeFeatureAdditive.
 */
export function planFeatureRepair(pages: readonly Page[], now: number): PasteRefreshItem[] {
  const out: PasteRefreshItem[] = [];
  for (const p of pages) {
    if (!alive(p) || isSrdPage(p)) continue;
    const head = ruleOf(p);
    if (!head || (head.rule.variant !== 'subclass' && head.rule.variant !== 'class')) continue;
    const lv = levelsOf(p);
    if (!lv || !lv.levels.columns.some((c) => c.id.startsWith('paste-c-'))) continue;
    const feats = pages
      .filter((c) => c.parentId === p.id && alive(c))
      .map((c) => ({ page: c, block: ruleOf(c) }))
      .filter((x): x is { page: Page; block: RuleBlockData & { rule: FeatureRule } } => x.block !== null && x.block.rule.variant === 'feature')
      .sort((a, b) => (a.block.rule.levels[0] ?? 0) - (b.block.rule.levels[0] ?? 0) || a.page.order - b.page.order);
    if (!feats.length) continue;
    const parts: PastePart[] = feats.map((f) => ({ name: f.page.title, level: f.block.rule.levels[0] ?? null, style: 'heading', blocks: docToPasteBlocks(f.page.content.content ?? []) }));
    const text = parts.flatMap((x) => x.blocks.flatMap(blockTexts)).join(' ');
    const entry: PasteEntry = { key: 'e0', kind: 'subclass', kindSure: 'sure', title: p.title, lang: detectLanguage(text).lang, blocks: [], intro: [], parts, parentName: null, hints: [] };
    const inf = inferRules(entry, pages);
    feats.forEach((f, i) => {
      const fresh = inf.parts.find((x) => x.part === i)?.rule.rule;
      if (!fresh || fresh.variant !== 'feature') return;
      // Gelesen werden alle Merkmale (Bezüge), geändert nur vom Einfüge-Import angelegte Bausteine.
      if (f.block.id !== `${f.page.id}-rule`) return;
      const merged = mergeFeatureAdditive(f.block.rule, fresh, f.page.title);
      if (!merged) return;
      const page = replaceInlineBlockInPage(f.page, f.block.id, { kind: 'rule', id: f.block.id, rule: merged.rule });
      if (page) out.push({ pageId: f.page.id, title: `${p.title} › ${f.page.title}`, page: { ...page, updatedAt: now }, added: merged.added, suspicious: [] });
    });
  }
  return out;
}

/** Kopf-Baustein der Seite (erster Regelbaustein mit Kopf-Variante, Text oder Reiter). */
function headOf(p: Page): RuleBlockData | null {
  for (const b of blockSources({ ...p, blocks: [] })) {
    if (b.kind !== 'rule') continue;
    const d = reviveRuleBlockData(b);
    if (d && isHeadVariant(d.rule.variant)) return d;
  }
  return null;
}

/** Vom Einfüge-Import angelegt? Dessen Regelbaustein heißt `<Seite>-rule`; SRD-Seiten zählen nie. */
const isPasted = (p: Page, block: RuleBlockData): boolean => alive(p) && !isSrdPage(p) && p.area !== null && RULES_AREAS.includes(p.area) && block.id === `${p.id}-rule`;

/**
 * Eingefügte Hintergründe und Klassen: was das Regelpaket aus dem Seitentext ergänzt (Talent aus der Zeile
 * „Talent: …“, Startausrüstung „(A) … (B) …“), kommt fest in den Baustein – genau wie „Aus dem Text … – Übernehmen“
 * im Formular. Nur leere Angaben werden gefüllt (Talent fehlt oder nur die Klasse der Zauberliste; keine Ausrüstung).
 */
export function planTextRepair(pages: readonly Page[], now: number): PasteRefreshItem[] {
  const heads = pages.flatMap((p) => {
    const h = headOf(p);
    return h && (h.rule.variant === 'background' || h.rule.variant === 'class') && isPasted(p, h) ? [{ p, h }] : [];
  });
  if (!heads.length) return [];
  const packed = new Map(buildRulesPackage(pages, { now: 0, texts: false }).index.pages.map((rp) => [rp.id, rp]));
  const titleOf = (id: string): string | undefined => pages.find((x) => x.id === id)?.title;
  const out: PasteRefreshItem[] = [];
  for (const { p, h } of heads) {
    const add = textCompletion(h.rule, h.id, packed.get(p.id));
    if (!add) continue;
    let rule: RuleBlock = h.rule;
    const extended: string[] = [];
    if (add.feat && rule.variant === 'background') {
      rule = { ...rule, feat: add.feat };
      extended.push(`Talent: ${titleOf(add.feat.page) ?? '?'}${add.feat.param ? ` (Zauberliste ${titleOf(add.feat.param) ?? '?'})` : ''}`);
    }
    if (add.equipment && (rule.variant === 'background' || rule.variant === 'class')) {
      rule = { ...rule, equipment: add.equipment };
      extended.push(`Startausrüstung: ${add.equipment.map((o) => equipLabel(o, titleOf)).join(' oder ')}`);
      const loose = [...new Set(add.equipment.flatMap((o) => o.items.filter((it) => !it.page).map((it) => it.name)))];
      if (loose.length) extended.push(`ohne Gegenstandsseite (bleibt Name): ${loose.join(', ')}`);
    }
    if (!extended.length) continue;
    const page = replaceInlineBlockInPage(p, h.id, { kind: 'rule', id: h.id, rule });
    if (page) out.push({ pageId: p.id, title: p.title, page: { ...page, updatedAt: now }, added: { choices: [], effects: [], extended }, suspicious: [] });
  }
  return out;
}

/**
 * Eingefügte Unterklassen ohne Stufen-Block (erster Einfüge-Stand): ein Block wie beim heutigen Einfügen – Spalte
 * „Merkmale“ mit Verweisen auf die Merkmal-Unterseiten je Stufe – direkt hinter dem Regelbaustein. Die Rechnung ändert
 * sich dadurch nicht (die Merkmale gelten weiter über ihre eigenen Stufen); der Block ist der Ort für Zauberspalten.
 */
export function planSubclassLevelsRepair(pages: readonly Page[], now: number): PasteRefreshItem[] {
  const out: PasteRefreshItem[] = [];
  for (const p of pages) {
    const h = headOf(p);
    if (!h || h.rule.variant !== 'subclass' || !isPasted(p, h) || levelsOf(p)) continue;
    const top = p.content.content ?? [];
    const at = top.findIndex((n) => n.type === 'wwBlock' && (n.attrs?.['data'] as { id?: unknown } | undefined)?.id === h.id);
    const id = `${p.id}-levels`;
    if (at < 0 || blockSources({ ...p, blocks: [] }).some((b) => b.id === id)) continue;
    const byLevel = new Map<number, LevelLink[]>();
    pages
      .filter((c) => c.parentId === p.id && alive(c))
      .sort((a, b) => a.order - b.order)
      .forEach((c) => {
        const r = ruleOf(c);
        const level = r && r.rule.variant === 'feature' ? r.rule.levels[0] : undefined;
        if (level === undefined) return;
        byLevel.set(level, [...(byLevel.get(level) ?? []), { id: c.id, label: c.title }]);
      });
    if (!byLevel.size) continue;
    const col = { id: 'paste-c-merkmale', name: 'Merkmale', type: 'refs' as const };
    const rows: LevelRow[] = [...byLevel.entries()].sort((a, b) => a[0] - b[0]).map(([level, links]) => ({ level, cells: { [col.id]: links } }));
    const levels: Levels = { title: p.title, first: rows[0]!.level, last: 20, columns: [col], rows };
    const node: DocNode = { type: 'wwBlock', attrs: { data: { kind: 'levels', id, levels } } };
    const page: Page = { ...p, content: { ...p.content, content: [...top.slice(0, at + 1), node, ...top.slice(at + 1)] }, updatedAt: now };
    out.push({ pageId: p.id, title: p.title, page, added: { choices: [], effects: [], extended: [`Stufen-Block: Merkmale auf ${rows.length === 1 ? 'einer Stufe' : `${rows.length} Stufen`}`] }, suspicious: [] });
  }
  return out;
}

/** Gruppe einer Seite in der Vorschau – nach ihrem Regelbaustein. */
export type RepairGroup = 'Hintergründe' | 'Klassen und Unterklassen' | 'Talente' | 'Merkmale' | 'Weitere';
export const REPAIR_GROUPS: readonly RepairGroup[] = ['Hintergründe', 'Klassen und Unterklassen', 'Talente', 'Merkmale', 'Weitere'];

export function repairGroupOf(p: Page): RepairGroup {
  const v = ruleOf(p)?.rule.variant;
  return v === 'background' ? 'Hintergründe' : v === 'class' || v === 'subclass' ? 'Klassen und Unterklassen' : v === 'feat' ? 'Talente' : v === 'feature' ? 'Merkmale' : 'Weitere';
}

/**
 * Alles Nachbessern eingefügter Regeln in einem Lauf: Talente (pasteRefresh), Hintergründe/Klassen aus dem Text,
 * Stufen-Blöcke alter Unterklassen, Zaubertabellen, Merkmale. Jeder Schritt sieht den Stand nach den vorigen; eine
 * Seite kommt nur einmal vor (spätere Ergänzungen bauen auf früheren auf). `needs` = Seite, ohne deren Ergänzung
 * dieser Vorschlag nicht stimmt (Zauberwahl verweist auf neue Spalten der Unterklasse).
 */
export function planRulesRepair(pages: readonly Page[], now: number, opts: { removeSuspicious?: boolean } = {}): PasteRefreshItem[] {
  const steps: ((ps: readonly Page[], n: number) => PasteRefreshItem[])[] = [
    (ps, n) => planPasteRefresh(ps, n, opts),
    planTextRepair,
    planSubclassLevelsRepair,
    planClassRepair,
    planFeatureRepair,
  ];
  const out: PasteRefreshItem[] = [];
  const done = new Map<string, PasteRefreshItem>();
  let cur: readonly Page[] = pages;
  for (const step of steps) {
    const items = step(cur, now);
    for (const it of items) {
      const was = done.get(it.pageId);
      if (!was) {
        done.set(it.pageId, it);
        out.push(it);
        continue;
      }
      const both: PasteRefreshItem = {
        ...was,
        page: it.page,
        added: { choices: [...was.added.choices, ...it.added.choices], effects: [...was.added.effects, ...it.added.effects], extended: [...was.added.extended, ...it.added.extended] },
        suspicious: [...was.suspicious, ...it.suspicious],
        ...(was.needs ?? it.needs ? { needs: (was.needs ?? it.needs)! } : {}),
      };
      out[out.indexOf(was)] = both;
      done.set(it.pageId, both);
    }
    if (items.length) cur = cur.map((p) => done.get(p.id)?.page ?? p);
  }
  // Abhängigkeit auf die eigene Seite ergibt keinen Sinn (dieselbe Seite, ein Vorschlag).
  return out.map((it) => (it.needs === it.pageId || (it.needs && !done.has(it.needs)) ? (({ needs: _n, ...rest }) => rest)(it) : it));
}

/** Nur die angehakten Vorschläge – ohne die, deren `needs` abgewählt ist. */
export function pickRepairItems(items: readonly PasteRefreshItem[], skipped: ReadonlySet<string>): PasteRefreshItem[] {
  const off = new Set(skipped);
  let grew = true;
  while (grew) {
    grew = false;
    for (const it of items) if (!off.has(it.pageId) && it.needs && off.has(it.needs)) off.add(it.pageId), (grew = true);
  }
  return items.filter((it) => !off.has(it.pageId));
}

const sameDoc = (a: Page, b: Page): boolean => JSON.stringify([a.content, a.tabs]) === JSON.stringify([b.content, b.tabs]);

/**
 * Zurücknehmen: jede Seite, die noch genau dem Stand nach dem Nachbessern entspricht, bekommt ihren Stand davor
 * (Text und Reiter) zurück. Seiten, die seither geändert wurden, bleiben, wie sie sind, und werden gezählt. Rein.
 */
export function undoRulesRepair(before: readonly Page[], applied: readonly Page[], get: (id: string) => Page | undefined, now: number): { pages: Page[]; kept: number } {
  const pages: Page[] = [];
  let kept = 0;
  for (const old of before) {
    const cur = get(old.id);
    const done = applied.find((x) => x.id === old.id);
    if (!cur || !done) continue;
    if (!sameDoc(cur, done)) {
      kept++;
      continue;
    }
    pages.push({ ...cur, content: old.content, tabs: old.tabs, updatedAt: now });
  }
  return { pages, kept };
}
