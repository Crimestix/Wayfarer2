// WW-02: eingefügte Hintergründe – Talent und Startausrüstung, die nur als Text auf der Seite stehen, gelten im
// Regelpaket (die Seite bleibt unverändert); Gold wird bei Wechsel und Nachtrag nie doppelt gutgeschrieben.
// Alle Namen und Sätze erfunden.
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, P, viewOf, type CharEntries } from './charDoc';
import { chooseClassChanges, deriveCharacter, equipAlreadyOwned, equipChanges } from './character';
import { newPage } from './pages';
import { emptyRule, type EquipOption, type RuleBlock } from './ruleBlocks';
import { buildRulesPackage, rulesLookup, textCompletion, type RulesPage } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import { srdFieldId } from './srdFormat';
import type { DocNode, Page, ShelfArea } from './types';

const text = (t: string, marks?: string[]): DocNode => (marks ? { type: 'text', text: t, marks: marks.map((type) => ({ type })) } : { type: 'text', text: t });
const para = (...c: DocNode[]): DocNode => ({ type: 'paragraph', content: c });
const doc = (...c: DocNode[]): DocNode => ({ type: 'doc', content: c });
const link = (id: string, label: string): DocNode => ({ type: 'pageLink', attrs: { id, label } });
const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
const equipStats = (id: string, value: string): DocNode => ({
  type: 'wwBlock',
  attrs: { data: { kind: 'stats', id, stats: { title: '', def: null, fields: [{ id: srdFieldId('starting-equipment'), name: 'Ausrüstung', type: 'text' }], values: { [srdFieldId('starting-equipment')]: value } } } },
});
const itemStats = (id: string): DocNode => ({
  type: 'wwBlock',
  attrs: { data: { kind: 'stats', id, stats: { title: '', def: null, fields: [{ id: srdFieldId('weight'), name: 'Gewicht', type: 'text' }], values: { [srdFieldId('weight')]: '0,5 kg' } } } },
});

let order = 0;
const pg = (id: string, title: string, parentId: string | null, area: ShelfArea, content: DocNode, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId, order: order++, now: 1, title, area }), content, ...extra });

const featRule = (extra: Partial<RuleBlock> = {}): RuleBlock => ({ ...emptyRule('feat'), category: 'origin', ...extra }) as RuleBlock;
const STEADY: RuleBlock = featRule({ effects: [{ t: 'uses', id: 'u0', label: 'Ruhige Hand', count: { pb: true }, rest: 'long' }] });
const bgRule = (extra: Partial<RuleBlock> = {}): RuleBlock => ({ ...emptyRule('background'), abilities: ['dex', 'wis', 'cha'], ...extra }) as RuleBlock;
const EQUIP_TEXT = "Choose A or B: (A) Lantern, 2 Pouches, Glimmer Jar, 9 GP; or (B) 50 GP";

/** Erfundene Kampagne: Hintergrund „Lampenwärter“ (eingefügt, Talent nur als Text), Talent „Steady Hands“ (englisch, später angelegt). */
function world(more: Page[] = []): Page[] {
  order = 0;
  return [
    pg('r', 'Regelwerk', null, 'rules', doc()),
    pg('cls', 'Bastler', 'r', 'rules', doc(ruleNode('cls-rule', { ...emptyRule('class'), hitDie: 8 } as RuleBlock)), { aliases: ['Tinkerer'] }),
    pg('sp', 'Nebelvolk', 'r', 'rules', doc(ruleNode('sp-rule', { ...emptyRule('species'), choices: [{ id: 'feat', label: 'Talent', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'origin' } }] } as RuleBlock))),
    pg('bg', 'Lampenwärter', 'r', 'rules', doc(ruleNode('bg-rule', bgRule()), equipStats('bg-s', EQUIP_TEXT), para(text('Talent: ', ['bold']), text('Steady Hands')), para(text('Wer die Lampen anzündet.')))),
    pg('ft', 'Steady Hands', 'r', 'rules', doc(ruleNode('ft-rule', STEADY), para(text('Erfundenes Talent.')))),
    pg('ge', 'Gegenstände', null, 'items', doc()),
    pg('i-lat', 'Laterne', 'ge', 'items', doc(itemStats('i-lat-s')), { aliases: ['Lantern'] }),
    pg('i-beu', 'Beutel', 'ge', 'items', doc(itemStats('i-beu-s')), { aliases: ['Pouch'] }),
    ...more,
  ];
}

const packed = (pages: readonly Page[]) => buildRulesPackage(pages, { now: 0, texts: false });
const headOf = (rp: RulesPage | undefined): RuleBlock | undefined => rp?.rules[0]?.rule;
const pageOf = (pages: readonly Page[], id: string) => packed(pages).index.pages.find((p) => p.id === id);

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}

describe('Talent eines Hintergrunds aus dem Text (WW-02a)', () => {
  it('später angelegte Talentseite: das Paket verknüpft, die Seite bleibt unverändert', () => {
    const pages = world();
    const before = JSON.stringify(pages);
    const rule = headOf(pageOf(pages, 'bg'));
    expect(rule?.variant === 'background' && rule.feat).toEqual({ page: 'ft' });
    expect(JSON.stringify(pages)).toBe(before);
  });

  it('englischer Text, deutsche Talentseite mit englischem Zweitnamen: Treffer', () => {
    const pages = world().map((p) => (p.id === 'ft' ? { ...p, title: 'Ruhige Hände', aliases: ['Steady Hands'] } : p));
    const rule = headOf(pageOf(pages, 'bg'));
    expect(rule?.variant === 'background' && rule.feat).toEqual({ page: 'ft' });
  });

  it('zwei Talentseiten gleichen Namens: kein Treffer, aber ein Hinweis', () => {
    const pages = world([pg('ft2', 'Steady Hands', 'r', 'rules', doc(ruleNode('ft2-rule', featRule())))]);
    const b = packed(pages);
    const rule = headOf(b.index.pages.find((p) => p.id === 'bg'));
    expect(rule?.variant === 'background' && rule.feat).toBeNull();
    expect(b.hints.some((h) => h.includes('Lampenwärter') && h.includes('Steady Hands') && h.includes('mehrfach'))).toBe(true);
  });

  it('fehlende Talentseite: Hinweis bei der Freigabe', () => {
    const pages = world().filter((p) => p.id !== 'ft');
    expect(packed(pages).hints.some((h) => h.includes('„Steady Hands“ nicht im Regelwerk gefunden'))).toBe(true);
  });

  it('ein selbst gesetztes Talent bleibt, auch wenn der Text etwas anderes nennt', () => {
    const other = pg('ft3', 'Lichtgespür', 'r', 'rules', doc(ruleNode('ft3-rule', featRule())));
    const pages = world([other]).map((p) => (p.id === 'bg' ? { ...p, content: doc(ruleNode('bg-rule', bgRule({ feat: { page: 'ft3' } } as Partial<RuleBlock>)), para(text('Talent: ', ['bold']), text('Steady Hands'))) } : p));
    const rule = headOf(pageOf(pages, 'bg'));
    expect(rule?.variant === 'background' && rule.feat).toEqual({ page: 'ft3' });
  });

  it('Zusatz in Klammern nennt eine Klasse (Zweitname): Klasse der Zauberliste kommt dazu', () => {
    const pages = world().map((p) => (p.id === 'bg' ? { ...p, content: doc(ruleNode('bg-rule', bgRule({ feat: { page: 'ft' } } as Partial<RuleBlock>)), para(text('Talent: ', ['bold']), link('ft', 'Steady Hands'), text(' (Tinkerer)'))) } : p));
    const rule = headOf(pageOf(pages, 'bg'));
    expect(rule?.variant === 'background' && rule.feat).toEqual({ page: 'ft', param: 'cls' });
  });

  it('Nutzungen des Talents über den Hintergrund wie über die Wahl der Spezies (ÜB, Lange Rast)', () => {
    const rules = rulesLookup(packed(world()).index.pages);
    const base = apply({}, chooseClassChanges({}, 'cls'), { [B.level(2)]: { cls: 'cls', hp: 5 } }, { [B.level(3)]: { cls: 'cls', hp: 5 } });
    const viaBg = deriveCharacter(rules, apply(base, { [B.background]: 'bg' }));
    const viaSp = deriveCharacter(rules, apply(base, { [B.species]: 'sp', [B.choice('sp', 'feat', 1)]: ['ft'] }));
    const strip = (u: { max: number; rest: string; label: string; by?: unknown }) => ({ max: u.max, rest: u.rest, label: u.label, by: u.by });
    expect(viaBg.play.uses.map(strip)).toEqual([{ max: 2, rest: 'long', label: 'Ruhige Hand', by: { pb: true } }]);
    expect(viaSp.play.uses.map(strip)).toEqual(viaBg.play.uses.map(strip));
    expect(viaBg.features.some((f) => f.title === 'Steady Hands')).toBe(true);
  });

  it('gespeicherte Figur mit alten Wahlen: kein Eintrag verschwindet', () => {
    const e = apply({}, chooseClassChanges({}, 'cls'), { [B.background]: 'bg', [B.choice('bg', 'abilities', 1)]: ['dex', 'wis', 'dex'], [B.choice('alt-hg', 'tool', 1)]: ['gaming-set-dice'] });
    const keys = Object.keys(e).sort();
    const d = deriveCharacter(rulesLookup(packed(world()).index.pages), e);
    expect(Object.keys(e).sort()).toEqual(keys);
    expect(d.hints.filter((h) => h.includes('alt-hg'))).toEqual([]);
  });
});

describe('Startausrüstung eines Hintergrunds aus dem Text (WW-02b)', () => {
  it('Wertefeld „Ausrüstung“ → Möglichkeiten A und B im Paket, Seite unverändert, Unbekanntes als Hinweis', () => {
    const pages = world();
    const before = JSON.stringify(pages);
    const b = packed(pages);
    const rule = headOf(b.index.pages.find((p) => p.id === 'bg'));
    expect(rule?.variant === 'background' && rule.equipment).toEqual([
      { id: 'A', items: [{ page: 'i-lat', name: 'Laterne', qty: 1 }, { page: 'i-beu', name: 'Beutel', qty: 2 }, { name: 'Glimmer Jar', qty: 1 }], gold: 9 },
      { id: 'B', items: [], gold: 50 },
    ]);
    expect(b.hints.some((h) => h.includes('Lampenwärter') && h.includes('Glimmer Jar'))).toBe(true);
    expect(JSON.stringify(pages)).toBe(before);
  });

  it('gepflegte Möglichkeiten bleiben genau so', () => {
    const own: EquipOption[] = [{ id: 'A', items: [{ name: 'Docht', qty: 3 }], gold: 1 }];
    const pages = world().map((p) => (p.id === 'bg' ? { ...p, content: doc(ruleNode('bg-rule', bgRule({ equipment: own } as Partial<RuleBlock>)), equipStats('bg-s', EQUIP_TEXT)) } : p));
    const rule = headOf(pageOf(pages, 'bg'));
    expect(rule?.variant === 'background' && rule.equipment).toEqual(own);
  });

  it('von Hand gebauter Baustein (andere Kennung) bleibt leer: kein Talent, keine Ausrüstung aus dem Text', () => {
    const pages = world().map((p) => (p.id === 'bg' ? { ...p, content: doc(ruleNode('hand9', bgRule()), equipStats('bg-s', EQUIP_TEXT), para(text('Talent: ', ['bold']), text('Steady Hands'))) } : p));
    const rule = headOf(packed(pages).index.pages.find((p) => p.id === 'bg'));
    expect(rule?.variant === 'background' && [rule.feat, rule.equipment]).toEqual([null, []]);
  });

  it('Formular: „Aus dem Text“ nennt nur, was der Baustein nicht hat', () => {
    const pages = world();
    const rp = pageOf(pages, 'bg');
    const add = textCompletion(bgRule(), 'bg-rule', rp);
    expect(add?.feat).toEqual({ page: 'ft' });
    expect(add?.equipment?.map((o) => o.id)).toEqual(['A', 'B']);
    expect(textCompletion(headOf(rp)!, 'bg-rule', rp)).toBeNull();
  });

  it('Wahl der Ausrüstung: in der Ableitung, Gold einmal, A → B → A → A ohne Doppel', () => {
    const rules = rulesLookup(packed(world()).index.pages);
    let e = apply({}, chooseClassChanges({}, 'cls'), { [B.background]: 'bg' });
    expect(deriveCharacter(rules, e).equipment.map((x) => x.source)).toEqual(['bg']);
    for (const pick of ['A', 'B', 'A', 'A'] as const) e = apply(e, equipChanges(rules, e, 'bg', pick));
    expect(e[P.state('gp')]?.v).toBe(9);
    const inv = viewOf(e).inventory;
    expect(inv.map((i) => [i.name, i.qty])).toEqual([['Laterne', 1], ['Beutel', 2], ['Glimmer Jar', 1]]);
  });

  it('Möglichkeiten nach der Wahl geändert: abgezogen wird, was gutgeschrieben wurde', () => {
    const rules9 = rulesLookup(packed(world()).index.pages);
    let e = apply({}, { [B.background]: 'bg', [P.state('gp')]: 3 });
    e = apply(e, equipChanges(rules9, e, 'bg', 'A'));
    expect(e[P.state('gp')]?.v).toBe(12);
    const changed = world().map((p) => (p.id === 'bg' ? { ...p, content: doc(ruleNode('bg-rule', bgRule()), equipStats('bg-s', EQUIP_TEXT.replace('9 GP', '12 GP')), para(text('Talent: ', ['bold']), text('Steady Hands'))) } : p));
    const rules12 = rulesLookup(packed(changed).index.pages);
    e = apply(e, equipChanges(rules12, e, 'bg', 'B'));
    expect(e[P.state('gp')]?.v).toBe(3 + 50);
  });

  it('ältere Figur ohne gemerktes Gold: Rechnung wie bisher', () => {
    const rules = rulesLookup(packed(world()).index.pages);
    let e = apply({}, { [B.background]: 'bg', [P.state('gp')]: 20, [B.equip('bg')]: 'A' });
    e = apply(e, equipChanges(rules, e, 'bg', 'B'));
    expect(e[P.state('gp')]?.v).toBe(20 - 9 + 50);
  });

  it('Klassen-Ausrüstung bleibt, bis der Spieler das Paket des Hintergrunds wählt; Hinweis auf Gleichnamiges', () => {
    const rules = rulesLookup(packed(world()).index.pages);
    let e = apply({}, { [B.background]: 'bg', [P.state('gp')]: 7, [P.item('hand1', 'name')]: 'Laterne', [P.item('hand1', 'qty')]: 1 });
    const d = deriveCharacter(rules, e);
    expect(d.equipment.find((x) => x.source === 'bg')?.pick).toBeNull();
    expect(e[P.state('gp')]?.v).toBe(7);
    expect(equipAlreadyOwned(rules, e, 'bg')).toEqual(['Laterne']);
    e = apply(e, equipChanges(rules, e, 'bg', 'B'));
    expect(viewOf(e).inventory.map((i) => i.name)).toEqual(['Laterne']);
  });

  it('„(same as above)“ nimmt das gewählte Werkzeug derselben Quelle', () => {
    const pages = world().map((p) => (p.id === 'bg' ? { ...p, content: doc(ruleNode('bg-rule', bgRule({ choices: [{ id: 'tool', label: 'Werkzeug', count: 1, from: { from: 'tools' } }] } as Partial<RuleBlock>)), equipStats('bg-s', "Choose A or B: (A) Crafter's Kit (same as above), 4 GP; or (B) 50 GP")) } : p));
    const rules = rulesLookup(packed(pages).index.pages);
    let e = apply({}, { [B.background]: 'bg', [B.choice('bg', 'tool', 1)]: ['smiths-tools'] });
    e = apply(e, equipChanges(rules, e, 'bg', 'A'));
    expect(viewOf(e).inventory.map((i) => i.name)).toEqual(['Schmiedewerkzeug']);
  });
});
