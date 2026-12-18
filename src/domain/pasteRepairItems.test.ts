/** „Eingefügte Regeln nachbessern“ für Gegenstände – erfundene Gegenstände im Aufbau eingefügter Seiten. */
import { describe, expect, it } from 'vitest';
import { pasteBlocksToDoc } from './pastePages';
import { planItemRepair, planRulesRepair, repairGroupOf } from './pasteRepair';
import { reviveRuleBlockData, type Effect, type RuleBlock } from './ruleBlocks';
import type { PasteBlock } from './pasteTypes';
import { newPage } from './pages';
import type { DocNode, Page } from './types';

const P = (text: string): PasteBlock => ({ type: 'p', c: [{ text }] });
const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
const item = (effects: Effect[]): RuleBlock => ({ variant: 'item', needs: 'equipped', base: null, choices: [], effects });
const statsNode = (id: string): DocNode => ({
  type: 'wwBlock',
  attrs: { data: { id: `${id}-stats`, kind: 'stats', stats: { title: '', def: null, fields: [], values: { 'srd521-f-item-category': 'Wundersamer Gegenstand', 'srd521-f-attunement': 'Nein' } } } },
});

const COLD = P('While wearing this circlet, you have Resistance to Cold damage.');
const TELE = P('While wearing this circlet, you have telepathy with a range of 30 feet.');
const RESIST: Effect = { t: 'resist', damage: ['cold'] };
const TELEPATHY: Effect = { t: 'sense', sense: 'telepathy', meters: 9 };

function itemPage(id: string, head: DocNode[], body: PasteBlock[], extra: Partial<Page> = {}): Page {
  const p = newPage({ id, parentId: null, order: 0, now: 1, title: 'Reif der Nebelkrähe', area: 'items' });
  return { ...p, content: { type: 'doc', content: [...head, ...pasteBlocksToDoc(body)] }, ...extra };
}

const ruleOf = (p: Page): RuleBlock => {
  const n = (p.content.content ?? []).find((x) => x.type === 'wwBlock' && (x.attrs?.['data'] as { kind?: unknown } | undefined)?.kind === 'rule');
  const d = reviveRuleBlockData(n?.attrs?.['data']);
  if (!d) throw new Error('Baustein fehlt');
  return d.rule;
};

describe('planItemRepair (älterer eingefügter Gegenstand-Baustein)', () => {
  it('unveränderter Baustein bekommt das neu erkannte Muster; Text bleibt; zweiter Lauf findet nichts', () => {
    const page = itemPage('g1', [statsNode('g1'), ruleNode('g1-rule', item([RESIST]))], [COLD, TELE]);
    const plan = planRulesRepair([page], 7).filter((x) => x.pageId === 'g1');
    expect(plan).toHaveLength(1);
    expect(plan[0]!.added.effects).toEqual([TELEPATHY]);
    expect(ruleOf(plan[0]!.page)).toEqual(item([RESIST, TELEPATHY]));
    expect(repairGroupOf(plan[0]!.page)).toBe('Gegenstände');
    // Nur der Baustein ändert sich.
    expect(plan[0]!.page.content.content!.filter((n) => n.type !== 'wwBlock')).toEqual(page.content.content!.filter((n) => n.type !== 'wwBlock'));
    expect(plan[0]!.page.updatedAt).toBe(7);
    expect(planRulesRepair([plan[0]!.page], 8)).toEqual([]);
  });

  it('vom Spielleiter entfernte Wirkung kommt nicht zurück (nur neue Muster)', () => {
    const page = itemPage('g2', [statsNode('g2'), ruleNode('g2-rule', item([]))], [COLD, TELE]);
    const plan = planItemRepair([page], 7);
    expect(plan).toHaveLength(1);
    expect(ruleOf(plan[0]!.page).effects).toEqual([TELEPATHY]);
  });

  it('geänderter oder eigener Baustein, eigene Kennung, SRD, Papierkorb: nichts', () => {
    const changed = itemPage('g3', [statsNode('g3'), ruleNode('g3-rule', item([{ t: 'resist', damage: ['fire'] }]))], [COLD, TELE]);
    const added = itemPage('g4', [statsNode('g4'), ruleNode('g4-rule', item([RESIST, { t: 'note', text: 'Hausregel' }]))], [COLD, TELE]);
    const own = itemPage('g5', [statsNode('g5'), ruleNode('mein-baustein', item([RESIST]))], [COLD, TELE]);
    const srd = itemPage('srd521-g6', [statsNode('srd521-g6'), ruleNode('srd521-g6-rule', item([RESIST]))], [COLD, TELE]);
    const trash = itemPage('g7', [statsNode('g7'), ruleNode('g7-rule', item([RESIST]))], [COLD, TELE], { deletedAt: 3 });
    expect(planRulesRepair([changed, added, own, srd, trash], 7)).toEqual([]);
  });

  it('Geheimnisse werden nicht gelesen', () => {
    const secret: DocNode = { type: 'secret', content: pasteBlocksToDoc([TELE]) };
    const page = itemPage('g8', [statsNode('g8'), ruleNode('g8-rule', item([RESIST]))], [COLD]);
    const withSecret: Page = { ...page, content: { ...page.content, content: [...page.content.content!, secret] } };
    expect(planRulesRepair([withSecret], 7)).toEqual([]);
  });
});

describe('planItemRefresh: Vorschau', () => {
  it('neuer Baustein nennt Bedingung und Wirkungen; ohne Text aus Geheimnissen', () => {
    const secret: DocNode = { type: 'secret', content: pasteBlocksToDoc([TELE]) };
    const page = itemPage('g9', [statsNode('g9')], [COLD]);
    const withSecret: Page = { ...page, content: { ...page.content, content: [...page.content.content!, secret] } };
    const plan = planRulesRepair([withSecret], 7);
    expect(plan).toHaveLength(1);
    expect(plan[0]!.added.extended).toEqual(['Neuer Gegenstand-Baustein (wirkt: angelegt)']);
    expect(plan[0]!.added.effects).toEqual([RESIST]);
    expect(planRulesRepair([plan[0]!.page], 8)).toEqual([]);
  });
});
