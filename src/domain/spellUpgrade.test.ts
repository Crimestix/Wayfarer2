import { describe, expect, it } from 'vitest';
import { reviveRulesIndex } from './rulesClient';
import { RULES_FORMAT, spellMechanics, type RulesPage } from './rulesPackage';
import { spellEffectText } from './sheetPlay';
import { cantripStepOf, germanDice, slotStepOf, SPELL_UPGRADE_HEAD } from './spellUpgrade';
import type { DocNode } from './types';

// Erfundene Zauber und eigene Sätze mit derselben Satzstruktur wie Regeltexte – keine Buchtexte.
const doc = (...paras: string[]): DocNode[] => [{ type: 'doc', content: paras.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) }];

describe('Zauber auf höherem Grad (deutsch)', () => {
  it('Heilung mit gleichem Würfel je Grad', () => {
    const m = spellMechanics(
      doc(
        'Eine Kreatur, die du berührst, erhält 2W8 plus deinem Zauberwirken-Attributsmodifikator Trefferpunkte zurück.',
        'Verwenden von Zauberplätzen höheren Grades: Für jeden Zauberplatzgrad über dem 1. wird die Heilung um 2W8 Trefferpunkte erhöht.',
      ),
    );
    expect(m.effect).toEqual({ kind: 'heal', dice: '2W8', addMod: true, slotStep: 2, slotFrom: 1 });
    expect(m.upcastNote).toBeUndefined();
  });

  it('Schaden: 8W6 und 1W6 je Grad über dem 3.', () => {
    const m = spellMechanics(
      doc(
        'Ein Funke wächst zu einer Kugel. Jede Kreatur im Bereich legt einen Geschicklichkeitsrettungswurf ab und erleidet bei einem Misserfolg 8W6 Feuerschaden.',
        'Verwenden von Zauberplätzen höheren Grades: Für jeden Zauberplatzgrad über dem 3. wird der Schaden um 1W6 erhöht.',
      ),
    );
    expect(m).toMatchObject({ save: 'dex', effect: { kind: 'damage', dice: '8W6', damage: 'fire', slotStep: 1, slotFrom: 3 } });
    expect(m.effect?.cantripStep).toBeUndefined();
  });

  it('anderer Würfel oder mehr Ziele: keine Zahl, nur Hinweis', () => {
    const other = spellMechanics(
      doc('Du schleuderst einen Splitter: Fernkampf-Zauberangriff, bei einem Treffer 1W10 Stichschaden.', 'Verwenden von Zauberplätzen höheren Grades: Für jeden Zauberplatzgrad über dem 1. wird der Kälteschaden um 1W6 erhöht.'),
    );
    expect(other.effect?.slotStep).toBeUndefined();
    expect(other.upcastNote).toBe(true);
    const targets = spellMechanics(
      doc('Drei Funken treffen je 1W4+1 Energieschaden.', 'Verwenden von Zauberplätzen höheren Grades: Für jeden Zauberplatzgrad über dem 1. kannst du auf eine weitere Kreatur zielen.'),
    );
    expect(targets.effect).toMatchObject({ dice: '1W4+1' });
    expect(targets.effect?.slotStep).toBeUndefined();
    expect(targets.upcastNote).toBe(true);
    const none = spellMechanics(doc('Ein Licht schwebt neben dir.', 'Verwenden von Zauberplätzen höheren Grades: Für jeden Zauberplatzgrad über dem 2. hält das Licht eine Stunde länger.'));
    expect(none.effect).toBeUndefined();
    expect(none.upcastNote).toBe(true);
    expect(spellMechanics(doc('Ein Licht schwebt neben dir.')).upcastNote).toBeUndefined();
  });

  it('Schaden ohne Art und „…schaden in Höhe von“ (nur wenn sonst nichts passt)', () => {
    const orb = spellMechanics(doc('Bei einem Treffer erleidet das Ziel 3W8 Schaden der gewählten Art.', 'Verwenden von Zauberplätzen höheren Grades: Für jeden Zauberplatzgrad über dem 1. wird der Schaden um 1W8 erhöht.'));
    expect(orb.effect).toEqual({ kind: 'damage', dice: '3W8', slotStep: 1, slotFrom: 1 });
    const blade = spellMechanics(
      doc('Bei einem Treffer erleidet das Ziel Feuerschaden in Höhe von 3W6 plus deinem Zauberwirken-Attributsmodifikator.', 'Verwenden von Zauberplätzen höheren Grades: Für jeden Zauberplatzgrad über dem 2. wird der Schaden um 1W6 erhöht.'),
    );
    expect(blade.effect).toEqual({ kind: 'damage', dice: '3W6', damage: 'fire', addMod: true, slotStep: 1, slotFrom: 2 });
    expect(spellEffectText(blade.effect!, 2, 5, 3, 4)).toBe('5W6+3 Feuer');
  });

  it('ältere Fassung: „um 1W6 für jeden Grad über dem 2.“', () => {
    expect(slotStepOf('Auf höheren Graden: Wirkst du den Zauber mit einem höheren Platz, steigt der Schaden um 1W6 für jeden Grad über dem 2.', '4W6')).toEqual({ step: 1, from: 2 });
  });

  it('Zaubertrick: gleicher Würfel steigt, Würfelwechsel bleibt Text', () => {
    const m = spellMechanics(doc('Fernkampf-Zauberangriff; bei einem Treffer erleidet das Ziel 1W8 Kälteschaden.', 'Zaubertrick-Aufwertung: Der Schaden wird um jeweils 1W8 erhöht, wenn du die 5. (2W8), die 11. (3W8) und die 17. (4W8) Stufe erreichst.'));
    expect(m).toMatchObject({ attack: 'ranged', effect: { dice: '1W8', cantripStep: 1 } });
    expect(m.effect?.slotStep).toBeUndefined();
    expect(m.upcastNote).toBeUndefined();
    const swap = spellMechanics(doc('Dein Stock trifft mit 1W8 Wuchtschaden.', 'Zaubertrick-Aufwertung: Der Schadenswürfel ändert sich, wenn du die 5. (W10), die 11. (W12) und die 17. (2W6) Stufe erreichst.'));
    expect(swap.effect?.cantripStep).toBeUndefined();
    // Der Bogen kann den Wechsel nicht rechnen: Hinweis auf den Text.
    expect(swap.upcastNote).toBe(true);
  });
});

describe('Zauber auf höherem Grad (englisch eingefügt)', () => {
  it('Rettungswurf, Schaden und Schritt je Grad', () => {
    const m = spellMechanics(
      doc('A line of embers bursts out. Each creature in the line makes a Dexterity saving throw, taking 4d6 Fire damage on a failed save or half as much on a success.', 'Using a Higher-Level Spell Slot. The damage increases by 1d6 for each spell slot level above 2.'),
    );
    expect(m).toEqual({ save: 'dex', effect: { kind: 'damage', dice: '4W6', damage: 'fire', slotStep: 1, slotFrom: 2 } });
  });

  it('Heilung mit Modifikator', () => {
    const m = spellMechanics(doc('A creature you touch regains a number of Hit Points equal to 3d6 plus your spellcasting ability modifier.', 'At Higher Levels. The healing increases by 3d6 for each spell slot level above 1.'));
    expect(m.effect).toEqual({ kind: 'heal', dice: '3W6', addMod: true, slotStep: 3, slotFrom: 1 });
  });

  it('Zaubertrick mit Angriff und Aufwertung', () => {
    const m = spellMechanics(doc('Make a ranged spell attack against a creature. On a hit, the target takes 1d8 Cold damage.', 'Cantrip Upgrade. The damage increases by 1d8 when you reach levels 5 (2d8), 11 (3d8), and 17 (4d8).'));
    expect(m).toMatchObject({ attack: 'ranged', effect: { kind: 'damage', dice: '1W8', damage: 'cold', cantripStep: 1 } });
    const eff = m.effect!;
    expect([4, 5, 11, 17].map((lv) => spellEffectText(eff, 0, lv, 0))).toEqual(['1W8 Kälte', '2W8 Kälte', '3W8 Kälte', '4W8 Kälte']);
  });

  it('ohne Würfel: keine Wirkung; Nahkampf und andere Rettungswürfe', () => {
    expect(spellMechanics(doc('You whisper and a door opens.')).effect).toBeUndefined();
    expect(spellMechanics(doc('Make a melee spell attack. The target must succeed on a Wisdom saving throw.'))).toEqual({ attack: 'melee', save: 'wis' });
  });

  it('gemeinsamer Kopf für Einfüge-Import und Regelpaket', () => {
    for (const t of ['Using a Higher-Level Spell Slot. x', 'At Higher Levels. x', 'Cantrip Upgrade. x', 'Verwenden von Zauberplätzen höheren Grades: x', 'Zaubertrick-Aufwertung: x', 'Auf höheren Graden: x']) {
      expect(SPELL_UPGRADE_HEAD.test(t)).toBe(true);
    }
    expect(SPELL_UPGRADE_HEAD.test('Du wirkst auf höheren Graden mehr.')).toBe(false);
    expect(germanDice('takes 2d10 + 3')).toBe('takes 2W10 + 3');
    expect(cantripStepOf('Cantrip Upgrade. The damage increases by 1d10 when you reach levels 5, 11, and 17.', '1W10')).toBe(1);
  });
});

describe('Wiederbeleben in der Spieler-App', () => {
  it('slotStep, slotFrom und upcastNote bleiben, Kaputtes fällt weg', () => {
    const page = (spell: unknown): unknown => ({ id: 'z1', title: 'Glutlanze', icon: '', parentId: null, order: 0, area: 'spells', kindIds: [], rules: [], spell });
    const back = (spell: unknown): RulesPage['spell'] => reviveRulesIndex({ format: RULES_FORMAT, at: 0, pages: [page(spell)], chunks: [] })?.pages[0]?.spell;
    expect(back({ level: 2, classes: [], effect: { kind: 'damage', dice: '4W6', slotStep: 1, slotFrom: 2 }, upcastNote: true })).toMatchObject({ effect: { slotStep: 1, slotFrom: 2 }, upcastNote: true });
    const bad = back({ level: 2, classes: [], effect: { kind: 'damage', dice: '4W6', slotStep: -1, slotFrom: 12 }, upcastNote: 'ja' });
    expect(bad?.effect).toEqual({ kind: 'damage', dice: '4W6' });
    expect(bad?.upcastNote).toBeUndefined();
    // Altes Paket ohne die Felder: wie bisher.
    expect(back({ level: 1, classes: [], effect: { kind: 'heal', dice: '2W8', addMod: true } })?.effect).toEqual({ kind: 'heal', dice: '2W8', addMod: true });
  });
});
