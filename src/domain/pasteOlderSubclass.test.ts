// @vitest-environment jsdom
// Unterklassen im Aufbau der Regeln 2014 (Stufe nur im ersten Satz, Zeile „6th-level … feature“, Zauberliste nach
// Zaubergrad). Alle Texte erfunden (eigene Welt, erfundene Namen); nur der Aufbau folgt den älteren Büchern.
import { describe, expect, it } from 'vitest';
import { pasteEntries, retypeEntry } from './pasteEntries';
import { htmlTreeFromDom } from './pasteHtml';
import { pasteParse } from './pasteParse';
import { featureLevelLine, sentenceLevel } from './pastePlain';
import { inferRules } from './pasteRules';
import type { PasteEntry } from './pasteTypes';

const fromHtml = (html: string): PasteEntry[] =>
  pasteEntries(pasteParse(htmlTreeFromDom(new DOMParser().parseFromString(html, 'text/html').body), ''));
const only = (list: PasteEntry[]): PasteEntry => {
  expect(list).toHaveLength(1);
  return list[0]!;
};
const levels = (e: PasteEntry) => e.parts.map((p) => `${p.name}@${p.level}`);
const hintTexts = (e: PasteEntry) => e.hints.map((h) => h.text);
const OLDER = 'Ältere Unterklasse – Merkmale der Stufe 1/2 gelten ab 3.';
const spellLevels = (e: PasteEntry) =>
  (inferRules(e).head?.rule.effects ?? []).map((x) => (x.t === 'note' ? `${x.level}:${x.text.replace(/^.*: /, '')}` : x.t));

const EN_SENTENCES = `
<h3>Lantern Domain</h3>
<p>Wayside Almanac</p>
<p>Keepers of the roadside lamps pray to a quiet god of travellers.</p>
<h4>Lantern Domain Spells</h4>
<p>You gain domain spells at the cleric levels listed in the table.</p>
<table><thead><tr><th>Cleric Level</th><th>Spells</th></tr></thead><tbody>
<tr><td>1st</td><td>glimmer, path ward</td></tr>
<tr><td>3rd</td><td>lamp chain, soft dusk</td></tr>
<tr><td>5th</td><td>road beacon</td></tr>
</tbody></table>
<h4>Wick Training</h4>
<p>When you choose this domain at 1st level, you learn to read lamp signs.</p>
<h4>Channel Divinity: Kindle the Road</h4>
<p>Starting at 2nd level, you can use your Channel Divinity to light every lamp within 30 feet.</p>
<h4>Steady Flame</h4>
<p>Beginning at 6th level, you have resistance to cold damage. At 14th level, this also covers fire.</p>
<h4>Divine Strike</h4>
<p>At 8th level, you can infuse your weapon strikes with warm light.</p>
<h4>Undying Lamp</h4>
<p>You gain the following feature at 17th level: you can no longer be blinded.</p>
`;

describe('Stufe aus dem Satz (Regeln 2014)', () => {
  it('liest nur den ersten Satz; „6. Stufe“ beendet ihn nicht', () => {
    expect(sentenceLevel('At 6th level, you can see in fog. At 14th level, farther.')).toBe(6);
    expect(sentenceLevel('You can see in fog. At 14th level, farther.')).toBeNull();
    expect(sentenceLevel('Starting at 2nd level, you hum.')).toBe(2);
    expect(sentenceLevel('When you reach 10th level, you hum louder.')).toBe(10);
    expect(sentenceLevel('Ab der 6. Stufe kannst du im Nebel sehen.')).toBe(6);
    expect(sentenceLevel('Wenn du diesen Zirkel auf der 1. Stufe wählst, lernst du einen Zaubertrick.')).toBe(1);
    expect(sentenceLevel('Ab Stufe 10 summst du.')).toBe(10);
    expect(featureLevelLine('6th-level Lantern Domain feature')).toBe(6);
    expect(featureLevelLine('6th-level spell')).toBeNull();
  });

  it('Domäne mit Stufen nur im Satz → Unterklasse mit Stufen wie gedruckt, Hinweise', () => {
    const e = only(fromHtml(EN_SENTENCES));
    expect([e.kind, e.kindSure, e.title, e.parentName]).toEqual(['subclass', 'sure', 'Lantern Domain', 'Cleric']);
    expect(levels(e)).toEqual([
      'Lantern Domain Spells@null', 'Wick Training@1', 'Channel Divinity: Kindle the Road@2', 'Steady Flame@6', 'Divine Strike@8',
      'Undying Lamp@17',
    ]);
    expect(hintTexts(e)).toContain(OLDER);
    expect(e.hints.find((h) => h.at === 'Divine Strike')?.text).toMatch(/Gesegnete Schläge/);
    // Klassenstufe 1 der Zauberliste gilt ab 3.
    expect(spellLevels(e)).toEqual(['3:glimmer', '3:path ward', '3:lamp chain', '3:soft dusk', '5:road beacon']);
    // Merkmale mit Stufe bekommen sie in den Baustein.
    const inf = inferRules(e);
    expect(inf.parts.find((p) => p.part === 3)?.rule.rule).toMatchObject({ variant: 'feature', levels: [6] });
  });

  it('Zeile „Nth-level … feature“ (Tasha-Aufbau), Hexenmeister klein geschrieben, Zauberliste nach Grad', () => {
    const e = only(fromHtml(`
<h3>The Ashen Choir</h3>
<p>Your patron is a choir of embers that sings to a warlock in dreams.</p>
<h4>Expanded Spell List</h4>
<p><em>1st-level Ashen Choir feature</em></p>
<p>The Choir adds these spells to your warlock spell list.</p>
<table><thead><tr><th>Spell Level</th><th>Spells</th></tr></thead><tbody>
<tr><td>1st</td><td>ember note</td></tr><tr><td>2nd</td><td>ash veil</td></tr><tr><td>3rd</td><td>cinder hymn</td></tr>
<tr><td>4th</td><td>smoke chorus</td></tr><tr><td>5th</td><td>last ember</td></tr>
</tbody></table>
<h4>Hum of Coals</h4>
<p><em>1st-level Ashen Choir feature</em></p>
<p>You hum a warm tune.</p>
<h4>Cinder Step</h4>
<p><em>6th-level Ashen Choir feature</em></p>
<p>You step through smoke.</p>
`));
    expect([e.kind, e.kindSure, e.parentName]).toEqual(['subclass', 'sure', 'Warlock']);
    expect(levels(e)).toEqual(['Expanded Spell List@1', 'Hum of Coals@1', 'Cinder Step@6']);
    expect(spellLevels(e)).toEqual(['3:ember note', '3:ash veil', '5:cinder hymn', '7:smoke chorus', '9:last ember']);
    expect(inferRules(e).hints.some((h) => /Vollzauberer/.test(h.text))).toBe(false);
  });

  it('deutsch: „Ab der 6. Stufe“ → Unterklasse des Druiden', () => {
    const e = only(fromHtml(`
<h3>Zirkel der Nebel</h3>
<p>Nebeldruiden hüten die Moore.</p>
<h4>Nebelblick</h4>
<p>Wenn du diesen Zirkel auf der 2. Stufe wählst, siehst du durch Nebel.</p>
<h4>Moorschritt</h4>
<p>Ab der 6. Stufe kannst du über Wasser gehen.</p>
<h4>Nebelherz</h4>
<p>Ab der 10. Stufe bist du gegen Gift immun.</p>
`));
    expect([e.kind, e.kindSure, e.parentName]).toEqual(['subclass', 'sure', 'Druide']);
    expect(levels(e)).toEqual(['Nebelblick@2', 'Moorschritt@6', 'Nebelherz@10']);
    expect(hintTexts(e)).toContain(OLDER);
  });

  it('Halbzauberer: Grad nach Paladin-Stufen; „Oath Spells“ und Spalte „Spell“ werden gelesen', () => {
    const e = only(fromHtml(`
<h3>Oath of Embers</h3>
<p>Paladin Subclass</p>
<p>Ember knights keep the hearth.</p>
<h4>Ember Oath</h4>
<table><thead><tr><th>Spell Level</th><th>Oath Spells</th></tr></thead><tbody>
<tr><td>1st</td><td>warm ward</td></tr><tr><td>2nd</td><td>coal shield</td></tr><tr><td>3rd</td><td>hearth call</td></tr>
</tbody></table>
<h4>Hearth Guard</h4>
<p>At 7th level, you shed warmth.</p>
`));
    expect(spellLevels(e)).toEqual(['3:warm ward', '5:coal shield', '9:hearth call']);
    const r = only(fromHtml(`
<h3>Moss Tracker</h3>
<p>Ranger Subclass</p>
<h4>Level 3: Moss Magic</h4>
<table><thead><tr><th>Ranger Level</th><th>Spell</th></tr></thead><tbody>
<tr><td>3rd</td><td>moss bed</td></tr><tr><td>5th</td><td>green hush</td></tr>
</tbody></table>
`));
    expect(spellLevels(r)).toEqual(['3:moss bed', '5:green hush']);
  });

  it('Grad-Tabelle ohne erkennbare Klasse → Vollzauberer-Zuordnung mit Hinweis; mehrere Listen zur Wahl → Hinweis', () => {
    const e = only(fromHtml(`
<h3>The Quiet Bell</h3>
<p>Wayside Almanac</p>
<h4>Bell List</h4>
<table><thead><tr><th>Spell Level</th><th>Spells</th></tr></thead><tbody>
<tr><td>2nd</td><td>still air</td></tr><tr><td>4th</td><td>hush wall</td></tr>
</tbody></table>
<h4>Toll</h4>
<p>At 6th level, you ring.</p>
<h4>Last Toll</h4>
<p>At 14th level, you ring twice.</p>
`));
    expect(e.kind).toBe('subclass');
    expect(e.parentName).toBeNull();
    const inf = inferRules(e);
    expect(spellLevels(e)).toEqual(['3:still air', '7:hush wall']);
    expect(inf.hints.some((h) => /Vollzauberer/.test(h.text))).toBe(true);

    const land = only(fromHtml(`
<h3>Circle of Ground</h3>
<p>Druid Subclass</p>
<h4>Circle Spells</h4>
<p>At 3rd level, choose a ground.</p>
<table><caption>Marsh</caption><thead><tr><th>Druid Level</th><th>Circle Spells</th></tr></thead><tbody><tr><td>3rd</td><td>reed cage</td></tr></tbody></table>
<table><caption>Hill</caption><thead><tr><th>Druid Level</th><th>Circle Spells</th></tr></thead><tbody><tr><td>3rd</td><td>stone skin</td></tr></tbody></table>
<h4>Ground Stride</h4>
<p>At 6th level, you stride.</p>
`));
    expect(inferRules(land).hints.some((h) => /2 Zauberlisten zur Wahl/.test(h.text))).toBe(true);
  });

  it('keine Unterklasse: ganze Klasse 2014 (Trefferwürfel, Titel = Klasse) und Seite mit nur einer Stufe im Satz', () => {
    const cls = only(fromHtml(`
<h3>Cleric</h3>
<p>Hit Dice: 1d8 per cleric level</p>
<h4>Spellcasting</h4>
<p>At 1st level, you pray.</p>
<h4>Divine Domain</h4>
<p>At 1st level, choose a domain.</p>
<h4>Channel Divinity</h4>
<p>At 2nd level, you channel.</p>
`));
    expect(cls.kind).not.toBe('subclass');
    const page = only(fromHtml(`
<h3>Mill Road</h3>
<h4>Gate</h4>
<p>At 1st level of the tower, a gate opens.</p>
<h4>Bridge</h4>
<p>The bridge is old.</p>
`));
    expect(page.kind).toBe('page');
  });

  it('Abenteuer mit Stufen im ersten Satz bleibt eine Seite (Hinweis), keine Unterklasse', () => {
    const e = only(fromHtml(`
<h2>The Mill on the Moor</h2>
<h3>Chapter 1: Arrival</h3>
<p>This chapter is designed for characters at 1st level.</p>
<h3>Chapter 2: The Mill</h3>
<p>Characters should reach 3rd level before entering the mill.</p>
`));
    expect([e.kind, e.kindSure]).toEqual(['page', 'unsure']);
    expect(hintTexts(e)).not.toContain(OLDER);
    expect(hintTexts(e)).not.toContain('Art nicht sicher erkannt – bitte prüfen.');
  });

  it('Merkmale erst ab Stufe 3, nur im Satz: Klasse klein geschrieben bzw. aus dem Titelwort', () => {
    const oath = only(fromHtml(`
<h3>Oath of the Wick</h3>
<p>Wick knights guard the lamps, and every paladin of it carries a spare flame.</p>
<h4>Tenets of the Wick</h4>
<p>Keep the light. Share the light.</p>
<h4>Wick Ward</h4>
<p>When you take this oath at 3rd level, you can shield a flame.</p>
<h4>Aura of Wax</h4>
<p>Beginning at 7th level, allies near you resist cold.</p>
<h4>Living Lamp</h4>
<p>At 20th level, you glow.</p>
`));
    expect([oath.kind, oath.parentName, oath.parentSure]).toEqual(['subclass', 'Paladin', 'unsure']);
    expect(hintTexts(oath)).not.toContain(OLDER);
    const path = only(fromHtml(`
<h3>Path of the Wick</h3>
<p>Some barbarians burn like candles.</p>
<h4>Candle Fury</h4>
<p>Starting at 3rd level, your rage smells of wax.</p>
<h4>Melt</h4>
<p>At 6th level, you melt through ropes.</p>
`));
    expect([path.kind, path.parentName]).toEqual(['subclass', 'Barbarian']);
    const titleOnly = only(fromHtml(`
<h3>Way of the Lamp</h3>
<p>Quiet walkers carry lamps on long roads.</p>
<h4>Lamp Step</h4>
<p>Starting at 3rd level, you walk by lamplight.</p>
<h4>Lamp Breath</h4>
<p>At 6th level, you breathe smoke.</p>
`));
    expect([titleOnly.kind, titleOnly.parentName]).toEqual(['subclass', 'Monk']);
    const archetype = only(fromHtml(`
<h3>Lamp Master</h3>
<p>Wayside Almanac</p>
<p>A fighter of this kind trains with burning poles.</p>
<h4>Pole Craft</h4>
<p>Starting at 3rd level, you swing a lit pole.</p>
<h4>Bright Guard</h4>
<p>At 7th level, you parry with flame.</p>
<h4>Blaze</h4>
<p>At 15th level, your pole flares.</p>
`));
    expect([archetype.kind, archetype.parentName]).toEqual(['subclass', 'Fighter']);
  });

  it('Art umstellen auf Unterklasse liest die Stufen und setzt den Hinweis', () => {
    const e = only(fromHtml(`
<h3>Grey Pilgrim</h3>
<h4>Dust Cloak</h4>
<p>At 2nd level, you wear dust.</p>
<h4>Long Road</h4>
<p>The road is long.</p>
`));
    expect(e.kind).toBe('page');
    const sub = retypeEntry(e, 'subclass');
    expect(levels(sub)).toEqual(['Dust Cloak@2', 'Long Road@null']);
    expect(hintTexts(sub)).toContain(OLDER);
    expect(hintTexts(retypeEntry(sub, 'class'))).not.toContain(OLDER);
  });
});
