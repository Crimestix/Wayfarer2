import { describe, expect, it } from 'vitest';
import { B, BASE_SOURCE } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { chooseClassChanges, deriveCharacter, type ChoiceState, type Derived } from './character';
import { choiceDuplicates, duplicateHints, duplicateKind, fixedDuplicates, slotOptions, sourceTitle, takenElsewhere } from './duplicates';
import { buildRulesPackage, rulesLookup } from './rulesPackage';
import { SRD_CATEGORIES, type SrdStructure } from './srdFormat';
import { planSrdImport, type SrdSnapshot } from './srdImport';
import { stampChanges, type CharChanges } from './sheet';
import { CHRONIST, MH_WAFFENWEIHE, MONDHUETER, RS_ZAUBERWIRKEN, RUNENSCHREIBER, SPELL_WORLD } from './__fixtures__/spellWorld';
import { LEUCHTTURM, STURMRUFER } from './__fixtures__/rulesWorld';

const rules = rulesLookup(SPELL_WORLD);
let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}
const at = (d: Derived, path: string): ChoiceState => {
  const c = d.choices.find((x) => x.path === path);
  if (!c) throw new Error(`Wahl ${path} fehlt`);
  return c;
};
const SKILLS = B.choice(RUNENSCHREIBER, 'skills', 1);
const slot = (d: Derived, path: string, n: number, id: string) => slotOptions(d, at(d, path), n, rules).find((s) => s.option.id === id);

describe('Art einer Wahl', () => {
  it('Fertigkeiten, Expertise, Sprachen, Werkzeuge, Waffen, Meisterschaften, Zauber, Talente', () => {
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'skills' } })).toBe('skill');
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'skills', expertise: true } })).toBe('expertise');
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'languages' } })).toBe('language');
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'tools' } })).toBe('tool');
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'weapons' } })).toBe('weapon');
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'weapons', mastery: true } })).toBe('mastery');
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known' } })).toBe('spell');
    expect(duplicateKind({ id: 'spellbook', label: '', count: 1, from: { from: 'spells', minLevel: 1, maxLevel: 9, mode: 'known' } })).toBeNull();
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'general' } })).toBe('feat');
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'pages', variant: 'subclass' } })).toBeNull();
    expect(duplicateKind({ id: 'a', label: '', count: 1, from: { from: 'abilities', amount: 1 } })).toBeNull();
  });
});

describe('Chronist (Geschichte fest) + Runenschreiber: Geschichte nicht noch einmal wählbar', () => {
  const base = apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [B.background]: CHRONIST });

  it('in der Fertigkeitenwahl der Klasse ist Geschichte deaktiviert, mit Grund; Religion ebenso', () => {
    const d = deriveCharacter(rules, base);
    expect(takenElsewhere(d, at(d, SKILLS)).get('history')).toEqual(['Chronist']);
    expect(slot(d, SKILLS, 0, 'history')).toMatchObject({ disabled: true, reason: 'schon vorhanden (Chronist)' });
    expect(slot(d, SKILLS, 0, 'religion')).toMatchObject({ disabled: true, reason: 'schon vorhanden (Chronist)' });
    expect(slot(d, SKILLS, 0, 'arcana')).toEqual({ option: expect.objectContaining({ id: 'arcana' }), disabled: false });
    // Deaktiviertes steht am Ende, nichts verschwindet.
    const list = slotOptions(d, at(d, SKILLS), 0, rules);
    expect(list.map((s) => s.option.id)).toEqual(['arcana', 'insight', 'history', 'religion']);
    expect(list).toHaveLength(at(d, SKILLS).options.length);
    expect(choiceDuplicates(d, at(d, SKILLS))).toEqual([]);
  });

  it('schon vorher gewählte Geschichte bleibt im Feld, wird gemeldet und zählt als offen', () => {
    const e = apply(base, { [SKILLS]: ['history', 'arcana'] });
    const d = deriveCharacter(rules, e);
    expect(at(d, SKILLS).missing).toBe(0);
    expect(slot(d, SKILLS, 0, 'history')).toMatchObject({ disabled: false });
    expect(slot(d, SKILLS, 1, 'history')).toMatchObject({ disabled: true, reason: 'schon vorhanden (Chronist)' });
    expect(choiceDuplicates(d, at(d, SKILLS))).toEqual([{ id: 'history', label: 'Geschichte', by: ['Chronist'] }]);
    expect(duplicateHints(d, rules)).toContain('Geschichte ist schon vorhanden (Chronist) – bei Fertigkeiten (Runenschreiber) eine andere wählen.');
    // Nie automatisch geändert: Gewähltes bleibt gespeichert.
    expect(at(d, SKILLS).picked).toEqual(['history', 'arcana']);
  });

  it('erst Klasse mit Geschichte, dann der Hintergrund: dasselbe Doppel', () => {
    let e = apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [SKILLS]: ['history', 'insight'] });
    expect(choiceDuplicates(deriveCharacter(rules, e), at(deriveCharacter(rules, e), SKILLS))).toEqual([]);
    e = apply(e, { [B.background]: CHRONIST });
    const d = deriveCharacter(rules, e);
    expect(choiceDuplicates(d, at(d, SKILLS)).map((x) => x.id)).toEqual(['history']);
  });

  it('Geschichte in Feld 1 → in Feld 2 derselben Wahl „schon gewählt“; ohne den Hintergrund', () => {
    const e = apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [SKILLS]: ['history'] });
    const d = deriveCharacter(rules, e);
    expect(slot(d, SKILLS, 0, 'history')).toMatchObject({ disabled: false });
    expect(slot(d, SKILLS, 1, 'history')).toMatchObject({ disabled: true, reason: 'schon gewählt' });
    // Zweimal dasselbe in einer Wahl: Doppel mit Hinweis.
    const d2 = deriveCharacter(rules, apply(e, { [SKILLS]: ['history', 'history'] }));
    expect(choiceDuplicates(d2, at(d2, SKILLS))).toEqual([{ id: 'history', label: 'Geschichte', by: [], twice: true }]);
    expect(duplicateHints(d2)).toContain('Geschichte ist bei Fertigkeiten (Runenschreiber) zweimal gewählt – eine andere wählen.');
  });

  it('Sprachen: fest Elfisch (Chronist) und die Gemeinsprache sind in der Sprachwahl jeder Figur deaktiviert', () => {
    const d = deriveCharacter(rules, base);
    const LANG = B.choice(BASE_SOURCE, 'languages', 1);
    expect(slot(d, LANG, 0, 'elvish')).toMatchObject({ disabled: true, reason: 'schon vorhanden (Chronist)' });
    expect(slot(d, LANG, 0, 'common')?.disabled).toBe(true);
    expect(slot(d, LANG, 0, 'dwarvish')?.disabled).toBe(false);
  });

  it('Werkzeuge: Kalligrafiewerkzeug fest von beiden → Werkzeugwahl des Chronisten deaktiviert, festes Doppel als Hinweis', () => {
    const d = deriveCharacter(rules, base);
    const TOOL = B.choice(CHRONIST, 'werkzeug', 1);
    expect(slot(d, TOOL, 0, 'calligraphers-supplies')).toMatchObject({ disabled: true, reason: 'schon vorhanden (Runenschreiber, Chronist)' });
    expect(slot(d, TOOL, 0, 'cartographers-tools')?.disabled).toBe(false);
    expect(fixedDuplicates(d)).toEqual([{ kind: 'tool', id: 'calligraphers-supplies', label: 'Kalligrafiewerkzeug', by: ['Runenschreiber', 'Chronist'] }]);
    expect(duplicateHints(d)).toContain('Kalligrafiewerkzeug kommt doppelt (Runenschreiber, Chronist) – nach den Regeln darfst du eine andere Übung derselben Art nehmen.');
  });
});

describe('Sammelkennungen (Musikinstrument)', () => {
  it('Musikinstrument aus zwei Quellen: in der Wahl wählbar, kein festes Doppel', () => {
    const world = JSON.parse(JSON.stringify(SPELL_WORLD).replaceAll('calligraphers-supplies', 'musical-instrument')) as typeof SPELL_WORLD;
    const r = rulesLookup(world);
    const d = deriveCharacter(r, apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [B.background]: CHRONIST }));
    const TOOL = B.choice(CHRONIST, 'werkzeug', 1);
    expect(takenElsewhere(d, at(d, TOOL), r).has('musical-instrument')).toBe(false);
    expect(slotOptions(d, at(d, TOOL), 0, r).find((x) => x.option.id === 'musical-instrument')?.disabled).toBe(false);
    expect(fixedDuplicates(d, r)).toEqual([]);
  });
});

describe('Waffen, Zauber, Expertise, Meisterschaft', () => {
  it('Waffe über die Kategorie geübt („Einfache Waffen“ vom Mondhüter)', () => {
    const d = deriveCharacter(rules, apply({}, chooseClassChanges({}, MONDHUETER)));
    const W = B.choice(MH_WAFFENWEIHE, 'waffe', 1);
    expect(slot(d, W, 0, 'tw-speer')).toMatchObject({ disabled: true, reason: 'schon vorhanden (Mondhüter)' });
    // Auch ohne Regelwerk (über den Zusatz der Möglichkeit).
    expect(slotOptions(d, at(d, W), 0).find((s) => s.option.id === 'tw-speer')?.disabled).toBe(true);
  });

  it('Zauber: Lichtfunke in Feld 1 → in Feld 2 und 3 „schon gewählt“; gewählt bleibt er in seinem Feld', () => {
    const CANTRIPS = B.choice(RS_ZAUBERWIRKEN, 'cantrips', 1);
    const d = deriveCharacter(rules, apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [CANTRIPS]: ['sw-lichtfunke'] }));
    expect(slot(d, CANTRIPS, 0, 'sw-lichtfunke')?.disabled).toBe(false);
    expect(slot(d, CANTRIPS, 1, 'sw-lichtfunke')).toMatchObject({ disabled: true, reason: 'schon gewählt' });
    expect(slot(d, CANTRIPS, 2, 'sw-lichtfunke')).toMatchObject({ disabled: true, reason: 'schon gewählt' });
  });

  it('Zauber aus einer anderen Quelle: „schon bekannt (…)“; das Zauberbuch zählt nicht als bekannt', () => {
    const BOOK = B.choice('sw-rs-zauberbuch', 'spellbook', 1);
    const PREP = B.choice(RS_ZAUBERWIRKEN, 'prepared', 1);
    const e = apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [BOOK]: ['sw-schildrune', 'sw-runenpfeil'] });
    const d = deriveCharacter(rules, e);
    expect(slot(d, PREP, 0, 'sw-schildrune')?.disabled).toBe(false);
  });

  it('Expertise: Geübtes oben, Ungeübtes darunter mit Hinweis, nichts entfernt; Meisterschaft: Geübtes oben', () => {
    const c: ChoiceState = {
      path: B.choice('x', 'exp', 1),
      source: 'x',
      block: null,
      card: 'x',
      step: 'class',
      choice: { id: 'exp', label: 'Expertise', count: 2, from: { from: 'skills', expertise: true } },
      level: 1,
      count: 2,
      picked: [],
      options: [
        { id: 'arcana', label: 'Arkane Kunde', hint: 'noch nicht geübt' },
        { id: 'history', label: 'Geschichte' },
        { id: 'insight', label: 'Motiv erkennen', hint: 'noch nicht geübt' },
        { id: 'religion', label: 'Religion' },
      ],
      missing: 2,
      classPage: null,
    };
    const d = deriveCharacter(rules, apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [B.background]: CHRONIST }));
    expect(slotOptions(d, c, 0).map((s) => `${s.option.id}:${s.disabled}`)).toEqual(['history:false', 'religion:false', 'arcana:false', 'insight:false']);
    const m: ChoiceState = { ...c, choice: { id: 'm', label: 'Waffen', count: 1, from: { from: 'weapons', mastery: true } }, options: [{ id: 'a', label: 'A', hint: 'ohne Übung' }, { id: 'b', label: 'B' }] };
    expect(slotOptions(d, m, 0).map((s) => s.option.id)).toEqual(['b', 'a']);
  });

  it('Attributswahl (+2/+1) darf dasselbe zweimal – kein „schon gewählt“', () => {
    const P = B.choice(LEUCHTTURM, 'abilities', 1);
    const d = deriveCharacter(rules, apply({}, chooseClassChanges({}, STURMRUFER), { [B.background]: LEUCHTTURM, [P]: ['wis'] }));
    expect(slot(d, P, 1, 'wis')?.disabled).toBe(false);
  });

  it('Quellen haben lesbare Titel', () => {
    const d = deriveCharacter(rules, apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [B.background]: CHRONIST }));
    expect(sourceTitle(d, RUNENSCHREIBER)).toBe('Runenschreiber');
    expect(sourceTitle(d, CHRONIST)).toBe('Chronist');
    expect(sourceTitle(d, BASE_SOURCE)).toBe('alle Figuren');
  });
});

// ---------------------------------------------------------------- Echter Schnappschuss (SRD 5.2.1)

describe('SRD 5.2.1: Weiser + Magier, Krimineller + Schurke', () => {
  const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
  const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
  const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
  const plan = planSrdImport(snapshot, byName('structure') as SrdStructure, [], [], 1000);
  const srd = rulesLookup(buildRulesPackage(plan.pages, { now: 0, texts: false }).index.pages);
  const WIZARD = 'srd521-classes-wizard';
  const WSKILLS = B.choice(WIZARD, 'skills', 1);

  it('Weiser gibt Arkane Kunde und Geschichte: beide in den Fertigkeiten des Magiers nicht noch einmal wählbar', () => {
    const d = deriveCharacter(srd, apply({}, chooseClassChanges({}, WIZARD), { [B.background]: 'srd521-backgrounds-sage' }));
    const list = slotOptions(d, at(d, WSKILLS), 0, srd);
    const of = (id: string) => list.find((s) => s.option.id === id);
    expect(of('history')).toMatchObject({ disabled: true, reason: 'schon vorhanden (Weiser)' });
    expect(of('arcana')).toMatchObject({ disabled: true, reason: 'schon vorhanden (Weiser)' });
    expect(list.filter((s) => !s.disabled).map((s) => s.option.label)).toEqual(['Heilkunde', 'Motiv erkennen', 'Nachforschungen', 'Naturkunde', 'Religion']);
    expect(list.slice(-2).map((s) => s.option.id).sort()).toEqual(['arcana', 'history']);
  });

  it('erst Geschichte beim Magier, dann Weiser als Hintergrund: Doppel mit Hinweis, gespeichert bleibt alles', () => {
    let e = apply({}, chooseClassChanges({}, WIZARD), { [WSKILLS]: ['history', 'investigation'] });
    e = apply(e, { [B.background]: 'srd521-backgrounds-sage' });
    const d = deriveCharacter(srd, e);
    expect(choiceDuplicates(d, at(d, WSKILLS), srd)).toEqual([{ id: 'history', label: 'Geschichte', by: ['Weiser'] }]);
    expect(duplicateHints(d, srd)).toContain('Geschichte ist schon vorhanden (Weiser) – bei Fertigkeiten (Magier) eine andere wählen.');
  });

  it('Schurke + Krimineller: Diebeswerkzeug fest doppelt → Hinweis nach den Regeln', () => {
    const d = deriveCharacter(srd, apply({}, chooseClassChanges({}, 'srd521-classes-rogue'), { [B.background]: 'srd521-backgrounds-criminal' }));
    const fixed = fixedDuplicates(d, srd).find((x) => x.id === 'thieves-tools');
    expect(fixed?.by).toEqual(['Schurke', 'Krimineller']);
    expect(duplicateHints(d, srd).some((h) => h.startsWith('Diebeswerkzeug kommt doppelt (Schurke, Krimineller)'))).toBe(true);
  });
});
