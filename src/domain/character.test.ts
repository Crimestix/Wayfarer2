import { describe, expect, it } from 'vitest';
import { B, BASE_SOURCE, buildView, equipItemId } from './build';
import { mergeEntries, P, viewOf, type CharEntries } from './charDoc';
import {
  abilityMethodChanges,
  abilityMethodHints,
  abilityScoreChanges,
  chooseClassChanges,
  choicesAt,
  choiceSlotChanges,
  clearClassChanges,
  deriveCharacter,
  derivedFieldValues,
  equipChanges,
  equipLabel,
  mergeEquipItems,
  multiclassRequirementHints,
  finishBuildChanges,
  openChoices,
  openPrerequisite,
  pointBuyCost,
  pointBuySpent,
  roll4d6,
  ruleList,
  sheetDerived,
  standardArrayLeft,
  toggleChoiceChanges,
  toolVariants,
  type Derived,
} from './character';
import type { CharacterFieldSet } from './playerProtocol';
import { usesKey, type Effect, type RuleBlock } from './ruleBlocks';
import { rulesLookup, type RulesPage } from './rulesPackage';
import { profChanges, sheetModel, stampChanges, valueChanges, type CharChanges } from './sheet';
import type { SrdStructure } from './srdFormat';
import { srdFieldId } from './srdFormat';
import { srdStatField } from './srdImport';
import {
  ASI_FEAT,
  EINGEWEIHTER,
  FULL_WORLD,
  GELEHRTER,
  HAGEL,
  LEUCHTTURM,
  NEBELVOLK,
  RULES_WORLD,
  STEINVOLK,
  STURMRUFER,
  WACHSAM,
  WAECHTER,
} from './__fixtures__/rulesWorld';

const structure = Object.values(import.meta.glob('../../content/srd-5.2.1/de/structure.json', { eager: true, import: 'default' }))[0] as SrdStructure;
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character');
if (!spec) throw new Error('Feldliste Spielerfigur fehlt');
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const id = srdFieldId;

const rules = rulesLookup(FULL_WORLD);

let t = 0;
/** Änderungen nacheinander anwenden (jede mit einem späteren Stempel) – wie der Assistent. */
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}

/** Das (einzige) Mal einer Wahl einer gewährten Seite. */
const grantedChoice = (d: Derived, page: string, choiceId: string, level: number) => {
  const all = choicesAt(d, page, choiceId, level);
  if (all.length !== 1) throw new Error(`Wahl ${page}/${choiceId}/${level}: ${all.length} Male`);
  return all[0]!;
};

const choiceOf = (d: Derived, path: string) => {
  const c = d.choices.find((x) => x.path === path);
  if (!c) throw new Error(`Wahl ${path} fehlt (${d.choices.map((x) => x.path).join(', ')})`);
  return c;
};

/** Sturmrufer 1 / Nebelvolk / Leuchtturmwärter, Standardreihe, +2 Wei +1 Kon, Ausrüstung A (docs §10). */
function sturmrufer(): CharEntries {
  let e = apply({}, { [P.name]: 'Testfigur' }, chooseClassChanges({}, STURMRUFER), { [B.species]: NEBELVOLK, [B.background]: LEUCHTTURM });
  e = apply(e, abilityMethodChanges(e, 'standard'), {
    [B.abilityBase('wis')]: 15,
    [B.abilityBase('dex')]: 14,
    [B.abilityBase('con')]: 13,
    [B.abilityBase('int')]: 12,
    [B.abilityBase('str')]: 10,
    [B.abilityBase('cha')]: 8,
  });
  e = apply(e, { [B.choice(LEUCHTTURM, 'abilities', 1)]: ['wis', 'wis', 'con'] });
  return apply(e, equipChanges(rules, e, STURMRUFER, 'A'));
}

describe('Ableitung: Testfigur Sturmrufer (docs §10)', () => {
  const e = sturmrufer();
  const d = deriveCharacter(rules, e);

  it('Attribute mit Hintergrund +2/+1', () => {
    expect(d.abilities.wis).toMatchObject({ base: 15, total: 17, mod: 3, max: 20 });
    expect(d.abilities.con).toMatchObject({ base: 13, total: 14, mod: 2 });
    expect(d.abilities.wis.bonuses).toEqual([
      { source: LEUCHTTURM, title: 'Leuchtturmwärter', amount: 1 },
      { source: LEUCHTTURM, title: 'Leuchtturmwärter', amount: 1 },
    ]);
    expect(d.values.wis).toBe(17);
    expect(d.values.str).toBe(10);
  });

  it('TP Stufe 1 = Trefferwürfel + Kon-Mod, RK mit Lederrüstung', () => {
    expect(d.hp).toEqual({ max: 10, hitDice: '1W8', perLevel: [{ level: 1, amount: 10, rolled: false }], bonus: 2, total: null });
    expect(d.values.hp).toEqual({ cur: 10, max: 10 });
    expect(d.values['hit-dice']).toBe('1W8');
    expect(d.values.ac).toBe(13);
    expect(d.values.level).toBe(1);
  });

  it('Rettungswürfe, Fertigkeiten, Sprachen, Übungen', () => {
    expect(d.proficiencies.saves).toEqual(['dex', 'wis']);
    expect(d.values['dex-save-prof']).toBe(1);
    expect(d.values['str-save-prof']).toBeUndefined();
    expect(d.proficiencies.skills).toEqual(['perception', 'survival']);
    expect(d.values.languages).toBe('Gemeinsprache');
    expect(d.values.proficiencies).toBe('Rüstung: Leichte Rüstung; Waffen: Einfache Waffen; Werkzeuge: Navigationswerkzeug');
    expect(d.values.size).toBeUndefined(); // Nebelvolk: klein oder mittelgroß – noch offen
    expect(d.values.speed).toBe('9 m');
  });

  it('Sinne, Kopfzeile, gewährte Fähigkeiten mit Stufe', () => {
    expect(d.senses).toEqual([{ sense: 'darkvision', meters: 18 }]);
    expect(d.identity).toEqual({ species: 'Nebelvolk', class: 'Sturmrufer 1', background: 'Leuchtturmwärter' });
    const titles = d.features.map((f) => `${f.title}@${f.level}`);
    expect(titles).toEqual(expect.arrayContaining(['Sturmrufer@1', 'Sturmzeichen@1', 'Himmelsgabe@1', 'Wachsam im Sturm@1', 'Nebelblick@1', 'Nebelgabe@1']));
    expect(titles).not.toContain('Sturmauge@2');
    expect(d.features.find((f) => f.title === 'Nebelgabe')).toMatchObject({ page: NEBELVOLK, block: `${NEBELVOLK}-rule-nebelgabe`, step: 'species' });
    expect(d.features.find((f) => f.title === 'Sturmzeichen')).toMatchObject({ page: 'tw-sturmzeichen', block: null, step: 'class' });
    // Auf höheren Stufen: Sturmauge (2) und die Attributswerterhöhung (4); die Unterklasse kommt nicht vor.
    expect(d.upcoming.map((f) => `${f.title}@${f.level}`)).toEqual(['Sturmauge@2', 'Attributswerterhöhung@4']);
    expect(d.choices.some((c) => c.path === B.subclass(STURMRUFER))).toBe(false);
  });

  it('offene Wahlen: 2 Fertigkeiten, Zeichen, 2 Zaubertricks, Nebelgabe, Größe, 2 Sprachen, Hintergrund-Ausrüstung', () => {
    const open = openChoices(d).map((c) => `${c.path}:${c.missing}`);
    expect(open).toEqual([
      `${B.choice(STURMRUFER, 'skills', 1)}:2`,
      `${B.choice('tw-sturmzeichen', 'zeichen', 1)}:1`,
      `${B.choice('tw-himmelsgabe', 'zaubertricks', 1)}:2`,
      `${B.choice(NEBELVOLK, 'gabe', 1)}:1`,
      `${B.choice(NEBELVOLK, 'size', 1)}:1`,
      `${B.choice(BASE_SOURCE, 'languages', 1)}:2`,
      `${B.equip(LEUCHTTURM)}:1`,
    ]);
    expect(openChoices(d, 'species')).toHaveLength(2);
    expect(choiceOf(d, B.equip(STURMRUFER))).toMatchObject({ picked: ['A'], missing: 0, step: 'equipment' });
    expect(choiceOf(d, B.choice(LEUCHTTURM, 'abilities', 1))).toMatchObject({ count: 3, missing: 0, step: 'background' });
  });

  it('Möglichkeiten mit ruhigen Hinweisen statt Sperren', () => {
    const skills = choiceOf(d, B.choice(STURMRUFER, 'skills', 1));
    expect(skills.options.map((o) => o.label)).toEqual(['Akrobatik', 'Athletik', 'Naturkunde', 'Überlebenskunst', 'Wahrnehmung']);
    expect(skills.options.find((o) => o.id === 'perception')?.hint).toBe('schon geübt (Leuchtturmwärter)');
    expect(skills.options.find((o) => o.id === 'nature')?.hint).toBeUndefined();
    const langs = choiceOf(d, B.choice(BASE_SOURCE, 'languages', 1));
    expect(langs.options.find((o) => o.id === 'common')?.hint).toBe('schon bekannt (alle Figuren)');
    expect(langs.options.some((o) => o.id === 'abyssal')).toBe(false); // seltene Sprachen nur mit `rare`
    expect(choiceOf(d, B.choice(NEBELVOLK, 'size', 1)).options.map((o) => o.label)).toEqual(['Klein', 'Mittelgroß']);
  });

  it('Zauber einer Klasse: nur Zaubertricks des Sturmrufers, Anzahl aus der Spalte', () => {
    const c = choiceOf(d, B.choice('tw-himmelsgabe', 'zaubertricks', 1));
    expect(c.count).toBe(2);
    // Alle vom selben Grad: kein Zusatz „Zaubertrick“ (Mangel 20).
    expect(c.options.map((o) => `${o.label} (${o.note})`)).toEqual(['Funkenflug (undefined)', 'Windstoß (undefined)']);
  });

  it('Zauberwahl ohne passende Zauber: Hinweis mit dem Grund statt still leerer Felder', () => {
    const world = FULL_WORLD.filter((p) => !p.spell);
    const d = deriveCharacter(rulesLookup(world), sturmrufer());
    expect(d.hints.some((h) => h.includes('gibt es nichts zur Auswahl') && h.includes('Werte-Block mit „Grad“'))).toBe(true);
    expect(deriveCharacter(rules, sturmrufer()).hints.some((h) => h.includes('nichts zur Auswahl'))).toBe(false);
  });

  it('Hinweise aus Wirkungen „Hinweis“, nie Fehler', () => {
    expect(d.hints).toContain('Wachsam im Sturm: Initiative-Bonus selbst eintragen.');
    expect(d.features.find((f) => f.page === WACHSAM)?.notes).toEqual(['Initiative-Bonus selbst eintragen.']);
  });
});

describe('Rundreise: Wahlen → Ableitung', () => {
  it('alle Wahlen beantworten → nichts offen, Wirkungen gelten', () => {
    let e = sturmrufer();
    const d0 = deriveCharacter(rules, e);
    e = apply(
      e,
      choiceSlotChanges(choiceOf(d0, B.choice(STURMRUFER, 'skills', 1)), 0, 'nature'),
      { [B.choice(STURMRUFER, 'skills', 1)]: ['nature', 'acrobatics'] },
      { [B.choice('tw-sturmzeichen', 'zeichen', 1)]: ['wind'] },
      { [B.choice('tw-himmelsgabe', 'zaubertricks', 1)]: ['tw-funkenflug', 'tw-windstoss'] },
      { [B.choice(NEBELVOLK, 'gabe', 1)]: ['zaeh'] },
      { [B.choice(NEBELVOLK, 'size', 1)]: ['small'] },
      { [B.choice(BASE_SOURCE, 'languages', 1)]: ['elvish', 'dwarvish'] },
    );
    e = apply(e, equipChanges(rules, e, LEUCHTTURM, 'B'));
    const d = deriveCharacter(rules, e);
    expect(openChoices(d)).toEqual([]);
    expect(d.proficiencies.skills).toEqual(['acrobatics', 'nature', 'perception', 'survival']);
    expect(d.values['skill-nature-prof']).toBe(1);
    expect(d.values.speed).toBe('12 m'); // 9 + Wind 3
    expect(d.values.size).toBe('Klein');
    expect(d.hp.max).toBe(11); // 8 + 2 + Zäh 1 je Stufe
    expect(d.values.languages).toBe('Gemeinsprache, Zwergisch, Elfisch'); // Reihenfolge wie im Buch
    expect(d.spells.map((s) => `${s.page}:${s.mode}:${s.ability}`)).toEqual(['tw-funkenflug:known:wis', 'tw-windstoss:known:wis']);
    expect(d.orphaned).toEqual([]);
    // Gleiche Eingabe → gleiches Ergebnis.
    expect(deriveCharacter(rules, e)).toEqual(d);
  });

  it('Klasse wechseln: alte Wahlen bleiben gespeichert und gelten beim Zurückwechseln wieder', () => {
    let e = apply(sturmrufer(), { [B.choice(STURMRUFER, 'skills', 1)]: ['nature', 'acrobatics'] });
    e = apply(e, chooseClassChanges(e, WAECHTER));
    const d = deriveCharacter(rules, e);
    expect(d.classes.map((c) => c.title)).toEqual(['Wächter']);
    expect(d.orphaned).toEqual([
      { path: B.choice(STURMRUFER, 'skills', 1), picked: ['nature', 'acrobatics'] },
      { path: B.equip(STURMRUFER), picked: ['A'] },
    ]);
    expect(e[B.choice(STURMRUFER, 'skills', 1)]?.v).toEqual(['nature', 'acrobatics']);
    e = apply(e, chooseClassChanges(e, STURMRUFER));
    expect(deriveCharacter(rules, e).proficiencies.skills).toContain('nature');
    expect(chooseClassChanges(e, STURMRUFER)).toEqual({});
    expect(buildView(apply(e, clearClassChanges(e))).levels).toEqual([]);
  });

  it('ohne Klasse: Spezies und Hintergrund zählen schon (Stufe 1), TP und Stufe fehlen', () => {
    const e = apply({}, { [B.species]: NEBELVOLK });
    const d = deriveCharacter(rules, e);
    expect(d.level).toBe(0);
    expect(d.values.level).toBeUndefined();
    expect(d.values.hp).toBeUndefined();
    expect(d.senses).toEqual([{ sense: 'darkvision', meters: 18 }]);
    expect(d.values.ac).toBe(10);
  });

  it('leere Figur: nur die Sprachen sind offen, keine Werte', () => {
    const d = deriveCharacter(rules, {});
    expect(d.values).toEqual({});
    expect(openChoices(d).map((c) => c.path)).toEqual([B.choice(BASE_SOURCE, 'languages', 1)]);
  });
});

describe('Attribute: Verfahren und Obergrenzen', () => {
  it('Einstellungen: ohne gewähltes Verfahren gilt die Standardreihe und wird beim ersten Wert mitgespeichert', () => {
    let e: CharEntries = {};
    expect(abilityScoreChanges(e, 'str', 15)).toEqual({ [B.abilityMethod]: 'standard', [B.abilityBase('str')]: 15 });
    e = apply(e, abilityScoreChanges(e, 'str', 15), abilityScoreChanges({}, 'dex', 15));
    expect(buildView(e).method).toBe('standard');
    expect(abilityMethodHints(e).some((h) => h.startsWith('Standardreihe'))).toBe(true);
    e = apply(e, abilityMethodChanges(e, 'free'));
    expect(abilityScoreChanges(e, 'str', 17)).toEqual({ [B.abilityBase('str')]: 17 });
  });

  it('Punktekauf: Kosten je Wert, 27 Punkte', () => {
    expect([8, 9, 10, 11, 12, 13, 14, 15].map((n) => pointBuyCost(n))).toEqual([0, 1, 2, 3, 4, 5, 7, 9]);
    expect(pointBuyCost(16)).toBeNull();
    expect(pointBuyCost(7)).toBeNull();
    expect(pointBuySpent({ str: 15, dex: 15, con: 15 })).toBe(27);
    expect(pointBuySpent({ str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 })).toBe(27);
    expect(pointBuySpent({})).toBe(0);
    expect(pointBuySpent({ str: 16 })).toBeNull();
  });

  it('Punktekauf: Leeres beginnt bei 8, zu viele Punkte ergeben nur einen Hinweis', () => {
    let e = apply({}, abilityMethodChanges({}, 'pointbuy'));
    expect(buildView(e).base).toEqual({ str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 });
    expect(abilityMethodHints(e)).toEqual([]);
    e = apply(e, { [B.abilityBase('str')]: 15, [B.abilityBase('dex')]: 15, [B.abilityBase('con')]: 15, [B.abilityBase('int')]: 9 });
    expect(abilityMethodHints(e)).toEqual(['Punktekauf: 1 Punkte zu viel.']);
    expect(deriveCharacter(rules, e).abilities.int.total).toBe(9);
    e = apply(e, { [B.abilityBase('int')]: 16 });
    expect(abilityMethodHints(e)).toEqual(['Punktekauf: Werte nur von 8 bis 15.']);
  });

  it('Standardreihe: freie Werte und doppelte als Hinweis', () => {
    expect(standardArrayLeft({ str: 15, dex: 8 })).toEqual([14, 13, 12, 10]);
    let e = apply({}, { [B.abilityMethod]: 'standard', [B.abilityBase('str')]: 15, [B.abilityBase('dex')]: 15 });
    expect(abilityMethodHints(e)).toEqual(['Standardreihe: Geschicklichkeit 15 passt nicht (15, 14, 13, 12, 10, 8 je einmal).', 'Noch 4 Attribute ohne Wert.']);
    // Verfahren wechseln löscht keine Werte.
    e = apply(e, abilityMethodChanges(e, 'free'));
    expect(buildView(e).base).toEqual({ str: 15, dex: 15 });
  });

  it('Würfeln: 4W6, der niedrigste fällt weg; zugeordnete Werte müssen zu den Würfen passen', () => {
    const seq = [0.0, 0.99, 0.5, 0.2];
    let i = 0;
    expect(roll4d6(() => seq[i++]!)).toEqual({ dice: [1, 6, 4, 2], total: 12 });
    expect(roll4d6(() => 0.9999)).toEqual({ dice: [6, 6, 6, 6], total: 18 });
    const e = apply({}, { [B.abilityMethod]: 'roll', [B.abilityRolls]: [12, 15, 9, 11, 13, 10], [B.abilityBase('str')]: 15, [B.abilityBase('dex')]: 17 });
    expect(abilityMethodHints(e)).toContain('Würfeln: Geschicklichkeit 17 ist keiner der Würfe.');
  });

  it('Obergrenze 20: darüber nur ein Hinweis, der Wert bleibt', () => {
    const e = apply(sturmrufer(), { [B.abilityBase('wis')]: 19 });
    const d = deriveCharacter(rules, e);
    expect(d.abilities.wis.total).toBe(21);
    expect(d.hints).toContain('Weisheit 21 liegt über der Obergrenze 20.');
  });

  it('+2/+1 oder +1/+1/+1: dreimal dasselbe ergibt einen Hinweis, Fremdes wird ignoriert', () => {
    const e = apply(sturmrufer(), { [B.choice(LEUCHTTURM, 'abilities', 1)]: ['wis', 'wis', 'wis'] });
    const d = deriveCharacter(rules, e);
    expect(d.abilities.wis.total).toBe(18);
    expect(d.hints).toContain('Leuchtturmwärter: Weisheit 3-mal gewählt (höchstens 2).');
    const e2 = apply(sturmrufer(), { [B.choice(LEUCHTTURM, 'abilities', 1)]: ['con', 'int', 'wis'] });
    expect(deriveCharacter(rules, e2).abilities).toMatchObject({ con: { total: 14 }, int: { total: 13 }, wis: { total: 16 } });
    const bg = choiceOf(deriveCharacter(rules, e2), B.choice(LEUCHTTURM, 'abilities', 1));
    expect(bg.options.map((o) => o.id)).toEqual(['con', 'wis', 'int']);
  });

  it('Regel geändert: Gewähltes außerhalb der neuen Liste wirkt nicht, gilt als offen und ergibt einen Hinweis', () => {
    const e = apply(sturmrufer(), { [B.choice(LEUCHTTURM, 'abilities', 1)]: ['wis', 'wis', 'con'] });
    const world: RulesPage[] = FULL_WORLD.map((p) =>
      p.id === LEUCHTTURM ? { ...p, rules: p.rules.map((r) => (r.rule.variant === 'background' ? { ...r, rule: { ...r.rule, abilities: ['int', 'cha', 'str'] } } : r)) } : p,
    );
    const d = deriveCharacter(rulesLookup(world), e);
    expect(d.abilities.wis.bonuses).toEqual([]);
    expect(d.abilities.con.bonuses).toEqual([]);
    expect(choiceOf(d, B.choice(LEUCHTTURM, 'abilities', 1)).missing).toBe(3);
    expect(d.hints.some((h) => h.includes('Weisheit, Konstitution gehört nicht mehr zur Wahl'))).toBe(true);
    // gespeichert bleibt es
    expect(e[B.choice(LEUCHTTURM, 'abilities', 1)]?.v).toEqual(['wis', 'wis', 'con']);
  });

  it('Zusatzbonus der Rechentafel zählt mit', () => {
    const e = apply(sturmrufer(), { [B.abilityBonus('cha')]: 2 });
    expect(deriveCharacter(rules, e).abilities.cha).toMatchObject({ base: 8, other: 2, total: 10, mod: 0 });
  });
});

/** Figur auf Stufe n (Aufstieg später – das Datenmodell trägt ihn schon). */
function levels(e: CharEntries, cls: string[], hp: (number | null)[] = []): CharEntries {
  const ch: CharChanges = {};
  cls.forEach((c, i) => (ch[B.level(i + 1)] = { cls: c, hp: i === 0 ? null : hp[i - 1] ?? null }));
  return apply(e, ch);
}

describe('Stufen, Trefferpunkte, Mehrfachklasse', () => {
  const base = apply({}, { [B.abilityBase('con')]: 14, [B.abilityBase('dex')]: 12, [B.abilityBase('str')]: 16 });

  it('weitere Stufen: Wurf + Kon-Mod (mindestens 1), fehlender Wurf ergibt einen Hinweis', () => {
    const d = deriveCharacter(rules, levels(base, [STURMRUFER, STURMRUFER, STURMRUFER], [5, null]));
    expect(d.hp.perLevel).toEqual([
      { level: 1, amount: 10, rolled: false },
      { level: 2, amount: 7, rolled: true },
    ]);
    expect(d.hp.max).toBe(17);
    expect(d.hints).toContain('Stufe 3: TP-Wurf fehlt.');
    const low = deriveCharacter(rules, levels(apply({}, { [B.abilityBase('con')]: 3 }), [STURMRUFER, STURMRUFER], [1]));
    expect(low.hp.perLevel.map((x) => x.amount)).toEqual([4, 1]);
  });

  it('Rettungswürfe nur von der ersten Klasse; Trefferwürfel je Klasse', () => {
    const d = deriveCharacter(rules, levels(base, [STURMRUFER, WAECHTER], [6]));
    expect(d.proficiencies.saves).toEqual(['dex', 'wis']);
    expect(d.hp.hitDice).toBe('1W8 + 1W10');
    expect(d.identity.class).toBe('Sturmrufer 1 / Wächter 1');
    // Ausrüstung nur von der ersten Klasse.
    expect(d.equipment.map((x) => x.source)).toEqual([STURMRUFER]);
  });

  it('Fähigkeiten auf höheren Stufen, Spalten-Zuwachs, Unterklasse ab ihrer Stufe', () => {
    const e = levels(base, [STURMRUFER, STURMRUFER, STURMRUFER, STURMRUFER], [5, 5, 5]);
    let d = deriveCharacter(rules, e);
    expect(d.senses).toEqual([{ sense: 'darkvision', meters: 18 }]); // Sturmauge, Stufe 2
    const tricks = d.choices.filter((c) => c.path.startsWith(`choice/tw-himmelsgabe/zaubertricks/`)).map((c) => `${c.level}:${c.count}`);
    expect(tricks).toEqual(['1:2', '4:1']);
    expect(grantedChoice(d, 'tw-sturmrufer-asi', 'talent', 4).options.map((o) => o.label)).toEqual(['Attributswerterhöhung']);
    const sub = choiceOf(d, B.subclass(STURMRUFER));
    expect(sub).toMatchObject({ level: 3, missing: 1, step: 'class' });
    expect(sub.options.map((o) => o.id)).toEqual([HAGEL]);
    d = deriveCharacter(rules, apply(e, { [B.subclass(STURMRUFER)]: HAGEL, [grantedChoice(d, 'tw-sturmrufer-asi', 'talent', 4).path]: [ASI_FEAT] }));
    expect(d.classes[0]?.subclass).toEqual({ page: HAGEL, title: 'Zirkel des Hagels' });
    expect(d.features.map((f) => f.title)).toEqual(expect.arrayContaining(['Zirkel des Hagels', 'Hagelschlag']));
    expect(d.hints).toContain('Hagelschlag: Schaden selbst eintragen.');
    // Das gewählte Talent bringt seine Wahl mit, auf der Stufe der Gewährung.
    const asi = grantedChoice(d, ASI_FEAT, 'werte', 4);
    expect(asi).toMatchObject({ count: 2, missing: 2, source: ASI_FEAT });
  });

  it('Voraussetzung eines Talents: nicht angeboten; schon gewählt bleibt es mit Hinweis', () => {
    const e = apply(sturmrufer(), { [B.choice(LEUCHTTURM, 'abilities', 1)]: ['wis', 'con', 'int'] });
    // Talent mit min. 4. Stufe über eine Seiten-Wahl einer Stufe-1-Figur (Kampfstil des Wächters ist leer erlaubt).
    const world: RulesPage[] = FULL_WORLD.map((p) =>
      p.id === 'tw-srd-kampfstil' ? { ...p, rules: [{ id: 'x', rule: { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'stil', label: 'Talent', count: 1, from: { from: 'pages', variant: 'feat' } }] } }] } : p,
    );
    const w = rulesLookup(world);
    let e2 = apply(e, chooseClassChanges(e, WAECHTER));
    const st = choiceOf(deriveCharacter(w, e2), B.choice('tw-srd-kampfstil', 'stil', 1));
    expect(st.options.find((o) => o.id === ASI_FEAT)).toBeUndefined();
    expect(st.hiddenNote).toBe('1 weitere ab höherer Stufe');
    e2 = apply(e2, { [B.choice('tw-srd-kampfstil', 'stil', 1)]: [ASI_FEAT] });
    const d2 = deriveCharacter(w, e2);
    expect(choiceOf(d2, B.choice('tw-srd-kampfstil', 'stil', 1)).options.find((o) => o.id === ASI_FEAT)?.hint).toBe('Voraussetzung: min. 4. Stufe');
    expect(d2.hints).toContain('Talent „Attributswerterhöhung“: Voraussetzung min. 4. Stufe.');
  });
});

describe('Rüstungsklasse', () => {
  const dex = (n: number) => ({ [B.abilityBase('dex')]: n, [B.abilityBase('str')]: 10 });

  it('ohne Rüstung 10 + Ges; „RK ohne Rüstung“ der Spezies, wenn besser; mit Schild +2', () => {
    let e = apply({}, chooseClassChanges({}, WAECHTER), dex(14));
    expect(deriveCharacter(rules, e).values.ac).toBe(12);
    e = apply(e, { [B.species]: STEINVOLK });
    expect(deriveCharacter(rules, e).values.ac).toBe(15); // 13 + 2
    e = apply(e, { [P.item('s1', 'name')]: 'Schild', [P.item('s1', 'ref')]: 'tw-srd-schild', [P.item('s1', 'eq')]: true });
    expect(deriveCharacter(rules, e).values.ac).toBe(17);
  });

  it('schwere Rüstung ohne Ges, Kampfstil Verteidigung nur mit Rüstung, Stärke als Hinweis', () => {
    let e = apply({}, chooseClassChanges({}, WAECHTER), dex(16));
    e = apply(e, equipChanges(rules, e, WAECHTER, 'A'));
    let d = deriveCharacter(rules, e);
    expect(d.values.ac).toBe(18); // 16 + Schild 2, Ges zählt nicht
    expect(d.hints).toContain('Kettenpanzer: braucht Stärke 13, sonst 3 m weniger Bewegung.');
    e = apply(e, { [B.choice('tw-srd-kampfstil', 'stil', 1)]: ['tw-srd-verteidigung'] });
    d = deriveCharacter(rules, e);
    expect(d.values.ac).toBe(19);
    // Rüstung abgelegt: Verteidigung zählt nicht, Schild schon.
    e = apply(e, { [P.item(equipItemId(WAECHTER, 0), 'eq')]: null });
    expect(deriveCharacter(rules, e).values.ac).toBe(15);
  });

  it('Rüstung ohne Übung: Hinweis, nie gesperrt', () => {
    let e = apply({}, chooseClassChanges({}, STURMRUFER), dex(12));
    e = apply(e, { [P.item('k', 'name')]: 'Kettenpanzer', [P.item('k', 'ref')]: 'tw-srd-kettenpanzer', [P.item('k', 'eq')]: true });
    const d = deriveCharacter(rules, e);
    expect(d.values.ac).toBe(16);
    expect(d.hints).toContain('Kettenpanzer: ohne Übung in Schwere Rüstung – Nachteil auf alle Würfe mit Stärke und Geschicklichkeit, keine Zauber.');
  });
});

describe('Startausrüstung', () => {
  it('A ins Inventar (Rüstung angelegt) und Gold zu den Münzen; Wechsel ersetzt genau diese Gegenstände', () => {
    let e = apply({ }, chooseClassChanges({}, STURMRUFER), { [P.state('gp')]: 3 });
    e = apply(e, equipChanges(rules, e, STURMRUFER, 'A'));
    let inv = viewOf(e).inventory;
    expect(inv.map((i) => `${i.name}×${i.qty}${i.equipped ? '*' : ''}:${i.ref ?? '-'}`)).toEqual(['Lederrüstung×1*:tw-lederruestung', 'Speer×1*:tw-speer', 'Wetterfahne×1:-']);
    expect(viewOf(e).state['gp']).toBe(8);
    expect(equipChanges(rules, e, STURMRUFER, 'A')).toEqual({});
    // Eigener Gegenstand bleibt beim Wechsel.
    e = apply(e, { [P.item('own', 'name')]: 'Glücksbringer', [P.item('own', 'qty')]: 1 });
    e = apply(e, equipChanges(rules, e, STURMRUFER, 'B'));
    inv = viewOf(e).inventory;
    expect(inv.map((i) => i.name)).toEqual(['Glücksbringer']);
    expect(viewOf(e).state['gp']).toBe(53);
    e = apply(e, equipChanges(rules, e, STURMRUFER, null));
    expect(viewOf(e).state['gp']).toBe(3);
    expect(buildView(e).equip).toEqual({});
  });

  it('Nur Gold ist eine eigene Möglichkeit, wenn die letzte Gegenstände hat; Gold nie unter 0', () => {
    const d = deriveCharacter(rules, apply({}, chooseClassChanges({}, STURMRUFER)));
    expect(d.equipment).toEqual([
      { source: STURMRUFER, pick: null, options: [{ id: 'A', label: 'A: Lederrüstung, Speer, Wetterfahne, 5 GM', gold: 5 }, { id: 'B', label: 'B: 50 GM', gold: 50 }] },
    ]);
    const w = deriveCharacter(rules, apply({}, { [B.background]: GELEHRTER }));
    expect(w.equipment[0]?.options.map((o) => o.id)).toEqual(['A', 'B']);
    let e = apply({}, chooseClassChanges({}, STURMRUFER));
    e = apply(e, equipChanges(rules, e, STURMRUFER, 'B'));
    e = apply(e, { [P.state('gp')]: 10 }); // ausgegeben
    e = apply(e, equipChanges(rules, e, STURMRUFER, 'A'));
    expect(viewOf(e).state['gp']).toBeUndefined(); // 10 − 50 + 5 < 0 → 0 (gelöscht)
  });
});

describe('Wahlen aus Seiten, Waffen und Zauber', () => {
  it('Seiten einer Art (Runen) und gewählte Seiten bringen ihre Wirkungen mit', () => {
    let e = apply({}, { [B.species]: STEINVOLK });
    const c = choiceOf(deriveCharacter(rules, e), B.choice(STEINVOLK, 'rune', 1));
    expect(c.options.map((o) => o.label)).toEqual(['Frostrune', 'Glutrune']);
    e = apply(e, { [B.choice(STEINVOLK, 'rune', 1)]: ['tw-rune-glut'] });
    const d = deriveCharacter(rules, e);
    expect(d.resist).toEqual([
      { damage: 'fire', immune: false },
      { damage: 'poison', immune: false },
    ]);
    expect(d.features.map((f) => f.title)).toEqual(expect.arrayContaining(['Steinhaut', 'Runenzeichen', 'Glutrune']));
    expect(d.values.speed).toBe('7,5 m');
    expect(d.values.size).toBe('Mittelgroß');
    expect(d.values.languages).toBe('Gemeinsprache, Zwergisch');
    expect(choiceOf(d, B.choice(BASE_SOURCE, 'languages', 1)).options.find((o) => o.id === 'dwarvish')?.hint).toBe('schon bekannt (Steinvolk)');
  });

  it('Kampfstil aus einer Talentkategorie, Waffenmeisterschaft mit Anzahl aus der Spalte', () => {
    const d = deriveCharacter(rules, apply({}, chooseClassChanges({}, WAECHTER)));
    expect(choiceOf(d, B.choice('tw-srd-kampfstil', 'stil', 1)).options.map((o) => o.label)).toEqual(['Schütze', 'Verteidigung']);
    const m = choiceOf(d, B.choice('tw-srd-meisterschaft', 'waffen', 1));
    expect(m.count).toBe(3);
    expect(m.options.map((o) => `${o.label}: ${o.note}`)).toEqual(['Dolch: Meisterschaft: Einkerben', 'Langklinge: Meisterschaft: Auslaugen', 'Speer: Meisterschaft: Umstoßen']);
    // Textkarte aus dem Stufen-Block (Seite ohne Baustein) und „auf höheren Stufen“.
    expect(d.features.find((f) => f.page === 'tw-srd-zweiter-atem')).toMatchObject({ title: 'Zweiter Atem', level: 1, block: null, choices: [] });
    expect(d.upcoming.map((f) => f.title)).toEqual(['Zusatzangriff']);
    const e = apply({}, chooseClassChanges({}, WAECHTER), { [B.choice('tw-srd-meisterschaft', 'waffen', 1)]: ['tw-srd-langklinge', 'tw-speer'] });
    expect(deriveCharacter(rules, e).masteries).toEqual(['tw-srd-langklinge', 'tw-speer']);
    expect(deriveCharacter(rules, e).proficiencies.weapons).toEqual(['simple', 'martial']);
  });

  it('Talent des Hintergrunds mit Zauberliste einer anderen Klasse (Parameter)', () => {
    let e = apply({}, { [B.background]: GELEHRTER });
    let d = deriveCharacter(rules, e);
    expect(grantedChoice(d, EINGEWEIHTER, 'tricks', 1).options.map((o) => o.label)).toEqual(['Funkenflug', 'Windstoß']);
    expect(grantedChoice(d, EINGEWEIHTER, 'zauber', 1).options.map((o) => `${o.label} (${o.note})`)).toEqual(['Donnerruf (undefined)']);
    expect(choiceOf(d, B.choice(GELEHRTER, 'werkzeug', 1)).options.map((o) => o.label)).toEqual(['Kalligrafiewerkzeug', 'Kartografenwerkzeug']);
    e = apply(e, { [grantedChoice(d, EINGEWEIHTER, 'tricks', 1).path]: ['tw-funkenflug'], [grantedChoice(d, EINGEWEIHTER, 'zauber', 1).path]: ['tw-donnerruf'] });
    d = deriveCharacter(rules, e);
    expect(d.spells).toMatchObject([
      { page: 'tw-funkenflug', mode: 'known', ability: 'wis', source: EINGEWEIHTER },
      { page: 'tw-donnerruf', mode: 'prepared', ability: 'wis', source: EINGEWEIHTER },
    ]);
    expect(grantedChoice(d, EINGEWEIHTER, 'tricks', 1).missing).toBe(1);
  });

  it('Expertise nur als Hinweis auf geübte Fertigkeiten', () => {
    const extra: RuleBlock = { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'kunde', label: 'Kunde', count: 1, from: { from: 'skills', expertise: true } }] };
    const world = FULL_WORLD.map((p) => (p.id === LEUCHTTURM ? { ...p, rules: [...p.rules, { id: 'kunde', title: 'Kunde', rule: extra }] } : p));
    const w = rulesLookup(world);
    let e = apply({}, { [B.background]: LEUCHTTURM });
    const c = choiceOf(deriveCharacter(w, e), B.choice(LEUCHTTURM, 'kunde', 1));
    expect(c.options.find((o) => o.id === 'perception')?.hint).toBeUndefined();
    expect(c.options.find((o) => o.id === 'arcana')?.hint).toBe('noch nicht geübt');
    e = apply(e, { [B.choice(LEUCHTTURM, 'kunde', 1)]: ['perception'] });
    const d = deriveCharacter(w, e);
    expect(d.proficiencies.expertise).toEqual(['perception']);
    expect(d.values['skill-perception-prof']).toBe(2);
  });

  it('fehlende Seiten ergeben Hinweise, nie Fehler', () => {
    const e = apply({}, chooseClassChanges({}, 'gibt-es-nicht'), { [B.species]: 'auch-nicht' });
    const d = deriveCharacter(rules, e);
    expect(d.hints).toEqual(expect.arrayContaining(['Klasse „gibt-es-nicht“ fehlt im freigegebenen Regelwerk.', 'Spezies „auch-nicht“ fehlt im freigegebenen Regelwerk.']));
    expect(d.classes).toEqual([]);
    expect(d.level).toBe(1);
  });

  it('Kreise beim Gewähren enden ruhig', () => {
    const world: RulesPage[] = [
      { id: 'a', title: 'A', icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], levels: null, rules: [{ id: 'a1', rule: { variant: 'feat', category: 'origin', prerequisite: '', repeatable: false, choices: [], effects: [{ t: 'grant', page: 'b' }] } }] },
      { id: 'b', title: 'B', icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], levels: null, rules: [{ id: 'b1', rule: { variant: 'feat', category: 'origin', prerequisite: '', repeatable: false, choices: [], effects: [{ t: 'grant', page: 'a' }] } }] },
      { id: 'bg', title: 'Hg', icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], levels: null, rules: [{ id: 'bg1', rule: { variant: 'background', abilities: [], feat: { page: 'a' }, equipment: [], choices: [], effects: [] } }] },
    ];
    const d = deriveCharacter(rulesLookup(world), apply({}, { [B.background]: 'bg' }));
    expect(d.features.map((f) => f.title)).toEqual(['A', 'B']);
  });
});

describe('Eingaben des Assistenten', () => {
  it('Werkzeug-Variante einer Quelle benennt die Ausrüstung („Spielset: Würfel“)', () => {
    const e = apply({}, { [B.choice('bg', 'gaming-set', 1)]: ['gaming-set-dice'] }, { [B.choice('other', 'tools', 1)]: ['gaming-set-playing-cards'] });
    expect([...toolVariants(e, 'bg')]).toEqual([['spielset', 'Spielset: Würfel']]);
    expect(toolVariants(e, 'leer').size).toBe(0);
  });
  it('Unterklasse steht als Text unter sub/<Klasse> und gilt in der Ableitung', () => {
    const c = { path: 'sub/kl', picked: [] as string[], count: 1 };
    expect(choiceSlotChanges(c, 0, 'eisen')).toEqual({ 'sub/kl': 'eisen' });
    expect(choiceSlotChanges({ ...c, picked: ['eisen'] }, 0, null)).toEqual({ 'sub/kl': null });
    expect(toggleChoiceChanges(c, 'eisen')).toEqual({ 'sub/kl': 'eisen' });
  });
  it('Auswahlfelder je Stück und Häkchen-Listen', () => {
    const c = { path: 'choice/x/y/1', picked: ['a'], count: 2 };
    expect(choiceSlotChanges(c, 1, 'b')).toEqual({ 'choice/x/y/1': ['a', 'b'] });
    expect(choiceSlotChanges(c, 0, null)).toEqual({ 'choice/x/y/1': null });
    expect(choiceSlotChanges({ ...c, picked: ['a', 'b'] }, 0, 'c')).toEqual({ 'choice/x/y/1': ['c', 'b'] });
    expect(toggleChoiceChanges(c, 'a')).toEqual({ 'choice/x/y/1': null });
    expect(toggleChoiceChanges({ ...c, picked: ['a', 'b'] }, 'c')).toEqual({ 'choice/x/y/1': ['b', 'c'] });
  });

  it('Liste der Klassen mit Suche, gruppiert nach Eigenes und Regelwerk', () => {
    expect(ruleList(rules, 'class').map((g) => `${g.group}: ${g.pages.map((p) => p.title).join(', ')}`)).toEqual(['Eigenes: Sturmrufer', 'Regelwerk: Wächter']);
    expect(ruleList(rules, 'class', 'wach').map((g) => g.pages.map((p) => p.title))).toEqual([['Wächter']]);
    expect(ruleList(rules, 'species').flatMap((g) => g.pages.map((p) => p.title))).toEqual(['Nebelvolk', 'Steinvolk']);
    expect(ruleList(rulesLookup(RULES_WORLD), 'background').map((g) => g.group)).toEqual(['Eigenes']);
  });

  it('„Zum Bogen“ setzt st/built und die TP, wenn noch keine eigenen stehen', () => {
    const e = sturmrufer();
    const d = deriveCharacter(rules, e);
    expect(finishBuildChanges(SET.fields, d, e)).toEqual({ [B.built]: true, [P.value(id('hp'))]: { cur: 10, max: 10 } });
    const own = apply(e, { [P.value(id('hp'))]: { cur: 4, max: 12 } });
    expect(finishBuildChanges(SET.fields, d, own)).toEqual({ [B.built]: true });
    expect(buildView(apply(e, finishBuildChanges(SET.fields, d, e))).built).toBe(true);
  });
});

describe('Ableitung im Bogen', () => {
  const e = sturmrufer();
  const d = deriveCharacter(rules, e);
  const sd = sheetDerived(SET.fields, d, rules);

  it('Werte nach Feldkennung; Rechnungsfelder bekommen nie einen Wert', () => {
    const v = derivedFieldValues(SET.fields, d);
    expect(v[id('wis')]).toBe(17);
    expect(v[id('hp')]).toEqual({ cur: 10, max: 10 });
    expect(v[id('ac')]).toBe(13);
    expect(v[id('level')]).toBe(1);
    expect(v[id('speed')]).toBe('9 m');
    expect(v[id('wis-save-prof')]).toBe(1);
    expect(v[id('skill-perception-prof')]).toBe(1);
    expect(v[id('wis-mod')]).toBeUndefined();
    expect(v[id('pb')]).toBeUndefined();
    // Eigene Feldliste: über den Namen; TP als Zahl.
    const own = derivedFieldValues([{ id: 'a', name: 'Wei', type: 'number' }, { id: 'b', name: 'Trefferpunkte', type: 'number' }, { id: 'c', name: 'RK', type: 'formula', expr: '10' }], d);
    expect(own).toEqual({ a: 17, b: 10 });
  });

  it('Bogen rechnet auf der Ableitung: Modifikatoren, Rettungswürfe, Fertigkeiten, TP, Kopfzeile', () => {
    const m = sheetModel(SET, e, sd);
    const wis = m.abilities.find((a) => a.key === 'wis')!;
    expect(wis.score?.text).toBe('17');
    expect(wis.mod?.text).toBe('+3');
    expect(wis.save?.text).toBe('+5');
    expect(wis.saveProf).toMatchObject({ level: 1, auto: 1 });
    expect(wis.saveProf?.rule).toBeUndefined();
    expect(m.skills.find((s) => s.key === 'perception')?.value?.text).toBe('+5');
    expect(m.singles.ac?.text).toBe('13');
    expect(m.singles.ac?.rule).toBeUndefined();
    expect(m.hp).toMatchObject({ set: true, cur: 10, max: 10 });
    expect(m.texts.class).toBe('Sturmrufer 1');
    expect(m.derived?.senses).toEqual(['Dunkelsicht 18 m']);
    expect(m.derived?.features.map((f) => f.title)).toContain('Sturmzeichen');
    expect(m.derived?.open).toBe(7);
  });

  it('eigene Werte gehen vor und zeigen „Regel: …“; Eingabe gleich der Regel löscht den eigenen Wert', () => {
    let own = apply(e, { [P.value(id('ac'))]: 15, [P.state('class')]: 'Sturmruferin' });
    let m = sheetModel(SET, own, sd);
    expect(m.singles.ac).toMatchObject({ text: '15', input: '15', rule: '13' });
    expect(m.texts.class).toBe('Sturmruferin');
    const ac = m.singles.ac!.field;
    expect(valueChanges(SET, own, ac, '13', sd)).toEqual({ [P.value(id('ac'))]: null });
    expect(valueChanges(SET, e, ac, '13', sd)).toEqual({});
    expect(valueChanges(SET, e, ac, '14', sd)).toEqual({ [P.value(id('ac'))]: 14 });
    // Übung: abweichend von der Regel; zurück auf die Regel löscht.
    own = apply(own, { [P.value(id('wis-save-prof'))]: 0 });
    m = sheetModel(SET, own, sd);
    const save = m.abilities.find((a) => a.key === 'wis')!.saveProf!;
    expect(save).toMatchObject({ level: 0, auto: 1, rule: 1 });
    expect(profChanges(save)).toEqual({ [P.value(id('wis-save-prof'))]: null });
    // TP: eigene nach Schaden, Regel nur bei anderen höchsten TP.
    own = apply(own, { [P.value(id('hp'))]: { cur: 4, max: 10 } });
    expect(sheetModel(SET, own, sd).hp).toMatchObject({ cur: 4, max: 10 });
    expect(sheetModel(SET, own, sd).hp?.rule).toBeUndefined();
    own = apply(own, { [P.value(id('hp'))]: { cur: 4, max: 12 } });
    expect(sheetModel(SET, own, sd).hp?.rule).toBe(10);
    // Höchst-TP-Anpassung: die gespeicherte Höchstzahl (mit Anpassung) gilt; „Regel“ = Regel + Anpassung, wenn abweichend.
    own = apply(own, { [P.value(id('hp'))]: { cur: 4, max: 13 }, [P.state('hpmaxmod')]: 3 });
    expect(sheetModel(SET, own, sd).hp).toMatchObject({ cur: 4, max: 13, maxMod: 3, base: 10 });
    expect(sheetModel(SET, own, sd).hp?.rule).toBeUndefined();
    // Eigene Höchstzahl 12 plus Anpassung 3 = 15: bleibt, Hinweis nennt Regel 10 + 3.
    own = apply(own, { [P.value(id('hp'))]: { cur: 4, max: 15 } });
    expect(sheetModel(SET, own, sd).hp).toMatchObject({ max: 15, maxMod: 3, rule: 13 });
  });

  it('ohne Ableitung bleibt der Bogen wie bisher', () => {
    const m = sheetModel(SET, e);
    expect(m.derived).toBeNull();
    expect(m.abilities.find((a) => a.key === 'wis')?.score?.text).toBe('10');
    expect(m.hp?.set).toBe(false);
  });
});

describe('Beschriftungen im Assistenten', () => {
  it('Voraussetzung: erfüllte Stufe und Kampfstil aus einem Kampfstil-Merkmal fallen weg, der Rest bleibt', () => {
    expect(openPrerequisite('min. 4. Stufe, Stärke 13+', 4, false)).toBe('Stärke 13+');
    expect(openPrerequisite('Kampfstil-Merkmal', undefined, true)).toBe('');
    expect(openPrerequisite('Kampfstil-Merkmal', undefined, false)).toBe('Kampfstil-Merkmal');
  });

  it('Startausrüstung: ein Gegenstand nur mit Seite zeigt den Seitentitel, nie eine Lücke', () => {
    const o = { id: 'A', items: [{ page: 'tw-leder', name: '', qty: 1 }, { name: 'Fackel', qty: 2 }], gold: 10 };
    expect(equipLabel(o, (id) => (id === 'tw-leder' ? 'Lederrüstung' : undefined))).toBe('A: Lederrüstung, 2 × Fackel, 10 GM');
    expect(equipLabel(o)).toBe('A: Gegenstand, 2 × Fackel, 10 GM');
  });
});

describe('Wirkungen fürs Spielen (Nutzungen, Aktionen, Angriffe, Verteidigung)', () => {
  // Wächter mit Zweitem Atem (Spalte), Zusatzangriff ab 5, Klauen, Zustandsimmunität, Anfälligkeit – erfundene Welt.
  const world: RulesPage[] = FULL_WORLD.map((p) => {
    if (p.id === WAECHTER && p.levels) {
      return { ...p, levels: { ...p.levels, columns: [...p.levels.columns, { id: 'tw-c-atem', name: 'Atem', type: 'number' as const }], rows: p.levels.rows.map((r) => ({ ...r, cells: { ...r.cells, 'tw-c-atem': r.level >= 4 ? 3 : 2 } })) } };
    }
    const extra: Record<string, Effect[]> = {
      'tw-srd-zweiter-atem': [
        { t: 'uses', id: 'atem', label: 'Atem', count: { column: 'tw-c-atem' }, rest: 'long', shortRegain: 1 },
        { t: 'action', activation: 'bonus', uses: 'atem' },
        { t: 'attack', name: 'Klauen', ability: 'best', damage: '1W6 Hieb', range: '1,5 m' },
        { t: 'conditionImmune', conditions: ['charmed'] },
        { t: 'resist', damage: ['cold'], vulnerable: true },
        { t: 'saveNote', abilities: ['con'], text: 'Vorteil gegen Gift' },
      ],
      'tw-srd-zusatzangriff': [{ t: 'extraAttack', count: 2 }],
    };
    const more = extra[p.id];
    if (!more) return p;
    const rule: RuleBlock = { variant: 'feature', levels: [p.id === 'tw-srd-zusatzangriff' ? 5 : 1], choices: [], effects: more };
    return { ...p, rules: [{ id: `${p.id}-rule`, rule }] };
  });
  const w = rulesLookup(world);
  const at = (n: number) => {
    const ch: CharChanges = { [B.abilityBase('str')]: 16, [B.abilityBase('dex')]: 12, [B.abilityBase('con')]: 14 };
    for (let i = 1; i <= n; i++) ch[B.level(i)] = { cls: WAECHTER, hp: i === 1 ? null : 6 };
    return deriveCharacter(w, apply({}, ch));
  };

  it('Nutzungen: Anzahl aus der Spalte auf der Klassenstufe, Herkunft = Seite der Fähigkeit', () => {
    expect(at(1).play.uses).toEqual([{ source: 'tw-srd-zweiter-atem', block: null, id: 'atem', label: 'Atem', max: 2, rest: 'long', shortRegain: 1 }]);
    expect(at(4).play.uses[0]?.max).toBe(3);
  });

  it('Aktion, Angriff, Hinweis und Verteidigung mit Titel der Fähigkeit; vulnerabel zählt nicht als Resistenz', () => {
    const d = at(1);
    expect(d.play.actions).toEqual([{ source: WAECHTER, page: 'tw-srd-zweiter-atem', title: 'Zweiter Atem', activation: 'bonus', usesId: 'atem' }]);
    expect(d.play.attacks).toEqual([{ source: 'Zweiter Atem', name: 'Klauen', ability: 'best', damage: '1W6 Hieb', range: '1,5 m' }]);
    expect(d.play.saveNotes).toEqual([{ abilities: ['con'], text: 'Vorteil gegen Gift', source: 'Zweiter Atem' }]);
    expect(d.play.defenses).toEqual([
      { kind: 'condition', key: 'charmed', source: 'Zweiter Atem' },
      { kind: 'vulnerability', key: 'cold', source: 'Zweiter Atem' },
    ]);
    expect(d.resist.some((r) => r.damage === 'cold')).toBe(false);
  });

  it('Angriffe je Aktion ab der Stufe der Fähigkeit', () => {
    expect(at(4).play.attacksPerAction).toBe(1);
    expect(at(5).play.attacksPerAction).toBe(2);
  });

  it('sheetDerived trägt den Spielteil (play) mit Titeln', () => {
    const sd = sheetDerived(SET.fields, at(5), w);
    expect(sd.play?.classes).toEqual([{ page: WAECHTER, title: 'Wächter', level: 5, hitDie: 10, spellcasting: null }]);
    expect(sd.play?.attacksPerAction).toBe(2);
    expect(sd.play?.defenses.map((x) => x.label)).toEqual(['Bezaubert', 'Kälte']);
    expect(sd.play?.features.find((f) => f.page === 'tw-srd-zweiter-atem')).toMatchObject({ source: 'Wächter', group: 'class' });
  });
});

describe('Heilen über eine Aktion (Wirkung action.heal)', () => {
  // Wächter mit „Zweiter Atem“: 1W10 + Wächterstufe heilen, dazu ein Würfelvorrat „1 + Klassenstufe“ – erfundene Welt.
  const world: RulesPage[] = FULL_WORLD.map((p) => {
    if (p.id !== 'tw-srd-zweiter-atem') return p;
    const effects: Effect[] = [
      { t: 'uses', id: 'atem', label: 'Atem', count: 2, rest: 'long', shortRegain: 1 },
      { t: 'action', activation: 'bonus', uses: 'atem', heal: { mode: 'roll', dice: '1W10', bonus: { classLevel: true } } },
      { t: 'uses', id: 'licht', label: 'Licht', count: { perLevel: 1, plus: 1 }, rest: 'long' },
    ];
    const rule: RuleBlock = { variant: 'feature', levels: [1], choices: [], effects };
    return { ...p, rules: [{ id: `${p.id}-rule`, rule }] };
  });
  const w = rulesLookup(world);
  const at = (cls: string[]) => {
    const ch: CharChanges = { [B.abilityBase('str')]: 16, [B.abilityBase('con')]: 14 };
    cls.forEach((c, i) => (ch[B.level(i + 1)] = { cls: c, hp: i === 0 ? null : 6 }));
    return deriveCharacter(w, apply({}, ch));
  };

  it('Stufe 7: die Aktion trägt die Heilwirkung und die Klassenstufe 7', () => {
    const d = at(Array(7).fill(WAECHTER));
    const a = d.play.actions.find((x) => x.page === 'tw-srd-zweiter-atem');
    expect(a).toMatchObject({ activation: 'bonus', usesId: 'atem', heal: { mode: 'roll', dice: '1W10', bonus: { classLevel: true } }, classLevel: 7 });
    const sd = sheetDerived(SET.fields, d, w);
    expect(sd.play?.actions[0]?.heal).toEqual({ mode: 'roll', dice: '1W10', bonus: { classLevel: true } });
  });

  it('Vorrat „1 + Klassenstufe“: Stufe 7 → 8, Stufe 20 → 21', () => {
    expect(at(Array(7).fill(WAECHTER)).play.uses.find((u) => u.id === 'licht')?.max).toBe(8);
    expect(at(Array(20).fill(WAECHTER)).play.uses.find((u) => u.id === 'licht')?.max).toBe(21);
  });

  it('Klassenkombination: es zählt die Stufe der Klasse, nicht die Charakterstufe', () => {
    const d = at([WAECHTER, WAECHTER, WAECHTER, STURMRUFER, STURMRUFER]);
    expect(d.level).toBe(5);
    expect(d.play.actions.find((x) => x.page === 'tw-srd-zweiter-atem')?.classLevel).toBe(3);
    expect(d.play.uses.find((u) => u.id === 'licht')?.max).toBe(4);
  });
});

describe('Feinschliff (Mängelliste 16. 12.)', () => {
  it('gleiche Gegenstände der Startausrüstung werden zusammengefasst', () => {
    expect(mergeEquipItems([{ page: 'tw-speer', name: 'Speer', qty: 1 }, { name: 'Seil', qty: 1 }, { page: 'tw-speer', name: 'Speer', qty: 2 }])).toEqual([
      { page: 'tw-speer', name: 'Speer', qty: 3 },
      { name: 'Seil', qty: 1 },
    ]);
  });

  it('Hinweis „Zauberliste: …“ fällt weg, wenn die Gewährung die Liste nennt', () => {
    const world: RulesPage[] = FULL_WORLD.map((p) =>
      p.id === EINGEWEIHTER ? { ...p, rules: p.rules.map((r) => (r.rule.variant === 'feat' ? { ...r, rule: { ...r.rule, effects: [{ t: 'note', text: 'Zauberliste: Druide oder Magier.' } as Effect] } } : r)) } : p,
    );
    const r = rulesLookup(world);
    const e = apply({}, chooseClassChanges({}, STURMRUFER), { [B.background]: GELEHRTER });
    expect(deriveCharacter(r, e).hints.some((h) => h.includes('Zauberliste:'))).toBe(false);
  });

  it('Zauberbuch (Wahl spellbook): gewählt, aber nicht unter den Zaubern der Figur', () => {
    const world: RulesPage[] = RULES_WORLD.map((p) =>
      p.id === 'tw-himmelsgabe' ? { ...p, rules: p.rules.map((r) => (r.rule.variant === 'feature' ? { ...r, rule: { ...r.rule, choices: r.rule.choices.map((c) => ({ ...c, id: 'spellbook' })) } } : r)) } : p,
    );
    const r = rulesLookup(world);
    const e = apply({}, chooseClassChanges({}, STURMRUFER), { [B.choice('tw-himmelsgabe', 'spellbook', 1)]: ['tw-funkenflug'] });
    const d = deriveCharacter(r, e);
    expect(d.choices.find((c) => c.choice.id === 'spellbook')?.picked).toEqual(['tw-funkenflug']);
    expect(d.spells).toEqual([]);
  });

  it('Waffenmeisterschaft mit Eigenschaftsfilter: andere Waffen bleiben mit Hinweis', () => {
    const world: RulesPage[] = FULL_WORLD.map((p) =>
      p.id === 'tw-srd-meisterschaft'
        ? { ...p, rules: p.rules.map((r) => (r.rule.variant === 'feature' ? { ...r, rule: { ...r.rule, choices: r.rule.choices.map((c) => (c.from.from === 'weapons' ? { ...c, from: { ...c.from, properties: ['Finesse', 'Leicht'] } } : c)) } } : r)) }
        : p,
    );
    const d = deriveCharacter(rulesLookup(world), apply({}, chooseClassChanges({}, WAECHTER)));
    const m = d.choices.find((c) => c.choice.id === 'waffen');
    expect(m?.options.map((o) => `${o.label}: ${o.hint ?? '–'}`)).toEqual(['Dolch: –', 'Langklinge: nicht Finesse oder Leicht', 'Speer: nicht Finesse oder Leicht']);
  });

  it('Voraussetzung ohne Werte: kein Hinweis', () => {
    expect(multiclassRequirementHints(rules, [STURMRUFER, WAECHTER], () => null)).toEqual([]);
    expect(multiclassRequirementHints(rules, [STURMRUFER, WAECHTER], (k) => (k === 'wis' ? 12 : 14))).toEqual(['Voraussetzung für Sturmrufer: Weisheit 13 (jetzt 12).']);
  });
});

describe('Voraussetzungen von Möglichkeiten einer Liste (WW-06, Anrufungen)', () => {
  const RR = 'rr-runenrufer';
  const opts = [
    { id: 'a', label: 'Aschenschritt', text: 'Voraussetzung: Ab 5. Runenruferstufe', effects: [{ t: 'prof' as const, what: 'skill' as const, ids: ['arcana'] }] },
    { id: 'b', label: 'Glutblick', minLevel: 2, effects: [] },
    { id: 'c', label: 'Funkenbund', text: 'Voraussetzung: Ab 2. Runenruferstufe, Anrufung Aschenschritt', effects: [] },
  ];
  const world: RulesPage[] = [{
    id: RR, title: 'Runenrufer', icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], levels: null,
    rules: [{ id: `${RR}-rule`, rule: { variant: 'class', hitDie: 8, primary: ['cha'], spellcasting: null, subclassLevel: 3, effects: [], equipment: [], choices: [{ id: 'rufe', label: 'Rufe', count: 2, at: [1], from: { from: 'list', options: opts } }] } }],
  }];
  const r = rulesLookup(world);
  const hero = (lvl: number, picks: string[]): CharEntries =>
    apply({}, chooseClassChanges({}, RR), Object.fromEntries(Array.from({ length: lvl - 1 }, (_, i) => [B.level(i + 2), { cls: RR, hp: 5 }])), { [B.choice(RR, 'rufe', 1)]: picks });
  const state = (d: Derived) => d.choices.find((c) => c.choice.id === 'rufe')!;

  it('Stufe 3 mit „Aschenschritt“: Hinweis an der Möglichkeit und unter Hinweise, Wirkung gilt weiter, nichts offen', () => {
    const d = deriveCharacter(r, hero(3, ['a', 'c']));
    const s = state(d);
    expect(s.missing).toBe(0);
    expect(s.options.find((o) => o.id === 'a')?.hint).toBe('Voraussetzung: verlangt Stufe 5 (jetzt 3)');
    expect(s.options.find((o) => o.id === 'b')?.hint).toBeUndefined();
    expect(s.options.find((o) => o.id === 'c')?.hint).toBeUndefined();
    expect(d.hints).toContain('Rufe: „Aschenschritt“ – Voraussetzung: verlangt Stufe 5 (jetzt 3).');
    expect(d.proficiencies.skills).toContain('arcana');
  });

  it('Stufe 5: kein Hinweis; „Funkenbund“ ohne „Aschenschritt“: Hinweis; Rückstufung behält die Wahl', () => {
    const d5 = deriveCharacter(r, hero(5, ['a', 'b']));
    expect(d5.hints.filter((h) => h.includes('Voraussetzung'))).toEqual([]);
    const dc = deriveCharacter(r, hero(5, ['b', 'c']));
    expect(state(dc).options.find((o) => o.id === 'c')?.hint).toBe('Voraussetzung: setzt Aschenschritt voraus');
    const down = apply(hero(5, ['a', 'b']), { [B.level(5)]: null, [B.level(4)]: null });
    expect(down[B.choice(RR, 'rufe', 1)]?.v).toEqual(['a', 'b']);
    const d3 = deriveCharacter(r, down);
    expect(d3.level).toBe(3);
    expect(d3.hints.some((h) => h.includes('verlangt Stufe 5 (jetzt 3)'))).toBe(true);
  });
});

describe('Nutzungen mit Kennung nach Teil-Nummer gelten je Seite (zwei eingefügte Talente mit „u0“)', () => {
  const CLS = 'gf-klasse';
  const A = 'gf-gluecksfunke';
  const W = 'gf-werkbankkunst';
  const pg = (p: Partial<RulesPage> & Pick<RulesPage, 'id' | 'title'>): RulesPage => ({ icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], rules: [], levels: null, ...p });
  const feat = (id: string, title: string, count: number, rest: 'long' | 'short'): RulesPage => pg({
    id, title,
    rules: [{ id: `${id}-rule`, rule: { variant: 'feat', category: 'general', prerequisite: '', repeatable: false, choices: [], effects: [{ t: 'uses', id: 'u0', label: title, count, rest }, { t: 'action', activation: 'bonus', uses: 'u0' }] } }],
  });
  const world: RulesPage[] = [
    pg({ id: CLS, title: 'Funkenschmied', rules: [{ id: `${CLS}-rule`, rule: { variant: 'class', hitDie: 8, primary: ['int'], spellcasting: null, subclassLevel: 3, effects: [], equipment: [], choices: [{ id: 'feats', label: 'Talente', count: 2, from: { from: 'pages', variant: 'feat' } }] } }] }),
    feat(A, 'Glücksfunke', 2, 'long'),
    feat(W, 'Werkbankkunst', 1, 'short'),
  ];
  const r = rulesLookup(world);

  it('zwei Zähler mit eigener Anzahl und Rast; jede Aktion zeigt ihren eigenen', () => {
    const d = deriveCharacter(r, apply({}, chooseClassChanges({}, CLS), { [B.choice(CLS, 'feats', 1)]: [A, W] }));
    expect(d.play.uses.map((u) => [u.source, u.id, u.max, u.rest])).toEqual([[A, 'u0', 2, 'long'], [W, 'u0', 1, 'short']]);
    expect(d.play.actions.map((a) => [a.page, a.usesId])).toEqual([[A, `${A}#u0`], [W, `${W}#u0`]]);
    expect(d.play.actions.map((a) => d.play.uses.find((u) => usesKey(u.source, u.id) === a.usesId)?.label)).toEqual(['Glücksfunke', 'Werkbankkunst']);
  });
});
