import { describe, expect, it } from 'vitest';
import { B, BASE_SOURCE } from './build';
import { abilitySpread, backgroundAbilitiesPath, changeSpread, isChoiceOpen, missingBasics, openEntries, primaryHint, standardArrayChanges, wizardSteps, switchBackgroundChanges, switchClassChanges, nextStep, openByStep, optionText, prevStep, profLines, rollOptions, slotCount, SPELLS_ELSEWHERE, spreadChanges, spreadPicked, standardOptions, stepCards, stepCount, upcomingCards, WIZARD_STEPS, wizardStepOf } from './buildWizard';
import { mergeEntries, P, viewOf, type CharEntries } from './charDoc';
import { characterDerived } from './campaignRules';
import { abilityMethodChanges, chooseClassChanges, deriveCharacter, equipChanges, finishBuildChanges, headRule } from './character';
import { rulesLookup } from './rulesPackage';
import { stampChanges, valueChanges, type CharChanges } from './sheet';
import { srdFieldId } from './srdFormat';
import { FULL_WORLD, GELEHRTER, LEUCHTTURM, NEBELVOLK, SRD_LIKE_WORLD, STURMRUFER, WAECHTER } from './__fixtures__/rulesWorld';
import { CHRONIST, RS_ZAUBERWIRKEN, RUNENSCHREIBER, SPELL_WORLD } from './__fixtures__/spellWorld';

const rules = rulesLookup(FULL_WORLD);
let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}

function figure(): CharEntries {
  let e = apply({}, { [P.name]: 'Testfigur' }, chooseClassChanges({}, STURMRUFER), { [B.species]: NEBELVOLK, [B.background]: LEUCHTTURM });
  e = apply(e, abilityMethodChanges(e, 'standard'));
  return e;
}

describe('Bauassistent: Schritte und Karten', () => {
  const d = deriveCharacter(rules, figure());

  it('Schritte vor und zurück, Sprachen beim Hintergrund', () => {
    expect(nextStep('class')).toBe('background');
    expect(nextStep('done')).toBeNull();
    expect(prevStep('class')).toBe('settings');
    expect(prevStep('settings')).toBeNull();
    expect(stepCards(d, 'settings')).toEqual([]);
    expect(prevStep('done')).toBe('equipment');
    expect(wizardStepOf('base')).toBe('background');
  });

  it('Fußleiste zählt wie die Nummern: „Einstellungen“ davor und „Was nun“ danach zählen nicht', () => {
    const steps = WIZARD_STEPS;
    const n = steps.length - 2;
    expect(steps.map((x) => stepCount(x.key, steps))).toEqual(['', ...Array.from({ length: n }, (_, i) => `${i + 1} / ${n}`), '']);
  });

  it('offene Wahlen je Schritt', () => {
    const open = openByStep(d);
    expect(open.class).toBe(2); // Fertigkeiten, Sturmzeichen
    expect(open.spells).toBe(1); // Zaubertricks (Himmelsgabe) stehen im Schritt „Zauber“
    expect(open.species).toBe(2); // Nebelgabe, Größe
    expect(open.background).toBe(1); // Sprachen (die Attributswerte des Hintergrunds zählen unter „Attribute“)
    expect(open.equipment).toBe(2); // Klasse und Hintergrund
    expect(open.abilities).toBe(2); // Standardreihe gewählt, aber noch keine Werte; Attributswerte des Hintergrunds
    expect(open.done).toBe(open.class + open.species + open.background + open.equipment + open.abilities + open.spells);
    const empty = deriveCharacter(rules, {});
    expect(openByStep(empty)).toMatchObject({ class: 1, background: 2, species: 1, abilities: 1 }); // Hintergrund: fehlt + Sprachen
    expect(missingBasics(empty).map((m) => m.label)).toEqual(['Klasse', 'Hintergrund', 'Spezies', 'Attributswerte']);
    expect(missingBasics(d).map((m) => m.label)).toEqual(['Attributswerte']);
  });

  it('Klasse: Karten mit ihren Wahlen und „!“, höhere Stufen nur zum Lesen', () => {
    const cards = stepCards(d, 'class');
    expect(cards.map((c) => `${c.title}:${c.open}`)).toEqual(['Sturmrufer:1', 'Sturmzeichen:1', 'Himmelsgabe:0']);
    expect(cards[2]).toMatchObject({ choices: [], notes: [SPELLS_ELSEWHERE] });
    expect(cards[0]).toMatchObject({ own: true, page: STURMRUFER, builtin: false });
    expect(cards[1]!.choices.map((c) => c.path)).toEqual([B.choice('tw-sturmzeichen', 'zeichen', 1)]);
    expect(upcomingCards(d, 'class').map((c) => `${c.title}@${c.level}`)).toEqual(['Sturmauge@2', 'Attributswerterhöhung@4']);
  });

  it('Spezies: eingebettete Merkmale als Karten, Größe als eingebaute Wahl', () => {
    const cards = stepCards(d, 'species');
    expect(cards.map((c) => c.title)).toEqual(['Nebelblick', 'Nebelgabe', 'Größe']);
    expect(cards[0]).toMatchObject({ page: NEBELVOLK, block: `${NEBELVOLK}-rule-nebelblick`, open: 0 });
    expect(cards[2]).toMatchObject({ builtin: true, page: null, open: 1 });
  });

  it('Hintergrund: Talent, Attributswerte und Sprachen; nie die Ausrüstung', () => {
    const cards = stepCards(d, 'background');
    expect(cards.map((c) => c.title)).toEqual(['Wachsam im Sturm', 'Attributswerte', 'Sprachen']);
    expect(cards.flatMap((c) => c.choices).some((c) => c.path.startsWith('equip/'))).toBe(false);
    expect(cards[2]!.choices[0]!.path).toBe(B.choice(BASE_SOURCE, 'languages', 1));
    expect(stepCards(d, 'equipment')).toEqual([]);
  });

  it('feste Übungen als Zeilen', () => {
    const bg = headRule(rules.page(LEUCHTTURM));
    expect(bg && profLines(rules, bg.rule)).toEqual(['Fertigkeiten: Wahrnehmung, Überlebenskunst', 'Werkzeuge: Navigationswerkzeug']);
    const cls = headRule(rules.page(STURMRUFER));
    expect(cls && profLines(rules, cls.rule)[0]).toBe('Rettungswürfe: Geschicklichkeit, Weisheit');
  });

  it('Auswahlfelder: Anzahl und Zeile mit Zusatz und Hinweis', () => {
    expect(slotCount({ count: 2, picked: [] })).toBe(2);
    expect(slotCount({ count: 1, picked: ['a', 'b'] })).toBe(2);
    expect(optionText({ id: 'x', label: 'Speer', note: 'Meisterschaft: Umstoßen', hint: 'ohne Übung' })).toBe('Speer – Meisterschaft: Umstoßen · ohne Übung');
    expect(optionText({ id: 'x', label: 'Akrobatik' })).toBe('Akrobatik');
  });
});

describe('Attributswerte des Hintergrunds (+2/+1 oder +1/+1/+1)', () => {
  it('liest und schreibt beide Verteilungen', () => {
    expect(abilitySpread(['wis', 'wis', 'con'])).toEqual({ spread: '2-1', slots: ['wis', 'con'] });
    expect(abilitySpread(['wis', 'con', 'int'])).toEqual({ spread: '1-1-1', slots: ['wis', 'con', 'int'] });
    expect(abilitySpread([])).toEqual({ spread: '1-1-1', slots: [null, null, null] });
    expect(abilitySpread(['con'], '2-1')).toEqual({ spread: '2-1', slots: [null, 'con'] });
    expect(spreadPicked('2-1', ['wis', 'con'])).toEqual(['wis', 'wis', 'con']);
    expect(spreadPicked('2-1', ['wis', 'wis'])).toEqual(['wis', 'wis']);
    expect(spreadPicked('1-1-1', ['wis', null, 'int'])).toEqual(['wis', 'int']);
    const path = backgroundAbilitiesPath(LEUCHTTURM);
    expect(spreadChanges(path, '1-1-1', [null, null, null])).toEqual({ [path]: null });
  });

  it('Wechsel der Verteilung behält, was passt; Ableitung rechnet +2/+1', () => {
    expect(changeSpread({ spread: '1-1-1', slots: ['wis', 'con', 'int'] }, '2-1')).toEqual(['wis', 'con']);
    expect(changeSpread({ spread: '2-1', slots: ['wis', 'con'] }, '1-1-1')).toEqual(['wis', 'con', null]);
    let e = figure();
    e = apply(e, { [B.abilityBase('wis')]: 15, [B.abilityBase('con')]: 13 }, spreadChanges(backgroundAbilitiesPath(LEUCHTTURM), '2-1', ['wis', 'con']));
    const d = deriveCharacter(rules, e);
    expect(d.abilities.wis.total).toBe(17);
    expect(d.abilities.con.total).toBe(14);
  });

  it('Standardreihe und Würfe: Vergebenes nur als Hinweis (Standardreihe tauscht)', () => {
    const short = (k: string) => k.toUpperCase();
    const opts = standardOptions({ str: 15, dex: 14 }, 'dex', short);
    expect(opts.map((o) => o.label)).toEqual(['15 – tauscht mit STR', '14', '13', '12', '10', '8']);
    expect(standardOptions({ str: 15 }, 'dex', short)[0]?.label).toBe('15 – von STR');
    expect(rollOptions([14, 12, 14, 9], { str: 14, dex: 14 }, 'con').map((o) => o.label)).toEqual(['14 – vergeben', '12', '9']);
    expect(rollOptions([14, 12, 14, 9], { str: 14 }, 'con').map((o) => o.label)).toEqual(['14', '12', '9']);
  });
});

describe('Bogen nach „Zum Bogen“', () => {
  it('ein eigener Wert an einem Feld löscht nicht die TP, die „Zum Bogen“ für den Spieltisch einträgt', () => {
    const fields = [
      { id: srdFieldId('hp'), name: 'TP', type: 'pool' as const },
      { id: srdFieldId('str'), name: 'Stä', type: 'number' as const },
    ];
    const set = { title: 'Spielerfigur', fields, layout: null };
    let e = figure();
    e = apply(e, { [B.abilityBase('str')]: 15, [B.abilityBase('con')]: 14 });
    e = apply(e, finishBuildChanges(fields, deriveCharacter(rules, e), e));
    expect(e[P.value(srdFieldId('hp'))]?.v).toEqual({ cur: 10, max: 10 });
    const derived = characterDerived(rules, fields, e);
    const ch = valueChanges(set, e, fields[1]!, '18', derived);
    expect(ch).toEqual({ [P.value(srdFieldId('str'))]: 18 });
    // Eingabe gleich der Regel: nur dieses Feld fällt weg.
    expect(valueChanges(set, apply(e, ch), fields[1]!, '15', derived)).toEqual({ [P.value(srdFieldId('str'))]: null });
  });
});

describe('„Zum Bogen“ nach einem Klassenwechsel', () => {
  it('volle TP folgen dem neuen Höchstwert, verletzte bleiben', () => {
    const fields = [{ id: srdFieldId('hp'), name: 'TP', type: 'pool' as const }];
    const hp = P.value(srdFieldId('hp'));
    let e = apply(figure(), { [B.abilityBase('con')]: 10 });
    e = apply(e, finishBuildChanges(fields, deriveCharacter(rules, e), e));
    expect(e[hp]?.v).toEqual({ cur: 8, max: 8 });
    e = apply(e, { [hp]: { cur: 12, max: 12 } });
    expect(finishBuildChanges(fields, deriveCharacter(rules, e), e)[hp]).toEqual({ cur: 8, max: 8 });
    e = apply(e, { [hp]: { cur: 5, max: 12 } });
    expect(finishBuildChanges(fields, deriveCharacter(rules, e), e)[hp]).toBeUndefined();
  });
});

describe('Klasse wechseln im Assistenten', () => {
  it('die Startausrüstung der alten Klasse fällt weg, ihre Wahlen bleiben', () => {
    let e = figure();
    e = apply(e, equipChanges(rules, e, STURMRUFER, 'A'), { [B.choice(STURMRUFER, 'skills', 1)]: ['nature'] });
    expect(viewOf(e).inventory.map((i) => i.name)).toContain('Speer');
    expect(e[P.state('gp')]?.v).toBe(5);
    e = apply(e, switchClassChanges(rules, e, WAECHTER));
    expect(viewOf(e).inventory).toEqual([]);
    expect(e[P.state('gp')]?.v ?? null).toBeNull();
    expect(e[B.choice(STURMRUFER, 'skills', 1)]?.v).toEqual(['nature']);
    expect(deriveCharacter(rules, e).classes[0]?.page).toBe(WAECHTER);
    expect(switchClassChanges(rules, e, WAECHTER)).toEqual({});
  });
});

describe('Hintergrund wechseln im Assistenten', () => {
  it('die Startausrüstung des alten Hintergrunds fällt weg (Gold nicht doppelt), seine Wahlen bleiben', () => {
    let e = figure();
    e = apply(e, { [B.background]: LEUCHTTURM });
    e = apply(e, equipChanges(rules, e, LEUCHTTURM, 'B'));
    const gpOld = e[P.state('gp')]?.v;
    expect(typeof gpOld).toBe('number');
    e = apply(e, { [B.choice(LEUCHTTURM, 'abilities', 1)]: ['wis', 'wis', 'con'] });
    e = apply(e, switchBackgroundChanges(rules, e, GELEHRTER));
    expect(e[P.state('gp')]?.v ?? null).toBeNull();
    expect(e[B.equip(LEUCHTTURM)]?.v ?? null).toBeNull();
    e = apply(e, equipChanges(rules, e, GELEHRTER, 'B'));
    expect(e[P.state('gp')]?.v).toBe(50);
    expect(e[B.choice(LEUCHTTURM, 'abilities', 1)]?.v).toEqual(['wis', 'wis', 'con']);
    expect(deriveCharacter(rules, e).background?.page).toBe(GELEHRTER);
    expect(switchBackgroundChanges(rules, e, GELEHRTER)).toEqual({});
  });
});

// ---------------------------------------------------------------- Schritt „Zauber“, Doppel, Was nun (Feinschliff)

describe('Schritt „Zauber“ und Doppel im Assistenten', () => {
  const sw = rulesLookup([...SPELL_WORLD, ...SRD_LIKE_WORLD]);
  const SKILLS = B.choice(RUNENSCHREIBER, 'skills', 1);

  it('ohne Zauberwahlen fällt „Zauber“ weg und die Nummern rücken nach; mit Zauberwahlen alle Schritte', () => {
    const plain = deriveCharacter(sw, apply({}, chooseClassChanges({}, WAECHTER)));
    const steps = wizardSteps(plain);
    expect(steps.map((s) => s.label)).toEqual(['Einstellungen', '1. Klasse', '2. Hintergrund', '3. Spezies', '4. Attribute', '5. Ausrüstung', 'Was nun']);
    expect(nextStep('abilities', steps)).toBe('equipment');
    expect(prevStep('equipment', steps)).toBe('abilities');
    const caster = deriveCharacter(sw, apply({}, chooseClassChanges({}, RUNENSCHREIBER)));
    expect(wizardSteps(caster).map((s) => s.label)).toEqual(['Einstellungen', '1. Klasse', '2. Hintergrund', '3. Spezies', '4. Attribute', '5. Zauber', '6. Ausrüstung', 'Was nun']);
    expect(nextStep('abilities', wizardSteps(caster))).toBe('spells');
    expect(openByStep(caster).spells).toBe(3); // Zaubertricks, vorbereitete Zauber, Zauberbuch
    expect(stepCards(caster, 'class').find((c) => c.title === 'Zauberwirken')).toMatchObject({ choices: [], open: 0, notes: [SPELLS_ELSEWHERE] });
    expect(stepCards(caster, 'spells')).toEqual([]);
  });

  it('ein gewähltes Doppel zählt als offen (Schritt und Karte), „Was nun“ zeigt es mit Sprung zur Karte', () => {
    let e = apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [SKILLS]: ['history', 'arcana'] });
    expect(openByStep(deriveCharacter(sw, e)).class).toBe(0);
    e = apply(e, { [B.background]: CHRONIST });
    const d = deriveCharacter(sw, e);
    const c = d.choices.find((x) => x.path === SKILLS)!;
    expect(c.missing).toBe(0);
    expect(isChoiceOpen(d, c, sw)).toBe(true);
    expect(openByStep(d, sw).class).toBe(1);
    const card = stepCards(d, 'class', sw).find((x) => x.choices.some((y) => y.path === SKILLS))!;
    expect(card.open).toBe(1);
    const dup = openEntries(d, sw).find((x) => x.kind === 'duplicate')!;
    expect(dup).toMatchObject({ step: 'class', card: card.key, title: 'Geschichte doppelt (Chronist)', sub: 'Klasse · bei Fertigkeiten (Runenschreiber) neu wählen' });
    expect(dup.text).toBe('Geschichte ist schon vorhanden (Chronist) – bei Fertigkeiten (Runenschreiber) eine andere wählen.');
    // Festes Doppel (Kalligrafiewerkzeug von Klasse und Hintergrund): nur Hinweis, kein Sprung.
    expect(openEntries(d, sw).find((x) => x.kind === 'fixed')).toMatchObject({ step: null, title: 'Kalligrafiewerkzeug kommt doppelt (Runenschreiber, Chronist)' });
  });

  it('„Was nun“: Einträge tragen den Kartentitel; Zauberwahlen führen zum Schritt „Zauber“', () => {
    const d = deriveCharacter(sw, apply({}, chooseClassChanges({}, RUNENSCHREIBER)));
    const entries = openEntries(d, sw);
    expect(entries.filter((x) => x.kind === 'basic').map((x) => x.title)).toEqual(['Hintergrund', 'Spezies', 'Attributswerte']);
    const tricks = entries.find((x) => x.key === `choice|${B.choice(RS_ZAUBERWIRKEN, 'cantrips', 1)}`);
    expect(tricks).toMatchObject({ step: 'spells', card: null, title: 'Zauberwirken: Zaubertricks', sub: 'Zauber · noch 3' });
    // Wahl der Klasse selbst: Karte und Wahl heißen verschieden („Runenschreiber: Fertigkeiten“).
    expect(entries.find((x) => x.key === `choice|${SKILLS}`)?.title).toBe('Runenschreiber: Fertigkeiten');
    // Reihenfolge nach Schritten: Klasse vor Zauber.
    const steps = entries.filter((x) => x.kind === 'choice').map((x) => x.step);
    expect(steps.indexOf('spells')).toBeGreaterThan(steps.lastIndexOf('class'));
    // Eingebaute Wahl ohne Karte: nur ihr Name.
    expect(entries.find((x) => x.key === `choice|${B.choice(BASE_SOURCE, 'languages', 1)}`)?.title).toBe('Sprachen');
  });

  it('Standardreihe tauscht; Hauptattribut als Hinweis', () => {
    let e = apply({}, chooseClassChanges({}, RUNENSCHREIBER), abilityMethodChanges({}, 'standard'));
    e = apply(e, standardArrayChanges(e, 'int', 15));
    e = apply(e, standardArrayChanges(e, 'wis', 14));
    expect(standardArrayChanges(e, 'wis', 15)).toEqual({ [B.abilityBase('wis')]: 15, [B.abilityBase('int')]: 14 });
    e = apply(e, standardArrayChanges(e, 'wis', 15));
    const d = deriveCharacter(sw, e);
    expect([d.abilities.int.base, d.abilities.wis.base]).toEqual([14, 15]);
    // Leeres Attribut nimmt den Wert, das andere wird leer – nichts doppelt.
    expect(standardArrayChanges(e, 'cha', 15)).toEqual({ [B.abilityBase('cha')]: 15, [B.abilityBase('wis')]: null });
    expect(standardArrayChanges(e, 'wis', 15)).toEqual({ [B.abilityBase('wis')]: 15 });
    expect(primaryHint(d, sw)).toBe('Runenschreiber: Intelligenz zuerst');
    expect(primaryHint(deriveCharacter(sw, {}), sw)).toBeNull();
  });
});
