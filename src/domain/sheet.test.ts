import { describe, expect, it } from 'vitest';
import { mergeEntries, P, type CharEntries, type Json } from './charDoc';
import type { CharacterFieldSet } from './playerProtocol';
import type { SrdStructure } from './srdFormat';
import { srdFieldId } from './srdFormat';
import { srdStatField } from './srdImport';
import {
  addItemChanges,
  coinChanges,
  damageChanges,
  deathChanges,
  findField,
  healChanges,
  hpSetChanges,
  identityLine,
  inspirationChanges,
  itemChanges,
  parseAmount,
  profChanges,
  removeItemChanges,
  sheetModel,
  stampChanges,
  tempHpChanges,
  textChanges,
  valueChanges,
  type CharChanges,
} from './sheet';
import type { StatField } from './stats';

const structure = Object.values(import.meta.glob('../../content/srd-5.2.1/de/structure.json', { eager: true, import: 'default' }))[0] as SrdStructure;
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character');
if (!spec) throw new Error('Feldliste Spielerfigur fehlt');
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const id = srdFieldId;

let t = 0;
/** Änderungen nacheinander anwenden (jede mit einem späteren Stempel) – wie Bogen und Gastgeber zusammen. */
function apply(e: CharEntries, changes: CharChanges): CharEntries {
  return mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
}
const start = (values: Record<string, Json> = {}): CharEntries => {
  let e: CharEntries = apply({}, { [P.name]: 'Tamsin Rook' });
  for (const [k, v] of Object.entries(values)) e = apply(e, { [P.value(id(k))]: v });
  return e;
};

describe('Feldliste „Spielerfigur“ im Bogen', () => {
  it('rechnet Modifikatoren, ÜB, Rettungswürfe, Fertigkeiten und passive Wahrnehmung über die Rechnungen', () => {
    const m = sheetModel(SET, start({ level: 5, wis: 14, dex: 16, 'wis-save-prof': 1, 'skill-perception-prof': 1, 'skill-stealth-prof': 2 }));
    expect(m.singles.pb?.text).toBe('+3');
    expect(m.singles.level?.text).toBe('5');
    const wis = m.abilities.find((a) => a.key === 'wis')!;
    expect(wis.score?.text).toBe('14');
    expect(wis.mod?.text).toBe('+2');
    expect(wis.save?.text).toBe('+5');
    expect(wis.saveProf?.level).toBe(1);
    expect(m.skills.find((s) => s.key === 'perception')?.value?.text).toBe('+5');
    expect(m.skills.find((s) => s.key === 'stealth')?.value?.text).toBe('+9');
    expect(m.skills.find((s) => s.key === 'stealth')?.prof).toMatchObject({ level: 2, max: 2 });
    expect(m.singles.passive?.text).toBe('15');
    expect(m.singles.initiative?.text).toBe('+3');
    expect(m.skills).toHaveLength(18);
    expect(m.skills.map((s) => s.name)).toEqual([...m.skills.map((s) => s.name)].sort((a, b) => a.localeCompare(b, 'de')));
    expect(m.skills.find((s) => s.key === 'arcana')?.ability).toBe('Int');
  });

  it('kennt die neuen Felder EP, Sprachen, Übungen und lässt nichts übrig', () => {
    const m = sheetModel(SET, start({ languages: 'Gemeinsprache, Zwergisch' }));
    expect(m.singles.languages?.text).toBe('Gemeinsprache, Zwergisch');
    expect(m.singles.xp?.field.id).toBe(id('xp'));
    expect(m.singles.proficiencies?.field.id).toBe(id('proficiencies'));
    // Größe und Trefferpunktewürfel sind Einzelwerte; alles andere hat seinen Platz – nichts landet unter „Weitere“.
    expect(m.rest.map((c) => c.field.name)).toEqual([]);
    expect(m.hints).toEqual([]);
  });

  it('zeigt unbekannte Felder unter „Weitere Werte“ und findet umbenannte über die Kennung', () => {
    const fields: StatField[] = SET.fields.map((f) => (f.id === id('str') ? { ...f, name: 'Stärke' } : f));
    const own: CharacterFieldSet = { ...SET, fields: [...fields, { id: 'eigen1', name: 'Glück', type: 'number' }] };
    const m = sheetModel(own, start({ str: 15 }));
    expect(m.abilities[0]?.score?.text).toBe('15');
    expect(m.rest.map((c) => c.field.name)).toEqual(['Glück']);
  });

  it('findet Felder einer eigenen Feldliste über den Namen', () => {
    const fields: StatField[] = [
      { id: 'a', name: 'stufe', type: 'number' },
      { id: 'b', name: 'Rüstungsklasse', type: 'number' },
    ];
    expect(findField(fields, 'level', ['Stufe'])?.id).toBe('a');
    expect(findField(fields, 'ac', ['RK', 'Rüstungsklasse'])?.id).toBe('b');
    expect(findField(fields, 'speed', ['Bewegungsrate'])).toBeNull();
  });

  it('ohne Feldliste: Kopf, Inventar und Notizen bleiben, Werte fehlen', () => {
    const m = sheetModel(null, start());
    expect(m.noFieldSet).toBe(true);
    expect(m.view.name).toBe('Tamsin Rook');
    expect(m.abilities.every((a) => a.score === null)).toBe(true);
    expect(m.hp).toBeNull();
  });

  it('zeigt Rechnungshinweise ruhig statt zu blockieren', () => {
    const m = sheetModel(SET, start({ dex: 'flink' }));
    expect(m.abilities.find((a) => a.key === 'dex')?.mod?.text).toBe('');
    expect(m.hints.some((h) => h.includes('keine Zahl'))).toBe(true);
  });
});

describe('Eingaben werden zu Änderungen', () => {
  it('ein Wert wird Zahl, leer löscht, unverändert ergibt nichts', () => {
    const e = start({ str: 12 });
    const str = SET.fields.find((f) => f.id === id('str'))!;
    expect(valueChanges(SET, e, str, '15')).toEqual({ [P.value(id('str'))]: 15 });
    expect(valueChanges(SET, e, str, '')).toEqual({ [P.value(id('str'))]: null });
    expect(valueChanges(SET, e, str, '12')).toEqual({});
    const speed = SET.fields.find((f) => f.id === id('speed'))!;
    expect(valueChanges(SET, e, speed, '9 m')).toEqual({ [P.value(id('speed'))]: '9 m' });
  });

  it('Rechnungen bekommen nie einen Wert', () => {
    const mod = SET.fields.find((f) => f.id === id('str-mod'))!;
    expect(valueChanges(SET, start(), mod, '5')).toEqual({});
  });

  it('eine Zahl gleich ihrer Vorgabe-Rechnung wird nicht gespeichert (dropDerived)', () => {
    const own: CharacterFieldSet = {
      title: 'Eigene',
      fields: [
        { id: 'g', name: 'Ges', type: 'number' },
        { id: 'i', name: 'Init', type: 'number', auto: 'Ges' },
      ],
      layout: null,
    };
    const e = apply({}, { [P.value('g')]: 3 });
    expect(valueChanges(own, e, own.fields[1]!, '3')).toEqual({});
    expect(valueChanges(own, e, own.fields[1]!, '5')).toEqual({ [P.value('i')]: 5 });
  });

  it('Übung schaltet 0 → 1 → 2 → 0 und speichert die Vorgabe nicht', () => {
    let e = start();
    const level = () => sheetModel(SET, e).skills.find((s) => s.key === 'stealth')!.prof!;
    expect(level().level).toBe(0);
    e = apply(e, profChanges(level()));
    expect(level().level).toBe(1);
    e = apply(e, profChanges(level()));
    expect(level().level).toBe(2);
    expect(profChanges(level())).toEqual({ [P.value(id('skill-stealth-prof'))]: null });
    const save = sheetModel(SET, e).abilities[0]!.saveProf!;
    expect(save.max).toBe(1);
    expect(profChanges({ ...save, level: 1 })).toEqual({ [P.value(id('str-save-prof'))]: null });
  });
});

describe('Trefferpunkte', () => {
  const hpOf = (e: CharEntries) => sheetModel(SET, e).hp!;

  it('ohne Wert fragt der Bogen nach den höchsten TP; eine Zahl setzt beides', () => {
    let e = start();
    expect(hpOf(e)).toMatchObject({ set: false });
    e = apply(e, hpSetChanges(hpOf(e), { max: 24 }));
    expect(hpOf(e)).toMatchObject({ set: true, cur: 24, max: 24 });
    e = apply(e, hpSetChanges(hpOf(e), { cur: 10 }));
    e = apply(e, hpSetChanges(hpOf(e), { max: 30 }));
    expect(hpOf(e)).toMatchObject({ cur: 10, max: 30 });
    e = apply(e, hpSetChanges(hpOf(e), { max: 8 }));
    expect(hpOf(e)).toMatchObject({ cur: 8, max: 8 });
    expect(hpSetChanges(hpOf(e), { max: 8 })).toEqual({});
  });

  it('Schaden nimmt zuerst die temporären TP und geht nicht unter 0', () => {
    let e = start({ hp: { cur: 20, max: 20 } });
    e = apply(e, tempHpChanges(5));
    expect(hpOf(e).temp).toBe(5);
    e = apply(e, damageChanges(hpOf(e), 3));
    expect(hpOf(e)).toMatchObject({ cur: 20, temp: 2 });
    e = apply(e, damageChanges(hpOf(e), 7));
    expect(hpOf(e)).toMatchObject({ cur: 15, temp: 0 });
    expect(e[P.state('tempHp')]?.v).toBeNull();
    e = apply(e, damageChanges(hpOf(e), 99));
    expect(hpOf(e).cur).toBe(0);
    expect(damageChanges(hpOf(e), 0)).toEqual({});
  });

  it('Heilung bis zum Höchsten; wer von 0 aufsteht, verliert die Todesrettungswürfe', () => {
    let e = start({ hp: { cur: 0, max: 12 } });
    e = apply(e, deathChanges('ok', 2));
    e = apply(e, deathChanges('fail', 1));
    expect(sheetModel(SET, e)).toMatchObject({ deathOk: 2, deathFail: 1 });
    const m = sheetModel(SET, e);
    e = apply(e, healChanges(m.hp!, 50, { ok: m.deathOk, fail: m.deathFail }));
    expect(sheetModel(SET, e)).toMatchObject({ deathOk: 0, deathFail: 0, hp: { cur: 12 } });
    expect(healChanges(hpOf(e), 5)).toEqual({});
    expect(deathChanges('fail', 9)).toEqual({ [P.state('deathFail')]: 3 });
  });

  it('temporäre TP 0 löscht sie', () => {
    expect(tempHpChanges(0)).toEqual({ [P.state('tempHp')]: null });
  });
});

describe('Laufendes und Inventar', () => {
  it('Inspiration, Münzen', () => {
    let e = start();
    e = apply(e, inspirationChanges(true));
    e = apply(e, coinChanges('gp', '25'));
    let m = sheetModel(SET, e);
    expect(m.inspiration).toBe(true);
    expect(m.coins.find((c) => c.key === 'gp')?.amount).toBe(25);
    expect(coinChanges('gp', 'viel')).toEqual({});
    e = apply(e, coinChanges('gp', ''));
    e = apply(e, inspirationChanges(false));
    m = sheetModel(SET, e);
    expect(m.coins.every((c) => c.amount === 0)).toBe(true);
    expect(m.inspiration).toBe(false);
  });

  it('Gegenstand anlegen, ändern, entfernen', () => {
    let e = start();
    expect(addItemChanges('x/1', 'Seil')).toEqual({});
    expect(addItemChanges('i1', '   ')).toEqual({});
    e = apply(e, addItemChanges('i1', 'Seil (15 m)'));
    e = apply(e, addItemChanges('i2', 'Fackel', 5));
    e = apply(e, itemChanges('i2', { qty: 4, equipped: true }));
    let inv = sheetModel(SET, e).inventory;
    expect(inv.map((i) => [i.name, i.qty, i.equipped])).toEqual([
      ['Seil (15 m)', 1, false],
      ['Fackel', 4, true],
    ]);
    e = apply(e, itemChanges('i2', { equipped: false, name: '  ' }));
    expect(sheetModel(SET, e).inventory[1]).toMatchObject({ name: 'Fackel', equipped: false });
    e = apply(e, removeItemChanges(e, 'i1'));
    inv = sheetModel(SET, e).inventory;
    expect(inv.map((i) => i.id)).toEqual(['i2']);
    expect(removeItemChanges(e, 'i1')).toEqual({});
  });

  it('liest Mengen nur als ganze Zahl ab 0', () => {
    expect(parseAmount(' 7 ')).toBe(7);
    expect(parseAmount('-2')).toBeNull();
    expect(parseAmount('1,5')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });

  it('stempelt ein Bündel mit einem Stempel', () => {
    const s = { at: 5, n: 1, by: 'g1' };
    expect(stampChanges({ a: 1, b: null }, s)).toEqual({ a: { v: 1, s }, b: { v: null, s } });
  });
});

describe('Kopfzeile, Merkmale, Hintergrund und Sinne', () => {
  it('speichert freie Texte unter st/ und löscht sie, wenn sie leer werden', () => {
    let e = apply(start(), textChanges('class', 'Kämpfer'));
    e = apply(e, textChanges('species', 'Zwerg'));
    e = apply(e, textChanges('backstory', 'Zeile eins\nZeile zwei  '));
    const m = sheetModel(SET, e);
    expect(m.texts).toMatchObject({ class: 'Kämpfer', species: 'Zwerg', backstory: 'Zeile eins\nZeile zwei' });
    expect(identityLine(m.texts)).toBe('Zwerg · Kämpfer');
    expect(textChanges('class', '   ')).toEqual({ [P.state('class')]: null });
  });

  it('rechnet passive Werte wie im Buch (10 + Fertigkeit)', () => {
    const m = sheetModel(SET, start({ level: 1, wis: 14, int: 8, 'skill-insight-prof': 1 }));
    const by = Object.fromEntries(m.senses.map((x) => [x.key, x.text]));
    expect(by).toEqual({ perception: '12', insight: '14', investigation: '9' });
  });
});
