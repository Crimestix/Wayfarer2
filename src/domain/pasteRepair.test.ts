// „Eingefügte Regeln nachbessern“ für Klassen und Unterklassen (WW-05): eine vor 0.1.24 eingefügte Unterklasse mit der
// Zaubertabelle nur im Text ihres Merkmals bekommt Plätze im Stufen-Block und die Zauberwahl. Alles erfunden.
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { chooseClassChanges, deriveCharacter, highestSlotLevel } from './character';
import type { Levels } from './levels';
import { casterShareOf } from './multiclass';
import { newPage } from './pages';
import { planClassRepair, planRulesRepair } from './pasteRepair';
import { emptyRule, type RuleBlock } from './ruleBlocks';
import { buildRulesPackage, rulesLookup } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import { spellGroups } from './spellPick';
import type { DocNode, Page, ShelfArea } from './types';

const text = (t: string): DocNode => ({ type: 'text', text: t });
const para = (t: string): DocNode => ({ type: 'paragraph', content: [text(t)] });
const doc = (...c: DocNode[]): DocNode => ({ type: 'doc', content: c });
const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
const levelsNode = (id: string, levels: Levels): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'levels', id, levels } } });
const cell = (type: 'tableHeader' | 'tableCell', t: string): DocNode => ({ type, content: [para(t)] });
const table = (head: string[], rows: string[][]): DocNode => ({
  type: 'table',
  content: [{ type: 'tableRow', content: head.map((h) => cell('tableHeader', h)) }, ...rows.map((r) => ({ type: 'tableRow', content: r.map((x) => cell('tableCell', x)) }))],
});

let order = 0;
const pg = (id: string, title: string, parentId: string | null, area: ShelfArea, content: DocNode, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId, order: order++, now: 1, title, area }), content, ...extra });

const SUB = 'sub-funken';
const CAST = 'feat-funken-cast';
const OTHER = 'sub-schlicht';
const OLD_LEVELS: Levels = {
  title: 'Funkenwächter',
  first: 3,
  last: 20,
  columns: [{ id: 'paste-c-merkmale', name: 'Merkmale', type: 'refs' }],
  rows: [{ level: 3, cells: { 'paste-c-merkmale': [{ id: CAST, label: 'Spellcasting' }] } }],
};
const D = '—';
const SPELL_TABLE = table(
  ['Fighter Level', 'Spells Prepared', '—Spell Slots per Spell Level— 1', '2', '3', '4'],
  [
    ['3', '3', '2', D, D, D],
    ['7', '5', '4', '2', D, D],
    ['10', '7', '4', '3', D, D],
    ['13', '9', '4', '3', '2', D],
    ['19', '13', '4', '3', '3', '1'],
  ],
);
const featureRule = (extra: Partial<RuleBlock> = {}): RuleBlock => ({ variant: 'feature', levels: [3], effects: [], choices: [], ...extra }) as RuleBlock;

function world(castRule: RuleBlock = featureRule()): Page[] {
  order = 0;
  return [
    pg('r', 'Regelwerk', null, 'rules', doc()),
    pg('cls-k', 'Kämpfer', 'r', 'rules', doc(ruleNode('cls-k-rule', { ...emptyRule('class'), hitDie: 10, subclassLevel: 3 } as RuleBlock)), { aliases: ['Fighter'] }),
    pg('cls-m', 'Magier', 'r', 'rules', doc(ruleNode('cls-m-rule', { ...emptyRule('class'), hitDie: 6, spellcasting: 'int' } as RuleBlock)), { aliases: ['Wizard'] }),
    pg(SUB, 'Funkenwächter', 'cls-k', 'rules', doc(ruleNode(`${SUB}-rule`, emptyRule('subclass')), levelsNode(`${SUB}-levels`, OLD_LEVELS), para('Erfundene Unterklasse.'))),
    pg(CAST, 'Spellcasting', SUB, 'rules', doc(
      ruleNode(`${CAST}-rule`, castRule),
      para('You know two cantrips of your choice from the Wizard spell list. When you reach Fighter level 10, you learn one more Wizard cantrip of your choice.'),
      para('Intelligence is your spellcasting ability for these spells.'),
      SPELL_TABLE,
    )),
    pg(OTHER, 'Schlichter Weg', 'cls-k', 'rules', doc(ruleNode(`${OTHER}-rule`, emptyRule('subclass')), para('Ohne Zauber.'))),
    pg('z', 'Zauber', null, 'spells', doc()),
  ];
}

const apply = (pages: Page[]): Page[] => {
  const items = planRulesRepair(pages, 9);
  return pages.map((p) => items.find((i) => i.pageId === p.id)?.page ?? p);
};
const levelsIn = (p: Page): Levels | null => {
  for (const n of p.content.content ?? []) {
    const d = n.attrs?.['data'] as { kind?: string; levels?: Levels } | undefined;
    if (d?.kind === 'levels' && d.levels) return d.levels;
  }
  return null;
};
const ruleIn = (p: Page): RuleBlock | null => {
  for (const n of p.content.content ?? []) {
    const d = n.attrs?.['data'] as { kind?: string; rule?: RuleBlock } | undefined;
    if (d?.kind === 'rule' && d.rule) return d.rule;
  }
  return null;
};
const textOnly = (p: Page): string => JSON.stringify((p.content.content ?? []).filter((n) => n.type !== 'wwBlock'));

let t = 0;
function entries(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}
const fighter = (to: number, sub: string): CharEntries =>
  entries({}, chooseClassChanges({}, 'cls-k'), Object.fromEntries(Array.from({ length: to - 1 }, (_, i) => [B.level(i + 2), { cls: 'cls-k', hp: 6 }])), { [B.subclass('cls-k')]: sub });

describe('Eingefügte Unterklasse mit Zaubertabelle im Merkmal (alter Aufbau)', () => {
  it('Stufen-Block bekommt die Plätze, das Merkmal die Wahlen; Text unverändert; zweiter Lauf leer', () => {
    const pages = world();
    const items = planClassRepair(pages, 9);
    expect(items.map((i) => i.pageId)).toEqual([SUB, CAST]);
    expect(items[0]!.added.extended).toEqual(['Stufen-Block: Zauberplätze 1.–4. Grad, Vorbereitete Zauber']);
    const after = apply(pages);
    const lv = levelsIn(after.find((p) => p.id === SUB)!)!;
    expect(casterShareOf(lv)).toBe('third');
    expect(highestSlotLevel(lv, 20)).toBe(4);
    expect(lv.columns[0]).toEqual(OLD_LEVELS.columns[0]);
    const rule = ruleIn(after.find((p) => p.id === CAST)!)!;
    expect(rule.choices.map((c) => [c.id, c.count, c.at ?? null])).toEqual([
      ['cantrips', 2, [3]],
      ['cantrips-more', 1, [10]],
      ['spells', { column: lv.columns.find((c) => c.name === 'Vorbereitete Zauber')!.id }, null],
    ]);
    expect(rule.choices.every((c) => c.from.from === 'spells' && c.from.classPage === 'cls-m' && c.from.ability === 'int')).toBe(true);
    for (const id of [SUB, CAST]) expect(textOnly(after.find((p) => p.id === id)!)).toBe(textOnly(pages.find((p) => p.id === id)!));
    expect(planRulesRepair(after, 10)).toEqual([]);
  });

  it('eine eigene Wahl „spells“ bleibt genau so', () => {
    const own = featureRule({ choices: [{ id: 'spells', label: 'Meine Zauber', count: 5, from: { from: 'spells', minLevel: 1, maxLevel: 2, mode: 'known' } }] });
    const after = apply(world(own));
    const rule = ruleIn(after.find((p) => p.id === CAST)!)!;
    expect(rule.choices.find((c) => c.id === 'spells')).toEqual(own.choices[0]);
    expect(rule.choices.map((c) => c.id)).toEqual(['spells', 'cantrips', 'cantrips-more']);
  });

  it('Ableitung: Kämpfer 3/10/20 mit Zaubern, Wechsel auf eine Unterklasse ohne Zauber behält die Wahlen', () => {
    const rules = rulesLookup(buildRulesPackage(apply(world()), { now: 0, texts: false }).index.pages);
    const sum = (lvl: number, what: 'cantrips' | 'spells') => {
      const g = spellGroups(deriveCharacter(rules, fighter(lvl, SUB)), rules).find((x) => x.classPage === 'cls-k');
      return g?.[what]?.total ?? 0;
    };
    expect([3, 10, 20].map((l) => sum(l, 'cantrips'))).toEqual([2, 3, 3]);
    expect([3, 10, 20].map((l) => sum(l, 'spells'))).toEqual([3, 7, 13]);
    const picked = entries(fighter(3, SUB), { [B.choice(CAST, 'cantrips', 3)]: ['zt-a', 'zt-b'] });
    const switched = entries(picked, { [B.subclass('cls-k')]: OTHER });
    expect(spellGroups(deriveCharacter(rules, switched), rules)).toEqual([]);
    expect(switched[B.choice(CAST, 'cantrips', 3)]).toBeDefined();
  });
});

describe('Eingefügte Merkmale neu lesen: Auswahl, Würfelvorrat, Heilvorrat (WW-06)', () => {
  const DS = 'sub-drill';
  const f = (id: string, title: string, level: number, ...c: DocNode[]): Page => pg(id, title, DS, 'rules', doc(ruleNode(`${id}-rule`, featureRule({ levels: [level] })), ...c));
  const h = (t: string): DocNode => ({ type: 'heading', attrs: { level: 4 }, content: [text(t)] });
  function drill(): Page[] {
    order = 0;
    const lv: Levels = { title: 'Drill', first: 3, last: 20, columns: [{ id: 'paste-c-merkmale', name: 'Merkmale', type: 'refs' }], rows: [{ level: 3, cells: {} }] };
    return [
      pg('cls-k', 'Kämpfer', null, 'rules', doc(ruleNode('cls-k-rule', { ...emptyRule('class'), hitDie: 10, subclassLevel: 3 } as RuleBlock))),
      pg(DS, 'Drill Sergeant', 'cls-k', 'rules', doc(ruleNode(`${DS}-rule`, emptyRule('subclass')), levelsNode(`${DS}-levels`, lv))),
      f('f-cmd', 'Drill Command', 3,
        para('Drills. You learn three drills of your choice. You learn two additional drills of your choice when you reach Fighter levels 7, 10, and 15.'),
        para('Drill Dice. You have four Drill Dice (d8s). A Short or Long Rest lets you regain every spent Drill Die. At Fighter levels 7 (five dice total) and 15 (six dice total) the pool of Drill Dice grows.')),
      f('f-opt', 'Drill Options', 3, h('Brace Call'), para('You shout.'), h('Double Time'), para('You run.'), h('Hold the Line'), para('Prerequisite: Level 7+ Fighter'), para('You stand.')),
      f('f-sharp', 'Sharper Drills', 10, para('Your Drill Die becomes a d10.')),
      f('f-glow', 'Mending Glow', 6,
        ruleNode('x', featureRule()),
        para('Warm light gathers in a pool of d6s. The number of dice in the pool equals 1 plus your Fighter level. As a Bonus Action, you can heal one creature by spending dice from it. After a Long Rest the pool regains all expended dice.')),
    ];
  }
  const withAction = (pages: Page[]): Page[] => pages.map((p) => (p.id === 'f-glow' ? { ...p, content: doc(ruleNode('f-glow-rule', featureRule({ levels: [6], effects: [{ t: 'action', activation: 'bonus' }] })), ...(p.content.content ?? []).slice(2)) } : p));

  it('von Hand eingefügter Merkmal-Baustein (andere Kennung) bleibt, wie er ist; die anderen werden ergänzt', () => {
    const pages = withAction(drill()).map((p) => (p.id === 'f-cmd' ? { ...p, content: doc(ruleNode('hand-cmd', featureRule({ levels: [3] })), ...(p.content.content ?? []).slice(1)) } : p));
    const items = planRulesRepair(pages, 9);
    expect(items.map((i) => i.pageId)).not.toContain('f-cmd');
    expect(items.map((i) => i.pageId)).toContain('f-glow');
  });

  it('alter Aufbau mit leeren Bausteinen wird ergänzt; Text unverändert; zweiter Lauf leer', () => {
    const pages = withAction(drill());
    const after = apply(pages);
    const cmd = ruleIn(after.find((p) => p.id === 'f-cmd')!)!;
    expect(cmd.choices.map((c) => [c.id, c.count, c.at, c.from.from === 'list' ? c.from.options.map((o) => o.id) : null])).toEqual([
      ['drills', 3, [3], ['brace-call', 'double-time', 'hold-the-line']],
      ['drills-more', 2, [7, 10, 15], ['brace-call', 'double-time', 'hold-the-line']],
    ]);
    expect(cmd.effects.map((e) => (e.t === 'uses' ? `${e.count}${e.level ? `@${e.level}` : ''} ${e.label}` : e.t))).toEqual([
      '4 Drill Dice (d8)', '5@7 Drill Dice (d8)', '5@10 Drill Dice (d10)', '6@15 Drill Dice (d10)',
    ]);
    const glow = ruleIn(after.find((p) => p.id === 'f-glow')!)!;
    expect(glow.effects).toEqual([
      { t: 'action', activation: 'bonus', uses: 'mending-glow', heal: { mode: 'dice', sides: 6 } },
      { t: 'uses', id: 'mending-glow', label: 'Mending Glow', count: { perLevel: 1, plus: 1 }, rest: 'long' },
    ]);
    for (const p of pages) expect(textOnly(after.find((x) => x.id === p.id)!)).toBe(textOnly(p));
    expect(planRulesRepair(after, 10)).toEqual([]);
  });

  it('Ableitung: Wahlen 3/5/7/9, Würfel 4/5/5/6/6 mit kurzer Rast, Heilvorrat 1 + Stufe; Voraussetzung als Hinweis', () => {
    const rules = rulesLookup(buildRulesPackage(apply(withAction(drill())), { now: 0, texts: false }).index.pages);
    const at = (lvl: number) => deriveCharacter(rules, fighter(lvl, DS));
    const total = (lvl: number) => at(lvl).choices.filter((c) => c.choice.id.startsWith('drills')).reduce((n, c) => n + c.count, 0);
    expect([3, 7, 10, 15, 20].map(total)).toEqual([3, 5, 7, 9, 9]);
    const dice = (lvl: number) => at(lvl).play.uses.find((u) => u.id === 'drill-dice');
    expect([3, 7, 10, 15, 20].map((l) => dice(l)?.max)).toEqual([4, 5, 5, 6, 6]);
    expect(dice(10)?.rest).toBe('short');
    expect(dice(10)?.label).toBe('Drill Dice (d10)');
    expect(at(6).play.uses.find((u) => u.id === 'mending-glow')?.max).toBe(7);
    const e = entries(fighter(3, DS), { [B.choice('f-cmd', 'drills', 3)]: ['hold-the-line'] });
    expect(deriveCharacter(rules, e).hints.some((x) => x.includes('Hold the Line') && x.includes('verlangt Stufe 7 (jetzt 3)'))).toBe(true);
  });
});
