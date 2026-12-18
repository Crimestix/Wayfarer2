/**
 * Merkmale von Klassen und Unterklassen: fette Etiketten nach „one of the following options of your choice“ werden eine
 * Listenwahl mit Wirkungen je Möglichkeit (auch eine Tabelle „… | Resistance | Cantrip“), feste Zauber im Satz („You
 * always have the X and Y spells prepared“, „you learn the X cantrip“, „cast it once without a spell slot“) werden
 * 'spell'-Wirkungen mit Nutzung; „Expertise in those two skills“ eine Expertisewahl. Nachbessern ergänzt das an
 * eingefügten Merkmalen und macht aus „Immer vorbereitet ab Stufe n: X“ die echte Zauber-Wirkung, sobald die Seite da
 * ist. Nur erfundene Namen und Sätze.
 */
import { describe, expect, it } from 'vitest';
import type { Levels } from './levels';
import { newPage } from './pages';
import { pasteBlocksToDoc } from './pastePages';
import { inferRules, spellNamesOf, spellsFromNotes } from './pasteRules';
import { planRulesRepair, planSpellNoteRepair } from './pasteRepair';
import { emptyRule, reviveRuleBlock, reviveRuleBlockData, type Choice, type Effect, type FeatureRule, type RuleBlock } from './ruleBlocks';
import type { PasteBlock, PasteEntry, PasteInline, PastePart } from './pasteTypes';
import type { DocNode, Page, ShelfArea } from './types';

type Piece = string | PasteInline;
const inl = (x: Piece): PasteInline => (typeof x === 'string' ? { text: x } : x);
const P = (...c: Piece[]): PasteBlock => ({ type: 'p', c: c.map(inl) });
const B = (text: string): PasteInline => ({ text, b: true });
const T = (head: string[], rows: string[][]): PasteBlock => ({ type: 'table', head: head.map((h) => [{ text: h }]), rows: rows.map((r) => r.map((c) => [{ text: c }])) });
const part = (name: string, level: number | null, blocks: PasteBlock[]): PastePart => ({ name, level, style: 'heading', blocks });
const sub = (parts: PastePart[]): PasteEntry => ({ key: 'e0', kind: 'subclass', kindSure: 'sure', title: 'Circle of the Lantern Tide', lang: 'en', parentName: null, hints: [], intro: [], parts, blocks: [] });

let order = 0;
const pg = (id: string, title: string, parentId: string | null, area: ShelfArea, content: DocNode[] = [], aliases: string[] = []): Page => ({ ...newPage({ id, parentId, order: order++, now: 1, title, area }), aliases, content: { type: 'doc', content } });
/** Erfundene Zauber mit deutschem Titel und englischem Zweitnamen (wie die SRD-Zauber). */
function spellPages(): Page[] {
  return [
    pg('z', 'Zauber', null, 'spells'),
    pg('sp-glim', 'Schimmerwehr', 'z', 'spells', [], ['Glimmer Ward']),
    pg('sp-step', 'Gezeitenschritt', 'z', 'spells', [], ['Tide Step']),
    pg('sp-call', 'Laternenruf', 'z', 'spells', [], ['Lantern Call']),
    pg('sp-spark', 'Funkenlicht', 'z', 'spells', [], ['Ember Spark']),
    pg('sp-frost', 'Reifhauch', 'z', 'spells', [], ['Frost Breath']),
    pg('sp-dawn', 'Schild von Morgen und Abend', 'z', 'spells', [], ['Shield of Dawn and Dusk']),
  ];
}
const ruleAt = (e: PasteEntry, i: number, pages?: readonly Page[]): FeatureRule => {
  const r = inferRules(e, pages).parts.find((p) => p.part === i)?.rule.rule;
  if (!r || r.variant !== 'feature') throw new Error('kein Merkmal');
  return r;
};
const survives = (rule: RuleBlock) => expect(reviveRuleBlock(JSON.parse(JSON.stringify(rule)))).toEqual(rule);
const listOf = (c: Choice | undefined) => (c && c.from.from === 'list' ? c.from.options : []);

describe('Wahl aus fetten Etiketten', () => {
  it('„one of the following options of your choice“ mit Wechsel nach der Langen Rast: Listenwahl, Wirkungen je Möglichkeit', () => {
    const e = sub([
      part('Aspect of the Shore', 6, [
        P('The shore grants you one of the following options of your choice; after a Long Rest you may swap it.'),
        P(B('Heron.'), ' Your eyes pierce the gloom: you have Darkvision with a range of 60 feet. If your eyes are already keen, nothing more changes.'),
        P(B('Otter.'), ' You have a Swim Speed equal to your Speed.'),
        P(B('Crab.'), ' Your shell hardens, and you gain Resistance to Acid, Cold, or Fire damage (pick one).'),
      ]),
    ]);
    const rule = ruleAt(e, 0);
    const c = rule.choices.find((x) => x.from.from === 'list');
    expect(c).toMatchObject({ id: 'aspect-of-the-shore', label: 'Aspect of the Shore', count: 1 });
    const options = listOf(c);
    expect(options.map((o) => o.id)).toEqual(['heron', 'otter', 'crab']);
    expect(options[0]!.effects).toEqual([{ t: 'sense', sense: 'darkvision', meters: 18 }]);
    expect(options[1]!.effects).toEqual([{ t: 'speedEqual', mode: 'swim', factor: 1 }]);
    // „A, B, or C“: keine dreifache Resistenz, sondern eine Wahl in der Möglichkeit.
    expect(options[2]!.effects).toEqual([]);
    expect(options[2]!.choices?.[0]).toMatchObject({ id: 'crab-resistance', count: 1 });
    expect(listOf(options[2]!.choices?.[0]).map((o) => o.effects)).toEqual([[{ t: 'resist', damage: ['acid'] }], [{ t: 'resist', damage: ['cold'] }], [{ t: 'resist', damage: ['fire'] }]]);
    // Die Möglichkeiten gelten nicht alle zugleich.
    expect(rule.effects.some((x) => x.t === 'sense' || x.t === 'speedEqual' || x.t === 'resist')).toBe(false);
    survives(rule);
  });

  it('Wahl bei jedem Einsatz („Whenever you enter your Trance …“) bleibt Text mit Hinweis', () => {
    const e = sub([
      part('Trance of the Shore', 3, [
        P('Whenever you enter your Tide Trance, you gain one of the following options of your choice.'),
        P(B('Gull.'), ' While your Trance is active, you have a Fly Speed equal to your Speed.'),
        P(B('Seal.'), ' While your Trance is active, you have Resistance to Cold damage.'),
      ]),
    ]);
    const inf = inferRules(e);
    expect(inf.parts.find((p) => p.part === 0)?.rule.rule.choices ?? []).toEqual([]);
    expect(inf.hints.some((h) => h.text.includes('bei jedem Einsatz'))).toBe(true);
  });

  it('Tabelle nach „Choose one of …“: Resistenz und Zaubertrick je Zeile, Zauberattribut aus dem Satz', () => {
    const pages = spellPages();
    const e = sub([
      part('Lantern Oath', 3, [
        P('Choose one of the Three Lanterns to follow. Your lantern grants a damage Resistance and a cantrip listed in the table below, and Wisdom is your spellcasting ability for this cantrip. You may follow another lantern after a Long Rest.'),
        T(['Lantern', 'Resistance Damage', 'Cantrip'], [['Ember', 'Fire', 'Ember Spark'], ['Frost', 'Cold', 'Frost Breath'], ['Gloom', 'Necrotic', 'Gloom Whisper']]),
      ]),
    ]);
    const rule = ruleAt(e, 0, pages);
    const options = listOf(rule.choices.find((x) => x.from.from === 'list'));
    expect(options.map((o) => o.label)).toEqual(['Ember', 'Frost', 'Gloom']);
    expect(options[0]!.effects).toEqual([{ t: 'resist', damage: ['fire'] }, { t: 'spell', spell: 'sp-spark', mode: 'known', ability: 'wis' }]);
    expect(options[1]!.effects).toEqual([{ t: 'resist', damage: ['cold'] }, { t: 'spell', spell: 'sp-frost', mode: 'known', ability: 'wis' }]);
    // Zauber ohne Seite bleibt ein Hinweis.
    expect(options[2]!.effects).toEqual([{ t: 'resist', damage: ['necrotic'] }, { t: 'note', text: 'Bekannt: Gloom Whisper' }]);
    survives(rule);
  });
});

describe('Feste Zauber im Satz', () => {
  it('„the X and Y spells prepared“ über Zweitnamen; ohne Zauberplatz-Satz keine Nutzung am Zauber', () => {
    const e = sub([
      part('Lantern Magic', 3, [
        P('You always have the Glimmer Ward and Tide Step spells prepared.'),
        P('After casting an Illusion spell with a slot, you can frighten one creature you see. You can use this benefit once per Long Rest.'),
      ]),
    ]);
    const rule = ruleAt(e, 0, spellPages());
    expect(rule.effects).toContainEqual({ t: 'spell', spell: 'sp-glim', mode: 'prepared' });
    expect(rule.effects).toContainEqual({ t: 'spell', spell: 'sp-step', mode: 'prepared' });
    expect(rule.effects).toContainEqual({ t: 'uses', id: 'u0', label: 'Lantern Magic', count: 1, rest: 'long' });
  });

  it('„You always have X prepared and can cast it without expending a spell slot … Long Rest“: Zauber mit der Nutzung des Merkmals', () => {
    const e = sub([
      part('Lantern Thralls', 6, [P('You always have Lantern Call prepared. You can cast it once without expending a spell slot, and that use returns when you finish a Long Rest.')]),
    ]);
    const rule = ruleAt(e, 0, spellPages());
    const uses = rule.effects.find((x): x is Extract<Effect, { t: 'uses' }> => x.t === 'uses');
    expect(uses).toMatchObject({ count: 1, rest: 'long' });
    expect(rule.effects).toContainEqual({ t: 'spell', spell: 'sp-call', mode: 'prepared', uses: uses!.id });
  });

  it('„each of these spells … that spell in this way again“: jeder Zauber hat eigene Nutzungen; Zauberattribut aus „for them is“', () => {
    const e = sub([
      part('Tide Envoy', 11, [
        P('You always have the Glimmer Ward and Tide Step spells prepared, and your spellcasting ability for them is Charisma. The tide lets you cast each of these spells once without expending a spell slot. You regain the ability to cast that spell in this way when you finish a Long Rest.'),
      ]),
    ]);
    const rule = ruleAt(e, 0, spellPages());
    expect(rule.effects).toContainEqual({ t: 'spell', spell: 'sp-glim', mode: 'prepared', uses: 'u0', ability: 'cha' });
    expect(rule.effects).toContainEqual({ t: 'spell', spell: 'sp-step', mode: 'prepared', uses: 'u0b', ability: 'cha' });
    expect(rule.effects).toContainEqual(expect.objectContaining({ t: 'uses', id: 'u0b', count: 1, rest: 'long' }));
    survives(rule);
  });

  it('„you learn the X cantrip“ als bekannter Zauber; ohne Zauberseite ein Hinweis', () => {
    const e = sub([part('Spark Lore', 3, [P('You learn the Ember Spark cantrip. You also learn the Moth Glow cantrip.')])]);
    const rule = ruleAt(e, 0, spellPages());
    expect(rule.effects).toContainEqual({ t: 'spell', spell: 'sp-spark', mode: 'known' });
    expect(rule.effects).toContainEqual({ t: 'note', text: 'Bekannt: Moth Glow' });
  });

  it('Namen mit „and“ im Namen und Fußnotenzeichen', () => {
    const pages = spellPages();
    expect(spellNamesOf('Shield of Dawn and Dusk', pages)).toEqual([{ name: 'Shield of Dawn and Dusk', id: 'sp-dawn' }]);
    expect(spellNamesOf('Glimmer Ward*, Shield of Dawn, Dusk, and Tide Step', pages)).toEqual([
      { name: 'Glimmer Ward', id: 'sp-glim' },
      { name: 'Shield of Dawn and Dusk', id: 'sp-dawn' },
      { name: 'Tide Step', id: 'sp-step' },
    ]);
  });
});

describe('Expertise in den gewählten Fertigkeiten', () => {
  it('„… and in two of the following skills of your choice: … You have Expertise in those two skills.“', () => {
    const e = sub([
      part('Blessings of Lore', 3, [P('The lanterns teach you their crafts: you gain proficiency with one kind of Artisan’s Tools of your choice and in two of the following skills: Arcana, History, Nature, or Religion. Your study also grants Expertise in those two skills.')]),
    ]);
    const rule = ruleAt(e, 0);
    const only = ['arcana', 'history', 'nature', 'religion'];
    expect(rule.choices).toContainEqual(expect.objectContaining({ id: 'skills', count: 2, from: { from: 'skills', only } }));
    expect(rule.choices).toContainEqual(expect.objectContaining({ id: 'expertise', count: 2, from: { from: 'skills', expertise: true, only } }));
    expect(rule.choices).toContainEqual(expect.objectContaining({ from: expect.objectContaining({ from: 'tools' }) }));
  });

  it('„Expertise in one of those skills“ → eine', () => {
    const e = sub([part('Painted Lore', 3, [P('You gain proficiency in two of the following skills of your choice: Arcana or History. Pick Expertise in one of those skills.')])]);
    expect(ruleAt(e, 0).choices).toContainEqual(expect.objectContaining({ id: 'expertise', count: 1 }));
  });
});

// ---------------------------------------------------------------- Nachbessern

const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
const levelsNode = (id: string, levels: Levels): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'levels', id, levels } } });
const ruleOf = (p: Page): RuleBlock => {
  const d = reviveRuleBlockData((p.content.content ?? []).find((x) => x.type === 'wwBlock')?.attrs?.['data']);
  if (!d) throw new Error('Baustein fehlt');
  return d.rule;
};

function world(): Page[] {
  order = 0;
  const levels: Levels = { title: 'Kreis der Laternenflut', first: 3, last: 20, columns: [{ id: 'paste-c-merkmale', name: 'Merkmale', type: 'refs' }], rows: [] };
  const f = (id: string, title: string, rule: FeatureRule, body: PasteBlock[]) => pg(id, title, 'sub', 'rules', [ruleNode(`${id}-rule`, rule), ...pasteBlocksToDoc(body)]);
  const head: RuleBlock = {
    ...emptyRule('subclass'),
    effects: [
      { t: 'note', text: 'Immer vorbereitet ab Stufe 3: Glimmer Ward*', level: 3 },
      { t: 'note', text: 'Immer vorbereitet ab Stufe 5: Shield of Dawn', level: 5 },
      { t: 'note', text: 'Immer vorbereitet ab Stufe 5: Dusk', level: 5 },
      { t: 'note', text: 'Immer vorbereitet ab Stufe 9: Unwritten Hymn', level: 9 },
    ],
  } as RuleBlock;
  return [
    pg('r', 'Regelwerk', null, 'rules'),
    pg('cls', 'Druide', 'r', 'rules', [ruleNode('cls-rule', { ...emptyRule('class'), hitDie: 8, subclassLevel: 3 } as RuleBlock)]),
    pg('sub', 'Kreis der Laternenflut', 'cls', 'rules', [ruleNode('sub-rule', head), levelsNode('sub-levels', levels)]),
    f('f-aspect', 'Aspect of the Shore', { variant: 'feature', levels: [6], choices: [], effects: [] }, [
      P('The shore grants you one of the following options of your choice; after a Long Rest you may swap it.'),
      P(B('Heron.'), ' You have Darkvision with a range of 60 feet.'),
      P(B('Otter.'), ' You have a Swim Speed equal to your Speed.'),
    ]),
    // Gespeicherte Nutzung „u2“ (älterer Stand) – der neue Zauber zeigt auf sie, nichts wird umbenannt.
    f('f-thrall', 'Lantern Thralls', { variant: 'feature', levels: [6], choices: [], effects: [{ t: 'uses', id: 'u2', label: 'Lantern Thralls', count: 1, rest: 'long' }] }, [
      P('You always have Lantern Call prepared. You can cast it once without expending a spell slot, and that use returns when you finish a Long Rest.'),
    ]),
    // Von Hand angelegter Baustein (andere Kennung): bleibt unberührt.
    pg('f-own', 'Hand Magic', 'sub', 'rules', [ruleNode('eigen', { variant: 'feature', levels: [3], choices: [], effects: [] }), ...pasteBlocksToDoc([P('You always have the Tide Step spell prepared.')])]),
    ...spellPages(),
  ];
}

describe('Nachbessern: Wahlen und Zauber an eingefügten Merkmalen', () => {
  it('ergänzt Listenwahl und Zauber (Nutzung auf den vorhandenen Zähler), Hinweise im Kopf werden zusätzlich echte Zauber; idempotent', () => {
    const pages = world();
    const plan = planRulesRepair(pages, 9);
    const byId = new Map(plan.map((i) => [i.pageId, i]));
    const aspect = ruleOf(byId.get('f-aspect')!.page);
    expect(listOf(aspect.choices[0]).map((o) => [o.id, o.effects])).toEqual([
      ['heron', [{ t: 'sense', sense: 'darkvision', meters: 18 }]],
      ['otter', [{ t: 'speedEqual', mode: 'swim', factor: 1 }]],
    ]);
    expect(ruleOf(byId.get('f-thrall')!.page).effects).toEqual([
      { t: 'uses', id: 'u2', label: 'Lantern Thralls', count: 1, rest: 'long' },
      { t: 'spell', spell: 'sp-call', mode: 'prepared', uses: 'u2' },
    ]);
    expect(byId.get('f-own')).toBeUndefined();
    const head = ruleOf(byId.get('sub')!.page).effects;
    // Hinweise bleiben stehen (nichts wird entfernt), die Zauber kommen mit derselben Stufe dazu.
    expect(head.filter((x) => x.t === 'note')).toHaveLength(4);
    expect(head.filter((x) => x.t === 'spell')).toEqual([
      { t: 'spell', spell: 'sp-glim', mode: 'prepared', level: 3 },
      { t: 'spell', spell: 'sp-dawn', mode: 'prepared', level: 5 },
    ]);
    const after = pages.map((p) => byId.get(p.id)?.page ?? p);
    expect(planRulesRepair(after, 10)).toEqual([]);
    for (const it of plan) {
      const was = pages.find((p) => p.id === it.pageId)!;
      expect(JSON.stringify((it.page.content.content ?? []).filter((n) => n.type !== 'wwBlock'))).toBe(JSON.stringify((was.content.content ?? []).filter((n) => n.type !== 'wwBlock')));
    }
  });

  it('ohne Zauberseite: kein Vorschlag (der Hinweis reicht, bis der Zauber eingefügt ist)', () => {
    const pages = world().filter((p) => p.area !== 'spells');
    expect(planSpellNoteRepair(pages, 9)).toEqual([]);
    expect(spellsFromNotes([{ t: 'note', text: 'Immer vorbereitet ab Stufe 3: 2' }], spellPages())).toEqual([]);
  });
});
