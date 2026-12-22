/**
 * Nachbessern mit den neuen Satzmustern (0.1.27): ergänzt Zustandsimmunität, Bewegung gleich Gehen, Telepathie und
 * gestaffelte Bewegung an eingefügten Merkmalen; Satzreste als Werkzeug-Übung („the …“) werden auf Wunsch ersetzt;
 * eine früher fälschlich dauerhaft gespeicherte Wirkung wird zum Hinweis. Erfundene Seiten.
 */
import { describe, expect, it } from 'vitest';
import type { Levels } from './levels';
import { newPage } from './pages';
import { pasteBlocksToDoc } from './pastePages';
import { planPasteRefresh } from './pasteRefresh';
import { mergeFeatureAdditive, planRulesRepair, planTemporaryNotes } from './pasteRepair';
import type { PasteBlock } from './pasteTypes';
import { emptyRule, reviveRuleBlockData, type FeatureRule, type RuleBlock } from './ruleBlocks';
import type { DocNode, Page, ShelfArea } from './types';

const P = (...c: (string | { text: string; b?: true })[]): PasteBlock => ({ type: 'p', c: c.map((x) => (typeof x === 'string' ? { text: x } : x)) });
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
  const levels: Levels = { title: 'Weg der Brandung', first: 3, last: 20, columns: [{ id: 'paste-c-merkmale', name: 'Merkmale', type: 'refs' }], rows: [] };
  const f = (id: string, title: string, rule: FeatureRule, body: PasteBlock[]) => pg(id, title, 'sub', 'rules', [ruleNode(`${id}-rule`, rule), ...pasteBlocksToDoc(body)]);
  return [
    pg('r', 'Regelwerk', null, 'rules', []),
    pg('cls', 'Kämpfer', 'r', 'rules', [ruleNode('cls-rule', { ...emptyRule('class'), hitDie: 10, subclassLevel: 3 } as RuleBlock)]),
    pg('sub', 'Weg der Brandung', 'cls', 'rules', [ruleNode('sub-rule', emptyRule('subclass')), levelsNode('sub-levels', levels)]),
    f('f-calm', 'Still Water', feature([]), [P('The tide stills your mind; you have Immunity to the Charmed and Frightened conditions.')]),
    f('f-sea', 'Sea Kin', feature([]), [P('You gain a Swim Speed equal to your Speed, and you can communicate telepathically with creatures you see within 30 feet.')]),
    f('f-run', 'Quick Current', feature([{ t: 'speed', mode: 'walk', meters: 3, op: 'add' }]), [P('Your Speed increases by 10 feet. It rises by another 5 feet at Fighter levels 7 and 15.')]),
    // Früher als Dauerwirkung gelesen: Flug 12 m (gilt nur zeitweise).
    f('f-wing', 'Foam Wings', feature([{ t: 'uses', id: 'u3', label: 'Foam Wings', count: 1, rest: 'long' }, { t: 'action', activation: 'bonus', uses: 'u3' }, { t: 'speed', mode: 'fly', meters: 12, op: 'set' }], 15), [
      P('As a Bonus Action, the lantern lends you the benefits below for 10 minutes. You can do this once per Long Rest.'),
      P({ text: 'Foam.', b: true }, ' You have a Fly Speed of 40 feet.'),
    ]),
  ];
}

describe('Nachbessern: neue Satzmuster an Merkmalen', () => {
  it('ergänzt, nimmt die falsche Dauerwirkung zurück (als Hinweis), idempotent', () => {
    const pages = world();
    const plan = planRulesRepair(pages, 9);
    const byId = new Map(plan.map((i) => [i.pageId, i]));
    expect(ruleOf(byId.get('f-calm')!.page).effects).toEqual([{ t: 'conditionImmune', conditions: ['charmed', 'frightened'] }]);
    const sea = ruleOf(byId.get('f-sea')!.page).effects;
    expect(sea).toHaveLength(2);
    expect(sea).toEqual(expect.arrayContaining([{ t: 'sense', sense: 'telepathy', meters: 9 }, { t: 'speedEqual', mode: 'swim', factor: 1 }]));
    expect(ruleOf(byId.get('f-run')!.page).effects).toEqual([
      { t: 'speed', mode: 'walk', meters: 3, op: 'add' },
      { t: 'speed', mode: 'walk', meters: 1.5, op: 'add', level: 7 },
      { t: 'speed', mode: 'walk', meters: 1.5, op: 'add', level: 15 },
    ]);
    // Die gespeicherte Flugbewegung steht noch genau so da, wie die frühere Fassung sie las: sie wird zum Hinweis.
    expect(byId.get('f-wing')!.removed).toEqual([{ t: 'speed', mode: 'fly', meters: 12, op: 'set' }]);
    expect(ruleOf(byId.get('f-wing')!.page).effects.map((e) => e.t)).toEqual(['uses', 'action', 'note']);
    expect(planTemporaryNotes(pages)).toEqual([{ pageId: 'f-wing', title: 'Foam Wings', effects: [{ t: 'speed', mode: 'fly', meters: 12, op: 'set' }] }]);
    const after = pages.map((p) => byId.get(p.id)?.page ?? p);
    expect(planRulesRepair(after, 10)).toEqual([]);
    expect(planTemporaryNotes(after)).toEqual([]);
    // Text bleibt Byte für Byte.
    for (const it of plan) {
      const was = pages.find((p) => p.id === it.pageId)!;
      expect(JSON.stringify((it.page.content.content ?? []).filter((n) => n.type !== 'wwBlock'))).toBe(JSON.stringify((was.content.content ?? []).filter((n) => n.type !== 'wwBlock')));
    }
  });

  it('was der Spielleiter selbst gesetzt hat, bleibt: alte Sinne kommen nicht zurück, besetzter Platz bleibt', () => {
    const fresh = feature([{ t: 'sense', sense: 'darkvision', meters: 18 }, { t: 'conditionImmune', conditions: ['charmed'] }]);
    const own = feature([{ t: 'conditionImmune', conditions: ['poisoned'] }]);
    expect(mergeFeatureAdditive(own, fresh, 'X')).toBeNull();
  });
});

describe('Nachbessern: Satzreste als Werkzeug-Übung (Talente)', () => {
  const featRule = (ids: string[]): RuleBlock => ({ variant: 'feat', category: 'general', prerequisite: '', repeatable: false, choices: [], effects: [{ t: 'prof', what: 'tool', ids }] });
  const page = (ids: string[]): Page => {
    const p = newPage({ id: 'ft', parentId: null, order: 0, now: 1, title: 'Brine Brewer', area: 'rules' });
    return { ...p, content: { type: 'doc', content: [ruleNode('ft-rule', featRule(ids)), ...pasteBlocksToDoc([P({ text: 'Brewing.', b: true }, " You gain proficiency with the Poisoner's Kit.")])] } };
  };
  it('„the Poisoner’s Kit“ wird genannt und nur mit Haken durch die saubere Übung ersetzt', () => {
    const p = page(["the Poisoner's Kit"]);
    const plain = planPasteRefresh([p], 5);
    expect(plain).toHaveLength(1);
    expect(plain[0]!.suspicious).toEqual(["the Poisoner's Kit"]);
    expect(plain[0]!.page).toBe(p);
    const fixed = planPasteRefresh([p], 5, { removeSuspicious: true });
    expect(ruleOf(fixed[0]!.page).effects).toEqual([{ t: 'prof', what: 'tool', ids: ['poisoners-kit'] }]);
    expect(planPasteRefresh([fixed[0]!.page], 6)).toEqual([]);
  });
});
