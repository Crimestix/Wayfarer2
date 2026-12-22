import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { deriveCharacter } from './character';
import { newPage } from './pages';
import { emptyRule, type RuleBlock } from './ruleBlocks';
import { buildRulesPackage, isPlayerVisible, playerDoc, RULES_CHUNK_LIMIT, rulesLookup, withChunkHashes } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import { srdFieldId } from './srdFormat';
import type { StatField, StatValue } from './stats';
import type { DocNode, Page, ShelfArea } from './types';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, type SrdSnapshot } from './srdImport';

// ---------------------------------------------------------------- Bausteine einer erfundenen Kampagne

const text = (t: string, marks?: string[]): DocNode => (marks ? { type: 'text', text: t, marks: marks.map((type) => ({ type })) } : { type: 'text', text: t });
const para = (...c: DocNode[]): DocNode => ({ type: 'paragraph', content: c });
const heading = (t: string): DocNode => ({ type: 'heading', attrs: { level: 2 }, content: [text(t)] });
const link = (id: string, label: string): DocNode => ({ type: 'pageLink', attrs: { id, label } });
const secret = (...c: DocNode[]): DocNode => ({ type: 'secret', content: c });
const doc = (...c: DocNode[]): DocNode => ({ type: 'doc', content: c });
const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
const statsNode = (id: string, fields: [string, string, StatField['type']][], values: Record<string, StatValue>): DocNode => ({
  type: 'wwBlock',
  attrs: { data: { kind: 'stats', id, stats: { title: '', def: null, fields: fields.map(([key, name, type]) => ({ id: srdFieldId(key), name, type })), values: Object.fromEntries(Object.entries(values).map(([k, v]) => [srdFieldId(k), v])) } } },
});

let order = 0;
function pg(id: string, title: string, parentId: string | null, area: ShelfArea | null, content: DocNode = doc(para(text(`Regeltext von ${title}.`))), extra: Partial<Page> = {}): Page {
  return { ...newPage({ id, parentId, order: order++, now: 1, title, area }), content, ...extra };
}

const classRule: RuleBlock = {
  ...emptyRule('class'),
  variant: 'class',
  hitDie: 10,
  effects: [{ t: 'prof', what: 'save', ids: ['str', 'con'] }],
  choices: [{ id: 'skills', label: 'Fertigkeiten', count: 2, from: { from: 'skills', only: ['athletics', 'history'] } }],
} as RuleBlock;

function world(): Page[] {
  order = 0;
  return [
    pg('r', 'Regelwerk', null, 'rules'),
    pg('kl', 'Klassen', 'r', 'rules'),
    pg('cls', 'Brandwächter', 'kl', 'rules', doc(ruleNode('cls-rule', classRule), para(text('Wer das Feuer hütet. '), secret(para(text('GEHEIM: der Turm brennt'))), text('Weiter.', ['bold', 'underline'])), { type: 'bulletList', content: [{ type: 'listItem', content: [para(text('Punkt')), secret(para(text('auch geheim')))] }] })),
    pg('feat1', 'Funkenhand', 'cls', 'rules', doc(heading('Funkenhand'), ruleNode('feat1-rule', { ...emptyRule('feature'), variant: 'feature', levels: [1], effects: [{ t: 'resist', damage: ['fire'] }] } as RuleBlock))),
    pg('list', 'Zauberliste des Brandwächters', 'cls', 'rules', doc(para(text('Zaubertricks: ', ['bold']), link('sp1', 'Glimmen')))),
    pg('sp', 'Volk', 'kl', 'rules', doc(ruleNode('sp-rule', emptyRule('species')), heading('Glutblick'), ruleNode('sp-f', { variant: 'feature', levels: [1], choices: [], effects: [{ t: 'sense', sense: 'darkvision', meters: 18 }] }))),
    pg('zr', 'Zauber', null, 'spells'),
    pg('sp1', 'Glimmen', 'zr', 'spells', doc(statsNode('sp1-s', [['spell-level', 'Grad', 'number'], ['school', 'Schule', 'text']], { 'spell-level': 0, school: 'Hervorrufung' }), para(text('Klassen: ', ['bold']), link('cls2', 'Andere')), para(text('Ein Funke.')))),
    pg('sp2', 'Flammenwand', 'zr', 'spells', doc(statsNode('sp2-s', [['spell-level', 'Grad', 'number']], { 'spell-level': 4 }), para(text('Klassen: ', ['bold']), link('cls', 'Brandwächter')))),
    pg('ge', 'Gegenstände', null, 'items'),
    pg('w1', 'Hakenspeer', 'ge', 'items', doc(statsNode('w1-s', [['item-category', 'Kategorie', 'text'], ['damage', 'Schaden', 'text'], ['properties', 'Eigenschaften', 'text'], ['mastery', 'Meisterschaft', 'text']], { 'item-category': 'Nahkampf-Kriegswaffe', damage: '1W8 Stich', properties: 'Weitreichend', mastery: 'Umstoßen' }), para(text('Meisterschaft: ', ['bold']), link('m-topple', 'Umstoßen')))),
    pg('a1', 'Schuppenhemd', 'ge', 'items', doc(statsNode('a1-s', [['item-category', 'Kategorie', 'text'], ['armor-ac', 'RK', 'text'], ['strength', 'Stärke', 'number'], ['stealth', 'Nachteil auf Heimlichkeit', 'text']], { 'item-category': 'Mittelschwere Rüstung', 'armor-ac': '14 + GES-Modifikator (max. 2)', stealth: 'Nachteil' }))),
    pg('a2', 'Turmschild', 'ge', 'items', doc(statsNode('a2-s', [['item-category', 'Kategorie', 'text'], ['armor-ac', 'RK', 'text']], { 'item-category': 'Schild', 'armor-ac': '+2' }))),
    pg('a3', 'Plattenrock', 'ge', 'items', doc(statsNode('a3-s', [['item-category', 'Kategorie', 'text'], ['armor-ac', 'RK', 'text'], ['strength', 'Stärke', 'number']], { 'item-category': 'Schwere Rüstung', 'armor-ac': '17', strength: 15 }))),
    // Nicht für Spieler:
    pg('hid', 'Geheime Regeln', 'r', 'rules', doc(para(text('Nur für mich.'))), { playerHidden: true }),
    pg('hidkid', 'Unterseite davon', 'hid', 'rules'),
    pg('lic', 'Lizenz und Herkunft', 'hid', 'rules', doc(para(text('Lizenztext.'))), { origin: { source: 'srd-5.2.1', id: 'srd-5.2.1:page:license', hash: 'x' } }),
    pg('bin', 'Gelöscht', 'r', 'rules', undefined, { deletedAt: 5, deletedRoot: true }),
    pg('binkid', 'Gelöscht darunter', 'bin', 'rules', undefined, { deletedAt: 5 }),
    pg('tpl', 'Vorlage Klasse', null, null, doc(ruleNode('tpl-rule', emptyRule('class'))), { isTemplate: true }),
    pg('welt', 'Eine Stadt', null, null),
    pg('best', 'Ein Wesen', null, 'bestiary'),
    pg('grp', 'Eine Figur', null, 'party'),
  ];
}

describe('Was zu den Spielern darf', () => {
  const pages = world();
  const get = (id: string) => pages.find((p) => p.id === id);

  it('nur Regelwerk, Zauber, Gegenstände; nie Papierkorb, Vorlagen, Ausgeblendetes samt Unterseiten', () => {
    const vis = (id: string) => isPlayerVisible(get(id)!, get);
    expect(['r', 'cls', 'sp1', 'w1'].map(vis)).toEqual([true, true, true, true]);
    expect(['hid', 'hidkid', 'bin', 'binkid', 'tpl', 'welt', 'best', 'grp'].map(vis)).toEqual(Array(8).fill(false));
    // Die Lizenzseite geht immer mit, auch unter einer ausgeblendeten Seite.
    expect(vis('lic')).toBe(true);
  });

  it('das Paket nennt genau diese Seiten; die Lizenz hängt am nächsten sichtbaren Vorfahren', () => {
    const b = buildRulesPackage(pages, { now: 7 });
    const ids = b.index.pages.map((p) => p.id);
    expect(ids).toEqual(['r', 'kl', 'cls', 'feat1', 'list', 'sp', 'lic', 'zr', 'sp1', 'sp2', 'ge', 'w1', 'a1', 'a2', 'a3']);
    expect(b.index.pages.find((p) => p.id === 'lic')?.parentId).toBe('r');
    expect(b.index.license).toBe('lic');
    expect(b.index.at).toBe(7);
    expect(b.index.format).toBe(1);
    const all = JSON.stringify(b);
    for (const word of ['GEHEIM', 'auch geheim', 'Nur für mich', 'Unterseite davon', 'Gelöscht', 'Eine Stadt', 'Ein Wesen', 'Eine Figur', 'Vorlage Klasse']) expect(all, word).not.toContain(word);
  });
});

describe('Text für Spieler (playerDoc)', () => {
  it('Geheimnisse (auch verschachtelt), Blöcke, Skalen, Fragen, Bilder und fremde Markierungen fallen weg', () => {
    const d = playerDoc(
      doc(
        para(text('A '), secret(para(text('x'))), text('fett', ['bold', 'comment']), text(' u', ['underline'])),
        { type: 'wwBlock', attrs: { data: { kind: 'stats' } } },
        { type: 'scale', attrs: { scale: {} } },
        { type: 'question', attrs: { questionId: 'q' } },
        { type: 'image', attrs: { src: 'bild.png' } },
        { type: 'bulletList', content: [{ type: 'listItem', content: [secret(para(text('y')))] }] },
        { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1 }, content: [secret(para(text('z')))] }] }] },
        { type: 'wwStatblock', content: [{ type: 'wwBlock', attrs: { data: {} } }, para(text('Abschnitt'))] },
        { type: 'neuerKnoten', content: [para(text('unbekannt'))] },
      ),
      new Set(),
    );
    expect(d).toEqual(
      doc(
        para(text('A '), text('fett', ['bold']), text(' u')),
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1 }, content: [{ type: 'paragraph' }] }] }] },
        para(text('Abschnitt')),
      ),
    );
  });

  it('Verweise ins Paket bleiben, Verweise nach außen werden Text', () => {
    const d = playerDoc(doc(para(text('Siehe '), link('in', 'Drinnen'), text(' und '), link('out', 'Draußen'), text('.'))), new Set(['in']));
    expect(d).toEqual(doc(para(text('Siehe '), link('in', 'Drinnen'), text(' und Draußen.'))));
  });

  it('leer bleibt ein gültiges Dokument', () => {
    expect(playerDoc(doc(secret(para(text('x')))), new Set())).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });
});

describe('Verzeichnis', () => {
  const b = buildRulesPackage(world(), { now: 1 });
  const page = (id: string) => b.index.pages.find((p) => p.id === id)!;

  it('Regelbausteine in Textreihenfolge, mit der Überschrift davor', () => {
    expect(page('cls').rules).toEqual([{ id: 'cls-rule', rule: classRule }]);
    expect(page('sp').rules.map((r) => `${r.id}:${r.rule.variant}:${r.title ?? ''}`)).toEqual(['sp-rule:species:', 'sp-f:feature:Glutblick']);
    expect(page('feat1').rules[0]?.title).toBe('Funkenhand');
  });

  it('Zauber: Grad aus dem Werte-Block, Klassen aus der Zeile „Klassen:“ und den Zauberlisten', () => {
    expect(page('sp1').spell).toMatchObject({ level: 0, classes: ['cls', 'cls2'] });
    expect(page('sp2').spell).toMatchObject({ level: 4, classes: ['cls'] });
    expect(page('zr').spell).toBeUndefined();
  });

  it('„Klassen:“ nur als Text: Namen und Zweitnamen der Klassenseiten zählen, Unbekanntes nicht', () => {
    order = 0;
    const pages = [
      ...world(),
      pg('cls3', 'Aschenhüter', 'kl', 'rules', doc(ruleNode('cls3-rule', classRule)), { aliases: ['Aschewart'] }),
      pg('sp3', 'Aschenregen', 'zr', 'spells', doc(statsNode('sp3-s', [['spell-level', 'Grad', 'number']], { 'spell-level': 1 }), para(text('Klassen: Brandwächter, Aschewart und Niemand.')))),
      pg('sp4', 'Glutfaden', 'zr', 'spells', doc(statsNode('sp4-s', [['spell-level', 'Grad', 'number']], { 'spell-level': 2 }), para(text('Klassen:', ['bold']), text(' aschenhüter; '), link('cls', 'Brandwächter')))),
    ];
    const p2 = buildRulesPackage(pages, { now: 1 }).index.pages;
    const sp = (id: string) => p2.find((p) => p.id === id)?.spell?.classes;
    expect(sp('sp3')).toEqual(['cls', 'cls3']);
    expect(sp('sp4')).toEqual(['cls', 'cls3']);
  });

  it('Kurzinfo: Regelseiten mit Kopf-Baustein ohne eigene Kurzfassung bekommen die Zeile für Spieler', () => {
    expect(page('cls').summary).toBe('Trefferwürfel W10');
    expect(page('sp').summary).toBe('Mittelgroß · 9 m · Dunkelsicht');
    expect(page('feat1').summary).toBeUndefined();
    order = 0;
    const own = buildRulesPackage(world().map((p) => (p.id === 'cls' ? { ...p, summary: 'Eigene Zeile' } : p)), { now: 1 }).index.pages;
    expect(own.find((p) => p.id === 'cls')?.summary).toBe('Eigene Zeile');
  });

  it('Waffen und Rüstungen aus dem Werte-Block', () => {
    expect(page('w1').item).toEqual({ kind: 'weapon', weapon: { category: 'martial', ranged: false, mastery: 'Umstoßen', masteryPage: 'm-topple', damage: '1W8 Stich', properties: 'Weitreichend' } });
    expect(page('a1').item).toEqual({ kind: 'armor', armor: { type: 'medium', base: 14, dexMax: 2, stealthDisadvantage: true } });
    expect(page('a2').item).toEqual({ kind: 'armor', armor: { type: 'shield', base: 0, dexMax: 0, bonus: 2 } });
    expect(page('a3').item).toEqual({ kind: 'armor', armor: { type: 'heavy', base: 17, dexMax: 0, strength: 15 } });
  });

  it('Texte stehen in Stücken, das Verzeichnis nennt das Stück; Werte als Zeilen', () => {
    expect(b.chunks).toHaveLength(1);
    expect(page('cls').chunk).toBe(0);
    const t = b.chunks[0]!.texts['cls']!;
    expect(JSON.stringify(t)).toContain('Wer das Feuer hütet.');
    expect(JSON.stringify(t)).not.toContain('wwBlock');
    expect(b.chunks[0]!.texts['sp1']?.facts).toEqual([
      ['Grad', '0'],
      ['Schule', 'Hervorrufung'],
    ]);
    // Seiten ohne Text haben keinen Eintrag im Stück.
    expect(b.chunks[0]!.texts['zr']).toBeDefined();
  });

  it('Hinweise: mehrere Kopf-Bausteine, doppelte Kennungen von Wahlen, Zauber ohne Grad', () => {
    const pages = [
      pg('x', 'Doppelt', null, 'rules', doc(ruleNode('x1', emptyRule('class')), ruleNode('x2', emptyRule('species')))),
      pg('y', 'Gleiche Wahl', null, 'rules', doc(ruleNode('y1', { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'c', label: '', count: 1, from: { from: 'skills' } }] }), ruleNode('y2', { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'c', label: '', count: 1, from: { from: 'skills' } }] }))),
      pg('z', 'Ohne Grad', null, 'spells', doc(statsNode('z-s', [['school', 'Schule', 'text']], { school: 'x' }))),
    ];
    expect(buildRulesPackage(pages, { now: 0 }).hints).toEqual([
      '„Doppelt“: mehrere Kopf-Bausteine (Klasse, Spezies) – es zählt nur der erste.',
      '„Gleiche Wahl“: Wahlen mit gleicher Kennung (c) – sie teilen sich ihre Antworten.',
      'Zauber „Ohne Grad“: Grad fehlt – er erscheint in keiner Auswahl.',
    ]);
  });

  it('nur das Verzeichnis (texts: false): keine Stücke, sonst gleich', () => {
    const only = buildRulesPackage(world(), { now: 1, texts: false });
    expect(only.chunks).toEqual([]);
    expect(only.index.pages.every((p) => p.chunk === undefined)).toBe(true);
    expect(only.index.pages.map(({ chunk, ...p }) => (void chunk, p))).toEqual(b.index.pages.map(({ chunk, ...p }) => (void chunk, p)));
  });
});

const bytes = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length;

describe('Stücke und Fingerabdruck', () => {
  it('Stücke bleiben unter der Grenze, in Baumreihenfolge; eine zu große Seite wird gekürzt, nie weggelassen', () => {
    order = 0;
    const long = (n: number) => doc(...Array.from({ length: n }, (_, i) => para(text(`Absatz ${i} `.repeat(20)))));
    const pages = [pg('a', 'A', null, 'rules', long(5)), pg('b', 'B', null, 'rules', long(5)), pg('c', 'C', null, 'rules', long(5)), pg('d', 'Riesig', null, 'rules', long(60))];
    const limit = 3000;
    const b = buildRulesPackage(pages, { now: 0, limit });
    expect(b.chunks.length).toBeGreaterThan(2);
    for (const c of b.chunks) expect(bytes(c)).toBeLessThanOrEqual(limit);
    const chunkOf = b.index.pages.map((p) => p.chunk);
    expect(chunkOf).toEqual([...chunkOf].sort());
    expect(b.hints).toEqual(['„Riesig“: Text zu lang für die Spieler-App – gekürzt.']);
    const riesig = b.chunks[b.index.pages.find((p) => p.id === 'd')!.chunk!]!.texts['d']!;
    expect(JSON.stringify(riesig)).toContain('gekürzt');
    expect(RULES_CHUNK_LIMIT).toBe(1_500_000);
  });

  it('gleiche Eingabe → gleiches Paket und gleicher Fingerabdruck; Zeitpunkt und Reihenfolge der Eingabe egal', () => {
    const a = buildRulesPackage(world(), { now: 1 });
    const b = buildRulesPackage(world(), { now: 1 });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(buildRulesPackage(world(), { now: 99 }).fingerprint).toBe(a.fingerprint);
    expect(buildRulesPackage([...world()].reverse(), { now: 1 }).fingerprint).toBe(a.fingerprint);
    expect(a.fingerprint).toMatch(/^[0-9a-f]{28}$/);
  });

  it('eine Änderung im Text oder an einem Baustein ändert den Fingerabdruck; ein Geheimnis nicht', () => {
    const base = buildRulesPackage(world(), { now: 1 }).fingerprint;
    const changed = world().map((p) => (p.id === 'sp1' ? { ...p, content: doc(para(text('Anders.'))) } : p));
    expect(buildRulesPackage(changed, { now: 1 }).fingerprint).not.toBe(base);
    const secretOnly = world().map((p) => (p.id === 'cls' ? { ...p, content: { ...p.content, content: [...(p.content.content ?? []), secret(para(text('Neues Geheimnis')))] } } : p));
    expect(buildRulesPackage(secretOnly, { now: 1 }).fingerprint).toBe(base);
    const hidden = world().map((p) => (p.id === 'sp2' ? { ...p, playerHidden: true as const } : p));
    expect(buildRulesPackage(hidden, { now: 1 }).fingerprint).not.toBe(base);
  });

  it('Zauber ohne Werte-Block oder ohne Klasse: Hinweis bei der Freigabe statt still leerer Wahlen', () => {
    const pages = [
      ...world(),
      pg('sp3', 'Windstoß', 'zr', 'spells', doc(para(text('Ein Stoß.')))),
      pg('sp4', 'Donnerruf', 'zr', 'spells', doc(statsNode('sp4-s', [['spell-level', 'Grad', 'number']], { 'spell-level': 1 }))),
    ];
    const hints = buildRulesPackage(pages, { now: 0 }).hints;
    expect(hints).toContain('Zauber „Windstoß“: kein Werte-Block mit „Grad“ (Zauber-Vorlage) – er erscheint in keiner Auswahl.');
    expect(hints.some((h) => h.startsWith('Zauber „Donnerruf“ gehört zu keiner Klasse'))).toBe(true);
    expect(hints.some((h) => h.includes('„Zauber“'))).toBe(false); // die Gruppe selbst nicht
  });

  it('Bausteine, Überschriften und Werte in einem Geheimnis gehen nie hinaus', () => {
    const base = buildRulesPackage(world(), { now: 1 });
    const pact: RuleBlock = { variant: 'feature', levels: [3], choices: [], effects: [{ t: 'note', text: 'Der Patron ist in Wahrheit der Turm.' }] };
    const levels = { kind: 'levels', id: 'lv-geheim', levels: { columns: [], rows: [{ level: 1, cells: {} }] } };
    const withSecret = world().map((p) =>
      p.id === 'cls'
        ? { ...p, content: { ...p.content, content: [...(p.content.content ?? []), secret(heading('Der Pakt mit dem Turm'), ruleNode('pakt', pact), { type: 'wwBlock', attrs: { data: levels } })] } }
        : p,
    );
    const pkg = buildRulesPackage(withSecret, { now: 1 });
    const json = JSON.stringify(pkg.index);
    expect(json).not.toContain('Pakt');
    expect(json).not.toContain('Patron');
    expect(pkg.index.pages.find((x) => x.id === 'cls')?.levels).toBeNull();
    expect(pkg.fingerprint).toBe(base.fingerprint);
  });

  it('Prüfsummen der gepackten Stücke kommen ins Verzeichnis', () => {
    const b = buildRulesPackage(world(), { now: 1 });
    const index = withChunkHashes(b.index, [{ hash: 'a'.repeat(64), bytes: 10 }]);
    expect(index.chunks).toEqual([{ hash: 'a'.repeat(64), bytes: 10 }]);
    expect(index.pages).toBe(b.index.pages);
  });
});

describe('Weltwerk-Seiten → Paket → Ableitung (wie in der App)', () => {
  it('eine eigene Klasse mit Fähigkeit und eine Spezies mit eingebettetem Merkmal', () => {
    const b = buildRulesPackage(world(), { now: 0, texts: false });
    const rules = rulesLookup(b.index.pages);
    let t = 0;
    const apply = (e: CharEntries, ch: CharChanges) => mergeEntries(e, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged;
    let e = apply({}, { [B.level(1)]: { cls: 'cls', hp: null }, [B.species]: 'sp', [B.abilityBase('con')]: 12 });
    e = apply(e, { [B.choice('cls', 'skills', 1)]: ['history'] });
    const d = deriveCharacter(rules, e);
    expect(d.hp.max).toBe(11);
    expect(d.proficiencies.saves).toEqual(['str', 'con']);
    expect(d.proficiencies.skills).toEqual(['history']);
    expect(d.resist).toEqual([{ damage: 'fire', immune: false }]);
    expect(d.senses).toEqual([{ sense: 'darkvision', meters: 18 }]);
    expect(d.features.map((f) => f.title)).toEqual(['Brandwächter', 'Funkenhand', 'Glutblick']);
    expect(d.choices.find((c) => c.path === B.choice('cls', 'skills', 1))?.missing).toBe(1);
  });
});

describe('Echter Schnappschuss (SRD 5.2.1)', () => {
  const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
  const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
  const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
  const plan = planSrdImport(snapshot, byName('structure') as SrdStructure, [], [], 1000);
  const b = buildRulesPackage(plan.pages, { now: 0 });
  const pages = new Map(b.index.pages.map((p) => [p.id, p]));

  it('Waffen, Rüstungen und Zauber lassen sich lesen; Stücke unter der Grenze; Lizenz dabei', () => {
    const weapons = b.index.pages.filter((p) => p.item?.kind === 'weapon');
    const armor = b.index.pages.filter((p) => p.item?.kind === 'armor');
    expect(weapons).toHaveLength(38);
    expect(armor).toHaveLength(13);
    expect(weapons.every((w) => w.item?.weapon?.mastery !== '' && w.item?.weapon?.masteryPage)).toBe(true);
    const weapon = (id: string) => pages.get(srdPageId(`srd-5.2.1:equipment:${id}`))?.item?.weapon;
    expect(weapon('dagger')).toMatchObject({ category: 'simple', ranged: false, mastery: 'Einkerben' });
    expect(weapon('longsword')).toMatchObject({ category: 'martial', ranged: false });
    expect(weapon('longbow')).toMatchObject({ category: 'martial', ranged: true });
    expect(weapons.filter((w) => w.item?.weapon?.category === 'simple')).toHaveLength(14);
    const ac = (id: string) => pages.get(srdPageId(id))?.item?.armor;
    expect(ac('srd-5.2.1:equipment:leather-armor')).toEqual({ type: 'light', base: 11, dexMax: null });
    expect(ac('srd-5.2.1:equipment:chain-mail')).toEqual({ type: 'heavy', base: 16, dexMax: 0, strength: 13, stealthDisadvantage: true });
    expect(ac('srd-5.2.1:equipment:half-plate-armor')).toMatchObject({ type: 'medium', base: 15, dexMax: 2 });
    expect(ac('srd-5.2.1:equipment:shield')).toEqual({ type: 'shield', base: 0, dexMax: 0, bonus: 2 });
    const spells = b.index.pages.filter((p) => p.spell);
    expect(spells.length).toBeGreaterThan(300);
    expect(spells.every((s) => s.spell!.classes.length > 0)).toBe(true);
    const mending = pages.get(srdPageId('srd-5.2.1:spells:mending'));
    expect(mending?.spell).toEqual({
      level: 0,
      classes: ['bard', 'cleric', 'druid', 'sorcerer', 'wizard'].map((c) => srdPageId(`srd-5.2.1:classes:${c}`)).sort(),
      school: 'Verwandlungsmagie',
      castingTime: '1 Minute',
      range: 'Berührung',
      components: 'V, G, M (zwei Magnetsteine)',
      duration: 'Unmittelbar',
      concentration: false,
      ritual: false,
    });
    expect(b.index.license).toBe(srdPageId('srd-5.2.1:page:license'));
    for (const c of b.chunks) expect(bytes(c)).toBeLessThanOrEqual(RULES_CHUNK_LIMIT);
    expect(b.hints).toEqual([]);
  });

  it('Zauber: Angriff, Rettungswurf und Wirkung nur, wo der Text es sagt', () => {
    const sp = (id: string) => pages.get(srdPageId(`srd-5.2.1:spells:${id}`))?.spell;
    expect(sp('fire-bolt')).toMatchObject({ attack: 'ranged', effect: { kind: 'damage', dice: '1W10', damage: 'fire', cantripStep: 1 } });
    expect(sp('fire-bolt')?.save).toBeUndefined();
    expect(sp('fireball')).toMatchObject({ save: 'dex', effect: { kind: 'damage', dice: '8W6', damage: 'fire' } });
    expect(sp('fireball')?.effect?.cantripStep).toBeUndefined();
    expect(sp('fireball')?.attack).toBeUndefined();
    expect(sp('cure-wounds')).toMatchObject({ effect: { kind: 'heal', dice: '2W8', addMod: true, slotStep: 2, slotFrom: 1 } });
    expect(sp('fireball')?.effect).toMatchObject({ slotStep: 1, slotFrom: 3 });
    expect(sp('fire-bolt')?.effect?.slotStep).toBeUndefined();
    expect(sp('magic-missile')).toMatchObject({ effect: { shots: { count: 3, word: 'dart', slot: 1 } } });
    expect(sp('magic-missile')?.upcastNote).toBeUndefined();
    expect(sp('healing-word')).toMatchObject({ castingTime: 'Bonusaktion', effect: { kind: 'heal', addMod: true } });
    expect(sp('sacred-flame')).toMatchObject({ save: 'dex', effect: { kind: 'damage', damage: 'radiant', cantripStep: 1 } });
    expect(sp('shield')?.castingTime).toMatch(/^Reaktion/);
    expect(sp('detect-magic')).toMatchObject({ concentration: true, ritual: true });
    expect(sp('mending')?.effect).toBeUndefined();
  });

  it('Gegenstände: Gewicht in kg, Preis und Einstimmung', () => {
    const item = (id: string) => pages.get(srdPageId(`srd-5.2.1:${id}`))?.item;
    expect(item('equipment:dagger')).toMatchObject({ kind: 'weapon', weight: 0.5, cost: '2 GM' });
    expect(item('equipment:longsword')?.weight).toBeGreaterThan(1);
    const magic = b.index.pages.filter((p) => p.item?.kind === 'magic');
    expect(magic.length).toBeGreaterThan(100);
    expect(magic.some((p) => p.item?.attunement === true)).toBe(true);
    expect(magic.some((p) => p.item?.attunement !== true)).toBe(true);
    // Gewöhnliche Ausrüstung ist kein magischer Gegenstand (auch wenn die Feldliste ein leeres Feld „Seltenheit“ hat).
    expect(magic.every((p) => p.area === 'items' && p.item !== undefined)).toBe(true);
    const gear = b.index.pages.filter((p) => /^(Köcher|Gewölbeforscherausrüstung|Seil)$/.test(p.title));
    expect(gear.length).toBeGreaterThan(0);
    expect(gear.every((p) => p.item?.kind === 'gear')).toBe(true);
  });
});
