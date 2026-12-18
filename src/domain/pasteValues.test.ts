/**
 * Einfüge-Import: Rettungswurf-SG und Werte aus der Klassentabelle – nur erfundene Namen und eigene Sätze in der
 * Satzstruktur gedruckter Regeln (kurze Regelformeln wie „DC equals 8 plus your Wisdom modifier and Proficiency Bonus“).
 */
import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import { inferRules } from './pasteRules';
import type { PasteBlock, PasteEntry, PastePart } from './pasteTypes';
import { columnRefs, parseSaveDc, resolveColumn } from './pasteValues';
import type { Effect } from './ruleBlocks';
import type { Levels } from './levels';
import type { Page } from './types';

const P = (text: string): PasteBlock => ({ type: 'p', c: [{ text }] });
const part = (name: string, level: number | null, ...texts: string[]): PastePart => ({ name, level, style: 'heading', blocks: texts.map(P) });
function entry(e: Partial<PasteEntry> & Pick<PasteEntry, 'kind' | 'title'>): PasteEntry {
  const parts = e.parts ?? [];
  const intro = e.intro ?? [];
  return { key: 'e0', kindSure: 'sure', lang: 'en', parentName: null, hints: [], blocks: [...intro, ...parts.flatMap((p) => p.blocks)], ...e, intro, parts };
}
const effectsOf = (inf: ReturnType<typeof inferRules>, i: number): Effect[] => inf.parts.find((p) => p.part === i)?.rule.rule.effects ?? [];

/** Erfundene Klasse mit Stufen-Block (Spalten wie im SRD: Kennung srd521-c-…, deutscher Name). */
function classPage(): Page {
  const levels: Levels = {
    title: 'Glutwächter',
    first: 1,
    last: 20,
    columns: [
      { id: 'srd521-c-rage-damage', name: 'Kampfrausch-Schaden', type: 'number', sign: true },
      { id: 'srd521-c-martial-arts', name: 'Kampfkünste', type: 'text' },
      { id: 'own-c-glut', name: 'Glutwürfel', type: 'text' },
    ],
    rows: [{ level: 1, cells: { 'srd521-c-rage-damage': 2, 'srd521-c-martial-arts': '1W6', 'own-c-glut': '1W4' } }],
  };
  const p = newPage({ id: 'k-ember', parentId: null, order: 0, now: 1, title: 'Glutwächter', area: 'rules' });
  return { ...p, content: { type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { kind: 'levels', id: 'k-ember-levels', levels } } }] } };
}

describe('Rettungswurf-SG im Text', () => {
  it('englisch: 8 plus Attribut und ÜB, Rettungswurf des Ziels davor', () => {
    const f = parseSaveDc('A soaked foe rolls a Constitution saving throw against DC 8 plus your Wisdom modifier and Proficiency Bonus, or it topples.');
    expect(f?.effect).toEqual({ t: 'saveDc', ability: 'wis', save: 'con' });
    expect(parseSaveDc('Your glyphs set a DC equal to 8 plus your Intelligence modifier and your Proficiency Bonus.')?.effect).toEqual({ t: 'saveDc', ability: 'int' });
  });

  it('englisch: Zauber-SG und Attribut des Talents', () => {
    expect(parseSaveDc('Each creature of your choice must make a Wisdom saving throw against your spell save DC.')?.effect).toEqual({ t: 'saveDc', ability: 'spell', save: 'wis' });
    const feat = parseSaveDc('The pushed foe makes a Strength saving throw (DC 8 plus the modifier of the score you increased by this feat, plus your Proficiency Bonus).');
    expect(feat).toMatchObject({ fromChoice: true, effect: { t: 'saveDc', save: 'str' } });
    const two = parseSaveDc('Ember hexes set their DC equal to 8 plus your Dexterity or Strength modifier (your choice) and Proficiency Bonus.');
    expect(two).toMatchObject({ effect: { ability: 'dex' }, alt: 'str' });
  });

  it('deutsch: SG 8 plus Modifikator plus ÜB, Zauberrettungswurf-SG – ein Bonus auf den SG zählt nicht', () => {
    expect(parseSaveDc('Jede Kreatur muss einen Weisheitsrettungswurf (SG 8 plus dein Stärkemodifikator plus dein Übungsbonus) ausführen.')?.effect).toEqual({ t: 'saveDc', ability: 'str', save: 'wis' });
    expect(parseSaveDc('Das Ziel muss einen Konstitutionsrettungswurf gegen deinen Zauberrettungswurf-SG bestehen.')?.effect).toEqual({ t: 'saveDc', ability: 'spell', save: 'con' });
    expect(parseSaveDc('Solange es wirkt, wird dein Zauberrettungswurf-SG um 1 erhöht.')).toBeNull();
    expect(parseSaveDc('Du musst einen SG-15-Intelligenzwurf bestehen.')).toBeNull();
  });
});

describe('Verweise auf Spalten der Klassentabelle', () => {
  it('„shown in the … column“, „your … die/bonus“, deutsch „Spalte „…““ und „deinem …-Würfel“', () => {
    expect(columnRefs('The extra damage equals the amount shown in the Ember Die column of the Warden table.').map((r) => r.name)).toEqual(['Ember Die']);
    expect(columnRefs('Roll a number of d6s equal to your Rage Damage bonus.')).toMatchObject([{ name: 'Rage Damage', explicit: false, die: 6 }]);
    expect(columnRefs('Würfle mit deinem Kampfkünste-Würfel.').map((r) => r.name)).toEqual(['Kampfkünste-Würfel']);
    expect(columnRefs('Wie in der Spalte „Glutwürfel“ der Tabelle aufgeführt.').map((r) => r.name)).toEqual(['Glutwürfel']);
    // Anzahlen (vorbereitete Zauber, Übungsbonus) sind keine Werte der Karte.
    expect(columnRefs('as shown in the Prepared Spells column of the table. Add your Proficiency Bonus.')).toEqual([]);
  });

  it('Auflösung: Name einer Spalte der Kampagne, sonst SRD-Name', () => {
    const known = [{ id: 'own-c-glut', name: 'Glutwürfel' }, { id: 'srd521-c-martial-arts', name: 'Kampfkünste' }];
    expect(resolveColumn('Glutwürfel', known)).toEqual({ id: 'own-c-glut', name: 'Glutwürfel' });
    expect(resolveColumn('Martial Arts', known)).toEqual({ id: 'srd521-c-martial-arts', name: 'Kampfkünste' });
    expect(resolveColumn('Rage Damage', [])).toEqual({ id: 'srd521-c-rage-damage', name: 'Kampfrausch-Schaden' });
    expect(resolveColumn('Superiority Die', known)).toBeNull();
  });
});

describe('inferRules: Unterklasse mit SG und Spaltenwerten', () => {
  const sub = entry({
    kind: 'subclass',
    title: 'Pfad der Glutwacht',
    parentName: 'Glutwächter',
    parts: [
      part('Cinder Lash', 3, 'As a Bonus Action, you lash a creature within 10 feet. The target must succeed on a Dexterity saving throw (DC 8 plus your Constitution modifier and Proficiency Bonus) or take Fire damage equal to a roll of your Martial Arts die.'),
      part('Ashen Ward', 6, 'When a blow lands on you, you gain Temporary Hit Points; for them you roll a number of d6s equal to your Rage Damage bonus.'),
      part('Ember Count', 10, 'The bonus equals the amount shown in the Starfall Column column of the Warden table.'),
    ],
  });

  it('SG an der Aktion, Spalten aus der Kampagne bzw. dem SRD', () => {
    const inf = inferRules(sub, [classPage()]);
    expect(effectsOf(inf, 0)).toEqual(expect.arrayContaining([{ t: 'action', activation: 'bonus' }, { t: 'saveDc', ability: 'con', save: 'dex' }, { t: 'columnValue', column: 'srd521-c-martial-arts', label: 'Kampfkünste' }]));
    expect(effectsOf(inf, 1)).toEqual([{ t: 'columnValue', column: 'srd521-c-rage-damage', label: 'Kampfrausch-Schaden', die: 6 }]);
    // Ausdrücklich genannte, aber unbekannte Spalte: nur ein Hinweis.
    expect(effectsOf(inf, 2).some((e) => e.t === 'columnValue')).toBe(false);
    expect(inf.hints.some((h) => h.text.includes('Spalte „Starfall Column“'))).toBe(true);
  });
});

describe('inferRules: Talent mit SG aus dem erhöhten Attribut', () => {
  it('Attribut aus der Attributs-Wahl des Talents', () => {
    const feat = entry({
      kind: 'feat',
      title: 'Glimmer Push',
      intro: [P('General Feat (Prerequisite: Level 4+)')],
      parts: [
        part('Ability Score Increase', null, 'Increase your Charisma, Intelligence, or Wisdom score by 1, up to a maximum of 20.'),
        part('Glimmer Shove', null, 'As a Bonus Action, you nudge a foe with light. That foe makes a Strength saving throw (DC 8 plus the modifier of the score you increased by this feat, plus your Proficiency Bonus) or slides 5 feet away.'),
      ],
    });
    const rule = inferRules(feat).head?.rule;
    const pick = rule?.choices.find((c) => c.from.from === 'abilities');
    expect(pick).toBeTruthy();
    expect(rule?.effects).toContainEqual({ t: 'saveDc', abilityChoice: pick?.id, save: 'str' });
  });
});
