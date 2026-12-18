/**
 * Nachbessern: eingefügte Merkmale bekommen Rettungswurf-SG und Werte aus der Klassentabelle dazu – rein ergänzend,
 * idempotent, von Hand Gesetztes bleibt. Erfundene Seiten und eigene Sätze.
 */
import { describe, expect, it } from 'vitest';
import type { Levels } from './levels';
import { newPage } from './pages';
import { pasteBlocksToDoc } from './pastePages';
import { planRulesRepair } from './pasteRepair';
import type { PasteBlock } from './pasteTypes';
import { emptyRule, reviveRuleBlockData, type FeatureRule, type RuleBlock } from './ruleBlocks';
import type { DocNode, Page, ShelfArea } from './types';

const P = (text: string): PasteBlock => ({ type: 'p', c: [{ text }] });
const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
const levelsNode = (id: string, levels: Levels): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'levels', id, levels } } });
const feature = (effects: FeatureRule['effects'], level = 3): FeatureRule => ({ variant: 'feature', levels: [level], choices: [], effects });
let order = 0;
const pg = (id: string, title: string, parentId: string | null, area: ShelfArea, content: DocNode[]): Page => ({ ...newPage({ id, parentId, order: order++, now: 1, title, area }), content: { type: 'doc', content } });
const ruleOf = (p: Page): RuleBlock => {
  const d = reviveRuleBlockData((p.content.content ?? []).find((x) => x.type === 'wwBlock')?.attrs?.['data']);
  if (!d) throw new Error('Baustein fehlt');
  return d.rule;
};

function world(): Page[] {
  order = 0;
  const clsLevels: Levels = { title: 'Mönch', first: 1, last: 20, columns: [{ id: 'srd521-c-martial-arts', name: 'Kampfkünste', type: 'text' }], rows: [{ level: 1, cells: { 'srd521-c-martial-arts': '1W6' } }] };
  const subLevels: Levels = { title: 'Weg der Asche', first: 3, last: 20, columns: [{ id: 'paste-c-merkmale', name: 'Merkmale', type: 'refs' }], rows: [] };
  const f = (id: string, title: string, rule: FeatureRule, body: PasteBlock[]) => pg(id, title, 'sub', 'rules', [ruleNode(`${id}-rule`, rule), ...pasteBlocksToDoc(body)]);
  return [
    pg('r', 'Regelwerk', null, 'rules', []),
    pg('cls', 'Mönch', 'r', 'rules', [ruleNode('cls-rule', { ...emptyRule('class'), hitDie: 8, subclassLevel: 3 } as RuleBlock), levelsNode('cls-levels', clsLevels)]),
    pg('sub', 'Weg der Asche', 'cls', 'rules', [ruleNode('sub-rule', emptyRule('subclass')), levelsNode('sub-levels', subLevels)]),
    f('f-palm', 'Ash Palm', feature([{ t: 'action', activation: 'action' }]), [
      P('As a Magic action, you strike a creature with ash. The struck foe rolls a Constitution saving throw against DC 8 plus your Wisdom modifier and Proficiency Bonus, or it takes damage equal to two rolls of your Martial Arts die.'),
    ]),
    // Von Hand schon ein SG gesetzt: bleibt, wie er ist.
    f('f-own', 'Cinder Gaze', feature([{ t: 'saveDc', ability: 'cha' }]), [P('A creature must make a Wisdom saving throw against your spell save DC.')]),
  ];
}

describe('Nachbessern: SG und Spaltenwerte', () => {
  it('ergänzt SG und Kampfkunst-Würfel, lässt Eigenes stehen, zweiter Lauf leer', () => {
    const pages = world();
    const plan = planRulesRepair(pages, 9);
    const palm = plan.find((i) => i.pageId === 'f-palm');
    expect(ruleOf(palm!.page).effects).toEqual([
      { t: 'action', activation: 'action' },
      { t: 'saveDc', ability: 'wis', save: 'con' },
      { t: 'columnValue', column: 'srd521-c-martial-arts', label: 'Kampfkünste' },
    ]);
    expect(plan.some((i) => i.pageId === 'f-own')).toBe(false);
    const after = pages.map((p) => plan.find((i) => i.pageId === p.id)?.page ?? p);
    expect(planRulesRepair(after, 10).filter((i) => i.pageId === 'f-palm')).toEqual([]);
  });
});
