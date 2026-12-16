// @vitest-environment jsdom
// jsdom nur, um die HTML-Beispiele wie im UI (DOMParser) in den schlichten Baum zu bringen; der Kern selbst braucht
// kein DOM (siehe pasteParse.test.ts, Umgebung node).
import { describe, expect, it } from 'vitest';
import * as S from './__fixtures__/pasteSamples';
import { joinWithPrevious, pasteEntries, retypeEntry } from './pasteEntries';
import { htmlTreeFromDom } from './pasteHtml';
import { pasteParse } from './pasteParse';
import type { PasteBlock, PasteEntry, PasteInline } from './pasteTypes';

// Alle Texte erfunden (eigene Welt); nur der Aufbau folgt einer Regel-Webseite (HTML) bzw. einem PDF (Klartext).

const fromHtml = (html: string): PasteEntry[] =>
  pasteEntries(pasteParse(htmlTreeFromDom(new DOMParser().parseFromString(html, 'text/html').body), ''));
const fromText = (text: string): PasteEntry[] => pasteEntries(pasteParse(null, text));
const text = (c: readonly PasteInline[]): string => c.map((x) => x.text).join('');
const firstText = (blocks: readonly PasteBlock[]): string => {
  const b = blocks[0];
  return b && (b.type === 'p' || b.type === 'h') ? text(b.c) : '';
};
const only = (list: PasteEntry[]): PasteEntry => {
  expect(list).toHaveLength(1);
  const e = list[0];
  if (!e) throw new Error('kein Eintrag');
  return e;
};

describe('Aufteilen', () => {
  it('A15: zwei Zauber hintereinander → zwei Einträge', () => {
    const list = fromHtml(S.EN_HTML_SPELLS);
    expect(list.map((e) => [e.key, e.kind, e.kindSure, e.title, e.lang])).toEqual([
      ['e0', 'spell', 'sure', 'Lantern of Quiet Paths', 'en'],
      ['e1', 'spell', 'sure', 'Thistle Spark', 'en'],
    ]);
    expect(list[0]?.blocks).toHaveLength(7);
    expect(firstText(list[1]?.blocks ?? [])).toBe('Evocation Cantrip (Druid, Sorcerer)');
    expect(list[0]?.parts).toEqual([]);
    expect(list[0]?.intro).toEqual(list[0]?.blocks);
  });

  it('Zauber mit fetten Zeilen statt Überschriften', () => {
    const list = fromHtml(`
      <div><p><strong>Ember Seed</strong></p><p><em>Level 1 Evocation (Druid)</em></p>
      <p><strong>Casting Time:</strong> Bonus Action</p><p><strong>Range:</strong> Touch</p><p>A seed glows.</p>
      <p><strong>Reed Whistle</strong></p><p><em>Illusion Cantrip (Bard)</em></p>
      <p><strong>Casting Time:</strong> Action</p><p><strong>Duration:</strong> 1 minute</p><p>A thin note drifts.</p></div>`);
    expect(list.map((e) => [e.kind, e.title, e.blocks.length])).toEqual([['spell', 'Ember Seed', 4], ['spell', 'Reed Whistle', 4]]);
  });

  it('mehrere Zauber aus einem PDF (nur der erste hat einen Titel als Überschrift)', () => {
    const pdf = [
      'Ember Seed',
      'Level 1 Evocation (Druid, Ranger)',
      'Casting Time: Bonus Action',
      'Range: Touch',
      'Components: V, S',
      'Duration: 1 minute',
      'You press a seed into the ground. It glows with a dull red light and hums when',
      'a creature steps within 5 feet of it.',
      '',
      'Greywater Almanac    88',
      '',
      'Reed Whistle',
      'Illusion Cantrip (Bard)',
      'Casting Time: Action',
      'Range: 30 feet',
      'Components: V',
      'Duration: Instantaneous',
      'A thin note drifts to a point you choose.',
      '',
      'Greywater Almanac    89',
    ].join('\n');
    const list = fromText(pdf);
    expect(list.map((e) => [e.kind, e.kindSure, e.title])).toEqual([
      ['spell', 'sure', 'Ember Seed'],
      ['spell', 'sure', 'Reed Whistle'],
    ]);
    expect(firstText(list[1]?.blocks ?? [])).toBe('Illusion Cantrip (Bard)');
    const e0 = list[0]?.blocks.map((b) => (b.type === 'p' ? text(b.c) : '')) ?? [];
    expect(e0[e0.length - 1]).toBe('You press a seed into the ground. It glows with a dull red light and hums when a creature steps within 5 feet of it.');
    expect(list[0]?.hints.map((h) => h.code)).toContain('pdf-cleaned');
  });

  it('deutsche Zauber-Folge aus einem PDF mit Zaubertrick und Seitenzahlen', () => {
    const pdf = [
      'Funkenregen', 'Zaubertrick der Hervorrufung (Druide, Zauberer)', 'Zeitaufwand: Aktion', 'Reichweite: 18 Meter',
      'Komponenten: V, G', 'Wirkungsdauer: Unmittelbar', 'Ein Schauer grüner Funken trifft eine Kreatur, die du sehen kannst.',
      '', '214', '', 'Nebelsiegel', 'Bannmagie des 1. Grades (Kleriker)', 'Zeitaufwand: Bonusaktion', 'Reichweite: Berührung',
      'Komponenten: V', 'Wirkungsdauer: 1 Minute', 'Ein Siegel aus Nebel schützt eine Tür.', '', '215',
    ].join('\n');
    const list = fromText(pdf);
    expect(list.map((e) => [e.kind, e.title, e.lang])).toEqual([['spell', 'Funkenregen', 'de'], ['spell', 'Nebelsiegel', 'de']]);
    expect(list[0]?.hints).toContainEqual({ code: 'pdf-cleaned', text: '2 Seitenzahlen entfernt.' });
  });

  it('gemischte Einfügung: jeder Eintrag hat seine eigene Sprache', () => {
    const list = fromHtml('<h2>Glutsamen</h2><p><em>Hervorrufung des 1. Grades (Druide)</em></p><p><strong>Zeitaufwand:</strong> Aktion</p>'
      + '<p><strong>Reichweite:</strong> Berührung</p><p>Du drückst einen Samen in die Erde, und er glüht.</p>'
      + '<h2>Ember Seed</h2><p><em>Level 1 Evocation (Druid)</em></p><p><strong>Casting Time:</strong> Action</p>'
      + '<p><strong>Range:</strong> Touch</p><p>You press a seed into the ground, and it glows with a dull light.</p>');
    expect(list.map((e) => [e.kind, e.lang])).toEqual([['spell', 'de'], ['spell', 'en']]);
  });

  it('A20: loser Text vor dem ersten Titel → eigene Seite mit Hinweis', () => {
    const list = fromHtml(S.EN_HTML_LOOSE_THEN_SPELL);
    expect(list.map((e) => [e.key, e.kind, e.title])).toEqual([
      ['e0', 'page', 'Notes from the archive, page 3'],
      ['e1', 'spell', 'Thistle Spark'],
    ]);
    expect(list[0]?.hints.map((h) => h.code)).toEqual(['loose-text']);
    expect(list[0]?.blocks).toEqual([{ type: 'p', c: [{ text: 'Notes from the archive, page 3.' }] }]); // nichts verloren
  });

  it('langer loser Text: Titel aus dem ersten Satz, am Wort gekürzt', () => {
    const list = fromHtml('<p>Der alte Fährmann von Grauwasser erzählt jedem Reisenden dieselbe Geschichte über den Nebel und die Glocken.</p><h2>Nebelglocke</h2><p>Text.</p>');
    expect(list[0]?.title).toBe('Der alte Fährmann von Grauwasser erzählt jedem Reisenden …');
  });

  it('ohne jede Überschrift: ein Eintrag, Titel = erste kurze Zeile', () => {
    const e = only(fromHtml('<p>Grauwasser</p><p>Ein Hafen im Nebel.</p>'));
    expect(e.title).toBe('Grauwasser');
    expect(e.blocks).toEqual([{ type: 'p', c: [{ text: 'Ein Hafen im Nebel.' }] }]);
  });

  it('ohne Überschrift und mit langem ersten Absatz: der Absatz bleibt', () => {
    const e = only(fromHtml('<p>Im Hafen von Grauwasser liegen drei Kähne. Keiner fährt.</p>'));
    expect(e.title).toBe('Im Hafen von Grauwasser liegen drei Kähne');
    expect(e.blocks).toHaveLength(1);
  });

  it('leeres Dokument → keine Einträge', () => {
    expect(fromText('')).toEqual([]);
  });

  it('A23: deterministisch', () => {
    expect(fromHtml(S.EN_HTML_SUBCLASS)).toEqual(fromHtml(S.EN_HTML_SUBCLASS));
    expect(fromText(S.EN_PDF_CLASS)).toEqual(fromText(S.EN_PDF_CLASS));
  });
});

describe('Unterklasse', () => {
  it('A16: englisch, Elternname, fünf Teile, Tabelle gehört zum letzten Teil', () => {
    const e = only(fromHtml(S.EN_HTML_SUBCLASS));
    expect([e.kind, e.kindSure, e.title, e.parentName, e.lang]).toEqual(['subclass', 'sure', 'Path of the Ember Heart', 'Barbarian', 'en']);
    expect(e.parts.map((p) => [p.name, p.level, p.style])).toEqual([
      ['Kindled Fury', 3, 'heading'],
      ['Ashen Tongue', 3, 'heading'],
      ['Hearthward', 6, 'heading'],
      ['Smoke Stride', 10, 'heading'],
      ['Heart of the Pyre', 14, 'heading'],
    ]);
    expect(e.intro.map((b) => (b.type === 'p' ? text(b.c) : b.type))).toEqual([
      'Barbarian Subclass', 'Barbarians of the Ember Heart keep a coal from their home hearth glowing behind their ribs.',
    ]);
    const last = e.parts[4];
    expect(last?.blocks.map((b) => b.type)).toEqual(['p', 'table']);
    expect(firstText(e.parts[0]?.blocks ?? [])).toMatch(/^While your Rage is active/);
  });

  it('A17: deutsch, Elternname „Barbar“, vier Teile', () => {
    const e = only(fromHtml(S.DE_HTML_SUBCLASS));
    expect([e.kind, e.parentName, e.lang]).toEqual(['subclass', 'Barbar', 'de']);
    expect(e.parts.map((p) => [p.name, p.level])).toEqual([
      ['Entfachte Wut', 3], ['Herdwacht', 6], ['Rauchschritt', 10], ['Herz des Scheiterhaufens', 14],
    ]);
  });

  it('„Unterklasse des …“ mit Genitiv → Name im Nominativ', () => {
    const make = (line: string): string | null =>
      only(fromHtml(`<h1>Zirkel des Schilfs</h1><p><em>${line}</em></p><h3>Stufe 3: Halmruf</h3><p>Text.</p>`)).parentName;
    expect(make('Unterklasse des Barbaren')).toBe('Barbar');
    expect(make('Unterklasse des Druiden')).toBe('Druide');
    expect(make('Unterklasse des Kämpfers')).toBe('Kämpfer');
    expect(make('Unterklasse des Fährmanns')).toBe('Fährmann');
    expect(make('Druid Subclass')).toBe('Druid');
  });

  it('Titel „Circle of …“ mit Stufen-Teilen ab 3 → Unterklasse, Klasse aus dem Text geschlossen (mit Hinweis)', () => {
    const e = only(fromHtml('<h2>Circle of the Reed</h2><p>Druids of the reed sing.</p><h3>Level 3: Reed Call</h3><p>a</p><h3>Level 6: Mire Step</h3><p>b</p>'));
    expect([e.kind, e.kindSure, e.parentName]).toEqual(['subclass', 'sure', 'Druid']);
    expect(e.hints.map((h) => h.text)).toContain('Klasse aus dem Text geschlossen – Ziel bitte prüfen.');
    expect(e.parts).toHaveLength(2);
    // Ohne Klassennamen im Text: kein Elternname.
    const bare = only(fromHtml('<h2>Circle of the Reed</h2><p>Reed singers.</p><h3>Level 3: Reed Call</h3><p>a</p>'));
    expect(bare.parentName).toBeNull();
  });

  it('PDF ohne Überschriften: Absätze „Level n: Name. …“ werden Teile', () => {
    const pdf = [
      'Keeper of the Glass Wick',
      'Lanternkeeper Subclass',
      'Keepers of the glass wick see through smoke.',
      'Level 3: Glass Eye. You can see through smoke and fog out to 30 feet, and you have Advantage on checks to find hidden doors.',
      'Level 6: Clear Flame. Your lantern light can’t be dimmed by magic. Once per Long Rest you can brighten it.',
    ].join('\n');
    const e = only(fromText(pdf));
    expect([e.kind, e.parentName]).toEqual(['subclass', 'Lanternkeeper']);
    expect(e.parts.map((p) => [p.name, p.level, p.style, firstText(p.blocks)])).toEqual([
      ['Glass Eye', 3, 'lead', 'You can see through smoke and fog out to 30 feet, and you have Advantage on checks to find hidden doors.'],
      ['Clear Flame', 6, 'lead', 'Your lantern light can’t be dimmed by magic. Once per Long Rest you can brighten it.'],
    ]);
  });

  it('nur Stufen-Teile ab 3, ohne Schlüsselwort im Namen → Unterklasse (Vertrag 16. 12.: der Name zählt nicht)', () => {
    // Ohne weiteres Zeichen (Quellenzeile, Klassenname) unsicher mit Hinweis – es könnte auch ein Ort mit Geschossen sein.
    const e = only(fromHtml('<h2>Glockenwacht</h2><h3>Level 3: Toll</h3><p>a</p><h3>Level 6: Peal</h3><p>b</p>'));
    expect([e.kind, e.kindSure, e.parentName]).toEqual(['subclass', 'unsure', null]);
    expect(e.hints.map((h) => h.code)).toEqual(['kind-unsure']);
    // Mit Klassennamen im Text: sicher.
    const sure = only(fromHtml('<h2>Glockenwacht</h2><p>Glockenwachen sind Kämpfer an Türmen.</p><h3>Level 3: Toll</h3><p>a</p><h3>Level 6: Peal</h3><p>b</p>'));
    expect([sure.kind, sure.kindSure, sure.parentName]).toEqual(['subclass', 'sure', 'Kämpfer']);
  });

  it('Ort mit Geschossen „Level n:“ wird keine sichere Unterklasse', () => {
    const crypt = only(fromText(['Die Gruft von Varn', 'Ein alter Ort.', 'Level 2: Die Kellergewölbe', 'Feucht und dunkel.', 'Level 3: Die Schatzkammer', 'Gold liegt hier.'].join('\n')));
    expect([crypt.kindSure, crypt.hints.some((h) => h.code === 'kind-unsure')]).toEqual(['unsure', true]);
    const html = only(fromHtml('<h1>Die Gruft</h1><h2>Level 2: Keller</h2><p>x</p><h2>Level 3: Kammer</h2><p>y</p>'));
    expect(html.kindSure).toBe('unsure');
    // Ein Satz „Level 5: so nennen …“ ist kein Merkmal.
    const tower = only(fromText(['Turm der Stufen', 'Level 5: so nennen die Leute das oberste Geschoss, wo der Wind heult.', 'Mehr Text hier.'].join('\n')));
    expect(tower.kind).toBe('page');
  });

  it('fette Absätze „Level n:“ ab Stufe 2 ohne Überschriften → Unterklasse', () => {
    const e = only(fromText(['Glockenwacht', 'Level 3: Toll. Du läutest.', 'Level 7: Peal. Du läutest lauter.'].join('\n')));
    expect(e.kind).toBe('subclass');
    expect(e.parts.map((p) => p.level)).toEqual([3, 7]);
  });
});

describe('Klasse', () => {
  it('A19: PDF-Klasse mit zwei Teilen, Grundmerkmale und Tabellen in der Einleitung', () => {
    const e = only(fromText(S.EN_PDF_CLASS));
    expect([e.kind, e.kindSure, e.title]).toEqual(['class', 'sure', 'Lanternkeeper']);
    expect(e.parts.map((p) => [p.name, p.level])).toEqual([['Wick Sense', 1], ['Shade Step', 2]]);
    expect(e.intro.map((b) => b.type)).toEqual(['h', 'table', 'table']);
    // Hinweise der Gliederung gehören zum Eintrag.
    expect(e.hints.map((h) => h.code).sort()).toEqual(['heading-unsure', 'pdf-cleaned', 'table-unsure', 'table-unsure']);
  });

  it('nur Teile ab Stufe 1 → Klasse, unsicher', () => {
    const e = only(fromHtml('<h1>Glöckner</h1><h3>Level 1: Toll</h3><p>a</p><h3>Level 2: Peal</h3><p>b</p>'));
    expect([e.kind, e.kindSure]).toEqual(['class', 'unsure']);
  });

  it('Überschrift höherer Ebene nach den Teilen wird eigener Teil (nichts verwaist)', () => {
    const e = only(fromHtml('<h1>Glöckner</h1><p><strong>Hit Point Die:</strong> D8</p><h3>Level 1: Toll</h3><p>a</p><h2>Mehrere Klassen</h2><p>b</p>'));
    expect(e.kind).toBe('class');
    expect(e.parts.map((p) => [p.name, p.level, p.blocks.length])).toEqual([['Toll', 1, 1], ['Mehrere Klassen', null, 1]]);
  });

  it('Kasten mitten zwischen den Merkmalen bleibt Text des Merkmals davor', () => {
    const e = only(fromHtml('<h2>Glockenwacht</h2><h4>Level 3: Toll</h4><p>a</p><h3>Glockenkunde</h3><p>k</p><h4>Level 6: Peal</h4><p>b</p>'));
    expect(e.parts.map((p) => [p.name, p.blocks.length])).toEqual([['Toll', 3], ['Peal', 1]]);
  });

  it('Liste „X-Unterklassen“ in einer Klasse: kein Merkmal, sondern Text der Klasse; Unterklassen danach eigene Einträge', () => {
    const list = fromHtml('<h1>Glöckner</h1><p><strong>Hit Point Die:</strong> D8</p><h3>Level 1: Toll</h3><p>a</p><h2>Glöckner-Unterklassen</h2><p>b</p>'
      + '<h2>Turmwacht</h2><p>Sie wachen.</p><h3>Level 3: Hoch</h3><p>c</p>');
    expect(list.map((e) => [e.kind, e.title, e.parentName])).toEqual([['class', 'Glöckner', null], ['subclass', 'Turmwacht', 'Glöckner']]);
    expect(list[0]?.parts.map((p) => p.name)).toEqual(['Toll']);
    expect(list[0]?.intro.some((b) => b.type === 'h' && text(b.c) === 'Glöckner-Unterklassen')).toBe(true);
  });
});

describe('Talent, Spezies, Hintergrund, Gegenstand', () => {
  it('A18: Talent deutsch mit zwei Teilen nach fettem Anfang', () => {
    const e = only(fromHtml(S.DE_HTML_FEAT));
    expect([e.kind, e.kindSure, e.title, e.lang]).toEqual(['feat', 'sure', 'Funkenhüter', 'de']);
    expect(e.parts.map((p) => [p.name, p.level, p.style])).toEqual([['Glutsprache', null, 'lead'], ['Warme Hände', null, 'lead']]);
    expect(e.parts[0]?.blocks).toEqual([{ type: 'p', c: [{ text: 'Du erhältst Übung in der Fertigkeit Naturkunde.' }] }]);
    expect(firstText(e.parts[1]?.blocks ?? [])).toMatch(/^Als Aktion kannst du/);
    expect(e.intro).toHaveLength(2);
  });

  it('A19: Talent englisch, Hintergrund, Spezies, Gegenstände', () => {
    expect(only(fromHtml(S.EN_HTML_FEAT_GENERAL)).kind).toBe('feat');
    expect(only(fromHtml(S.EN_HTML_FEAT_GENERAL)).parts.map((p) => p.name)).toEqual(['Ability Score Increase', 'Soft Tread']);
    const bg = only(fromHtml(S.EN_HTML_BACKGROUND));
    expect([bg.kind, bg.kindSure, bg.parts]).toEqual(['background', 'sure', []]);
    const sp = only(fromHtml(S.DE_HTML_SPECIES));
    expect([sp.kind, sp.kindSure]).toEqual(['species', 'sure']);
    expect(sp.parts.map((p) => p.name)).toEqual(['Dunkelsicht', 'Waldruhe', 'Sporenwolke']);
    // Kopfzeilen wie „Kreaturtyp:“ sind keine Teile, sondern Einleitung.
    expect(sp.intro).toHaveLength(5);
    expect(only(fromHtml(S.EN_HTML_ITEM)).kind).toBe('item');
    const item = only(fromText(S.DE_PDF_ITEM));
    expect([item.kind, item.title, item.lang]).toEqual(['item', 'Mantel der Nebelfähre', 'de']);
    const spell = only(fromText(S.DE_PDF_SPELL));
    expect([spell.kind, spell.kindSure, spell.title]).toEqual(['spell', 'sure', 'Laterne der stillen Pfade']);
  });

  it('fetter Name ohne Punkt, Punkt dahinter schlicht', () => {
    const e = only(fromHtml('<h2>Schilfling</h2><p><strong>Größe:</strong> Klein</p><p><strong>Bewegungsrate:</strong> 9 Meter</p>'
      + '<p><strong>Halmruf</strong>. Du rufst.</p><p><strong>Nassfuß</strong>: Du gehst.</p>'));
    expect(e.kind).toBe('species');
    expect(e.parts.map((p) => [p.name, firstText(p.blocks)])).toEqual([['Halmruf', 'Du rufst.'], ['Nassfuß', 'Du gehst.']]);
  });

  it('PDF-Spezies: „Name. Satz …“ wird Teil, wenn es mindestens zwei sind', () => {
    const pdf = [
      'Schilfling', 'Kreaturtyp: Humanoide', 'Größe: Klein', 'Bewegungsrate: 9 Meter',
      'Als Schilfling hast du folgende Merkmale.', 'Halmruf. Du kannst mit Schilf sprechen, solange es', 'dich hören kann.',
      'Nassfuß. Sumpf ist für dich kein schwieriges Gelände.',
    ].join('\n');
    const e = only(fromText(pdf));
    expect(e.kind).toBe('species');
    expect(e.parts.map((p) => [p.name, p.style, firstText(p.blocks)])).toEqual([
      ['Halmruf', 'lead', 'Du kannst mit Schilf sprechen, solange es dich hören kann.'],
      ['Nassfuß', 'lead', 'Sumpf ist für dich kein schwieriges Gelände.'],
    ]);
  });

  it('A21: Lore → Seite ohne Hinweis', () => {
    const e = only(fromText(S.DE_PLAIN_LORE));
    expect([e.kind, e.kindSure, e.hints]).toEqual(['page', 'sure', []]);
  });
});

describe('Ändern durch den Spielleiter', () => {
  it('A22: retypeEntry rechnet Teile und Elternname neu, Hinweis weg, Bausteine gleich', () => {
    const spell = fromHtml(S.EN_HTML_SPELLS)[0];
    if (!spell) throw new Error('kein Zauber');
    const page = retypeEntry(spell, 'page');
    expect([page.kind, page.kindSure, page.parts, page.parentName]).toEqual(['page', 'sure', [], null]);
    expect(page.blocks).toBe(spell.blocks);

    const unsure = only(fromHtml('<h2>Glockenwacht</h2><p><em>Glockenpfad</em></p>'
      + '<h3>Level 3: Toll</h3><p>a</p><h3>Level 6: Peal</h3><p>b</p>'));
    expect(unsure.kind).toBe('subclass');
    const asPage = retypeEntry(unsure, 'page');
    expect([asPage.kind, asPage.parts]).toEqual(['page', []]);
    const sub = retypeEntry(asPage, 'subclass');
    expect([sub.kind, sub.kindSure, sub.hints]).toEqual(['subclass', 'sure', []]);
    expect(sub.parts.map((p) => p.name)).toEqual(['Toll', 'Peal']);

    const back = retypeEntry(only(fromHtml(S.EN_HTML_SUBCLASS)), 'feat');
    expect(back.parentName).toBeNull();
    expect(back.parts).toEqual([]); // keine fetten Anfänge im Text
  });

  it('A22: joinWithPrevious nach losem Text: der hintere bleibt Grundlage (Titel, Art, Schlüssel), loser Text vorn', () => {
    const list = fromHtml(S.EN_HTML_LOOSE_THEN_SPELL);
    expect(list.map((e) => e.kind)).toEqual(['page', 'spell']);
    const joined = joinWithPrevious(list, 1);
    expect(joined).toHaveLength(1);
    const e = joined[0];
    expect([e?.key, e?.title, e?.kind, e?.kindSure]).toEqual(['e1', 'Thistle Spark', 'spell', 'sure']);
    expect(e?.blocks[0]).toEqual(list[0]?.blocks[0]);
    expect(e?.blocks).toHaveLength((list[0]?.blocks.length ?? 0) + (list[1]?.blocks.length ?? 0));
    expect(e?.hints.map((h) => h.code)).toEqual([]); // nicht mehr lose
  });

  it('A22: joinWithPrevious zweier echter Einträge: vorderer bleibt, zweiter Titel wird h2', () => {
    const list = fromHtml(S.EN_HTML_SPELLS);
    const joined = joinWithPrevious(list, 1);
    const e = joined[0];
    expect([e?.key, e?.title]).toEqual([list[0]?.key, list[0]?.title]);
    expect(e?.blocks[list[0]?.blocks.length ?? 0]).toEqual({ type: 'h', level: 2, c: [{ text: list[1]?.title ?? '' }] });
  });

  it('joinWithPrevious: Index 0 oder außerhalb → unverändert; Schlüssel der anderen bleiben', () => {
    const list = fromHtml(S.EN_HTML_SPELLS);
    expect(joinWithPrevious(list, 0)).toEqual(list);
    expect(joinWithPrevious(list, 5)).toEqual(list);
    const three = [...list, { ...list[1], key: 'e2', title: 'Third' } as PasteEntry];
    expect(joinWithPrevious(three, 1).map((e) => e.key)).toEqual(['e0', 'e2']);
  });
});

describe('Nichts geht verloren', () => {
  it('Einleitung und Teile decken alle Bausteine ab (bis auf die Namen der Teile)', () => {
    const samples: PasteEntry[] = [
      ...fromHtml(S.EN_HTML_SUBCLASS), ...fromHtml(S.DE_HTML_SUBCLASS), ...fromHtml(S.DE_HTML_FEAT),
      ...fromHtml(S.EN_HTML_FEAT_GENERAL), ...fromHtml(S.DE_HTML_SPECIES), ...fromText(S.EN_PDF_CLASS),
    ];
    for (const e of samples) {
      const count = e.intro.length + e.parts.reduce((n, p) => n + p.blocks.length, 0);
      const heads = e.parts.filter((p) => p.style === 'heading').length;
      // Überschrift-Teile: ihre Überschrift steckt im Namen; fette Anfänge: der Rest-Absatz ersetzt den Absatz.
      expect(count + heads, e.title).toBe(e.blocks.length);
    }
  });
});

describe('Elternname aus „…-Unterklasse“', () => {
  it('„Druiden-Unterklasse“ (PDF) → Druide, „Barbar-Unterklasse“ → Barbar', () => {
    const druid = only(fromText('Zirkel der Salzwiesen\nDruiden-Unterklasse\nDruiden dieses Zirkels hüten die Wiesen am Meer.\nStufe 3: Salzblick\nDu erhältst Übung in der Fertigkeit Naturkunde.\n'));
    expect([druid.kind, druid.parentName]).toEqual(['subclass', 'Druide']);
    const barb = only(fromHtml('<h1>Pfad der Asche</h1><p><em>Barbar-Unterklasse</em></p><h3>Stufe 3: Glut</h3><p>Du hast Resistenz gegen Feuerschaden.</p>'));
    expect(barb.parentName).toBe('Barbar');
  });
});
