import { describe, expect, it } from 'vitest';
import { B, buildView, parseBuildPath } from './build';
import { isChoiceId } from './ruleBlocks';
import { isCharPath, mergeEntries, P, type CharEntries } from './charDoc';
import { choiceChanges, deriveCharacter } from './character';
import {
  addLevelChanges,
  canLevelUp,
  finishLevelUpChanges,
  hpRollChanges,
  LEVEL_UP_STEPS,
  levelUpClassOptions,
  levelUpPlan,
  levelUpTarget,
  levelUpTo,
  multiclassGains,
  multiclassHints,
  proficiencyBonus,
  releaseChanges,
  releasedLevel,
  rollHitDie,
  undoFinishedLevelChanges,
  undoLastLevelChanges,
  withHpFollow,
  withRuleHpFollow,
} from './levelUp';
import { rulesLookup } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import { spellSlots } from './sheetPlay';
import { ASI_FEAT, DORNENPFAD, EISENSCHWUR, KLINGENWAECHTER, LEVEL_WORLD, PAKTBINDER, RUNENLESER, STURMRUFER } from './__fixtures__/rulesWorld';

const rules = rulesLookup(LEVEL_WORLD);

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}

const SCORES = { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 } as const;

/** Figur mit Grundwerten und Stufe 1 in `cls`. */
function hero(cls: string, scores: Partial<Record<keyof typeof SCORES, number>> = {}): CharEntries {
  const base: CharChanges = { [P.name]: 'Testfigur', [B.abilityMethod]: 'free', [B.level(1)]: { cls, hp: null }, [B.built]: true };
  for (const [k, v] of Object.entries({ ...SCORES, ...scores })) base[B.abilityBase(k as keyof typeof SCORES)] = v;
  return apply({}, base);
}

/** Eine Stufe aufsteigen: Klasse wählen, würfeln. */
function up(e: CharEntries, cls: string, roll: number): CharEntries {
  e = apply(e, addLevelChanges(e, cls));
  const n = buildView(e).levels.length;
  return apply(e, hpRollChanges(e, n, roll));
}

describe('Aufstieg frei (gm/lvl wirkt nicht mehr als Grenze)', () => {
  it('ohne Freigabe: Aufstieg auf die nächste Stufe; eine alte Freigabe bleibt gespeichert und ändert nichts', () => {
    let e = up(up(hero(KLINGENWAECHTER), KLINGENWAECHTER, 6), KLINGENWAECHTER, 6);
    expect(releasedLevel(e)).toBeNull();
    expect(canLevelUp(e)).toBe(true);
    expect(levelUpTo(e)).toBe(4);
    e = apply(e, releaseChanges(3));
    expect(releasedLevel(e)).toBe(3);
    expect(levelUpTo(e)).toBe(4);
    expect(canLevelUp({})).toBe(false);
  });

  it('angefangene Stufe (Klasse gewählt, kein TP-Wurf) wird wieder geöffnet, danach die nächste', () => {
    let e = up(hero(KLINGENWAECHTER), KLINGENWAECHTER, 6);
    expect(levelUpTarget(e)).toBe(3);
    e = apply(e, addLevelChanges(e, KLINGENWAECHTER));
    expect(levelUpTarget(e)).toBe(3);
    e = apply(e, hpRollChanges(e, 3, 4));
    expect(levelUpTarget(e)).toBe(4);
  });

  it('Zurückziehen ist ein Grabstein; Werte werden auf 1–20 begrenzt', () => {
    expect(releaseChanges(null)).toEqual({ 'gm/lvl': null });
    expect(releaseChanges(25)).toEqual({ 'gm/lvl': 20 });
    expect(releaseChanges(0)).toEqual({ 'gm/lvl': 1 });
    const e = apply(hero(KLINGENWAECHTER), releaseChanges(3), releaseChanges(null));
    expect(releasedLevel(e)).toBeNull();
  });

  it('Pfad gm/lvl passt weiter in den Dienst und in den Leser (gespeicherte Figuren bleiben gültig)', () => {
    expect(isCharPath(B.release)).toBe(true);
    expect(parseBuildPath('gm/lvl')).toEqual({ kind: 'release' });
  });
});

describe('Aufstieg: Klingenwächter 1 → 5', () => {
  const k1 = hero(KLINGENWAECHTER);

  it('Stufe 2: TP gewürfelt mit Kon (+2), Trefferwürfel, Merkmal Tatendrang', () => {
    const e = up(k1, KLINGENWAECHTER, 5);
    const plan = levelUpPlan(rules, e);
    expect(plan.level).toBe(2);
    expect(plan.cls).toEqual({ page: KLINGENWAECHTER, title: 'Klingenwächter', classLevel: 2, hitDie: 10, newClass: false });
    expect(plan.hp).toEqual({ die: 10, roll: 5, con: 2, gain: 7 });
    expect(plan.features.map((f) => f.title)).toEqual(['Tatendrang']);
    expect(plan.summary).toContain('TP 12 → 19');
    expect(plan.summary).toContain('Übungsbonus +2');
    expect(plan.summary).toContain('Trefferwürfel 2W10');
    expect(plan.steps.map((s) => s.key)).toEqual(['class', 'hp', 'features', 'summary']);
    expect(deriveCharacter(rules, e).hp.max).toBe(19);
  });

  it('TP: Mindestens 1 je Stufe; ohne Wurf offen; Wurf außerhalb des Würfels nur Hinweis', () => {
    const weak = hero(KLINGENWAECHTER, { con: 6 });
    const e = up(weak, KLINGENWAECHTER, 1);
    expect(levelUpPlan(rules, e).hp).toEqual({ die: 10, roll: 1, con: -2, gain: 1 });
    expect(deriveCharacter(rules, e).hp.max).toBe(8 + 1);
    const zero = up(k1, KLINGENWAECHTER, 0);
    expect(levelUpPlan(rules, zero).hp.gain).toBe(2);
    expect(levelUpPlan(rules, zero).hints).toContain('Wurf 0 passt nicht zu W10 (1–10).');
    const open = apply(k1, addLevelChanges(k1, KLINGENWAECHTER));
    const p = levelUpPlan(rules, open);
    expect(p.hp).toEqual({ die: 10, roll: null, con: 2, gain: null });
    expect(p.steps.find((s) => s.key === 'hp')?.open).toBe(1);
    expect(p.summary[0]).toBe('TP 12 → ? (Wurf fehlt)');
    expect(levelUpPlan(rules, up(k1, KLINGENWAECHTER, 11)).hints).toContain('Wurf 11 passt nicht zu W10 (1–10).');
  });

  it('Stufe 3: Unterklasse als eigene Karte, danach ihre Merkmale', () => {
    let e = up(up(k1, KLINGENWAECHTER, 6), KLINGENWAECHTER, 6);
    let plan = levelUpPlan(rules, e);
    expect(plan.subclass?.path).toBe(B.subclass(KLINGENWAECHTER));
    expect(plan.subclass?.options.map((o) => o.label)).toEqual(['Eisenschwur']);
    expect(plan.cards.find((c) => c.builtin)?.title).toBe('Unterklasse');
    expect(plan.steps.find((s) => s.key === 'features')?.open).toBe(1);
    e = apply(e, { [B.subclass(KLINGENWAECHTER)]: EISENSCHWUR });
    plan = levelUpPlan(rules, e);
    expect(plan.steps.find((s) => s.key === 'features')?.open).toBe(0);
    expect(plan.features.map((f) => f.title)).toEqual(['Eisenschwur', 'Eisenhaut']);
    expect(plan.summary).toContain('Neu: Eisenschwur, Eisenhaut');
  });

  it('Stufe 4: Attributswerterhöhung → Talent → dessen Wahlen; Stufe 5: Zusatzangriff, Übungsbonus +3', () => {
    let e = up(up(k1, KLINGENWAECHTER, 6), KLINGENWAECHTER, 6);
    e = apply(e, { [B.subclass(KLINGENWAECHTER)]: EISENSCHWUR });
    e = up(e, KLINGENWAECHTER, 6);
    let plan = levelUpPlan(rules, e);
    const asi = plan.cards.find((c) => c.title === 'Attributswerterhöhung' && !c.builtin);
    expect(asi?.choices.map((c) => c.path)).toEqual([B.choice('tw-klingen-asi', 'talent', 4)]);
    expect(asi?.open).toBe(1);
    expect(plan.choices.map((c) => c.choice.id)).toEqual(['talent']);
    e = apply(e, choiceChanges(B.choice('tw-klingen-asi', 'talent', 4), [ASI_FEAT]));
    plan = levelUpPlan(rules, e);
    const werte = plan.choices.find((c) => c.source === ASI_FEAT);
    expect(werte?.choice.id).toBe('werte');
    expect(werte?.classPage).toBe(KLINGENWAECHTER);
    expect(plan.cards.some((c) => c.page === ASI_FEAT && c.choices.length === 1)).toBe(true);
    e = apply(e, choiceChanges(werte!.path, ['con', 'con']));
    expect(deriveCharacter(rules, e).abilities.con.total).toBe(16);
    expect(levelUpPlan(rules, e).summary).toContain('Attribute: Konstitution 14 → 16');
    // Kon +1 gilt rückwirkend für alle Stufen.
    expect(levelUpPlan(rules, e).hp.gain).toBe(6 + 3 + 3);

    e = up(e, KLINGENWAECHTER, 6);
    plan = levelUpPlan(rules, e);
    expect(plan.features.map((f) => f.title)).toEqual(['Zusatzangriff']);
    expect(plan.summary).toContain('Übungsbonus +2 → +3');
    expect(plan.summary).toContain('Angriffe je Aktion: 2');
    expect(deriveCharacter(rules, e).play.attacksPerAction).toBe(2);
    expect(plan.steps.find((s) => s.key === 'features')?.open).toBe(0);
  });

  it('Klasse tauschen löscht den Wurf; Zurücknehmen lässt die Wahlen gespeichert und sie gelten wieder', () => {
    let e = up(up(k1, KLINGENWAECHTER, 6), KLINGENWAECHTER, 6);
    e = apply(e, { [B.subclass(KLINGENWAECHTER)]: EISENSCHWUR });
    // Stufe 4 anfangen, würfeln, Talent wählen – dann zurücknehmen.
    e = up(e, KLINGENWAECHTER, 7);
    e = apply(e, choiceChanges(B.choice('tw-klingen-asi', 'talent', 4), [ASI_FEAT]));
    expect(addLevelChanges(e, KLINGENWAECHTER, 4)).toEqual({});
    const swapped = apply(e, addLevelChanges(e, RUNENLESER, 4));
    expect(buildView(swapped).levels[3]).toEqual({ cls: RUNENLESER, hp: null });
    e = apply(e, undoLastLevelChanges(e));
    expect(buildView(e).levels).toHaveLength(3);
    const d3 = deriveCharacter(rules, e);
    expect(d3.orphaned.map((o) => o.path)).toContain(B.choice('tw-klingen-asi', 'talent', 4));
    e = up(e, KLINGENWAECHTER, 7);
    const d4 = deriveCharacter(rules, e);
    expect(d4.choices.find((c) => c.path === B.choice('tw-klingen-asi', 'talent', 4))?.picked).toEqual([ASI_FEAT]);
    expect(d4.orphaned).toEqual([]);
    // Stufe 1 gehört dem Bau: nichts zurückzunehmen.
    expect(undoLastLevelChanges(k1)).toEqual({});
  });

  it('Lückenlos und höchstens Stufe 20', () => {
    expect(addLevelChanges(k1, KLINGENWAECHTER, 7)).toEqual({ [B.level(2)]: { cls: KLINGENWAECHTER, hp: null } });
    let e = k1;
    for (let i = 2; i <= 20; i++) e = up(e, KLINGENWAECHTER, 5);
    expect(addLevelChanges(e, KLINGENWAECHTER)).toEqual({});
    expect(proficiencyBonus(20)).toBe(6);
    expect(proficiencyBonus(1)).toBe(2);
  });

  it('Wurf bleibt beim Speichern beim Rest des Eintrags; null löscht ihn', () => {
    const e = up(k1, KLINGENWAECHTER, 4);
    expect(hpRollChanges(e, 2, null)).toEqual({ [B.level(2)]: { cls: KLINGENWAECHTER, hp: null } });
    expect(hpRollChanges(e, 2, 4)).toEqual({});
    expect(hpRollChanges(e, 3, 4)).toEqual({});
  });

  it('Würfel 1 … W, auch an den Rändern', () => {
    expect(rollHitDie(10, () => 0)).toBe(1);
    expect(rollHitDie(10, () => 0.99999999)).toBe(10);
    expect(rollHitDie(8, () => 0.5)).toBe(5);
  });

  it('Plan ohne Stufe: Schritt Klasse offen', () => {
    const p = levelUpPlan(rules, k1, 2);
    expect(p.cls).toBeNull();
    expect(p.steps.find((s) => s.key === 'class')?.open).toBe(1);
    expect(LEVEL_UP_STEPS.map((s) => s.label)).toEqual(['Klasse', 'Trefferpunkte', 'Merkmale', 'Zauber', 'Zusammenfassung']);
  });

  it('„Fertig“: volle TP folgen dem neuen Höchstwert, verletzte bleiben', () => {
    const fields = [{ id: 'tp', name: 'TP', type: 'pool' as const }];
    let e = apply(k1, { [P.value('tp')]: { cur: 12, max: 12 } });
    e = up(e, KLINGENWAECHTER, 5);
    const d = deriveCharacter(rules, e);
    expect(finishLevelUpChanges(fields, d, e)).toEqual({ [P.value('tp')]: { cur: 19, max: 19 } });
    const hurt = apply(e, { [P.value('tp')]: { cur: 5, max: 12 } });
    expect(finishLevelUpChanges(fields, d, hurt)).toEqual({});
  });

  it('Zurücknehmen nach „Fertig“ (Weltwerk): die TP folgen dem kleineren Höchstwert, auch verletzte', () => {
    const fields = [{ id: 'tp', name: 'TP', type: 'pool' as const }];
    let e = up(k1, KLINGENWAECHTER, 5);
    e = apply(e, { [P.value('tp')]: { cur: 19, max: 19 } });
    expect(undoFinishedLevelChanges(rules, fields, e)).toEqual({ [B.level(2)]: null, [P.value('tp')]: { cur: 12, max: 12 } });
    const hurt = apply(e, { [P.value('tp')]: { cur: 7, max: 19 } });
    expect(undoFinishedLevelChanges(rules, fields, hurt)).toEqual({ [B.level(2)]: null, [P.value('tp')]: { cur: 1, max: 12 }, 'st/hpowed': 1 });
    expect(undoFinishedLevelChanges(rules, fields, k1)).toEqual({});
  });
});

describe('Klassenkombination', () => {
  it('Klingenwächter 2 / Runenleser 1: nur die Übungen der weiteren Klasse, Plätze aus seiner Tabelle', () => {
    let e = up(hero(KLINGENWAECHTER, { int: 13 }), KLINGENWAECHTER, 6);
    const d2 = deriveCharacter(rules, e);
    const opts = levelUpClassOptions(rules, d2);
    expect(opts[0]).toMatchObject({ page: KLINGENWAECHTER, current: 2, group: 'mine' });
    const rl = opts.find((o) => o.page === RUNENLESER);
    expect(rl).toMatchObject({ current: 0, hitDie: 6, group: 'Eigenes', hints: [], gains: ['keine Übungen'] });
    e = up(e, RUNENLESER, 4);
    const d = deriveCharacter(rules, e);
    expect(d.classes.map((c) => `${c.title} ${c.level}`)).toEqual(['Klingenwächter 2', 'Runenleser 1']);
    expect(d.hp.hitDice).toBe('2W10 + 1W6');
    expect(d.proficiencies.saves).toEqual(['str', 'con']);
    expect(d.choices.some((c) => c.source === RUNENLESER && c.choice.id === 'skills')).toBe(false);
    expect(d.equipment.map((x) => x.source)).toEqual([KLINGENWAECHTER]);
    expect(d.hp.max).toBe(12 + 8 + 6);
    expect(spellSlots(d.classes, rules)).toEqual([{ grade: 1, max: 2 }]);
    const plan = levelUpPlan(rules, e);
    expect(plan.cls).toMatchObject({ page: RUNENLESER, classLevel: 1, newClass: true, hitDie: 6 });
    expect(plan.hp).toEqual({ die: 6, roll: 4, con: 2, gain: 6 });
    expect(plan.features.map((f) => f.title)).toEqual(['Runenzauber']);
    // Zauberwahlen stehen im eigenen Schritt, nicht auf den Karten.
    expect(plan.spells.map((c) => `${c.choice.id} ${c.count}`)).toEqual(['cantrips 3']);
    expect(plan.cards.every((c) => c.choices.every((x) => x.choice.from.from !== 'spells'))).toBe(true);
    expect(plan.steps.map((s) => `${s.key} ${s.open}`)).toEqual(['class 0', 'hp 0', 'features 0', 'spells 1', 'summary 0']);
    expect(plan.summary).toContain('Zauberplätze 1. Grad: 2');
    expect(plan.summary).toContain('Trefferwürfel 2W10 + 1W6');
  });

  it('Übungsbonus nach Gesamtstufe: Klingenwächter 4 + Runenleser 1 = Stufe 5 → +3', () => {
    let e = hero(KLINGENWAECHTER, { int: 13 });
    for (let i = 0; i < 3; i++) e = up(e, KLINGENWAECHTER, 6);
    e = up(e, RUNENLESER, 3);
    const plan = levelUpPlan(rules, e);
    expect(plan.summary).toContain('Übungsbonus +2 → +3');
    expect(plan.cls?.classLevel).toBe(1);
  });

  it('Rüstung und Waffen aus „Bei Klassenkombination“, Wahl der weiteren Klasse auf ihrer Stufe 1', () => {
    let e = hero(RUNENLESER, { str: 13, wis: 13 });
    e = up(e, DORNENPFAD, 7);
    const d = deriveCharacter(rules, e);
    expect(d.proficiencies.saves).toEqual(['int', 'wis']);
    expect(d.proficiencies.armor).toEqual(['light', 'medium', 'shield']);
    expect(d.proficiencies.weapons).toEqual(['martial']);
    const mc = d.choices.find((c) => c.path === B.choice(DORNENPFAD, 'mc-skills', 1));
    expect(mc).toMatchObject({ count: 1, missing: 1, classPage: DORNENPFAD });
    expect(d.choices.some((c) => c.path === B.choice(DORNENPFAD, 'skills', 1))).toBe(false);
    const plan = levelUpPlan(rules, e);
    expect(plan.choices.map((c) => c.choice.id)).toEqual(['mc-skills']);
    expect(plan.steps.find((s) => s.key === 'features')?.open).toBe(1);
    expect(plan.multiclass?.gains).toEqual(['Rüstung: Leichte Rüstung, Mittelschwere Rüstung, Schilde', 'Waffen: Kriegswaffen', 'Fertigkeit: wähle 1 aus Athletik, Motiv erkennen, Heilkunde']);
    expect(plan.summary).toContain('Übungen der neuen Klasse: Rüstung: Leichte Rüstung, Mittelschwere Rüstung, Schilde · Waffen: Kriegswaffen · Fertigkeit: wähle 1 aus Athletik, Motiv erkennen, Heilkunde');
    expect(isChoiceId('mc-skills')).toBe(true);
  });

  it('Voraussetzung nur als Hinweis: Stä 12 und Ges 12 → Hinweis, nichts gesperrt', () => {
    const r = hero(RUNENLESER, { str: 12, dex: 12, int: 14 });
    const d = deriveCharacter(rules, r);
    expect(multiclassHints(rules, d, KLINGENWAECHTER)).toEqual(['Voraussetzung für Klingenwächter: Stärke oder Geschicklichkeit 13 (jetzt 12 / 12).']);
    expect(levelUpClassOptions(rules, d).find((o) => o.page === KLINGENWAECHTER)?.hints).toHaveLength(1);
    const e = up(r, KLINGENWAECHTER, 9);
    const both = deriveCharacter(rules, e);
    expect(both.classes).toHaveLength(2);
    expect(both.hints).toContain('Voraussetzung für Klingenwächter: Stärke oder Geschicklichkeit 13 (jetzt 12 / 12).');
    expect(levelUpPlan(rules, e).hints).toContain('Voraussetzung für Klingenwächter: Stärke oder Geschicklichkeit 13 (jetzt 12 / 12).');
    // Die bisherige Klasse zählt auch: Int 12 beim Runenleser.
    const lowInt = deriveCharacter(rules, hero(RUNENLESER, { int: 12, str: 14 }));
    expect(multiclassHints(rules, lowInt, KLINGENWAECHTER)).toEqual(['Voraussetzung für Runenleser: Intelligenz 13 (jetzt 12).']);
    // Alle Attribute nötig (Dornenpfad: Stä und Wei).
    expect(multiclassHints(rules, deriveCharacter(rules, hero(RUNENLESER, { str: 14, wis: 10, int: 14 })), DORNENPFAD)).toEqual(['Voraussetzung für Dornenpfad: Weisheit 13 (jetzt 10).']);
    // Eigene Klasse erhöhen: keine Voraussetzung.
    expect(multiclassHints(rules, lowInt, RUNENLESER)).toEqual([]);
  });

  it('fehlendes „Bei Klassenkombination“: keine Übungen und ein Hinweis', () => {
    let e = hero(KLINGENWAECHTER, { wis: 14 });
    expect(multiclassHints(rules, deriveCharacter(rules, e), STURMRUFER)).toContain('Sturmrufer: Übungen bei Klassenkombination fehlen im Regelbaustein – bitte selbst eintragen.');
    expect(multiclassGains(rules, STURMRUFER)).toEqual([]);
    e = up(e, STURMRUFER, 5);
    const d = deriveCharacter(rules, e);
    expect(d.proficiencies.saves).toEqual(['str', 'con']);
    expect(d.proficiencies.armor).toEqual(['light', 'medium', 'heavy', 'shield']);
    expect(d.hints).toContain('Sturmrufer: Übungen bei Klassenkombination fehlen im Regelbaustein – bitte selbst eintragen.');
    // Merkmale nach Klassenstufe: Sturmrufer 1 bringt Sturmzeichen und Himmelsgabe, nicht Sturmauge (Klassenstufe 2).
    const plan = levelUpPlan(rules, e);
    expect(plan.features.map((f) => f.title)).toEqual(['Sturmzeichen', 'Himmelsgabe']);
    expect(deriveCharacter(rules, up(e, KLINGENWAECHTER, 5)).features.some((f) => f.title === 'Sturmauge')).toBe(false);
  });

  it('Merkmale der weiteren Klasse nach ihrer Klassenstufe', () => {
    let e = hero(RUNENLESER, { str: 14 });
    for (let i = 0; i < 4; i++) e = up(e, RUNENLESER, 4);
    e = up(e, KLINGENWAECHTER, 6);
    let plan = levelUpPlan(rules, e);
    expect(plan.features.map((f) => f.title)).toEqual(['Kampfgeist']);
    e = up(e, KLINGENWAECHTER, 6);
    plan = levelUpPlan(rules, e);
    expect(plan.features.map((f) => f.title)).toEqual(['Tatendrang']);
    expect(plan.subclass).toBeNull();
    // Übungsbonus nach Gesamtstufe 7 (+3), Unterklasse des Klingenwächters erst auf seiner Stufe 3.
    expect(plan.summary).toContain('Übungsbonus +3');
  });

  it('Halbe Zauberklasse + Paktmagie (Paladin/Hexenmeister): Plätze getrennt', () => {
    let e = hero(DORNENPFAD, { str: 14, wis: 13, cha: 14 });
    e = up(up(e, DORNENPFAD, 5), DORNENPFAD, 5);
    e = up(up(e, PAKTBINDER, 4), PAKTBINDER, 4);
    const d = deriveCharacter(rules, e);
    expect(d.hints.filter((h) => h.startsWith('Voraussetzung'))).toEqual([]);
    expect(spellSlots(d.classes, rules)).toEqual([{ grade: 1, max: 3 }, { grade: 'pact', max: 2, level: 1 }]);
    const plan = levelUpPlan(rules, e);
    expect(plan.summary).toContain('Paktmagie: 2 Plätze (1. Grad)');
    expect(d.proficiencies.armor).toEqual(['light', 'medium', 'heavy', 'shield']);
  });

  it('Zwei Zauberklassen: Runenleser 3 + Dornenpfad 2 → Zauberstufe 4 → 4/3', () => {
    let e = hero(RUNENLESER, { str: 13, wis: 13, int: 14 });
    e = up(up(e, RUNENLESER, 3), RUNENLESER, 3);
    e = up(up(e, DORNENPFAD, 5), DORNENPFAD, 5);
    const d = deriveCharacter(rules, e);
    const hints: string[] = [];
    expect(spellSlots(d.classes, rules, hints)).toEqual([{ grade: 1, max: 4 }, { grade: 2, max: 3 }]);
    expect(hints[0]).toMatch(/Zauberstufe 4/);
  });
});

describe('Stufe im Bogen gegen die Klassen (Mangel 2d)', () => {
  it('eigener Wert weicht ab → Hinweis; gleich → nichts', () => {
    const e = apply(hero(KLINGENWAECHTER), { [P.value('srd521-f-level')]: 3 });
    expect(deriveCharacter(rules, e).hints).toContain('Stufe im Bogen 3, nach Klassen 1.');
    const same = apply(hero(KLINGENWAECHTER), { [P.value('srd521-f-level')]: 1 });
    expect(deriveCharacter(rules, same).hints.some((h) => h.startsWith('Stufe im Bogen'))).toBe(false);
  });
});

describe('Prüfer-Funde: Kopf-Hinweise, TP je Klassenstufe, TP-Vorrat folgt dem Wurf', () => {
  type World = typeof LEVEL_WORLD;
  const variant = (edit: (w: World) => void): ReturnType<typeof rulesLookup> => {
    const w = JSON.parse(JSON.stringify(LEVEL_WORLD)) as World;
    edit(w);
    return rulesLookup(w);
  };
  const ruleOf = (w: World, page: string) => {
    const r = w.find((p) => p.id === page)?.rules[0]?.rule;
    if (!r) throw new Error(`Baustein ${page} fehlt`);
    return r;
  };

  it('weitere Klasse: Hinweise des Kopfes (Waffen, Werkzeuge, Startausrüstung) fallen mit den Übungen weg', () => {
    const r = variant((w) => ruleOf(w, KLINGENWAECHTER).effects.push({ t: 'note', text: 'Drei Testinstrumente deiner Wahl.' }));
    const note = 'Klingenwächter: Drei Testinstrumente deiner Wahl.';
    expect(deriveCharacter(r, hero(KLINGENWAECHTER)).hints).toContain(note);
    const e = apply(up(hero(RUNENLESER, { str: 13, int: 13 }), KLINGENWAECHTER, 6));
    const d = deriveCharacter(r, e);
    expect(d.hints).not.toContain(note);
    expect(d.features.flatMap((f) => f.notes)).not.toContain('Drei Testinstrumente deiner Wahl.');
  });

  it('TP je Stufe aus einem Merkmal der Unterklasse zählen die Klassenstufe, aus der Spezies die Charakterstufe', () => {
    const r = variant((w) => ruleOf(w, 'tw-eisenhaut').effects.push({ t: 'hpPerLevel', amount: 1 }));
    let e = up(up(hero(KLINGENWAECHTER, { int: 13 }), KLINGENWAECHTER, 6), KLINGENWAECHTER, 6);
    e = apply(e, { [B.subclass(KLINGENWAECHTER)]: EISENSCHWUR });
    expect(deriveCharacter(r, e).hp.max - deriveCharacter(rules, e).hp.max).toBe(3);
    for (let i = 0; i < 4; i++) e = up(e, RUNENLESER, 3);
    // Klingenwächter 3 / Runenleser 4 = Stufe 7: weiterhin +3, nicht +7.
    expect(deriveCharacter(r, e).hp.max - deriveCharacter(rules, e).hp.max).toBe(3);
  });

  it('withRuleHpFollow: Höchstzahl auf dem Regelwert folgt einer Regeländerung (Kon), eigene bleibt, Zähler ändern nichts', () => {
    const fields = [{ id: 'tp', name: 'TP', type: 'pool' as const }];
    const base = hero(KLINGENWAECHTER);
    const rule = deriveCharacter(rules, base).hp.max;
    const con = buildView(base).base.con ?? 10;
    const up2 = { [B.abilityBase('con')]: con + 2 };
    const raised = deriveCharacter(rules, apply(base, up2)).hp.max;
    expect(raised).toBeGreaterThan(rule);
    const full = apply(base, { [P.value('tp')]: { cur: rule, max: rule } });
    expect(withRuleHpFollow(rules, fields, full, up2)).toEqual({ ...up2, [P.value('tp')]: { cur: raised, max: raised } });
    const hurt = apply(base, { [P.value('tp')]: { cur: 3, max: rule } });
    expect(withRuleHpFollow(rules, fields, hurt, up2)).toEqual({ ...up2, [P.value('tp')]: { cur: 3 + raised - rule, max: raised } });
    // Zurück: dieselbe Differenz wieder ab.
    const highHurt = apply(apply(base, up2), { [P.value('tp')]: { cur: raised - 1, max: raised } });
    expect(withRuleHpFollow(rules, fields, highHurt, { [B.abilityBase('con')]: con })).toEqual({ [B.abilityBase('con')]: con, [P.value('tp')]: { cur: rule - 1, max: rule } });
    // Anpassung am Tisch (st/hpmaxmod) steckt in der gespeicherten Höchstzahl und bleibt.
    const aided = apply(base, { [P.value('tp')]: { cur: 3, max: rule + 5 }, [P.state('hpmaxmod')]: 5 });
    expect(withRuleHpFollow(rules, fields, aided, up2)[P.value('tp')]).toEqual({ cur: 3 + raised - rule, max: raised + 5 });
    const own = apply(base, { [P.value('tp')]: { cur: 50, max: 50 } });
    expect(withRuleHpFollow(rules, fields, own, up2)).toEqual(up2);
    expect(withRuleHpFollow(rules, fields, full, { 'use/x/y': 1 })).toEqual({ 'use/x/y': 1 });
  });

  it('withHpFollow: Stufe mit Wurf hebt einen vollen Vorrat gleich mit; verletzt um dieselbe Differenz, 0 bleibt 0', () => {
    const fields = [{ id: 'tp', name: 'TP', type: 'pool' as const }];
    const k1 = apply(hero(KLINGENWAECHTER), { [P.value('tp')]: { cur: 12, max: 12 } });
    const add = { [B.level(2)]: { cls: KLINGENWAECHTER, hp: 5 } };
    expect(withHpFollow(rules, fields, k1, add)).toEqual({ ...add, [P.value('tp')]: { cur: 19, max: 19 } });
    const hurt = apply(k1, { [P.value('tp')]: { cur: 4, max: 12 } });
    expect(withHpFollow(rules, fields, hurt, add)).toEqual({ ...add, [P.value('tp')]: { cur: 11, max: 19 } });
    // Hin und zurück ergibt den alten Stand.
    const gone = apply(hurt, withHpFollow(rules, fields, hurt, add));
    expect(undoFinishedLevelChanges(rules, fields, gone)[P.value('tp')]).toEqual({ cur: 4, max: 12 });
    expect(withHpFollow(rules, fields, apply(k1, { [P.value('tp')]: { cur: 0, max: 12 } }), add)[P.value('tp')]).toEqual({ cur: 0, max: 19 });
    // Selbst gesetzte Höchstzahl und Verletzung: bleibt. Name, Zähler: ändern nichts.
    expect(withHpFollow(rules, fields, apply(k1, { [P.value('tp')]: { cur: 9, max: 40 } }), add)).toEqual(add);
    expect(withHpFollow(rules, fields, apply(k1, { [P.value('tp')]: { cur: 40, max: 40 } }), { name: 'Probe' })).toEqual({ name: 'Probe' });
    // Attribut im Bau (nicht nur Stufen) und erster Vorrat.
    const con = { [B.abilityBase('con')]: (buildView(k1).base.con ?? 10) + 2 };
    expect(withHpFollow(rules, fields, hurt, con)[P.value('tp')]).toEqual({ cur: 5, max: 13 });
    expect(withHpFollow(rules, fields, hero(KLINGENWAECHTER), con)[P.value('tp')]).toEqual({ cur: 13, max: 13 });
    expect(withHpFollow(rules, fields, k1, {})).toEqual({});
    // Wurf in der App: erst ohne, dann mit Wurf – der Vorrat folgt jedem Wurf.
    const open = apply(k1, withHpFollow(rules, fields, k1, addLevelChanges(k1, KLINGENWAECHTER)));
    const rolled = withHpFollow(rules, fields, open, hpRollChanges(open, 2, 8));
    expect(rolled[P.value('tp')]).toEqual({ cur: 22, max: 22 });
  });

  it('angefangene Stufe (vom Spielleiter ohne Wurf angelegt) wird zum Nachtragen angeboten', () => {
    const e = apply(up(up(hero(KLINGENWAECHTER), KLINGENWAECHTER, 6), KLINGENWAECHTER, 6), { [B.level(4)]: { cls: KLINGENWAECHTER, hp: null } });
    expect(releasedLevel(e)).toBeNull();
    expect(levelUpTarget(e)).toBe(4);
  });
});
