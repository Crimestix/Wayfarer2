/**
 * Tests „TP-Höchstwert insgesamt“ (Wunsch 17. 12. 2026, Vertrag docs/charakterbau.md): der Spieler trägt seine
 * höchsten TP als eine Zahl ein, statt jeden Wurf zu wissen. Testwelt LEVEL_WORLD: Klingenwächter (W10, Talent mit
 * Attributswerterhöhung auf 4 und 8), Runenleser (W6). Grundwert Kon 14 (+2).
 */
import { describe, expect, it } from 'vitest';
import { activeHpTotal, B, buildView, entriesUpTo, hpCoveredUpTo, hpTotalChanges, parseBuildPath } from './build';
import { buildPathLabel } from './charLink';
import { mergeEntries, P, type CharEntries } from './charDoc';
import { choiceChanges, deriveCharacter, settleHpTotalChanges, sheetDerived } from './character';
import { finishLevelUpChanges, hpRollChanges, levelUpPlan, levelUpTarget, undoLastLevelChanges, withHpFollow } from './levelUp';
import { hpRollAllChanges, hpRows, levelJumpChanges, levelJumpPlan, levelUpRange, missingHpLevels, openingJumpChanges, undoJumpChanges } from './levelJump';
import { rulesLookup, type RulesLookup } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import { ASI_FEAT, KLINGENWAECHTER, LEVEL_WORLD } from './__fixtures__/rulesWorld';

const rules = rulesLookup(LEVEL_WORLD);
const K = KLINGENWAECHTER;
const FIELDS = [{ id: 'tp', name: 'TP', type: 'pool' as const }];

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}

function hero(): CharEntries {
  const base: CharChanges = { [P.name]: 'Testfigur', [B.abilityMethod]: 'free', [B.level(1)]: { cls: K, hp: null }, [B.built]: true };
  for (const [k, v] of Object.entries({ str: 15, dex: 13, con: 14, int: 13, wis: 12, cha: 8 })) base[B.abilityBase(k as 'str')] = v;
  return apply({}, base);
}

const choicePath = (r: RulesLookup, e: CharEntries, source: string, id: string): string => {
  // Die noch offene (das Talent kann mehrmals gewählt sein: je Mal eigene Wahlen).
  const c = deriveCharacter(r, e).choices.find((x) => x.source === source && x.choice.id === id && x.picked.length === 0);
  if (!c) throw new Error(`Wahl ${source}/${id} fehlt`);
  return c.path;
};

/** Talent auf Klassenstufe `lvl` mit Kon +2. */
function conUp(e: CharEntries, lvl: number): CharEntries {
  e = apply(e, choiceChanges(B.choice('tw-klingen-asi', 'talent', lvl), [ASI_FEAT]));
  return apply(e, choiceChanges(choicePath(rules, e, ASI_FEAT, 'werte'), ['con', 'con']));
}

/** Klingenwächter auf Stufe `to` ohne Würfe. */
const jumped = (e: CharEntries, to: number): CharEntries => apply(e, levelJumpChanges(e, buildView(e).levels.length, [{ cls: K, count: to - buildView(e).levels.length }], to));

describe('Pfad und Lesen', () => {
  it('hp/<n> ist ein Pfad des Charakterbaus mit Beschriftung im Verlauf; Falsches wird übergangen', () => {
    expect(parseBuildPath('hp/7')).toEqual({ kind: 'hpTotal', n: 7 });
    expect(parseBuildPath('hp/21')).toBeNull();
    expect(parseBuildPath('hp/0')).toBeNull();
    expect(buildPathLabel('hp/7')).toBe('Trefferpunkte · Höchstwert insgesamt auf Stufe 7');
    const e = apply(jumped(hero(), 5), { [B.hpTotal(3)]: 'viel', [B.hpTotal(4)]: 0 });
    expect(buildView(e).hpTotals).toEqual({});
    expect(activeHpTotal(buildView(e))).toBeNull();
  });

  it('es gilt der eingetragene Wert der höchsten vorhandenen Stufe; einer über der Stufe wartet', () => {
    const e = apply(jumped(hero(), 5), { [B.hpTotal(3)]: 30, [B.hpTotal(5)]: 44, [B.hpTotal(9)]: 80 });
    expect(activeHpTotal(buildView(e))).toEqual({ max: 44, upTo: 5 });
    expect(activeHpTotal(buildView(entriesUpTo(e, 4)))).toEqual({ max: 30, upTo: 3 });
  });
});

describe('Eintragen (hpTotalChanges) und Ableitung', () => {
  it('Stufe 7 ohne Würfe: die Zahl ist die TP-Höchstzahl, kein Wurf offen, keine Hinweise „TP-Wurf fehlt“', () => {
    let e = jumped(hero(), 7);
    expect(missingHpLevels(e)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(levelUpRange(e)?.from).toBe(2);
    const ch = hpTotalChanges(e, 60);
    expect(ch).toEqual({ [B.hpTotal(7)]: 60 });
    e = apply(e, ch);
    const d = deriveCharacter(rules, e);
    expect(d.hp.max).toBe(60);
    expect(d.hp.total).toEqual({ max: 60, upTo: 7 });
    expect(d.hints.filter((h) => h.includes('TP-Wurf'))).toEqual([]);
    expect(missingHpLevels(e)).toEqual([]);
    expect(levelUpRange(e)?.from).toBe(8);
    expect(levelUpTarget(e)).toBe(8);
    expect(hpRows(rules, e, 2, 7).every((r) => r.covered)).toBe(true);
    expect(hpTotalChanges(e, 60)).toEqual({});
  });

  it('Kon ändert sich vor dem nächsten Aufstieg (Bau): die Zahl gilt für die Figur, wie sie jetzt dasteht', () => {
    let e = apply(jumped(hero(), 7), {});
    e = apply(e, hpTotalChanges(e, 60));
    e = conUp(e, 4);
    expect(deriveCharacter(rules, e).abilities.con.mod).toBe(3);
    expect(deriveCharacter(rules, e).hp.max).toBe(60);
  });

  it('spätere Stufen kommen mit Wurf dazu, eine spätere Kon-Erhöhung wirkt rückwirkend auf alle Stufen', () => {
    let e = conUp(jumped(hero(), 7), 4); // Kon 16 (+3)
    e = apply(e, hpTotalChanges(e, 60));
    e = jumped(e, 9);
    expect(missingHpLevels(e)).toEqual([8, 9]);
    expect(deriveCharacter(rules, e).hp.max).toBe(60);
    e = apply(e, hpRollChanges(e, 8, 5), hpRollChanges(e, 9, 4));
    expect(deriveCharacter(rules, e).hp.max).toBe(60 + 5 + 3 + 4 + 3);
    e = conUp(e, 8); // Kon 18 (+4): +1 je Stufe, auch für die Stufen im eingetragenen Wert
    expect(deriveCharacter(rules, e).hp.max).toBe(60 + 7 + 5 + 4 + 4 + 4);
    // Die Zusammenfassung des Sprungs nennt keine fehlenden Würfe der eingetragenen Stufen.
    expect(levelUpPlan(rules, e, 5).steps.find((s) => s.key === 'hp')?.open).toBe(0);
    expect(levelJumpPlan(rules, e, 8, 9).summary[0]).toBe(`TP 60 → ${60 + 7 + 5 + 4 + 4 + 4}`);
  });

  it('Würfe bleiben gespeichert; zurücknehmen lässt sie wieder gelten', () => {
    let e = jumped(hero(), 4);
    e = apply(e, hpRollAllChanges(rules, e, missingHpLevels(e), () => 0.05)); // je 1
    const rolled = deriveCharacter(rules, e).hp.max; // 12 + 3 × 3
    expect(rolled).toBe(21);
    e = apply(e, hpTotalChanges(e, 38));
    expect(deriveCharacter(rules, e).hp.max).toBe(38);
    expect(buildView(e).levels.map((l) => l.hp)).toEqual([null, 1, 1, 1]);
    e = apply(e, hpTotalChanges(e, 40));
    expect(deriveCharacter(rules, e).hp.max).toBe(40);
    e = apply(e, hpTotalChanges(e, null));
    expect(deriveCharacter(rules, e).hp.max).toBe(21);
    expect(deriveCharacter(rules, e).hp.total).toBeNull();
  });

  it('ein voller TP-Vorrat folgt (withHpFollow), ein verletzter um die Differenz', () => {
    let e = jumped(hero(), 4);
    e = apply(e, hpRollAllChanges(rules, e, missingHpLevels(e), () => 0.05), { [P.value('tp')]: { cur: 21, max: 21 } });
    expect(withHpFollow(rules, FIELDS, e, hpTotalChanges(e, 38))).toEqual({ [B.hpTotal(4)]: 38, [P.value('tp')]: { cur: 38, max: 38 } });
    const hurt = apply(e, { [P.value('tp')]: { cur: 10, max: 21 } });
    expect(withHpFollow(rules, FIELDS, hurt, hpTotalChanges(hurt, 38))).toEqual({ [B.hpTotal(4)]: 38, [P.value('tp')]: { cur: 27, max: 38 } });
  });
});

describe('Stufen zurücknehmen', () => {
  it('Sprung zurücknehmen: der Wert der weggefallenen Stufe geht mit, der frühere gilt wieder', () => {
    let e = jumped(hero(), 7);
    e = apply(e, hpTotalChanges(e, 60));
    e = jumped(e, 9);
    e = apply(e, hpTotalChanges(e, 80));
    expect(deriveCharacter(rules, e).hp.max).toBe(80);
    const undo = undoJumpChanges(rules, FIELDS, e, 7);
    expect(undo[B.hpTotal(9)]).toBeNull();
    e = apply(e, undo);
    expect(deriveCharacter(rules, e).hp.max).toBe(60);
    expect(hpCoveredUpTo(buildView(e))).toBe(7);
  });

  it('letzte Stufe zurücknehmen nimmt den Wert der Stufe mit', () => {
    let e = jumped(hero(), 5);
    e = apply(e, hpTotalChanges(e, 44));
    expect(undoLastLevelChanges(e)).toEqual({ [B.level(5)]: null, [B.hpTotal(5)]: null });
    e = apply(e, undoLastLevelChanges(e));
    expect(missingHpLevels(e)).toEqual([2, 3, 4]);
    // Wieder auf 5: der alte Wert kommt nicht unerwartet zurück.
    e = jumped(e, 5);
    expect(activeHpTotal(buildView(e))).toBeNull();
  });

  it('eintragen auf niedrigerer Stufe räumt Werte höherer Stufen weg', () => {
    const e = apply(jumped(hero(), 5), { [B.hpTotal(9)]: 80 });
    expect(hpTotalChanges(e, 44)).toEqual({ [B.hpTotal(5)]: 44, [B.hpTotal(9)]: null });
  });
});

describe('Bogen (sheetDerived)', () => {
  it('nennt Stufe und geltenden Wert für das TP-Fenster', () => {
    let e = jumped(hero(), 3);
    e = apply(e, hpTotalChanges(e, 30));
    // bonus = Anteil ohne Würfel jetzt (Kon +2 × 3), damit der Bogen den Wert gleich festhält.
    expect(sheetDerived(FIELDS, deriveCharacter(rules, e), rules, e).hpTotal).toEqual({ level: 3, total: { max: 30, upTo: 3 }, bonus: 6 });
  });
});

describe('Festhalten („Fertig“) und spätere Kon-Änderungen', () => {
  const T = FIELDS;
  it('nach „Fertig“ wirkt ein Kon-Zuwachs (Zusatzbonus, Gegenstand …) rückwirkend auf alle Stufen im Wert', () => {
    let e = jumped(hero(), 7);
    e = apply(e, hpTotalChanges(e, 60));
    const settle = settleHpTotalChanges(deriveCharacter(rules, e), e);
    expect(settle).toEqual({ [B.hpTotal(7)]: { max: 60, bonus: 14 } });
    e = apply(e, finishLevelUpChanges(T, deriveCharacter(rules, e), e));
    expect(deriveCharacter(rules, e).hp.max).toBe(60);
    expect(deriveCharacter(rules, e).hp.total).toEqual({ max: 60, upTo: 7, bonus: 14 });
    e = apply(e, { [B.abilityBonus('con')]: 2 });
    expect(deriveCharacter(rules, e).abilities.con.mod).toBe(3);
    expect(deriveCharacter(rules, e).hp.max).toBe(67);
  });

  it('festgehalten, dann zwei Stufen gewürfelt und Kon +2: alle neun Stufen bekommen +1', () => {
    let e = jumped(hero(), 7);
    e = apply(e, hpTotalChanges(e, 60));
    e = apply(e, finishLevelUpChanges(T, deriveCharacter(rules, e), e));
    e = jumped(e, 9);
    e = apply(e, hpRollChanges(e, 8, 5), hpRollChanges(e, 9, 5));
    expect(deriveCharacter(rules, e).hp.max).toBe(74);
    e = apply(e, { [B.abilityBonus('con')]: 2 });
    expect(deriveCharacter(rules, e).hp.max).toBe(83);
  });

  it('der Bogen hält gleich fest (hpTotalChanges mit bonus); derselbe Wert ändert nichts', () => {
    let e = jumped(hero(), 5);
    const bonus = deriveCharacter(rules, e).hp.bonus;
    e = apply(e, hpTotalChanges(e, 44, bonus));
    expect(e[B.hpTotal(5)]?.v).toEqual({ max: 44, bonus: 10 });
    expect(hpTotalChanges(e, 44, bonus)).toEqual({});
    expect(settleHpTotalChanges(deriveCharacter(rules, e), e)).toEqual({});
    e = apply(e, { [B.abilityBase('con')]: 16 });
    expect(deriveCharacter(rules, e).hp.max).toBe(49);
  });

  it('withHpFollow hält während des Assistenten nicht fest', () => {
    let e = jumped(hero(), 4);
    e = apply(e, hpTotalChanges(e, 38));
    expect(Object.keys(withHpFollow(rules, T, e, hpRollChanges(e, 4, 3)))).not.toContain(B.hpTotal(4));
  });

  it('Zielstufe gesenkt und wieder erhöht: die eingetragene Zahl bleibt; erst „Fertig“ räumt einen Wert über der Stufe weg', () => {
    let e = jumped(hero(), 12);
    e = apply(e, hpTotalChanges(e, 90));
    const down = levelJumpChanges(e, 1, [{ cls: K, count: 7 }], 8);
    expect(B.hpTotal(12) in withHpFollow(rules, T, e, down)).toBe(false);
    e = apply(e, withHpFollow(rules, T, e, down));
    expect(e[B.hpTotal(12)]?.v).toBe(90);
    expect(deriveCharacter(rules, e).hp.total).toBeNull();
    const back = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 11 }], 12));
    expect(deriveCharacter(rules, back).hp.max).toBe(90);
    expect(finishLevelUpChanges(T, deriveCharacter(rules, e), e)[B.hpTotal(12)]).toBeNull();
  });

  it('zurück zu den Einzelwürfen nimmt nur den geltenden Wert, ein früherer gilt wieder', () => {
    let e = jumped(hero(), 5);
    e = apply(e, hpTotalChanges(e, 44));
    e = jumped(e, 8);
    e = apply(e, hpTotalChanges(e, 70));
    expect(hpTotalChanges(e, null)).toEqual({ [B.hpTotal(8)]: null });
    e = apply(e, hpTotalChanges(e, null));
    expect(deriveCharacter(rules, e).hp.total).toEqual({ max: 44, upTo: 5 });
    // Ein Wert, der die Liste nicht betrifft, bleibt beim Schließen stehen (Kasten schließt nur).
    expect(e[B.hpTotal(5)]?.v).toBe(44);
  });

  it('beim Öffnen des Aufstiegs kommt keine Stufe dazu, wenn eine vorhandene nur ihren Wurf nachträgt', () => {
    const e = jumped(hero(), 3); // Stufe 3 ohne Wurf (wie „Stufe hinzufügen“ in Weltwerk ohne Wurf)
    const range = levelUpRange(e);
    expect(range).toEqual({ base: 3, from: 2, max: 20 });
    expect(openingJumpChanges(e, range!)).toEqual({});
    const rolled = apply(e, hpRollAllChanges(rules, e, missingHpLevels(e), () => 0.5));
    const r2 = levelUpRange(rolled)!;
    expect(openingJumpChanges(rolled, r2)).toEqual({ [B.level(4)]: { cls: K, hp: null } });
    // Schon angefangen (Stufe über base): nichts mehr.
    expect(openingJumpChanges(apply(rolled, openingJumpChanges(rolled, r2)), r2)).toEqual({});
  });
});
