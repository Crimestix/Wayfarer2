import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { chooseClassChanges, deriveCharacter, type ChoiceState, type Derived } from './character';
import type { ChoiceOption } from './ruleBlocks';
import { rulesLookup, type RulesPage } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}

// Erfundene Klasse „Runenrufer“ mit Rufen (wie Anrufungen): neue Rufe auf Stufe 1, 2 und 5.
const RR = 'rr-runenrufer';
const opts: ChoiceOption[] = [
  { id: 'a', label: 'Aschenschritt', text: 'Voraussetzung: Ab 5. Runenruferstufe', effects: [{ t: 'prof', what: 'skill', ids: ['arcana'] }] },
  { id: 'b', label: 'Glutblick', minLevel: 2, effects: [] },
  { id: 'c', label: 'Funkenbund', text: 'Voraussetzung: Anrufung Aschenschritt', effects: [] },
  { id: 'd', label: 'Nebelruf', effects: [] },
  { id: 'e', label: 'Eisenwort', text: 'Prerequisite: Pact of Embers feature', effects: [] },
  { id: 'f', label: 'Dornenpfad', effects: [] },
];
const pact: ChoiceOption[] = [
  { id: 'embers', label: 'Pact of Embers', effects: [] },
  { id: 'frost', label: 'Pact of Frost', effects: [] },
];
const world: RulesPage[] = [
  {
    id: RR, title: 'Runenrufer', icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], levels: null,
    rules: [{ id: `${RR}-rule`, rule: { variant: 'class', hitDie: 8, primary: ['cha'], spellcasting: null, subclassLevel: 3, effects: [], equipment: [], choices: [
      { id: 'rufe', label: 'Rufe', count: 1, at: [1, 2, 5], from: { from: 'list', options: opts } },
      { id: 'pakt', label: 'Pakt', count: 1, at: [3], from: { from: 'list', options: pact } },
      { id: 'talent', label: 'Talent', count: 1, at: [4], from: { from: 'pages', variant: 'feat' } },
    ] } }],
  },
  {
    id: 'ft-klein', title: 'Kleines Talent', icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], levels: null,
    rules: [{ id: 'ft-klein-r', rule: { variant: 'feat', category: 'general', prerequisite: 'min. 4. Stufe', minLevel: 4, repeatable: false, choices: [], effects: [] } }],
  },
  {
    id: 'ft-gross', title: 'Großes Talent', icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], levels: null,
    rules: [{ id: 'ft-gross-r', rule: { variant: 'feat', category: 'general', prerequisite: 'min. 19. Stufe', minLevel: 19, repeatable: false, choices: [], effects: [] } }],
  },
];
const r = rulesLookup(world);
const hero = (lvl: number, picks: Record<string, string[]> = {}): CharEntries =>
  apply(
    {},
    chooseClassChanges({}, RR),
    Object.fromEntries(Array.from({ length: lvl - 1 }, (_, i) => [B.level(i + 2), { cls: RR, hp: 5 }])),
    picks,
  );
const at = (d: Derived, id: string, level: number): ChoiceState => d.choices.find((c) => c.choice.id === id && c.level === level)!;
const ids = (c: ChoiceState): string[] => c.options.map((o) => o.id);

describe('Möglichkeiten mit unerfüllter Voraussetzung werden nicht angeboten', () => {
  it('Stufe 1: nur, was ab Stufe 1 geht; der Rest steht als ruhiger Satz unter der Liste', () => {
    const d = deriveCharacter(r, hero(1));
    const s = at(d, 'rufe', 1);
    expect(ids(s)).toEqual(['d', 'f']);
    expect(s.hiddenNote).toBe('2 weitere ab höherer Stufe · 2 weitere mit anderer Voraussetzung');
  });

  it('Sprung 1 → 5 in einer Sitzung: jede Stufe bietet nur ihre eigene Stufe an', () => {
    const d = deriveCharacter(r, hero(5));
    expect(ids(at(d, 'rufe', 1))).toEqual(['d', 'f']);
    expect(ids(at(d, 'rufe', 2))).toEqual(['b', 'd', 'f']);
    expect(ids(at(d, 'rufe', 5))).toEqual(['a', 'b', 'd', 'f']);
    expect(at(d, 'rufe', 5).hiddenNote).toBe('2 weitere mit anderer Voraussetzung');
  });

  it('Voraussetzung über eine andere Möglichkeit: erfüllt, sobald sie in derselben Sitzung auf derselben oder einer früheren Stufe gewählt ist', () => {
    const early = deriveCharacter(r, hero(5, { [B.choice(RR, 'rufe', 1)]: ['a'] }));
    expect(ids(at(early, 'rufe', 2))).toContain('c');
    // Erst auf Stufe 5 gewählt: schaltet auf Stufe 1 und 2 nichts frei (Pakt der Klinge erst auf 9 → Dürstende Klinge nicht auf 5).
    const d = deriveCharacter(r, hero(5, { [B.choice(RR, 'rufe', 5)]: ['a'] }));
    expect(ids(at(d, 'rufe', 1))).not.toContain('c');
    expect(ids(at(d, 'rufe', 2))).not.toContain('c');
    // Pakt aus einer anderen Wahl („… feature“): erst nach der Wahl des Pakts.
    expect(ids(at(d, 'rufe', 2))).not.toContain('e');
    const d2 = deriveCharacter(r, hero(5, { [B.choice(RR, 'pakt', 3)]: ['embers'] }));
    expect(ids(at(d2, 'rufe', 5))).toContain('e');
    const d3 = deriveCharacter(r, hero(5, { [B.choice(RR, 'pakt', 3)]: ['frost'] }));
    expect(ids(at(d3, 'rufe', 5))).not.toContain('e');
  });

  it('Schon gespeicherte Wahl bleibt sichtbar mit Hinweis und wirkt weiter (Rückstufung)', () => {
    const d = deriveCharacter(r, hero(3, { [B.choice(RR, 'rufe', 1)]: ['a'] }));
    const s = at(d, 'rufe', 1);
    expect(s.picked).toEqual(['a']);
    expect(s.options.find((o) => o.id === 'a')?.hint).toBe('Voraussetzung: verlangt Stufe 5 (jetzt 3)');
    expect(s.missing).toBe(0);
    expect(d.proficiencies.skills).toContain('arcana');
    expect(d.hints).toContain('Rufe: „Aschenschritt“ – Voraussetzung: verlangt Stufe 5 (jetzt 3).');
  });

  it('Talente aus Seiten: über der Stufe ausgeblendet, sonst angeboten', () => {
    const d = deriveCharacter(r, hero(4));
    const s = at(d, 'talent', 4);
    expect(ids(s)).toEqual(['ft-klein']);
    expect(s.hiddenNote).toBe('1 weitere ab höherer Stufe');
  });

  it('Nach einer Rückstufung zählt eine verwaiste Wahl nicht mehr als erfüllte Voraussetzung (sie bleibt gespeichert)', () => {
    let e = hero(5, { [B.choice(RR, 'rufe', 5)]: ['a'], [B.choice(RR, 'pakt', 3)]: ['embers'] });
    e = apply(e, { [B.level(5)]: null });
    const d = deriveCharacter(r, e);
    expect(d.level).toBe(4);
    expect(ids(at(d, 'rufe', 2))).not.toContain('c');
    expect(e[B.choice(RR, 'rufe', 5)]?.v).toEqual(['a']);
    // Pakt aus einer anderen Wahl: ebenso nur, solange die Stufe der Wahl besteht.
    expect(ids(at(d, 'rufe', 2))).toContain('e');
    const down = deriveCharacter(r, apply(e, { [B.level(4)]: null, [B.level(3)]: null }));
    expect(ids(at(down, 'rufe', 2))).not.toContain('e');
  });

  it('Nichts ausgeblendet: kein Satz', () => {
    const d = deriveCharacter(r, hero(5, { [B.choice(RR, 'pakt', 3)]: ['embers'], [B.choice(RR, 'rufe', 1)]: ['a'] }));
    expect(at(d, 'pakt', 3).hiddenNote).toBeUndefined();
  });
});
