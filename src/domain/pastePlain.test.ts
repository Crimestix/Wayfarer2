import { msLimit } from './testLimit';
import { describe, expect, it } from 'vitest';
import { DE_PDF_ITEM, DE_PDF_SPELL, DE_PLAIN_LORE, EN_PDF_CLASS } from './__fixtures__/pasteSamples';
import {
  featureHeading, healPdfLines, isItemTypeLine, isSpellLevelLine, knownHeaderLabel, plainLead, plainToBlocks,
} from './pastePlain';
import type { PasteBlock, PasteInline } from './pasteTypes';

// Alle Texte erfunden (eigene Welt); nur der Aufbau ähnelt Text, der aus einem PDF kopiert wurde.

const text = (c: readonly PasteInline[]): string => c.map((x) => x.text).join('');
const show = (b: PasteBlock): string => {
  if (b.type === 'h') return `h${b.level}:${text(b.c)}`;
  if (b.type === 'p') return text(b.c);
  if (b.type === 'table') return `table:${b.rows.length}`;
  return `${b.type}:${b.items.length}`;
};
const parse = (raw: string, lang: 'en' | 'de' = 'de'): { blocks: PasteBlock[]; codes: string[] } => {
  const healed = healPdfLines(raw, lang);
  const parsed = plainToBlocks(healed.lines, lang);
  return { blocks: parsed.blocks, codes: [...healed.hints, ...parsed.hints].map((h) => h.code) };
};

describe('Zeilenmuster', () => {
  it('Grad-Zeilen von Zaubern (en/de)', () => {
    for (const t of [
      'Level 2 Divination (Bard, Wizard)', 'Evocation Cantrip (Druid, Sorcerer)', '3rd-level necromancy',
      'Erkenntnismagie des 2. Grades (Barde, Magier)', 'Hervorrufung-Zaubertrick', 'Zaubertrick der Hervorrufung',
      '1. Grad, Bannmagie',
    ]) expect(isSpellLevelLine(t), t).toBe(true);
    for (const t of ['Level 2: Shade Step', 'Level 2 of the tower', 'Divination is old.']) expect(isSpellLevelLine(t), t).toBe(false);
  });

  it('Art-Zeilen von Gegenständen', () => {
    expect(isItemTypeLine('Wondrous Item, Rare (Requires Attunement by a Bard or Cleric)')).toBe(true);
    expect(isItemTypeLine('Weapon (Glaive), very rare')).toBe(true);
    expect(isItemTypeLine('Wundersamer Gegenstand, ungewöhnlich (erfordert Einstimmung)')).toBe(true);
    expect(isItemTypeLine('Ring, selten')).toBe(true);
    expect(isItemTypeLine('Ring, rarely seen in Varn')).toBe(false);
    expect(isItemTypeLine('Waffenrock und Stiefel')).toBe(false);
  });

  it('Merkmal-Überschriften liefern Stufe und Namen ohne Vorsatz', () => {
    expect(featureHeading('Level 3: Kindled Fury')).toEqual({ level: 3, name: 'Kindled Fury' });
    expect(featureHeading('Stufe 14: Herz des Scheiterhaufens')).toEqual({ level: 14, name: 'Herz des Scheiterhaufens' });
    expect(featureHeading('6. Stufe: Herdwacht')).toEqual({ level: 6, name: 'Herdwacht' });
    expect(featureHeading('3rd-Level Feature')).toEqual({ level: 3, name: 'Feature' });
    expect(featureHeading('Level 2 Divination')).toBeNull();
    expect(featureHeading('Kindled Fury')).toBeNull();
  });

  it('Kopfzeilen-Etiketten und fetter Anfang ohne Fettdruck', () => {
    expect(knownHeaderLabel('Casting Time: Action')).toBe('Casting Time');
    expect(knownHeaderLabel('Zeitaufwand: Aktion oder Ritual')).toBe('Zeitaufwand');
    expect(knownHeaderLabel('Tagebuch: Seite drei')).toBeNull();
    expect(plainLead('Dunkelsicht. Du hast Dunkelsicht.')).toEqual({ name: 'Dunkelsicht', rest: 'Du hast Dunkelsicht.' });
    expect(plainLead('Rest of the Moor. A quiet place.')).toEqual({ name: 'Rest of the Moor', rest: 'A quiet place.' });
    expect(plainLead('You can. Then you go.')).toBeNull();
    expect(plainLead('Niemand weiß, wer sie bezahlt. Noch nicht.')).toBeNull();
  });
});

describe('healPdfLines', () => {
  it('A6: Trennungen geheilt, Bindewörter und einmalige Zeilen bleiben', () => {
    const { lines, hints } = healPdfLines(DE_PDF_SPELL, 'de');
    const all = lines.join('\n');
    expect(all).toContain('nächsten verborgenen Tür');
    expect(all).toContain('M (ein Kerzenstummel)');
    expect(all).toContain('in Feuer- und Eisfarben, solange');
    expect(lines).toContain('Elaris-Kompendium 213'); // nur einmal → keine Fußzeile, bleibt
    expect(hints).toEqual([]);
  });

  it('A7: gleiche Fußzeile mit Seitenzahl fällt weg (Hinweis), Fließtext bleibt beisammen', () => {
    const { lines, hints } = healPdfLines(EN_PDF_CLASS, 'en');
    expect(lines.some((l) => l.includes('Elaris Compendium'))).toBe(false);
    expect(hints).toEqual([{ code: 'pdf-cleaned', text: 'Kopf- oder Fußzeile „Elaris Compendium“ entfernt (2-mal).' }]);
    expect(lines).toContain('Level 1: Wick Sense');
    expect(lines[lines.length - 1]).toBe('or Darkness.');
  });

  it('A8: wiederholte Kopfzeile ohne Seitenzahl, „Heimlich-⏎keit“', () => {
    const { lines, hints } = healPdfLines(DE_PDF_ITEM, 'de');
    expect(lines[0]).toBe('Mantel der Nebelfähre');
    expect(lines.join(' ')).toContain('Geschicklichkeit (Heimlichkeit), wenn du');
    expect(lines.some((l) => l === 'Elaris-Kompendium')).toBe(false);
    expect(hints.map((h) => h.code)).toEqual(['pdf-cleaned']);
  });

  it('groß beginnende Fortsetzung behält den Strich, englische Bindewörter', () => {
    expect(healPdfLines('Die Straße führt Nord-\nSüd durch Varn.', 'de').lines).toEqual(['Die Straße führt Nord-Süd durch Varn.']);
    expect(healPdfLines('The coal deals fire-\nand cold damage. The lan-\ntern hums.', 'en').lines).toEqual([
      'The coal deals fire- and cold damage. The lantern hums.',
    ]);
    // Deutsches Bindewort im englischen Text gilt nicht: „Feuer-⏎und“ hier zusammen.
    expect(healPdfLines('Feuer-\nund', 'en').lines).toEqual(['Feuerund']);
  });

  it('Seitenzahlen allein auf der Zeile, auch „Seite 4“ und „– 5 –“', () => {
    const { lines, hints } = healPdfLines('Erster Absatz.\n12\n\nZweiter Absatz.\nSeite 4\n– 5 –\nDritter.', 'de');
    expect(lines).toEqual(['Erster Absatz.', '', 'Zweiter Absatz.', 'Dritter.']);
    expect(hints).toEqual([{ code: 'pdf-cleaned', text: '3 Seitenzahlen entfernt.' }]);
  });

  it('Seitenwechsel mitten im Satz: Leerzeilen um die Fußzeile verschwinden', () => {
    const raw = 'The ferryman waits by the\n\nGreywater Almanac 7\n\nriver and hums.\n\nGreywater Almanac 8\n\nA new paragraph.';
    const { lines } = healPdfLines(raw, 'en');
    expect(lines).toEqual(['The ferryman waits by the', 'river and hums.', '', 'A new paragraph.']);
  });

  it('Kopfzeile mit Seitenzahl vorn, Trennung über den Seitenwechsel', () => {
    const raw = 'Der Fährmann wartet am Schilf-\n41 Grauwasser-Almanach\nufer.\n42 Grauwasser-Almanach\nEnde.';
    expect(healPdfLines(raw, 'de').lines).toEqual(['Der Fährmann wartet am Schilfufer.', 'Ende.']);
  });

  it('wiederholte Sätze mit Satzende und Tabellenzeilen gelten nie als Fußzeile', () => {
    const raw = 'Einmal pro Langer Rast.\nText.\nEinmal pro Langer Rast.\n1    +2    Glanz\n1    +2    Glanz';
    const { lines, hints } = healPdfLines(raw, 'de');
    expect(lines).toEqual(['Einmal pro Langer Rast.', 'Text.', 'Einmal pro Langer Rast.', '1    +2    Glanz', '1    +2    Glanz']);
    expect(hints).toEqual([]);
  });

  it('Kopfzeilen der Einträge sind keine Fußzeilen, auch wenn sie sich wiederholen', () => {
    const raw = [
      'Glimmerfunke', 'Evocation Cantrip (Wizard)', 'Casting Time: Action', 'Range: 60 feet', 'Components: V, S', 'Duration: Instantaneous',
      'A mote of light pops.', '', 'Nebelfaden', 'Evocation Cantrip (Wizard)', 'Casting Time: Action', 'Range: 60 feet', 'Components: V, S',
      'Duration: Instantaneous', 'A grey thread drifts.',
    ].join('\n');
    const { lines, hints } = healPdfLines(raw, 'en');
    expect(lines.filter((l) => l === 'Range: 60 feet')).toHaveLength(2);
    expect(lines.filter((l) => l === 'Evocation Cantrip (Wizard)')).toHaveLength(2);
    expect(hints).toEqual([]);
    const de = healPdfLines('Funkenregen\n1. Grad, Hervorrufung\nZeitaufwand: Aktion\nText.\n\nNebelsiegel\n1. Grad, Hervorrufung\nZeitaufwand: Aktion\nText.', 'de');
    expect(de.lines.filter((l) => l === '1. Grad, Hervorrufung')).toHaveLength(2);
    expect(de.hints).toEqual([]);
  });

  it('wiederholte kurze Zeile ohne Seitenwechsel daneben bleibt stehen', () => {
    const raw = 'Die Fährleute\nSie rudern.\n\nBonus Proficiencies\nYou gain one.\n\nBonus Proficiencies\nYou gain two.\nEnde.';
    const { lines, hints } = healPdfLines(raw, 'de');
    expect(lines.filter((l) => l === 'Bonus Proficiencies')).toHaveLength(2);
    expect(hints).toEqual([]);
  });

  it('Kopfzeile ohne Zahl neben einer Seitenzahl oder einem Seitenvorschub fällt weg', () => {
    const raw = 'Der Fährmann wartet am Ufer.\n17\nGrauwasser-Almanach\nEr singt.\fGrauwasser-Almanach\nEnde.';
    const { lines, hints } = healPdfLines(raw, 'de');
    expect(lines).toEqual(['Der Fährmann wartet am Ufer.', 'Er singt.', '', 'Ende.']);
    expect(hints.map((h) => h.text)).toEqual(['Kopf- oder Fußzeile „Grauwasser-Almanach“ entfernt (2-mal).', 'Eine Seitenzahl entfernt.']);
  });

  it('Zahlen in Tabellenzellen (je Zelle eine Zeile) sind keine Seitenzahlen', () => {
    const { lines, hints } = healPdfLines('Funkenrad\nWondrous Item, rare\nCharges\n3\nWeight\n2\nThe wheel spins.', 'en');
    expect(lines).toEqual(['Funkenrad', 'Wondrous Item, rare', 'Charges', '3', 'Weight', '2', 'The wheel spins.']);
    expect(hints).toEqual([]);
    // Am Ende des Texts nach einer Zelle ebenso.
    expect(healPdfLines('Ladungen\n50', 'de').lines).toEqual(['Ladungen', '50']);
  });

  it('CRLF, Tabs werden Spalten, weiche Trennzeichen weg', () => {
    expect(healPdfLines('A\tB\r\nC­D\r\n', 'de').lines).toEqual(['A    B', 'CD']);
  });
});

describe('plainToBlocks', () => {
  it('A9: Spalten-Tabelle mit Kopf und Hinweis; Schlüssel-Wert-Tabelle ohne Kopf', () => {
    const { blocks, codes } = parse(EN_PDF_CLASS, 'en');
    const tables = blocks.filter((b): b is Extract<PasteBlock, { type: 'table' }> => b.type === 'table');
    expect(tables).toHaveLength(2);
    const [traits, levels] = tables;
    expect(traits?.head).toBeNull();
    expect(traits?.rows[1]).toEqual([[{ text: 'Hit Point Die' }], [{ text: 'D8 per Lanternkeeper level' }]]);
    expect(levels?.head?.map(text)).toEqual(['Level', 'Proficiency Bonus', 'Class Features', 'Glimmers']);
    expect(levels?.rows.map((r) => r.map(text))).toEqual([
      ['1', '+2', 'Wick Sense, Spellcasting', '2'],
      ['2', '+2', 'Shade Step', '2'],
      ['3', '+2', 'Lanternkeeper Subclass', '3'],
    ]);
    expect(codes.filter((c) => c === 'table-unsure')).toHaveLength(2);
  });

  it('A9: dieselben Zeilen mit einfachen Leerzeichen → Absätze + Hinweis', () => {
    const lines = ['Level Proficiency Bonus Class Features Glimmers', '1 +2 Wick Sense, Spellcasting 2', '2 +2 Shade Step 2', '3 +2 Lanternkeeper Subclass 3'];
    const { blocks, hints } = plainToBlocks(lines, 'en');
    expect(blocks.map(show)).toEqual(lines);
    expect(hints).toEqual([{ code: 'table-unsure', text: 'Tabelle nicht erkannt – als Text übernommen.', at: lines[0] }]);
  });

  it('Spalten ungleich → je Zeile ein Absatz + Hinweis', () => {
    const { blocks, hints } = plainToBlocks(['Stufe    Glanz    Funken', '1    2', '2    3    4'], 'de');
    expect(blocks.map(show)).toEqual(['Stufe Glanz Funken', '1 2', '2 3 4']);
    expect(hints.map((h) => h.code)).toEqual(['table-unsure']);
  });

  it('A10: Kopfzeilen bleiben eigene Absätze mit fettem Etikett, auch ohne Satzende', () => {
    const { blocks } = parse(DE_PDF_SPELL);
    expect(blocks[0]).toEqual({ type: 'h', level: 1, c: [{ text: 'Laterne der stillen Pfade' }] });
    expect(blocks[1]).toEqual({ type: 'p', c: [{ text: 'Erkenntnismagie des 2. Grades (Barde, Magier)' }] });
    expect(blocks[2]).toEqual({ type: 'p', c: [{ text: 'Zeitaufwand:', b: true }, { text: ' Aktion oder Ritual' }] });
    expect(blocks.map(show)).toEqual([
      'h1:Laterne der stillen Pfade',
      'Erkenntnismagie des 2. Grades (Barde, Magier)',
      'Zeitaufwand: Aktion oder Ritual',
      'Reichweite: Selbst',
      'Komponenten: V, G, M (ein Kerzenstummel)',
      'Wirkungsdauer: Konzentration, bis zu 1 Stunde',
      'Eine blasse Laterne aus Licht schwebt neben dir und neigt sich zur nächsten verborgenen Tür im Umkreis von 18 Metern. Sie leuchtet in Feuer- und Eisfarben, solange du dich konzentrierst.',
      'Auf höheren Graden: Die Reichweite steigt für jeden Grad über 2 um 9 Meter.',
      'Elaris-Kompendium 213',
    ]);
  });

  it('Kopfzeile, deren Wert umbricht, bleibt ein Absatz', () => {
    const { blocks } = plainToBlocks(['Components: V, S, M (a sprig of', 'river reed)', 'Duration: 1 hour'], 'en');
    expect(blocks.map(show)).toEqual(['Components: V, S, M (a sprig of river reed)', 'Duration: 1 hour']);
  });

  it('A11: Merkmal-Überschriften werden h3, Titel h1, „a number of⏎times“ ein Absatz', () => {
    const { blocks, codes } = parse(EN_PDF_CLASS, 'en');
    expect(blocks.map(show)).toEqual([
      'h1:Lanternkeeper',
      'h2:Core Lanternkeeper Traits',
      'table:6',
      'table:3',
      'h3:Level 1: Wick Sense',
      'You can sense candles, lamps, and fires within 30 feet of you. This works a number of times equal to your Wisdom modifier (minimum of once), regaining every spent use after a Long Rest.',
      'h3:Level 2: Shade Step',
      'As a Bonus Action, you teleport up to 15 feet to an unoccupied space you can see that is in Dim Light or Darkness.',
    ]);
    expect(codes).toContain('heading-unsure');
  });

  it('A13: Folgezeile mit Satzende ist keine Überschrift', () => {
    expect(parse(DE_PLAIN_LORE).blocks).toEqual([
      { type: 'h', level: 1, c: [{ text: 'Die Brückenwächter von Varn' }] },
      { type: 'p', c: [{ text: 'Seit dem dritten Winter nach dem Bruch bewachen die Brückenwächter die alte Steinbrücke. Niemand weiß, wer sie bezahlt.' }] },
    ]);
  });

  it('geratene Überschriften (Ebene 2) mit Hinweis, nur wenn danach noch Text kommt', () => {
    const { blocks, hints } = plainToBlocks(['Der Grauwasser-Hafen', 'Am Hafen riecht es nach Teer.', 'Die Fischer', 'Sie fahren vor Sonnenaufgang hinaus.', '', 'Ende der Notizen'], 'de');
    expect(blocks.map(show)).toEqual([
      'h1:Der Grauwasser-Hafen', 'Am Hafen riecht es nach Teer.', 'h2:Die Fischer', 'Sie fahren vor Sonnenaufgang hinaus.', 'Ende der Notizen',
    ]);
    expect(hints).toEqual([{ code: 'heading-unsure', text: '„Die Fischer“ als Überschrift erkannt – bitte prüfen.', at: 'Die Fischer' }]);
  });

  it('mitten im Absatz nach einem Satzende: Satzanfang wird keine Überschrift', () => {
    const { blocks, hints } = plainToBlocks([
      'Stufe 3: Nebelgriff', 'Solange dein Kampfrausch aktiv ist, kannst du Nebel', 'formen. Du kannst so eine Kreatur festhalten.',
      'Die Kreatur muss dann einen erfolgreichen', 'Rettungswurf ablegen, um freizukommen.',
    ], 'de');
    expect(blocks.map(show)).toEqual([
      'h3:Stufe 3: Nebelgriff',
      'Solange dein Kampfrausch aktiv ist, kannst du Nebel formen. Du kannst so eine Kreatur festhalten. Die Kreatur muss dann einen erfolgreichen Rettungswurf ablegen, um freizukommen.',
    ]);
    expect(hints).toEqual([]);
  });

  it('lange Eingabe bleibt schnell (kein quadratischer Aufwand)', () => {
    const lines = Array.from({ length: 40000 }, (_x, i) => (i % 7 === 0 ? '' : `Zeile ${i} des langen Kapitels geht hier weiter und`));
    const t0 = performance.now();
    plainToBlocks(lines, 'de');
    expect(performance.now() - t0).toBeLessThan(msLimit(1500));
  });

  it('kurze Zeile ohne Satzende mitten im Satz bleibt im Absatz', () => {
    const { blocks } = plainToBlocks(['Der Fährmann nimmt', 'zwei Münzen und', 'singt dabei.'], 'de');
    expect(blocks.map(show)).toEqual(['Der Fährmann nimmt zwei Münzen und singt dabei.']);
  });

  it('Listen mit •, -, 1. und 1); Fortsetzungszeilen hängen am Punkt', () => {
    const { blocks } = plainToBlocks([
      'Ausrüstung des Fährmanns.', '• eine Stange aus', 'Weidenholz', '- ein Horn', '1. Erst rufen', '2) dann warten',
    ], 'de');
    expect(blocks).toEqual([
      { type: 'p', c: [{ text: 'Ausrüstung des Fährmanns.' }] },
      { type: 'ul', items: [[{ type: 'p', c: [{ text: 'eine Stange aus Weidenholz' }] }], [{ type: 'p', c: [{ text: 'ein Horn' }] }]] },
      { type: 'ol', items: [[{ type: 'p', c: [{ text: 'Erst rufen' }] }], [{ type: 'p', c: [{ text: 'dann warten' }] }]] },
    ]);
  });

  it('fetter Anfang ohne Fettdruck beginnt nach einem Satzende einen neuen Absatz', () => {
    const { blocks } = plainToBlocks([
      'Moosling', 'Als Moosling hast du folgende Merkmale.', 'Dunkelsicht. Du hast Dunkelsicht mit einer Reichweite', 'von 18 Metern.',
      'Waldruhe. Du hast Vorteil bei Rettungswürfen.',
    ], 'de');
    expect(blocks.map(show)).toEqual([
      'h1:Moosling', 'Als Moosling hast du folgende Merkmale.', 'Dunkelsicht. Du hast Dunkelsicht mit einer Reichweite von 18 Metern.',
      'Waldruhe. Du hast Vorteil bei Rettungswürfen.',
    ]);
  });

  it('„Using a Higher-Level Spell Slot.“ wird fetter Anfang', () => {
    const { blocks } = plainToBlocks(['Thistle Spark', 'Evocation Cantrip (Druid)', 'A burr of sparks.', 'Using a Higher-Level Spell Slot. The damage grows.'], 'en');
    expect(blocks[3]).toEqual({ type: 'p', c: [{ text: 'Using a Higher-Level Spell Slot.', b: true }, { text: ' The damage grows.' }] });
  });

  it('erste Zeile, die lang ist oder klein weitergeht, ist kein Titel', () => {
    expect(plainToBlocks(['Die Brücke', 'knarrt im Wind.'], 'de').blocks.map(show)).toEqual(['Die Brücke knarrt im Wind.']);
    expect(plainToBlocks(['Level 2 Divination (Bard)', 'Casting Time: Action'], 'en').blocks.map(show)).toEqual([
      'Level 2 Divination (Bard)', 'Casting Time: Action',
    ]);
  });

  it('leere Eingabe → nichts', () => {
    expect(plainToBlocks([], 'de')).toEqual({ blocks: [], hints: [] });
    expect(parse('\n\n  \n').blocks).toEqual([]);
  });
});
