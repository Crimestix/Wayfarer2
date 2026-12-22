/**
 * Tests „Mehrere Stufen auf einmal“ (Vertrag docs/charakterbau.md, „Mehrere Stufen auf einmal“, 7). Testwelt LEVEL_WORLD:
 * Klingenwächter steht für den Kämpfer (W10, Unterklasse Eisenschwur ab 3, Attributswerterhöhung 4, Zusatzangriff 5),
 * Runenleser für den Magier (W6, volle Zauberklasse; in JUMP_WORLD mit Zauberbuch und Plätzen bis 3. Grad).
 */
import { describe, expect, it } from 'vitest';
import { B, buildView } from './build';
import { cardGroups, cardKeyOf, openByStep, openEntries, stepCards, switchClassChanges } from './buildWizard';
import { mergeEntries, P, type CharEntries, type Json } from './charDoc';
import { choiceChanges, deriveCharacter } from './character';
import { addLevelChanges, hpRollChanges, levelUpPlan, levelUpTarget, releaseChanges, undoLastLevelChanges, withHpFollow } from './levelUp';
import {
  addClassAlloc,
  addLevelsChanges,
  allocRows,
  buildLevelRange,
  hpExtraLines,
  hpFixedAllChanges,
  hpRollAllChanges,
  hpRows,
  jumpAlloc,
  jumpRolls,
  keepRolls,
  levelJumpChanges,
  levelJumpPlan,
  levelUpRange,
  missingHpLevels,
  resumeLevelUpRange,
  setAllocCount,
  setJumpTotal,
  undoJumpChanges,
} from './levelJump';
import { levelUpButton } from './levelUpButton';
import { levelGuard } from './playerTable';
import { rulesLookup, type RulesLookup } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import { derivePlay, spellSlots } from './sheetPlay';
import { JUMP_WORLD, RUNENBUCH } from './__fixtures__/jumpWorld';
import { ASI_FEAT, DORNENPFAD, EISENSCHWUR, KLINGENWAECHTER, LEVEL_WORLD, RUNENLESER } from './__fixtures__/rulesWorld';

const rules = rulesLookup(LEVEL_WORLD);
const jw = rulesLookup(JUMP_WORLD);
const K = KLINGENWAECHTER;
const R = RUNENLESER;

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}

const SCORES = { str: 15, dex: 13, con: 14, int: 13, wis: 12, cha: 8 } as const;

/** Figur mit Grundwerten und Stufe 1 in `cls`; `built` = schon gebaut (Aufstieg), sonst Neubau. */
function hero(cls: string, release: number | null = null, built = true): CharEntries {
  const base: CharChanges = { [P.name]: 'Testfigur', [B.abilityMethod]: 'free', [B.level(1)]: { cls, hp: null } };
  if (built) base[B.built] = true;
  for (const [k, v] of Object.entries(SCORES)) base[B.abilityBase(k as keyof typeof SCORES)] = v;
  if (release !== null) Object.assign(base, releaseChanges(release));
  return apply({}, base);
}

/** Eine Stufe einzeln aufsteigen: Klasse wählen, würfeln (wie der bisherige Aufstieg). */
function up(e: CharEntries, cls: string, roll: number): CharEntries {
  e = apply(e, addLevelChanges(e, cls));
  return apply(e, hpRollChanges(e, buildView(e).levels.length, roll));
}

/** `rand` so, dass rollHitDie nacheinander genau diese Würfe liefert (je Stufe der Würfel ihrer Klasse). */
function fixedRand(rolls: readonly { roll: number; die: number }[]): () => number {
  let i = 0;
  return () => {
    const r = rolls[i++];
    if (!r) throw new Error('mehr Würfe als erwartet');
    return (r.roll - 0.5) / r.die;
  };
}

/** Werte je Pfad ohne Stempel. */
const values = (e: CharEntries): Record<string, Json> => Object.fromEntries(Object.entries(e).map(([k, x]) => [k, x.v]));

const choicePath = (r: RulesLookup, e: CharEntries, source: string, id: string): string => {
  const c = deriveCharacter(r, e).choices.find((x) => x.source === source && x.choice.id === id);
  if (!c) throw new Error(`Wahl ${source}/${id} fehlt`);
  return c.path;
};

/** Abgeleitetes, das gleich sein muss. */
function sameDerived(r: RulesLookup, a: CharEntries, b: CharEntries): void {
  const x = deriveCharacter(r, a);
  const y = deriveCharacter(r, b);
  expect(y.hp.max).toBe(x.hp.max);
  expect(y.hp.hitDice).toBe(x.hp.hitDice);
  expect(y.features.map((f) => f.title)).toEqual(x.features.map((f) => f.title));
  expect(y.play.attacksPerAction).toBe(x.play.attacksPerAction);
  expect(spellSlots(y.classes, r)).toEqual(spellSlots(x.classes, r));
  expect(y.choices.map((c) => `${c.path} ${c.count} ${c.picked.join(',')}`)).toEqual(x.choices.map((c) => `${c.path} ${c.count} ${c.picked.join(',')}`));
}

const KROLLS = [6, 3, 8, 10, 2, 7]; // Stufen 2–7

/** Klingenwächter 1 → 7 einzeln: Würfe KROLLS, Unterklasse auf 3, Talent auf 4 mit Kon +2. */
function klingeSingle(e: CharEntries): CharEntries {
  for (let n = 2; n <= 7; n++) {
    e = up(e, K, KROLLS[n - 2]!);
    if (n === 3) e = apply(e, { [B.subclass(K)]: EISENSCHWUR });
    if (n === 4) {
      e = apply(e, choiceChanges(B.choice('tw-klingen-asi', 'talent', 4), [ASI_FEAT]));
      e = apply(e, choiceChanges(choicePath(rules, e, ASI_FEAT, 'werte'), ['con', 'con']));
    }
  }
  return e;
}

/** Dasselbe gebündelt: ein Sprung, „Alle würfeln“, dann die Wahlen. */
function klingeJump(e: CharEntries, base = 1): CharEntries {
  e = apply(e, levelJumpChanges(e, base, [{ cls: K, count: 7 - base }], 7));
  e = apply(e, hpRollAllChanges(rules, e, missingHpLevels(e), fixedRand(KROLLS.map((roll) => ({ roll, die: 10 })))));
  e = apply(e, { [B.subclass(K)]: EISENSCHWUR });
  e = apply(e, choiceChanges(B.choice('tw-klingen-asi', 'talent', 4), [ASI_FEAT]));
  return apply(e, choiceChanges(choicePath(rules, e, ASI_FEAT, 'werte'), ['con', 'con']));
}

describe('Rahmen (levelUpRange): Stufe frei bis 20, ohne Freigabe', () => {
  it('ohne Freigabe: base 3, from 4, max 20; eine alte Freigabe bleibt gespeichert, begrenzt aber nicht', () => {
    let e = up(up(hero(K), K, 6), K, 6);
    expect(levelUpRange(e)).toEqual({ base: 3, from: 4, max: 20 });
    e = apply(e, releaseChanges(5));
    expect(e[B.release]?.v).toBe(5);
    expect(levelUpRange(e)).toEqual({ base: 3, from: 4, max: 20 });
    expect(levelUpRange({})).toBeNull();
  });

  it('Stufe 20 ohne fehlenden Wurf: nichts zu tun', () => {
    let e = hero(K);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 19 }], 20));
    e = apply(e, hpRollAllChanges(rules, e, missingHpLevels(e), () => 0.5));
    expect(levelUpRange(e)).toBeNull();
    expect(levelUpTarget(e)).toBeNull();
  });

  it('Knopf im Kopf des Bogens nennt die nächste Stufe (nie „Stufe 20“), auch ohne Freigabe', () => {
    let e = up(up(hero(K), K, 6), K, 6);
    expect(levelUpTarget(e)).toBe(4);
    expect(levelUpButton(e, null)?.to).toBe(4);
    e = apply(e, releaseChanges(2));
    expect(levelUpButton(e, null)).toMatchObject({ to: 4, text: 'Aufstieg auf Stufe 4' });
  });

  it('vorhandene Stufe ohne Wurf (vom Spielleiter angelegt): from = diese Stufe', () => {
    const e = apply(up(hero(K), K, 6), { [B.level(3)]: { cls: K, hp: null } });
    expect(levelUpRange(e)).toEqual({ base: 3, from: 3, max: 20 });
    expect(levelUpButton(e, null)).toMatchObject({ to: 3, text: 'TP für Stufe 3 würfeln' });
  });

  it('Verteilung: setAllocCount kürzt auf room, Summe nie über max', () => {
    const e = up(up(hero(K), K, 6), K, 6);
    const r = levelUpRange(e)!;
    const room = r.max - r.base;
    expect(room).toBe(17);
    expect(setAllocCount([], K, 40, room)).toEqual([{ cls: K, count: 17 }]);
    // Nur diese Klasse wird gekürzt, nie eine andere.
    expect(setAllocCount([{ cls: K, count: 1 }], R, 5, 2)).toEqual([{ cls: K, count: 1 }, { cls: R, count: 1 }]);
    expect(setAllocCount([{ cls: K, count: 2 }], R, 1, 2)).toEqual([{ cls: K, count: 2 }]);
    expect(setAllocCount([{ cls: K, count: 1 }, { cls: R, count: 1 }], K, 0, 2)).toEqual([{ cls: R, count: 1 }]);
    // Auch levelJumpChanges schreibt nie über max.
    const ch = levelJumpChanges(e, 3, [{ cls: K, count: 30 }], r.max);
    expect(Object.keys(ch)).toHaveLength(17);
    expect(ch[B.level(20)]).toEqual({ cls: K, hp: null });
    // Auswahl „Stufe 3 → [n]“: mehr an die Hauptklasse, weniger von hinten.
    expect(setJumpTotal([{ cls: R, count: 1 }], K, 2, room)).toEqual([{ cls: K, count: 1 }, { cls: R, count: 1 }]);
    expect(setJumpTotal([{ cls: K, count: 1 }, { cls: R, count: 1 }], K, 1, room)).toEqual([{ cls: K, count: 1 }]);
    expect(setJumpTotal([{ cls: K, count: 1 }], K, 9, room)).toEqual([{ cls: K, count: 9 }]);
    // „+ Klasse hinzufügen“ geht immer: ist kein Platz mehr, gibt die zuletzt dazugekommene Klasse eine Stufe ab.
    expect(addClassAlloc([{ cls: K, count: 1 }], R, 2)).toEqual([{ cls: K, count: 1 }, { cls: R, count: 1 }]);
    expect(addClassAlloc([{ cls: K, count: 2 }], R, 2)).toEqual([{ cls: K, count: 1 }, { cls: R, count: 1 }]);
    expect(addClassAlloc([{ cls: K, count: 1 }], R, 0)).toEqual([{ cls: K, count: 1 }]);
  });

  it('Neubau: base 1, Stufe frei bis 20 (wie D&D Beyond), auch ohne Freigabe', () => {
    expect(buildLevelRange(hero(K, null, false))).toEqual({ base: 1, from: 2, max: 20 });
    expect(buildLevelRange(hero(K, 2, false))).toEqual({ base: 1, from: 2, max: 20 });
    expect(buildLevelRange({})).toBeNull();
  });
});

describe('Angefangener Sprung nach Neuladen (resumeLevelUpRange)', () => {
  it('gemerkte Ausgangsstufe 1 bei geschriebenem Sprung 2–7: Schritt Klasse bleibt, base 1, max 20', () => {
    let e = hero(K);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 6 }], 20));
    // ohne Merken: alles gilt als schon da
    expect(levelUpRange(e)).toMatchObject({ base: 7, max: 20, from: 2 });
    expect(resumeLevelUpRange(e, 1)).toEqual({ base: 1, from: 2, max: 20 });
    // „Abbrechen“ nimmt dann den ganzen Sprung zurück
    expect(buildView(apply(e, undoJumpChanges(rules, [], e, 1))).levels).toHaveLength(1);
  });

  it('Ungültiges (nichts gemerkt, 0, nicht unter der Stufe) → levelUpRange', () => {
    let e = hero(K);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 2 }], 20));
    expect(resumeLevelUpRange(e, null)).toEqual(levelUpRange(e));
    expect(resumeLevelUpRange(e, 0)).toEqual(levelUpRange(e));
    expect(resumeLevelUpRange(e, 3)).toEqual(levelUpRange(e));
    expect(resumeLevelUpRange(e, 9)).toEqual(levelUpRange(e));
    expect(resumeLevelUpRange(e, 2)).toMatchObject({ base: 2, from: 2, max: 20 });
  });
});

describe('Würfe beim Senken der Stufe merken (keepRolls)', () => {
  it('Neubau 1 → 7 gewürfelt, auf 3 gesenkt und wieder 7: alle Würfe sind wieder da', () => {
    let e = hero(K, 7, false);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 6 }], 7));
    e = apply(e, hpRollAllChanges(rules, e, missingHpLevels(e), fixedRand([6, 7, 8, 9, 10, 5].map((roll) => ({ roll, die: 10 })))));
    const hp = (x: CharEntries) => buildView(x).levels.map((l) => l.hp);
    expect(hp(e)).toEqual([null, 6, 7, 8, 9, 10, 5]);
    let kept = keepRolls({}, jumpRolls(e, 1));
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 2 }], 7, kept));
    expect(hp(e)).toEqual([null, 6, 7]);
    // ohne Merken wären sie weg
    expect(hp(apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 6 }], 7)))).toEqual([null, 6, 7, null, null, null, null]);
    kept = keepRolls(kept, jumpRolls(e, 1));
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 6 }], 7, kept));
    expect(hp(e)).toEqual([null, 6, 7, 8, 9, 10, 5]);
  });

  it('der jetzige Wurf geht vor (auch geleert); andere Klasse bekommt keine fremden Würfe', () => {
    expect(keepRolls({ [K]: [6, 7, 8] }, { [K]: [3, null] })).toEqual({ [K]: [3, null, 8] });
    let e = hero(K, 5, false);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 2 }], 5, { [K]: [4, 4], [R]: [2] }));
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 2 }, { cls: R, count: 2 }], 5, { [R]: [2] }));
    expect(buildView(e).levels.map((l) => [l.cls, l.hp])).toEqual([[K, null], [K, 4], [K, 4], [R, 2], [R, null]]);
  });
});

describe('Verteilung (setAllocCount, levelJumpChanges, jumpAlloc)', () => {
  it('Klingenwächter 1 → 7: lvl/2…7 = {cls: Klingenwächter, hp: null}, Stufe 1 unberührt', () => {
    const e = hero(K, 7);
    const ch = levelJumpChanges(e, 1, [{ cls: K, count: 6 }], 7);
    expect(ch).toEqual(Object.fromEntries([2, 3, 4, 5, 6, 7].map((n) => [B.level(n), { cls: K, hp: null }])));
    expect(Object.keys(ch)).toEqual([2, 3, 4, 5, 6, 7].map((n) => B.level(n)));
    expect(B.level(1) in ch).toBe(false);
    expect(jumpAlloc(apply(e, ch), 1)).toEqual([{ cls: K, count: 6 }]);
  });

  it('Senken 7 → 5: lvl/6, lvl/7 Grabsteine, Wahlen der Stufen 6–7 bleiben gespeichert', () => {
    let e = klingeJump(hero(K, 7));
    e = apply(e, { [B.choice('tw-klingen-asi', 'talent', 8)]: [ASI_FEAT] }); // verwaiste Wahl einer höheren Stufe
    const ch = levelJumpChanges(e, 1, [{ cls: K, count: 4 }], 7);
    expect(ch).toEqual({ [B.level(6)]: null, [B.level(7)]: null });
    const low = apply(e, ch);
    expect(buildView(low).levels).toHaveLength(5);
    expect(low[B.choice('tw-klingen-asi', 'talent', 8)]?.v).toEqual([ASI_FEAT]);
    expect(low[B.subclass(K)]?.v).toBe(EISENSCHWUR);
    // Wieder erhöhen: Würfe der Stufen 6–7 sind fort (Grabstein), die Wahlen gelten wieder.
    const again = apply(low, levelJumpChanges(low, 1, [{ cls: K, count: 6 }], 7));
    expect(buildView(again).levels.slice(5)).toEqual([{ cls: K, hp: null }, { cls: K, hp: null }]);
    expect(missingHpLevels(again)).toEqual([6, 7]);
  });

  it('Würfe bleiben bei ihrer Klasse beim Umverteilen (k-ter Wurf von X bleibt beim k-ten neuen Level von X)', () => {
    let e = hero(R, 7);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: R, count: 3 }, { cls: K, count: 3 }], 7));
    e = apply(e, hpRollAllChanges(rules, e, missingHpLevels(e), fixedRand([{ roll: 2, die: 6 }, { roll: 3, die: 6 }, { roll: 4, die: 6 }, { roll: 7, die: 10 }, { roll: 8, die: 10 }, { roll: 9, die: 10 }])));
    expect(buildView(e).levels.map((l) => `${l.cls === R ? 'R' : 'K'}${l.hp ?? '-'}`)).toEqual(['R-', 'R2', 'R3', 'R4', 'K7', 'K8', 'K9']);
    // Runenleser eine Stufe weniger: der Klingenwächter rückt auf, seine Würfe gehen mit.
    const alloc = setAllocCount(jumpAlloc(e, 1), R, 2, 6);
    expect(alloc).toEqual([{ cls: R, count: 2 }, { cls: K, count: 3 }]);
    e = apply(e, levelJumpChanges(e, 1, alloc, 7));
    expect(buildView(e).levels.map((l) => `${l.cls === R ? 'R' : 'K'}${l.hp ?? '-'}`)).toEqual(['R-', 'R2', 'R3', 'K7', 'K8', 'K9']);
    // Wieder auf 3: der dritte Runenleser-Wurf ist fort (Stufe 4 war inzwischen ein Klingenwächter).
    e = apply(e, levelJumpChanges(e, 1, setAllocCount(jumpAlloc(e, 1), R, 3, 6), 7));
    expect(buildView(e).levels.map((l) => `${l.cls === R ? 'R' : 'K'}${l.hp ?? '-'}`)).toEqual(['R-', 'R2', 'R3', 'R-', 'K7', 'K8', 'K9']);
  });

  it('Stufen ≤ base werden nie umgeschrieben; jumpAlloc liest die Verteilung zurück', () => {
    let e = apply(up(up(hero(K), K, 6), R, 3), releaseChanges(6));
    const before = values(e);
    const ch = levelJumpChanges(e, 3, [{ cls: R, count: 1 }, { cls: K, count: 2 }], 6);
    expect(Object.keys(ch)).toEqual([B.level(4), B.level(5), B.level(6)]);
    e = apply(e, ch);
    for (const n of [1, 2, 3]) expect(e[B.level(n)]?.v).toEqual(before[B.level(n)]);
    expect(jumpAlloc(e, 3)).toEqual([{ cls: R, count: 1 }, { cls: K, count: 2 }]);
    expect(jumpAlloc(e, 6)).toEqual([]);
    expect(levelJumpChanges(e, 3, jumpAlloc(e, 3), 6)).toEqual({});
  });

  it('Klassenkombination Runenleser 4 + Klingenwächter 3: lvl/1–4 Runenleser, 5–7 Klingenwächter, Hinweise der Voraussetzung', () => {
    const low = apply(hero(R, 7), { [B.abilityBase('str')]: 12, [B.abilityBase('dex')]: 12 });
    let e = apply(low, levelJumpChanges(low, 1, [{ cls: R, count: 3 }, { cls: K, count: 3 }], 7));
    expect(buildView(e).levels.map((l) => l.cls)).toEqual([R, R, R, R, K, K, K]);
    const rows = allocRows(rules, e, 1);
    expect(rows.map((r) => `${r.title} ${r.from} → ${r.to}${r.newClass ? ' neu' : ''}`)).toEqual(['Runenleser 1 → 4', 'Klingenwächter 0 → 3 neu']);
    expect(rows[1]?.hints).toEqual(['Voraussetzung für Klingenwächter: Stärke oder Geschicklichkeit 13 (jetzt 12 / 12).']);
    expect(rows[1]?.gains).toEqual(['Rüstung: Leichte Rüstung, Mittelschwere Rüstung, Schilde', 'Waffen: Kriegswaffen']);
    const d = deriveCharacter(rules, e);
    expect(d.proficiencies.saves).toEqual(['int', 'wis']);
    expect(d.proficiencies.armor).toEqual(['light', 'medium', 'shield']);
    expect(levelJumpPlan(rules, e, 2, 7).hints).toContain('Voraussetzung für Klingenwächter: Stärke oder Geschicklichkeit 13 (jetzt 12 / 12).');
    // Im Aufstieg (base 4): der Runenleser steht schon, der Klingenwächter ist neu.
    e = apply(e, levelJumpChanges(e, 4, [{ cls: K, count: 3 }], 7));
    expect(allocRows(rules, e, 4).map((r) => `${r.title} ${r.from} → ${r.to}`)).toEqual(['Runenleser 4 → 4', 'Klingenwächter 0 → 3']);
  });
});

describe('Trefferpunkte (hpRows, hpRollAllChanges, missingHpLevels)', () => {
  it('„Alle würfeln“ mit festem rand schreibt jede fehlende Stufe mit dem Würfel ihrer Klasse in einer Änderung', () => {
    let e = hero(K, 7);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 2 }, { cls: R, count: 2 }], 7));
    expect(missingHpLevels(e)).toEqual([2, 3, 4, 5]);
    expect(missingHpLevels(e, 4)).toEqual([4, 5]);
    const ch = hpRollAllChanges(rules, e, missingHpLevels(e), fixedRand([{ roll: 10, die: 10 }, { roll: 1, die: 10 }, { roll: 6, die: 6 }, { roll: 3, die: 6 }]));
    expect(ch).toEqual({
      [B.level(2)]: { cls: K, hp: 10 },
      [B.level(3)]: { cls: K, hp: 1 },
      [B.level(4)]: { cls: R, hp: 6 },
      [B.level(5)]: { cls: R, hp: 3 },
    });
    // Stufe 1 und Unbekanntes werden übergangen.
    expect(hpRollAllChanges(rules, e, [1, 9], () => 0.5)).toEqual({});
    expect(missingHpLevels(apply(e, ch))).toEqual([]);
  });

  it('fester Wert statt Wurf: W10 6, W6 4 – danach weiter änderbar, Stufe 1 bleibt', () => {
    let e = hero(K, 7);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 2 }, { cls: R, count: 1 }], 7));
    const ch = hpFixedAllChanges(rules, e, [4, 1, 2, 3, 9]);
    expect(ch).toEqual({ [B.level(2)]: { cls: K, hp: 6 }, [B.level(3)]: { cls: K, hp: 6 }, [B.level(4)]: { cls: R, hp: 4 } });
    e = apply(e, ch, hpRollChanges(e, 3, 9));
    expect(hpRows(rules, e, 2, 4).map((r) => r.roll)).toEqual([6, 9, 4]);
  });

  it('TP je Stufe nennt, woher sie kommen', () => {
    const d = { classes: [{ page: 'k', title: 'Klingenwächter' }], hp: { sources: [{ title: 'Eisern', amount: 2, cls: null }, { title: 'Schuppen', amount: 1, cls: 'k' }] } } as unknown as Parameters<typeof hpExtraLines>[0];
    expect(hpExtraLines(d)).toEqual(['Dazu +2 TP je Stufe durch Eisern.', 'Dazu +1 TP je Stufe als Klingenwächter durch Schuppen.']);
    expect(hpExtraLines(deriveCharacter(rules, hero(K, 7)))).toEqual([]);
  });

  it('Kon-Mod je Zeile der jetzige (Attributswerterhöhung auf 4 gilt rückwirkend): Stufe 1 + Σ Zeilen = TP-Maximum', () => {
    const e = klingeJump(hero(K, 7));
    const rows = hpRows(rules, e, 2, 7);
    expect(rows.map((r) => r.level)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(rows.map((r) => r.con)).toEqual([3, 3, 3, 3, 3, 3]);
    expect(rows[0]).toEqual({ level: 2, cls: K, title: 'Klingenwächter', classLevel: 2, die: 10, roll: 6, con: 3, base: 9, hint: null, covered: false });
    expect(rows[2]).toMatchObject({ level: 4, classLevel: 4, roll: 8, base: 11 });
    const d = deriveCharacter(rules, e);
    const first = d.hp.perLevel.find((x) => x.level === 1)?.amount ?? 0;
    expect(first + rows.reduce((s, r) => s + (r.base ?? 0), 0)).toBe(d.hp.max);
    // gleiche Zahlen wie der Einzelaufstieg
    for (const r of rows) expect(levelUpPlan(rules, e, r.level).hp).toMatchObject({ die: r.die, roll: r.roll, con: r.con });
    expect(hpRows(rules, e, 1, 1)).toEqual([]);
  });

  it('Wurf außerhalb 1–W: Hinweis in der Zeile, nie gesperrt', () => {
    let e = hero(K, 3);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 2 }], 3));
    e = apply(e, hpRollChanges(e, 2, 12), hpRollChanges(e, 3, 0));
    const rows = hpRows(rules, e, 2, 3);
    expect(rows.map((r) => r.hint)).toEqual(['Wurf 12 passt nicht zu W10 (1–10).', 'Wurf 0 passt nicht zu W10 (1–10).']);
    expect(rows.map((r) => r.base)).toEqual([14, 2]);
  });
});

describe('Plan (levelJumpPlan)', () => {
  it('Klingenwächter 1 → 7: Unterklasse auf Stufe 3, Attributswerterhöhung auf 4, Zusatzangriff 5 – je Stufe eine Gruppe', () => {
    let e = hero(K, 7);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 6 }], 7));
    const p = levelJumpPlan(rules, e, 2, 7);
    expect(p.levels.map((l) => l.heading)).toEqual(['Stufe 2 · Klingenwächter 2', 'Stufe 3 · Klingenwächter 3', 'Stufe 4 · Klingenwächter 4', 'Stufe 5 · Klingenwächter 5', 'Stufe 6 · Klingenwächter 6', 'Stufe 7 · Klingenwächter 7']);
    expect(p.levels[1]?.plan.subclass?.path).toBe(B.subclass(K));
    expect(p.levels[2]?.plan.cards.some((c) => c.title === 'Attributswerterhöhung')).toBe(true);
    expect(p.levels[3]?.plan.features.map((f) => f.title)).toEqual(['Zusatzangriff']);
    expect(p.levels.map((l) => l.open)).toEqual([0, 1, 1, 0, 0, 0]);
    expect(p.spellClasses).toEqual([]);
    expect(p.steps.map((s) => s.key)).toEqual(['class', 'hp', 'features', 'summary']);
  });

  it('Runenleser 1 → 5 mit Zaubern: spellClasses = [Runenleser], Zauberplätze bis 3. Grad in der Zusammenfassung', () => {
    let e = hero(R, 5);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: R, count: 4 }], 5));
    e = apply(e, hpRollAllChanges(jw, e, missingHpLevels(e), () => 0.5));
    const p = levelJumpPlan(jw, e, 2, 5);
    expect(p.spellClasses).toEqual([R]);
    // Wachsende Zähler stehen je Stufe als eigene Wahl (Zauberbuch 6 + 2 + 2 + 2 + 2 = 14, Zaubertricks 3 + 1).
    expect(p.spells.map((c) => `${c.choice.id} ${c.level} ${c.count}`)).toEqual(['cantrips 1 3', 'cantrips 4 1', 'spellbook 1 6', 'spellbook 2 2', 'spellbook 3 2', 'spellbook 4 2', 'spellbook 5 2']);
    expect(p.spells.filter((c) => c.choice.id === 'spellbook').reduce((n, c) => n + c.count, 0)).toBe(14);
    expect(p.summary).toContain('Zauberplätze 3. Grad: 2');
    expect(p.summary).toContain('Zauberplätze 1. Grad: 4');
    expect(p.steps.find((s) => s.key === 'spells')?.open).toBe(7);
    expect(spellSlots(deriveCharacter(jw, e).classes, jw)).toEqual([{ grade: 1, max: 4 }, { grade: 2, max: 3 }, { grade: 3, max: 2 }]);
  });

  it('offene Wahlen über alle Stufen summiert (openChoices), Schritt hp zählt fehlende Würfe', () => {
    let e = hero(K, 7);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 6 }], 7));
    let p = levelJumpPlan(rules, e, 2, 7);
    expect(p.openChoices).toBe(2);
    expect(p.steps.find((s) => s.key === 'hp')?.open).toBe(6);
    expect(p.steps.find((s) => s.key === 'features')?.open).toBe(2);
    e = apply(e, { [B.subclass(K)]: EISENSCHWUR }, hpRollChanges(e, 2, 5));
    p = levelJumpPlan(rules, e, 2, 7);
    expect(p.openChoices).toBe(1);
    expect(p.steps.find((s) => s.key === 'hp')?.open).toBe(5);
    expect(p.summary[0]).toBe('TP 12 → ? (5 Würfe fehlen)');
  });

  it('Zusammenfassung vergleicht from − 1 mit to: „TP a → b“, „Übungsbonus +2 → +3“', () => {
    const e = klingeJump(hero(K, 7));
    const p = levelJumpPlan(rules, e, 2, 7);
    const hp = deriveCharacter(rules, e).hp.max;
    expect(p.summary).toContain(`TP 12 → ${hp}`);
    expect(p.summary).toContain('Übungsbonus +2 → +3');
    expect(p.summary).toContain('Trefferwürfel 7W10');
    expect(p.summary).toContain('Angriffe je Aktion: 2');
    expect(p.summary).toContain('Attribute: Konstitution 14 → 16');
    expect(p.summary.find((s) => s.startsWith('Neu: '))).toBe('Neu: Tatendrang, Eisenschwur, Eisenhaut, Attributswerterhöhung, Zusatzangriff');
    // Eine Stufe: dieselbe Zusammenfassung wie der Einzelaufstieg.
    expect(levelJumpPlan(rules, e, 5, 5).summary).toEqual(levelUpPlan(rules, e, 5).summary);
  });
});

describe('Gleichheit mit N Einzelaufstiegen', () => {
  it('Klingenwächter 1 → 7: gleiche Würfe und Wahlen einzeln (addLevelChanges/hpRollChanges/choiceChanges) und gebündelt → gleiche Werte je Pfad', () => {
    const start = hero(K, 7);
    const single = klingeSingle(start);
    const jump = klingeJump(start);
    expect(values(jump)).toEqual(values(single));
    sameDerived(rules, single, jump);
  });

  it('Runenleser 1 → 5 mit Zaubern: gleiche Pfade und Werte, gleiche Ableitung (TP, Plätze, Zauber)', () => {
    const rolls = [4, 2, 6, 5];
    const book = ['tw-schildrune', ...Array.from({ length: 13 }, (_, i) => `tw-jw-${i + 1}`)];
    const spells = (e: CharEntries): CharEntries =>
      apply(
        e,
        choiceChanges(B.choice('tw-runenzauber', 'cantrips', 1), ['tw-runenblick', 'tw-glyphe', 'tw-funkenrune']),
        choiceChanges(B.choice('tw-runenzauber', 'cantrips', 4), ['tw-jw-trick']),
        choiceChanges(B.choice(RUNENBUCH, 'spellbook', 1), book.slice(0, 6)),
        ...[2, 3, 4, 5].map((n, i) => choiceChanges(B.choice(RUNENBUCH, 'spellbook', n), book.slice(6 + 2 * i, 8 + 2 * i))),
      );
    const start = hero(R, 5);
    let single = start;
    for (const roll of rolls) {
      single = apply(single, addLevelChanges(single, R));
      single = apply(single, hpRollChanges(single, buildView(single).levels.length, roll));
    }
    single = spells(single);
    let jump = apply(start, levelJumpChanges(start, 1, [{ cls: R, count: 4 }], 5));
    jump = apply(jump, hpRollAllChanges(jw, jump, missingHpLevels(jump), fixedRand(rolls.map((roll) => ({ roll, die: 6 })))));
    jump = spells(jump);
    expect(values(jump)).toEqual(values(single));
    sameDerived(jw, single, jump);
    // Zauberbuch-Zähler: 14 Zauber, alle gewählt; nichts mehr offen im Schritt Zauber.
    const book14 = deriveCharacter(jw, jump).choices.filter((c) => c.choice.id === 'spellbook');
    expect(book14.reduce((n, c) => n + c.count, 0)).toBe(14);
    expect(book14.every((c) => c.missing === 0)).toBe(true);
    expect(levelJumpPlan(jw, jump, 2, 5).steps.find((s) => s.key === 'spells')?.open).toBe(0);
  });

  it('Runenleser 4 + Klingenwächter 3: gleiche Werte wie 6 Einzelaufstiege in derselben Reihenfolge', () => {
    const start = hero(R, 7);
    const order: { cls: string; roll: number; die: number }[] = [
      { cls: R, roll: 3, die: 6 },
      { cls: R, roll: 5, die: 6 },
      { cls: R, roll: 1, die: 6 },
      { cls: K, roll: 9, die: 10 },
      { cls: K, roll: 4, die: 10 },
      { cls: K, roll: 10, die: 10 },
    ];
    let single = start;
    for (const o of order) single = up(single, o.cls, o.roll);
    single = apply(single, { [B.subclass(K)]: EISENSCHWUR });
    let jump = apply(start, levelJumpChanges(start, 1, [{ cls: R, count: 3 }, { cls: K, count: 3 }], 7));
    jump = apply(jump, hpRollAllChanges(rules, jump, missingHpLevels(jump), fixedRand(order)));
    jump = apply(jump, { [B.subclass(K)]: EISENSCHWUR });
    expect(values(jump)).toEqual(values(single));
    sameDerived(rules, single, jump);
    expect(deriveCharacter(rules, jump).classes.map((c) => `${c.title} ${c.level}`)).toEqual(['Runenleser 4', 'Klingenwächter 3']);
  });

  it('Neubau direkt Stufe 7 (Freigabe 7, ohne st/built): gleiche Werte wie Stufe 1 bauen und 6-mal aufsteigen', () => {
    // Neubau: Klasse erst falsch wählen, Stufe 7 einstellen, dann die Klasse ändern – alle Stufen wechseln mit.
    let jump = hero(R, 7, false);
    const r = buildLevelRange(jump)!;
    jump = apply(jump, levelJumpChanges(jump, r.base, setJumpTotal(jumpAlloc(jump, 1), R, 6, r.max - r.base), r.max));
    jump = apply(jump, switchClassChanges(rules, jump, K));
    expect(buildView(jump).levels).toEqual(Array.from({ length: 7 }, () => ({ cls: K, hp: null })));
    jump = klingeJump(jump, 1);
    let single = apply(hero(R, 7, false), switchClassChanges(rules, hero(R, 7, false), K));
    single = klingeSingle(single);
    expect(values(jump)).toEqual(values(single));
    sameDerived(rules, single, jump);
    expect(jump[B.built]).toBeUndefined();
  });
});

describe('Rücknahme (undoJumpChanges)', () => {
  const fields = [{ id: 'tp', name: 'TP', type: 'pool' as const }];

  it('ganzer Sprung: lvl/base+1 … Grabsteine, voller TP-Vorrat folgt zurück, Wahlen bleiben', () => {
    let e = up(up(hero(K, 7), K, 6), K, 6);
    const hp3 = deriveCharacter(rules, e).hp.max;
    e = apply(e, { [P.value('tp')]: { cur: hp3, max: hp3 } });
    const ch = withHpFollow(rules, fields, e, levelJumpChanges(e, 3, [{ cls: K, count: 4 }], 7));
    // Reihenfolge: Stufen aufsteigend, dann der TP-Vorrat.
    expect(Object.keys(ch)).toEqual([B.level(4), B.level(5), B.level(6), B.level(7)]);
    e = apply(e, ch);
    e = apply(e, withHpFollow(rules, fields, e, hpRollAllChanges(rules, e, missingHpLevels(e), () => 0.5)));
    const hp7 = deriveCharacter(rules, e).hp.max;
    expect(e[P.value('tp')]?.v).toEqual({ cur: hp7, max: hp7 });
    e = apply(e, choiceChanges(B.choice('tw-klingen-asi', 'talent', 4), [ASI_FEAT]));
    const undo = undoJumpChanges(rules, fields, e, 3);
    expect(undo).toEqual({ [B.level(4)]: null, [B.level(5)]: null, [B.level(6)]: null, [B.level(7)]: null, [P.value('tp')]: { cur: hp3, max: hp3 } });
    expect(Object.keys(undo).at(-1)).toBe(P.value('tp'));
    e = apply(e, undo);
    expect(buildView(e).levels).toHaveLength(3);
    expect(e[B.choice('tw-klingen-asi', 'talent', 4)]?.v).toEqual([ASI_FEAT]);
    expect(undoJumpChanges(rules, fields, e, 3)).toEqual({});
  });

  it('undoLastLevelChanges nimmt danach weiter nur die letzte Stufe', () => {
    let e = hero(K, 7);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 6 }], 7));
    expect(undoLastLevelChanges(e)).toEqual({ [B.level(7)]: null });
    e = apply(e, undoJumpChanges(rules, fields, e, 1));
    expect(undoLastLevelChanges(e)).toEqual({});
  });
});

describe('Dienst (levelGuard) mit einem Push', () => {
  it('lvl/4…12 in einem Push ohne Freigabe: alles angenommen', () => {
    const three = up(up(hero(K), K, 6), K, 6);
    const ok = levelGuard(stampChanges(levelJumpChanges(three, 3, [{ cls: K, count: 9 }], 20), { at: ++t, n: 0, by: 'g1' }));
    expect(ok.refused).toEqual([]);
    expect(Object.keys(ok.keep)).toHaveLength(9);
    expect(ok.keep[B.level(12)]?.v).toEqual({ cls: K, hp: null });
  });
});

describe('Stufen hinzufügen des Spielleiters (addLevelsChanges)', () => {
  it('3 Stufen auf einmal ohne Würfe: lvl/4…6 mit hp null; mit „alle würfeln“ jeder Wurf mit dem Würfel der Klasse', () => {
    const three = up(up(hero(K), K, 6), K, 6);
    const open = addLevelsChanges(rules, three, K, 3, null);
    expect(open).toEqual({ [B.level(4)]: { cls: K, hp: null }, [B.level(5)]: { cls: K, hp: null }, [B.level(6)]: { cls: K, hp: null } });
    const rolled = addLevelsChanges(rules, three, R, 2, fixedRand([{ roll: 4, die: 6 }, { roll: 6, die: 6 }]));
    expect(values(apply(three, rolled))).toMatchObject({ [B.level(4)]: { cls: R, hp: 4 }, [B.level(5)]: { cls: R, hp: 6 } });
    // Gleiches Ergebnis wie zwei einzelne Aufstiege
    expect(values(apply(three, rolled))).toEqual(values(up(up(three, R, 4), R, 6)));
  });

  it('nie über Stufe 20, Anzahl 0 oder ohne Klasse: nichts', () => {
    const three = up(up(hero(K), K, 6), K, 6);
    expect(Object.keys(addLevelsChanges(rules, three, K, 40, null))).toHaveLength(17);
    expect(addLevelsChanges(rules, three, K, 0, null)).toEqual({});
    expect(addLevelsChanges(rules, three, '', 2, null)).toEqual({});
    expect(addLevelsChanges(rules, {}, K, 2, null)).toEqual({});
  });
});

describe('Bauassistent: Würfe im Schritt Klasse, Klasse ändern mit mehreren Stufen', () => {
  it('openByStep.class und openEntries zählen fehlende Würfe; Klasse ändern tauscht lvl/2…n nur bei einer Klasse', () => {
    let e = hero(K, 4, false);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 3 }], 4));
    e = apply(e, hpRollChanges(e, 2, 5));
    const d = deriveCharacter(rules, e);
    const rolled = apply(e, hpRollAllChanges(rules, e, missingHpLevels(e), () => 0.5));
    expect(openByStep(d, rules).class - openByStep(deriveCharacter(rules, rolled), rules).class).toBe(2);
    expect(openEntries(d, rules).filter((x) => x.key.startsWith('hp|')).map((x) => `${x.title} → ${x.step}`)).toEqual(['Stufe 3: TP-Wurf fehlt → class', 'Stufe 4: TP-Wurf fehlt → class']);
    // Eine Klasse: alle Stufen wechseln, Würfe fallen weg.
    expect(switchClassChanges(rules, e, R)).toEqual({ [B.level(1)]: { cls: R, hp: null }, [B.level(2)]: { cls: R, hp: null }, [B.level(3)]: { cls: R, hp: null }, [B.level(4)]: { cls: R, hp: null } });
    // Zwei Klassen: nur Stufe 1.
    const mixed = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 2 }, { cls: R, count: 1 }], 4));
    expect(switchClassChanges(rules, mixed, DORNENPFAD)).toEqual({ [B.level(1)]: { cls: DORNENPFAD, hp: null } });
  });
});

describe('Bauassistent: Karten je Stufe im Schritt Klasse', () => {
  it('eine Fähigkeit, die auf einer späteren Stufe wiederkommt (Attributswerterhöhung 4 und 8), hat dort eine eigene Karte', () => {
    let e = hero(K, 8, false);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 7 }], 8));
    const d = deriveCharacter(rules, e);
    const asi = stepCards(d, 'class', rules).filter((c) => c.page === 'tw-klingen-asi');
    expect(asi.map((c) => `${c.level}: ${c.choices.map((x) => x.level).join(',')}`)).toEqual(['4: 4', '8: 8']);
    expect(new Set(asi.map((c) => c.key)).size).toBe(2);
    // „Was nun“ → Karte: die Wahl der 8. Stufe führt zur Karte der 8. Stufe.
    const late = d.choices.find((c) => c.path === B.choice('tw-klingen-asi', 'talent', 8))!;
    expect(cardKeyOf(d, late)).toBe(asi[1]!.key);
    expect(cardKeyOf(d, d.choices.find((c) => c.path === B.choice('tw-klingen-asi', 'talent', 4))!)).toBe(asi[0]!.key);
  });
});

describe('Bauassistent: Gruppen je Stufe bei Klassenkombination (cardGroups)', () => {
  it('Runenleser 4 + Klingenwächter 3: je Klasse und Klassenstufe eine Gruppe, nach Charakterstufe geordnet', () => {
    let e = hero(R, 7, false);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: R, count: 3 }, { cls: K, count: 3 }], 7));
    const d = deriveCharacter(jw, e);
    const groups = cardGroups(stepCards(d, 'class', jw), buildView(e).levels.map((l) => l.cls), (c) => jw.page(c)?.title ?? '');
    expect(groups.map((g) => `${g.title}: ${g.cards.map((c) => c.title).join(', ')}`)).toEqual([
      'Stufe 1 · Runenleser 1: Runenleser, Runenzauber, Runenbuch',
      'Stufe 3 · Runenleser 3: Unterklasse',
      'Stufe 5 · Klingenwächter 1: Kampfgeist',
      'Stufe 6 · Klingenwächter 2: Tatendrang',
      'Stufe 7 · Klingenwächter 3: Unterklasse',
    ]);
    // Eine Klasse: wie bisher „3. Stufe“.
    const solo = apply(hero(K, 4, false), levelJumpChanges(hero(K, 4, false), 1, [{ cls: K, count: 3 }], 4));
    const one = cardGroups(stepCards(deriveCharacter(rules, solo), 'class', rules), buildView(solo).levels.map((l) => l.cls), () => '');
    expect(one.map((g) => g.title)).toEqual(['1. Stufe', '2. Stufe', '3. Stufe', '4. Stufe']);
  });
});

describe('Bogen: Wahlen gleichen Namens über mehrere Stufen', () => {
  it('Talent auf 4 und 8 steht im Merkmal als eine Zeile „Talent“ (kein doppelter Schlüssel im Bogen)', () => {
    let e = hero(K, 8, false);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 7 }], 8));
    e = apply(e, choiceChanges(B.choice('tw-klingen-asi', 'talent', 4), [ASI_FEAT]), choiceChanges(B.choice('tw-klingen-asi', 'talent', 8), [ASI_FEAT]));
    const f = derivePlay(deriveCharacter(rules, e), rules).features.find((x) => x.page === 'tw-klingen-asi')!;
    expect(f.picks.map((p) => p.label)).toEqual(['Talent']);
    expect(f.picks[0]!.picked).toHaveLength(2);
  });
});

describe('Aufstieg: Karte einer wiederkehrenden Fähigkeit', () => {
  it('Attributswerterhöhung auf Stufe 8 heißt im Plan „8. Stufe“, nicht 4.', () => {
    let e = hero(K, 8);
    e = apply(e, levelJumpChanges(e, 1, [{ cls: K, count: 7 }], 8));
    const card = levelUpPlan(rules, e, 8).cards.find((c) => c.page === 'tw-klingen-asi')!;
    expect(card.level).toBe(8);
    expect(card.choices.map((c) => c.level)).toEqual([8]);
    expect(levelUpPlan(rules, e, 4).cards.find((c) => c.page === 'tw-klingen-asi')!.level).toBe(4);
  });
});
