// E1 „Eingefügte Regeln nachbessern“: Hintergründe bekommen Talent und Startausrüstung fest in den Baustein, alte
// Unterklassen ohne Stufen-Block bekommen einen, Auswahl je Seite und Zurücknehmen. Alle Namen und Sätze erfunden.
import { describe, expect, it } from 'vitest';
import type { Levels } from './levels';
import { newPage } from './pages';
import { pickRepairItems, planRulesRepair, planSubclassLevelsRepair, planTextRepair, repairGroupOf, undoRulesRepair } from './pasteRepair';
import { emptyRule, type RuleBlock } from './ruleBlocks';
import { srdFieldId } from './srdFormat';
import type { DocNode, Page, ShelfArea } from './types';

const text = (t: string, marks?: string[]): DocNode => (marks ? { type: 'text', text: t, marks: marks.map((type) => ({ type })) } : { type: 'text', text: t });
const para = (...c: DocNode[]): DocNode => ({ type: 'paragraph', content: c });
const doc = (...c: DocNode[]): DocNode => ({ type: 'doc', content: c });
const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
const statsNode = (id: string, key: string, name: string, value: string): DocNode => ({
  type: 'wwBlock',
  attrs: { data: { kind: 'stats', id, stats: { title: '', def: null, fields: [{ id: srdFieldId(key), name, type: 'text' }], values: { [srdFieldId(key)]: value } } } },
});
const cell = (type: 'tableHeader' | 'tableCell', t: string): DocNode => ({ type, content: [para(text(t))] });
const table = (head: string[], rows: string[][]): DocNode => ({
  type: 'table',
  content: [{ type: 'tableRow', content: head.map((h) => cell('tableHeader', h)) }, ...rows.map((r) => ({ type: 'tableRow', content: r.map((x) => cell('tableCell', x)) }))],
});

let order = 0;
const pg = (id: string, title: string, parentId: string | null, area: ShelfArea, content: DocNode, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId, order: order++, now: 1, title, area }), content, ...extra });

const bgRule = (extra: Partial<RuleBlock> = {}): RuleBlock => ({ ...emptyRule('background'), abilities: ['str', 'wis', 'cha'], ...extra }) as RuleBlock;
const featRule = (extra: Partial<RuleBlock> = { category: 'origin', effects: [{ t: 'hpPerLevel', amount: 2 }] } as Partial<RuleBlock>): RuleBlock => ({ ...emptyRule('feat'), ...extra }) as RuleBlock;
const featureRule = (level: number): RuleBlock => ({ variant: 'feature', levels: [level], effects: [], choices: [] }) as RuleBlock;
const EQUIP = 'Choose A or B: (A) Rope, 2 Pouches, Fishing Net, 12 GP; or (B) 50 GP';
const talentLine = (name: string): DocNode => para(text('Talent: ', ['bold']), text(name));

/** Erfundene Kampagne: eingefügter Hintergrund „Flussfischer“, Talent „Steinblut“ (später eingefügt), alte Unterklasse „Runenklinge“. */
function world(more: Page[] = []): Page[] {
  order = 0;
  return [
    pg('r', 'Regelwerk', null, 'rules', doc()),
    pg('cls-k', 'Kämpfer', 'r', 'rules', doc(ruleNode('cls-k-rule', { ...emptyRule('class'), hitDie: 10, subclassLevel: 3 } as RuleBlock)), { aliases: ['Fighter'] }),
    pg('cls-m', 'Magier', 'r', 'rules', doc(ruleNode('cls-m-rule', { ...emptyRule('class'), hitDie: 6, spellcasting: 'int' } as RuleBlock)), { aliases: ['Wizard'] }),
    pg('bg', 'Flussfischer', 'r', 'rules', doc(ruleNode('bg-rule', bgRule()), statsNode('bg-stats', 'starting-equipment', 'Ausrüstung', EQUIP), talentLine('Steinblut'), para(text('Wer am Fluss lebt.')))),
    pg('ft', 'Steinblut', 'r', 'rules', doc(ruleNode('ft-rule', featRule()), para(text('Erfundenes Talent.')))),
    pg('sub', 'Runenklinge', 'cls-k', 'rules', doc(ruleNode('sub-rule', emptyRule('subclass')), para(text('Erfundene Unterklasse.')))),
    pg('f-a', 'Runenblick', 'sub', 'rules', doc(ruleNode('f-a-rule', featureRule(3)), para(text('Du siehst Runen.')))),
    pg('f-b', 'Runensturm', 'sub', 'rules', doc(ruleNode('f-b-rule', featureRule(7)), para(text('Runen wirbeln.')))),
    pg('f-c', 'Runenwacht', 'sub', 'rules', doc(ruleNode('f-c-rule', featureRule(3)), para(text('Runen wachen.')))),
    pg('ge', 'Gegenstände', null, 'items', doc()),
    pg('i-seil', 'Seil', 'ge', 'items', doc(statsNode('i-seil-s', 'weight', 'Gewicht', '2,5 kg')), { aliases: ['Rope'] }),
    pg('i-beu', 'Beutel', 'ge', 'items', doc(statsNode('i-beu-s', 'weight', 'Gewicht', '0,5 kg')), { aliases: ['Pouch'] }),
    ...more,
  ];
}

const apply = (pages: Page[], items = planRulesRepair(pages, 9)): Page[] => pages.map((p) => items.find((i) => i.pageId === p.id)?.page ?? p);
const blocksIn = (p: Page) => (p.content.content ?? []).flatMap((n) => (n.type === 'wwBlock' ? [n.attrs?.['data'] as { kind: string; id: string; rule?: RuleBlock; levels?: Levels }] : []));
const ruleOf = (p: Page): RuleBlock => blocksIn(p).find((b) => b.kind === 'rule')!.rule!;
const textOnly = (p: Page): string => JSON.stringify((p.content.content ?? []).filter((n) => n.type !== 'wwBlock'));
const byId = (pages: readonly Page[], id: string): Page => pages.find((p) => p.id === id)!;

describe('Hintergrund: Talent und Startausrüstung fest in den Baustein', () => {
  it('Talent aus der Zeile „Talent:“ und A/B aus dem Wert; Text gleich; zweiter Lauf leer', () => {
    const pages = world();
    const items = planTextRepair(pages, 9);
    expect(items.map((i) => i.pageId)).toEqual(['bg']);
    const after = apply(pages);
    const rule = ruleOf(byId(after, 'bg'));
    expect(rule.variant === 'background' && rule.feat).toEqual({ page: 'ft' });
    const eq = rule.variant === 'background' ? rule.equipment : [];
    expect(eq.map((o) => [o.id, o.items.map((i) => `${i.qty}×${i.page ?? i.name}`), o.gold])).toEqual([
      ['A', ['1×i-seil', '2×i-beu', '1×Fishing Net'], 12],
      ['B', [], 50],
    ]);
    expect(items[0]!.added.extended.some((x) => x.includes('Fishing Net') && x.startsWith('ohne Gegenstandsseite'))).toBe(true);
    expect(textOnly(byId(after, 'bg'))).toBe(textOnly(byId(pages, 'bg')));
    expect(blocksIn(byId(after, 'bg')).find((b) => b.kind === 'stats')).toEqual(blocksIn(byId(pages, 'bg')).find((b) => b.kind === 'stats'));
    expect(planRulesRepair(after, 10)).toEqual([]);
  });

  it('gesetztes Talent und gepflegte Ausrüstung bleiben; nichts zu tun', () => {
    const own = bgRule({ feat: { page: 'cls-k' }, equipment: [{ id: 'A', items: [], gold: 7 }] });
    const pages = world().map((p) => (p.id === 'bg' ? { ...p, content: doc(ruleNode('bg-rule', own), ...(p.content.content ?? []).slice(1)) } : p));
    expect(planTextRepair(pages, 9)).toEqual([]);
  });

  it('zwei Talente gleichen Namens: Talent bleibt leer, Ausrüstung kommt', () => {
    const pages = world([pg('ft2', 'Steinblut', 'r', 'rules', doc(ruleNode('ft2-rule', featRule())))]);
    const rule = ruleOf(byId(apply(pages), 'bg'));
    expect(rule.variant === 'background' && rule.feat).toBe(null);
    expect(rule.variant === 'background' && rule.equipment.length).toBe(2);
  });

  it('von Hand eingefügter Baustein (eigene Kennung), SRD-Seite, Papierkorb und Vorlage bleiben unberührt', () => {
    const base = world();
    const bg = byId(base, 'bg');
    const variants: Page[] = [
      { ...bg, id: 'hand', content: doc(ruleNode('x7k2', bgRule()), ...(bg.content.content ?? []).slice(1)) },
      { ...bg, id: 'srd521-bg-x', content: doc(ruleNode('srd521-bg-x-rule', bgRule()), ...(bg.content.content ?? []).slice(1)), origin: { source: 'srd-5.2.1', id: 'x', hash: 'h' } },
      { ...bg, id: 'weg', content: doc(ruleNode('weg-rule', bgRule()), ...(bg.content.content ?? []).slice(1)), deletedAt: 5 },
      { ...bg, id: 'vorl', content: doc(ruleNode('vorl-rule', bgRule()), ...(bg.content.content ?? []).slice(1)), isTemplate: true },
    ];
    const pages = [...base.filter((p) => p.id !== 'bg'), ...variants];
    expect(planRulesRepair(pages, 9).map((i) => i.pageId).filter((id) => variants.some((v) => v.id === id))).toEqual([]);
  });
});

describe('Alte Unterklasse ohne Stufen-Block', () => {
  it('bekommt den Block „Merkmale“ hinter dem Regelbaustein; Text gleich; zweiter Lauf leer', () => {
    const pages = world();
    const items = planSubclassLevelsRepair(pages, 9);
    expect(items.map((i) => [i.pageId, i.added.extended])).toEqual([['sub', ['Stufen-Block: Merkmale auf 2 Stufen']]]);
    const after = apply(pages);
    const sub = byId(after, 'sub');
    expect((sub.content.content ?? []).map((n) => (n.type === 'wwBlock' ? (n.attrs?.['data'] as { kind: string }).kind : n.type))).toEqual(['rule', 'levels', 'paragraph']);
    const lv = blocksIn(sub).find((b) => b.kind === 'levels')!;
    expect(lv.id).toBe('sub-levels');
    expect(lv.levels!.rows).toEqual([
      { level: 3, cells: { 'paste-c-merkmale': [{ id: 'f-a', label: 'Runenblick' }, { id: 'f-c', label: 'Runenwacht' }] } },
      { level: 7, cells: { 'paste-c-merkmale': [{ id: 'f-b', label: 'Runensturm' }] } },
    ]);
    expect(textOnly(sub)).toBe(textOnly(byId(pages, 'sub')));
    expect(repairGroupOf(sub)).toBe('Klassen und Unterklassen');
    expect(planRulesRepair(after, 10)).toEqual([]);
  });

  it('mit Zaubertabelle im Merkmal: Block, Plätze und Zauberwahl in einem Lauf; Zauberwahl hängt an der Unterklasse', () => {
    const cast = pg('f-z', 'Spellcasting', 'sub', 'rules', doc(
      ruleNode('f-z-rule', featureRule(3)),
      para(text('You know two cantrips of your choice from the Wizard spell list.')),
      para(text('Intelligence is your spellcasting ability for these spells.')),
      table(['Fighter Level', 'Prepared Spells', '1', '2'], [['3', '2', '2', '—'], ['7', '4', '3', '2']]),
    ));
    const pages = world([cast]);
    const items = planRulesRepair(pages, 9);
    const sub = items.find((i) => i.pageId === 'sub')!;
    expect(sub.added.extended).toEqual(['Stufen-Block: Merkmale auf 2 Stufen', 'Stufen-Block: Zauberplätze 1.–2. Grad, Vorbereitete Zauber']);
    const z = items.find((i) => i.pageId === 'f-z')!;
    expect(z.needs).toBe('sub');
    expect(z.added.choices.map((c) => c.id)).toEqual(['cantrips', 'spells']);
    // Unterklasse abgewählt: die Zauberwahl fällt mit weg (sie verweist auf deren neue Spalte).
    expect(pickRepairItems(items, new Set(['sub'])).map((i) => i.pageId)).not.toContain('f-z');
    expect(pickRepairItems(items, new Set(['f-z'])).map((i) => i.pageId)).toContain('sub');
    const after = apply(pages, items);
    expect(textOnly(byId(after, 'f-z'))).toBe(textOnly(cast));
    expect(planRulesRepair(after, 10)).toEqual([]);
  });

  it('Unterklasse mit Block bleibt; von Hand eingefügte Unterklasse bleibt', () => {
    const pages = world().map((p) => (p.id === 'sub' ? { ...p, content: doc(ruleNode('eigen', emptyRule('subclass')), para(text('x'))) } : p));
    expect(planSubclassLevelsRepair(pages, 9)).toEqual([]);
  });
});

describe('Zurücknehmen', () => {
  it('stellt unveränderte Seiten her, seither geänderte bleiben und werden gezählt', () => {
    const pages = world();
    const items = planRulesRepair(pages, 9);
    const after = apply(pages, items);
    const edited = after.map((p) => (p.id === 'bg' ? { ...p, content: doc(...(p.content.content ?? []), para(text('Neu geschrieben.'))) } : p));
    const get = (id: string) => edited.find((p) => p.id === id);
    const before = items.map((i) => byId(pages, i.pageId));
    const r = undoRulesRepair(before, items.map((i) => i.page), get, 20);
    expect(r.kept).toBe(1);
    expect(r.pages.map((p) => p.id)).toEqual(items.map((i) => i.pageId).filter((id) => id !== 'bg'));
    for (const p of r.pages) expect(p.content).toEqual(byId(pages, p.id).content);
    expect(r.pages.every((p) => p.updatedAt === 20)).toBe(true);
  });
});
