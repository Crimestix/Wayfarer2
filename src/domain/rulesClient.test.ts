import { describe, expect, it } from 'vitest';
import { B } from './build';
import { deriveCharacter } from './character';
import { chunkHashOf, docSection, docTextLength, missingBlobs, playerRuleLine, reviveRulesChunk, reviveRulesIndex, rulesBlobUrl, unusedBlobs } from './rulesClient';
import { buildRulesPackage, RULES_FORMAT, rulesLookup, withChunkHashes, type RulesIndex, type RulesRelease } from './rulesPackage';
import { spellGroups } from './spellPick';
import { SRD_CATEGORIES, type SrdStructure } from './srdFormat';
import { planSrdImport, type SrdSnapshot } from './srdImport';
import type { DocNode } from './types';
import { FULL_WORLD, HAGEL, LEUCHTTURM, NEBELVOLK, WACHSAM } from './__fixtures__/rulesWorld';
import { CHRONIST, RUNENSCHREIBER, SPELL_WORLD } from './__fixtures__/spellWorld';

const h = (c: string): string => c.repeat(64);

describe('Regelpaket in der App lesen', () => {
  it('Verzeichnis übersteht JSON unverändert, Kaputtes fällt einzeln weg', () => {
    const index: RulesIndex = { format: RULES_FORMAT, at: 5, pages: FULL_WORLD, chunks: [{ hash: h('a'), bytes: 10 }], license: null };
    const back = reviveRulesIndex(JSON.parse(JSON.stringify(index)));
    expect(back).toEqual(JSON.parse(JSON.stringify(index)));
    const broken = reviveRulesIndex({ ...index, pages: [{ id: '' }, { id: 'x', area: 'lore' }, null, FULL_WORLD[0], FULL_WORLD[0]], chunks: [{ hash: 'kurz' }] });
    expect(broken?.pages).toHaveLength(1);
    expect(broken?.chunks).toEqual([]);
    expect(reviveRulesIndex({ format: 99, pages: [] })).toBeNull();
    expect(reviveRulesIndex(null)).toBeNull();
  });

  it('Textstück: Dokumente und Werte, Unbrauchbares fällt weg', () => {
    const chunk = reviveRulesChunk({
      format: RULES_FORMAT,
      texts: { a: { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hallo', marks: [{ type: 'bold' }, 3] }] }] }, facts: [['Grad', '1'], ['kaputt']] }, b: { doc: 'nein' } },
    });
    expect(Object.keys(chunk?.texts ?? {})).toEqual(['a']);
    expect(chunk?.texts['a']?.facts).toEqual([['Grad', '1']]);
    expect(chunk?.texts['a']?.doc.content?.[0]?.content?.[0]?.marks).toEqual([{ type: 'bold' }]);
    expect(reviveRulesChunk({ format: RULES_FORMAT })).toBeNull();
  });

  it('Adressen, Stücke, fehlende und unbenutzte Blobs', () => {
    expect(rulesBlobUrl({ table: 't1', player: 'p 1', key: 'k&' }, h('b'))).toBe(`/api/t/t1/regeln/${h('b')}?p=p%201&s=k%26`);
    const index: RulesIndex = { format: RULES_FORMAT, at: 0, pages: [{ ...FULL_WORLD[0]!, chunk: 0 }, FULL_WORLD[1]!], chunks: [{ hash: h('c'), bytes: 1 }], license: null };
    expect(chunkHashOf(index, FULL_WORLD[0]!.id)).toBe(h('c'));
    expect(chunkHashOf(index, FULL_WORLD[1]!.id)).toBeNull();
    const rel: RulesRelease = { index: h('a'), at: 1, pages: 2, bytes: 3, blobs: [h('a'), h('c')] };
    expect(missingBlobs(rel, new Set([h('c')]))).toEqual([h('a')]);
    expect(unusedBlobs([h('a'), h('d')], [rel, null])).toEqual([h('d')]);
  });
});

const p = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const text = (s: string): DocNode => ({ type: 'text', text: s });
const bold = (s: string): DocNode => ({ type: 'text', text: s, marks: [{ type: 'bold' }] });
const heading = (level: number, s: string): DocNode => ({ type: 'heading', attrs: { level }, content: [text(s)] });

describe('Abschnitt einer eingebetteten Fähigkeit', () => {
  const doc: DocNode = {
    type: 'doc',
    content: [
      p(text('Einleitung')),
      p(bold('Nebelblick:'), text(' Du siehst im Dunkeln.')),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('Punkt'))] }] },
      p(bold('Nebelgabe.'), text(' Wähle eine Gabe.')),
      heading(2, 'Merkmale'),
      heading(3, 'Sturmzeichen'),
      p(text('Ein Zeichen.')),
      heading(4, 'Unterpunkt'),
      p(text('Mehr.')),
      heading(3, 'Weiter'),
    ],
  };

  it('fetter Absatz samt Liste bis zum nächsten fetten Anfang', () => {
    const s = docSection(doc, 'Nebelblick');
    expect(s?.content?.map((n) => n.type)).toEqual(['paragraph', 'bulletList']);
    expect(docSection(doc, 'nebelgabe')?.content).toHaveLength(1);
  });

  it('Überschrift bis zur nächsten gleicher Ebene; Unbekanntes = null', () => {
    const s = docSection(doc, 'Sturmzeichen');
    expect(s?.content?.map((n) => n.type)).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(docSection(doc, 'Gibt es nicht')).toBeNull();
    expect(docSection(doc, '')).toBeNull();
    expect(docTextLength({ type: 'doc', content: [p(text('abc')), p({ type: 'pageLink', attrs: { label: 'de' } })] })).toBe(6);
  });
});

describe('Kurzinfo für Spieler (playerRuleLine)', () => {
  const lookup = rulesLookup(SPELL_WORLD);
  it('Klasse, Spezies, Hintergrund ausgeschrieben; Unterklasse und Talent ohne', () => {
    expect(playerRuleLine(lookup.page(RUNENSCHREIBER)!)).toBe('Trefferwürfel W6 · Intelligenz · zaubert');
    expect(playerRuleLine({ rules: [{ id: 'k', rule: { variant: 'class', hitDie: 10, primary: ['str', 'dex'], spellcasting: null, subclassLevel: 3, effects: [], choices: [], equipment: [] } }] })).toBe('Trefferwürfel W10 · Stärke oder Geschicklichkeit');
    // Verbunden wie in der Klassenkombination: beides nötig → „und“.
    const both = (requiresAny: boolean) => playerRuleLine({ rules: [{ id: 'k', rule: { variant: 'class', hitDie: 10, primary: ['str', 'cha'], spellcasting: null, subclassLevel: 3, effects: [], choices: [], equipment: [], multiclass: { requires: ['str', 'cha'], requiresAny, minimum: 13, effects: [], choices: [] } } }] });
    expect([both(false), both(true)]).toEqual(['Trefferwürfel W10 · Stärke und Charisma', 'Trefferwürfel W10 · Stärke oder Charisma']);
    expect(playerRuleLine(lookup.page(NEBELVOLK)!)).toBe('Klein oder Mittelgroß · 9 m · Dunkelsicht');
    expect(playerRuleLine(lookup.page(CHRONIST)!)).toBe('Intelligenz, Weisheit, Charisma · Geschichte, Religion');
    expect(playerRuleLine(lookup.page(LEUCHTTURM)!)).toBe('Konstitution, Weisheit, Intelligenz · Wahrnehmung, Überlebenskunst');
    expect(playerRuleLine(lookup.page(HAGEL)!)).toBe('');
    expect(playerRuleLine(lookup.page(WACHSAM)!)).toBe('');
    expect(playerRuleLine({ rules: [] })).toBe('');
  });
});

describe('Zauberlisten der Klassen kommen bis in die App (SRD 5.2.1, Rundreise)', () => {
  const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
  const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
  const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
  const plan = planSrdImport(snapshot, byName('structure') as SrdStructure, [], [], 1000);
  const built = buildRulesPackage(plan.pages, { now: 0, texts: false });
  const back = reviveRulesIndex(JSON.parse(JSON.stringify(withChunkHashes(built.index, []))));

  it('Verzeichnis übersteht JSON; jeder Zauber behält Grad und Klassen', () => {
    expect(back).not.toBeNull();
    const before = new Map(built.index.pages.map((p) => [p.id, p.spell]));
    const spells = back!.pages.filter((p) => p.spell);
    expect(spells.length).toBe([...before.values()].filter(Boolean).length);
    for (const p of spells) expect(p.spell, p.title).toEqual(before.get(p.id));
  });

  it('in der App: Magier 1 bekommt seine Zauberwahlen aus der Liste, Klassenzeilen als Kurzinfo', () => {
    const app = rulesLookup(back!.pages);
    const d = deriveCharacter(app, { [B.level(1)]: { v: { cls: 'srd521-classes-wizard', hp: null }, s: { at: 1, n: 0, by: 'g1' } } });
    const [g] = spellGroups(d, app);
    expect(g?.cantrips?.options.length).toBeGreaterThan(5);
    expect(g?.spells?.options.length).toBeGreaterThan(20);
    expect(app.page('srd521-classes-wizard')?.summary).toBe('Trefferwürfel W6 · Intelligenz · zaubert');
    expect(app.page('srd521-backgrounds-sage')?.summary).toBe('Konstitution, Intelligenz, Weisheit · Arkane Kunde, Geschichte');
    expect(app.page('srd521-species-elf')?.summary).toMatch(/^Mittelgroß · 9 m · Dunkelsicht/);
  });
});
