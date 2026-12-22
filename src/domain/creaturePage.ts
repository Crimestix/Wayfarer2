/** Gelesene Wesen (creatureJson) → Seiten im Bestiarium, aufgebaut wie die Wesen aus dem SRD. Rein und deterministisch. */
import { blockSources } from './blocks';
import { CREATURE_SECTIONS, type CreatureDraft, type CreatureSection, type CreatureText } from './creatureJson';
import { dropDerived } from './formula';
import { cloneJson, newPage } from './pages';
import { pasteBlocksToDoc } from './pastePages';
import { srdFieldId, srdPageId, type SrdStructure } from './srdFormat';
import { srdStatField, srdStatLayout } from './srdImport';
import { ENTRY_MARKS, statblockNode } from './statblock';
import type { Ref } from './rooms';
import type { StatField, StatLayout, Stats, StatValue } from './stats';
import { orderAfterLast, sectionOf, type TreeIndex } from './tree';
import type { DocNode, Page } from './types';

/** Feldliste, nach der die Werte sortiert werden: die der Kampagne – oder, ohne Regelwerk, eine eigene Kopie. */
export interface CreatureForm {
  def: Ref | null;
  fields: StatField[];
  layout: StatLayout | null;
}

const FORM_KEY = 'srd521-fs-creature';

/** Feldliste „Wesen (5E)“ aus der Kampagne; null, wenn das Regelwerk nicht übernommen ist. */
export function creatureFormOf(pages: Iterable<Page>): CreatureForm | null {
  for (const p of pages) {
    if (p.deletedAt !== null) continue;
    for (const b of blockSources(p)) if (b.kind === 'stats' && b.stats.define && b.id === FORM_KEY) return { def: { page: p.id, key: b.id }, fields: cloneJson(b.stats.fields), layout: b.stats.layout ?? null };
  }
  return null;
}

/** Dieselbe Feldliste aus den mitgelieferten Regeldaten: jede Seite trägt ihre Felder dann selbst. */
export function creatureFormFrom(structure: SrdStructure): CreatureForm | null {
  const fs = structure.fieldSets.find((f) => f.id.endsWith(':creature'));
  return fs ? { def: null, fields: fs.fields.map(srdStatField), layout: fs.layout ? srdStatLayout(fs.layout) : null } : null;
}

const TITLES: Record<CreatureSection, string> = {
  traits: 'Merkmale', actions: 'Aktionen', bonusActions: 'Bonusaktionen', reactions: 'Reaktionen', legendary: 'Legendäre Aktionen',
  mythic: 'Mythische Aktionen', lair: 'Hortaktionen', regional: 'Regionale Effekte',
};

function textNodes(t: CreatureText, end: string): DocNode[] {
  const body = pasteBlocksToDoc(t.body);
  if (t.name === '') return body;
  const head: DocNode = { type: 'text', text: `${t.name}${end}`, marks: ENTRY_MARKS.map((m) => ({ ...m })) };
  const [first, ...rest] = body;
  if (first?.type !== 'paragraph') return [{ type: 'paragraph', content: [head] }, ...body];
  return [{ type: 'paragraph', content: [head, { type: 'text', text: ' ' }, ...(first.content ?? [])] }, ...rest];
}

/** Inhalt der Seite: Wertekasten mit Abschnitten, darunter Beschreibung und Zusätze. */
export function creatureContent(c: CreatureDraft, form: CreatureForm, pageId: string): DocNode {
  const values: Record<string, StatValue> = {};
  for (const [key, v] of Object.entries(c.values)) {
    const f = form.fields.find((x) => x.id === srdFieldId(key));
    if (!f) continue;
    if (f.type === 'pool') {
      if (typeof v === 'number') values[f.id] = { cur: v, max: v };
    } else values[f.id] = f.type === 'text' ? String(v) : v;
  }
  // Werte, die genau ihrer Rechnung entsprechen (Rettungswurf = Mod), bleiben leer und folgen so den Attributen.
  const stats: Stats = dropDerived({ title: '', def: form.def, fields: form.fields, values, ...(form.def === null && form.layout ? { layout: form.layout } : {}) }, form.fields);
  const block: DocNode = { type: 'wwBlock', attrs: { data: { id: `${pageId}-stats`, kind: 'stats', stats } } };
  const end = form.layout?.entryEnd ?? ':';
  const sections = CREATURE_SECTIONS.flatMap((s): DocNode[] => {
    const items = c.sections[s];
    if (!items?.length) return [];
    const title = form.layout?.sections.find((k) => k.key === s)?.title ?? TITLES[s];
    return [{ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: title }] }, ...items.flatMap((t) => textNodes(t, end))];
  });
  const nodes = [statblockNode(block, sections), ...pasteBlocksToDoc(c.notes), { type: 'paragraph' }];
  return { type: 'doc', content: nodes };
}

/** Neue Seiten im Bestiarium: unter der Gruppe ihres Typs („Drachen“), wenn es sie gibt, sonst ganz oben. */
export function planCreatures(list: readonly CreatureDraft[], form: CreatureForm, tree: TreeIndex, makeId: () => string, now: number): Page[] {
  const alive = (id: string): Page | undefined => {
    const p = tree.get(id);
    return p && p.deletedAt === null ? p : undefined;
  };
  const template = alive('srd521-template-creature');
  const nextOrder = new Map<string | null, number>();
  return list.map((c) => {
    const group = c.typeKey ? alive(srdPageId(`srd-5.2.1:group:creatures-${c.typeKey}`)) : undefined;
    const parentId = group && sectionOf(group) === 'bestiary' ? group.id : null;
    const order = nextOrder.get(parentId) ?? orderAfterLast(tree.children(parentId, 'bestiary'));
    nextOrder.set(parentId, order + 1);
    const id = makeId();
    return {
      ...newPage({ id, parentId, order, now, title: c.name, icon: template?.icon ?? 'skull', area: 'bestiary' }),
      kindIds: template?.isTemplate ? [template.id] : [],
      content: creatureContent(c, form, id),
    };
  });
}
