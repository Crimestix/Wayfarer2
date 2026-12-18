/** „Eingefügte Talente nachbessern“ – erfundene Seiten im Aufbau eingefügter Talente (Etikett fett-kursiv). */
import { describe, expect, it } from 'vitest';
import { pasteBlocksToDoc } from './pastePages';
import { docToPasteBlocks, mergeRuleAdditive, planPasteRefresh } from './pasteRefresh';
import { planRulesRepair } from './pasteRepair';
import { reviveRuleBlockData, type RuleBlock } from './ruleBlocks';
import type { PasteBlock } from './pasteTypes';
import { newPage } from './pages';
import type { DocNode, Page } from './types';

const P = (...c: (string | { text: string; b?: true; i?: true })[]): PasteBlock => ({ type: 'p', c: c.map((x) => (typeof x === 'string' ? { text: x } : x)) });
const feat = (r: Partial<Extract<RuleBlock, { variant: 'feat' }>> = {}): RuleBlock => ({ variant: 'feat', category: 'origin', prerequisite: '', repeatable: false, choices: [], effects: [], ...r });
const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });

function featPage(id: string, title: string, body: PasteBlock[], rule: RuleBlock, extra: Partial<Page> = {}): Page {
  const p = newPage({ id, parentId: null, order: 0, now: 1, title, area: 'rules' });
  return { ...p, content: { type: 'doc', content: [ruleNode(`${id}-rule`, rule), ...pasteBlocksToDoc(body), { type: 'paragraph' }] }, ...extra };
}

const ruleOf = (p: Page): RuleBlock => {
  const n = (p.content.content ?? []).find((x) => x.type === 'wwBlock' && (x.attrs?.['data'] as { kind?: unknown } | undefined)?.kind === 'rule');
  const d = reviveRuleBlockData(n?.attrs?.['data']);
  if (!d) throw new Error('Baustein fehlt');
  return d.rule;
};

const STURDY = [P({ text: 'Origin Feat', i: true }), P('Sturdy bones: your Hit Point maximum increases by an amount equal to twice your level. Whenever you gain a level thereafter, your Hit Point maximum increases by an additional 2.')];

describe('docToPasteBlocks', () => {
  it('Rückweg von pasteBlocksToDoc: fett-kursives Etikett, Liste, Tabelle', () => {
    const blocks: PasteBlock[] = [
      P({ text: 'Lead.', b: true, i: true }, ' Rest of the text.'),
      { type: 'ul', items: [[P('one')], [P('two')]] },
      { type: 'table', head: [[{ text: 'A' }], [{ text: 'B' }]], rows: [[[{ text: '1' }], [{ text: '2' }]]] },
    ];
    expect(docToPasteBlocks(pasteBlocksToDoc(blocks))).toEqual(blocks);
  });
});

describe('planPasteRefresh', () => {
  it('leerer Baustein bekommt TP je Stufe; zweiter Lauf findet nichts; Text bleibt', () => {
    const page = featPage('f-sturdy', 'Sturdy Frame', STURDY, feat());
    const plan = planPasteRefresh([page], 5);
    expect(plan).toHaveLength(1);
    expect(ruleOf(plan[0]!.page).effects).toEqual([{ t: 'hpPerLevel', amount: 2 }]);
    expect(plan[0]!.page.content.content!.slice(1)).toEqual(page.content.content!.slice(1));
    expect(planPasteRefresh([plan[0]!.page], 6)).toEqual([]);
  });

  it('Vorhandenes und selbst Ergänztes bleibt; nur Fehlendes kommt dazu (Kennung „ability“ bleibt)', () => {
    const body = [
      P({ text: 'General Feat (Prerequisite: Level 4+)', i: true }),
      P({ text: 'Ability Score Increase.', b: true, i: true }, ' Increase your Intelligence, Wisdom, or Charisma score by 1, up to a maximum of 20.'),
      P({ text: 'Focused Energy.', b: true, i: true }, ' Choose one of the following damage types: Acid, Cold, or Fire. Your focus bends that energy past every ward.'),
    ];
    const own = feat({
      category: 'general',
      choices: [{ id: 'ability', label: 'Mein Attribut', count: 1, from: { from: 'abilities', only: ['int', 'wis', 'cha'], amount: 1, max: 20 } }],
      effects: [{ t: 'note', text: 'Eigener Hinweis des Spielleiters' }],
    });
    const plan = planPasteRefresh([featPage('f-energy', 'Energy Focus', body, own)], 5);
    const r = ruleOf(plan[0]!.page);
    expect(r.choices[0]).toEqual(own.choices[0]);
    expect(r.choices.map((c) => c.id)).toEqual(['ability', 'damage']);
    expect(r.effects).toEqual(own.effects);
  });

  it('vom Spielleiter geänderte Wirkung (Hausregel) bekommt keine zweite gleicher Art dazu – nur ein Hinweis', () => {
    const body = [P({ text: 'Origin Feat', i: true }), P('Swift soles: your Speed increases by 10 feet.')];
    const house = feat({ effects: [{ t: 'speed', mode: 'walk', op: 'add', meters: 1.5 }] });
    expect(planPasteRefresh([featPage('f-swift', 'Swiftstep', body, house)], 5)).toEqual([]);
    // Neben anderem Neuen: die Wirkung bleibt, die Vorschau sagt es.
    const fresh = feat({ effects: [{ t: 'speed', mode: 'walk', op: 'add', meters: 3 }, { t: 'initiative', amount: 2 }] });
    const m = mergeRuleAdditive(house, fresh)!;
    expect(m.rule.effects).toEqual([{ t: 'speed', mode: 'walk', op: 'add', meters: 1.5 }, { t: 'initiative', amount: 2 }]);
    expect(m.added.extended).toEqual(['schon anders gesetzt, bleibt: Bewegung']);
    // Andere Art (Fliegen statt Gehen) darf dazukommen.
    expect(mergeRuleAdditive(house, feat({ effects: [{ t: 'speed', mode: 'fly', op: 'set', meters: 9 }] }))?.added.effects).toEqual([{ t: 'speed', mode: 'fly', op: 'set', meters: 9 }]);
  });

  it('von Hand eingefügter Talent-Baustein (andere Kennung) wird nie angefasst', () => {
    const body = [P({ text: 'Origin Feat', i: true }), P('Swift soles: your Speed increases by 10 feet.')];
    const p = newPage({ id: 'f-hand', parentId: null, order: 0, now: 1, title: 'Swiftstep', area: 'rules' });
    const page: Page = { ...p, content: { type: 'doc', content: [ruleNode('x7Kq9', feat()), ...pasteBlocksToDoc(body)] } };
    expect(planPasteRefresh([page], 5)).toEqual([]);
    expect(planRulesRepair([page], 5)).toEqual([]);
    // Derselbe Text mit eingefügtem Baustein: wird ergänzt.
    expect(planPasteRefresh([featPage('f-hand', 'Swiftstep', body, feat())], 5)).toHaveLength(1);
  });

  it('gleiche Wahl bekommt nur fehlende Zusatzangabe (Rettungswurf-Übung)', () => {
    const old = feat({ choices: [{ id: 'ability', label: 'Attributswert', count: 1, from: { from: 'abilities', amount: 1, max: 20 } }] });
    const fresh = feat({ choices: [{ id: 'ability', label: 'Attributswert', count: 1, from: { from: 'abilities', amount: 1, max: 20, saveProf: true } }] });
    expect(mergeRuleAdditive(old, fresh)?.rule.choices[0]?.from).toEqual({ from: 'abilities', amount: 1, max: 20, saveProf: true });
    expect(mergeRuleAdditive(fresh, fresh)).toBeNull();
  });

  it('Satzrest als Werkzeug-Übung: nur genannt; entfernt nur auf Wunsch', () => {
    const body = [P({ text: 'Origin Feat', i: true }), P({ text: 'Tools.', b: true, i: true }, ' You gain proficiency with two different Artisan’s Tools of your choice.')];
    const junk = 'two different Artisan’s Tools of your choice';
    const old = feat({ effects: [{ t: 'prof', what: 'tool', ids: [junk] }] });
    const page = featPage('f-tools', 'Handy', body, old);
    const keep = planPasteRefresh([page], 5)[0]!;
    expect(keep.suspicious).toEqual([junk]);
    expect(ruleOf(keep.page).effects).toEqual(old.effects);
    expect(ruleOf(keep.page).choices.map((c) => c.id)).toEqual(['tools']);
    const drop = planPasteRefresh([page], 5, { removeSuspicious: true })[0]!;
    expect(ruleOf(drop.page).effects).toEqual([]);
  });

  it('SRD-Seiten, Papierkorb und Seiten ohne Talent-Baustein bleiben außen vor', () => {
    const srd = featPage('srd521-page-x', 'Sturdy Frame', STURDY, feat());
    const trash = featPage('f-trash', 'Sturdy Frame', STURDY, feat(), { deletedAt: 3 });
    const noRule = { ...featPage('f-none', 'Sturdy Frame', STURDY, feat()), content: { type: 'doc', content: pasteBlocksToDoc(STURDY) } };
    expect(planPasteRefresh([srd, trash, noRule], 5)).toEqual([]);
  });
});

describe('planItemRefresh (früher eingefügte Gegenstände ohne Baustein)', () => {
  const body = [P({ text: 'Wondrous Item, Uncommon', i: true }), P('While wearing these boots, you have Resistance to Cold damage.')];
  const statsNode: DocNode = { type: 'wwBlock', attrs: { data: { id: 'g1-stats', kind: 'stats', stats: { title: '', def: null, fields: [], values: { 'srd521-f-item-category': 'Wundersamer Gegenstand', 'srd521-f-attunement': 'Nein' } } } } };
  const itemPage = (id: string, head: DocNode[], extra: Partial<Page> = {}): Page => {
    const p = newPage({ id, parentId: null, order: 0, now: 1, title: 'Frostwalker Boots', area: 'items' });
    return { ...p, content: { type: 'doc', content: [...head, ...pasteBlocksToDoc(body)] }, ...extra };
  };

  it('Baustein kommt nach den Werten, Text bleibt; zweiter Lauf findet nichts', () => {
    const page = itemPage('g1', [statsNode]);
    const plan = planRulesRepair([page], 7).filter((x) => x.pageId === 'g1');
    expect(plan).toHaveLength(1);
    const after = plan[0]!.page.content.content!;
    expect(after[0]).toEqual(statsNode);
    expect(after[1]!.attrs?.['data']).toMatchObject({ kind: 'rule', id: 'g1-rule' });
    expect(ruleOf(plan[0]!.page)).toEqual({ variant: 'item', needs: 'equipped', base: null, choices: [], effects: [{ t: 'resist', damage: ['cold'] }] });
    expect(after.slice(2)).toEqual(page.content.content!.slice(1));
    expect(planRulesRepair([plan[0]!.page], 8).filter((x) => x.pageId === 'g1')).toEqual([]);
  });

  it('Felder in der Seitenleiste reichen; mit vorhandenem Baustein, als Vorlage oder ohne Kategorie: nichts', () => {
    const side = itemPage('g2', [], { blocks: [{ id: 'g2-fields', kind: 'fields', rows: [{ id: 'g2-f0', name: 'Kategorie', value: 'Wondrous Item' }, { id: 'g2-f1', name: 'Einstimmung', value: 'Ja (Requires Attunement)' }] }] });
    const plan = planRulesRepair([side], 7).filter((x) => x.pageId === 'g2');
    expect(plan).toHaveLength(1);
    expect(ruleOf(plan[0]!.page)).toMatchObject({ variant: 'item', needs: 'attuned' });
    const own = itemPage('g3', [statsNode, ruleNode('mein-baustein', { variant: 'item', needs: 'carried', base: null, choices: [], effects: [] })]);
    expect(planRulesRepair([own], 7).filter((x) => x.pageId === 'g3')).toEqual([]);
    expect(planRulesRepair([itemPage('g4', [statsNode], { isTemplate: true })], 7)).toEqual([]);
    expect(planRulesRepair([itemPage('g5', [])], 7)).toEqual([]);
  });
});
