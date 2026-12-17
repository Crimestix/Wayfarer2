/**
 * Folgewahlen und Wirkungen eingefügter Talente (Testbericht WW-01, WW-07): TP je Stufe, Attribut mit
 * Rettungswurf-Übung, Schadensart, Waffenmeisterschaft, Werkzeugwahl, feste und gewählte Zauber. Alle Talente,
 * Zauber und Sätze sind erfunden (öffentliches Repository): gleich sind nur die kurzen Satzteile, die der Erkenner
 * braucht („that have the Ritual tag“, „the ability increased by this feat“ …), keine Absätze aus Büchern.
 */
import { describe, expect, it } from 'vitest';
import { inferRules, parseUses, toolOf } from './pasteRules';
import { pasteEntries } from './pasteEntries';
import { reviveRuleBlock, type FeatRule, type RuleBlock } from './ruleBlocks';
import type { PasteBlock, PasteInline, PasteLang } from './pasteTypes';
import { newPage } from './pages';
import type { Page } from './types';

type Piece = string | PasteInline;
const inl = (x: Piece): PasteInline => (typeof x === 'string' ? { text: x } : x);
const P = (...c: Piece[]): PasteBlock => ({ type: 'p', c: c.map(inl) });
const I = (text: string): PasteInline => ({ text, i: true });
const BI = (text: string): PasteInline => ({ text, b: true, i: true });
const H1 = (text: string): PasteBlock => ({ type: 'h', level: 1, c: [{ text }] });
const T = (head: string[], rows: string[][]): PasteBlock => ({ type: 'table', head: head.map((h) => [{ text: h }]), rows: rows.map((r) => r.map((c) => [{ text: c }])) });

/** Ein Talent wie aus D&D Beyond eingefügt: Titel, Kategorie-Zeile kursiv, Absätze mit fett-kursivem Etikett. */
function feat(title: string, blocks: PasteBlock[], lang: PasteLang = 'en', pages?: Page[]) {
  const entries = pasteEntries({ source: 'html', lang, langSure: 'sure', blocks: [H1(title), ...blocks], hints: [] });
  expect(entries).toHaveLength(1);
  expect(entries[0]!.kind).toBe('feat');
  const inf = inferRules(entries[0]!, pages);
  const rule = inf.head?.rule;
  if (rule?.variant !== 'feat') throw new Error('Talent erwartet');
  return { rule: rule as FeatRule, hints: inf.hints };
}

function survives(rule: RuleBlock): void {
  expect(reviveRuleBlock(JSON.parse(JSON.stringify(rule)))).toEqual(rule);
}

const spellPage = (id: string, title: string, alias: string): Page => ({ ...newPage({ id, parentId: null, order: 0, now: 1, title, area: 'spells' }), aliases: [alias] });
const SPELLS = [spellPage('sp-leap', 'Nebelsprung', 'Leap of Mist'), spellPage('sp-read', 'Gedankenlauschen', 'Read Minds'), spellPage('sp-grip', 'Geistergriff', 'Ghost Grip')];

const GENERAL = P(I('General Feat (Prerequisite: Level 4+)'));
const MENTAL_ASI = P(BI('Ability Score Increase.'), ' Increase your Intelligence, Wisdom, or Charisma score by 1, to a maximum of 20.');

describe('Talent: TP je Stufe (WW-01)', () => {
  it('englisch: „twice your character level“ und Folgesatz mit „additional 2“ → genau eine Wirkung +2', () => {
    const { rule } = feat('Sturdy Frame', [
      P(I('Origin Feat')),
      P('Sturdy bones: your Hit Point maximum increases by an amount equal to twice your character level. Whenever you gain a level thereafter, your Hit Point maximum increases by an additional 2.'),
    ]);
    expect(rule.effects).toEqual([{ t: 'hpPerLevel', amount: 2 }]);
    expect(rule.choices).toEqual([]);
    survives(rule);
  });

  it('deutsch: „das Doppelte deiner Charakterstufe“ und „um weitere 2“ → +2', () => {
    const { rule } = feat('Zäher Rahmen', [
      P(I('Herkunftstalent')),
      P('Dein Trefferpunktemaximum erhöht sich um das Doppelte deiner Charakterstufe, wenn du dieses Talent erhältst. Jedes Mal, wenn du danach eine Charakterstufe erhältst, erhöht sich dein Trefferpunktemaximum um weitere 2 Trefferpunkte.'),
    ], 'de');
    expect(rule.effects).toEqual([{ t: 'hpPerLevel', amount: 2 }]);
  });

  it('„equal to your level“ allein → +1; umgedrehte Form allein → Zahl', () => {
    expect(feat('Thick Hide', [P(I('Origin Feat')), P('Your Hit Point maximum increases by an amount equal to your level.')]).rule.effects).toEqual([{ t: 'hpPerLevel', amount: 1 }]);
    expect(feat('Iron Gut', [P(I('Origin Feat')), P('Whenever you gain a level, your Hit Point maximum increases by 3.')]).rule.effects).toEqual([{ t: 'hpPerLevel', amount: 3 }]);
  });

  it('Folgesatz mit anderem Betrag → eine Wirkung und ein Hinweis (nie doppelt gezählt)', () => {
    const { rule, hints } = feat('Odd Frame', [
      P(I('Origin Feat')),
      P('Sturdy bones: your Hit Point maximum increases by an amount equal to twice your character level. Whenever you gain a level thereafter, your Hit Point maximum increases by an additional 3.'),
    ]);
    expect(rule.effects).toEqual([{ t: 'hpPerLevel', amount: 2 }]);
    expect(hints.some((h) => h.code === 'field-unsure' && /TP je Stufe/.test(h.text))).toBe(true);
  });
});

describe('Talent: Attribut mit Rettungswurf-Übung (Resilient-Bau)', () => {
  it('englisch: Wahl „ability“ mit saveProf, keine Schein-Wirkung', () => {
    const { rule } = feat('Steady Will', [
      GENERAL,
      P('You gain the following benefits.'),
      P(BI('Ability Score Increase.'), ' Choose one ability you lack saving throw proficiency in. Increase the chosen ability score by 1, to a maximum of 20.'),
      P(BI('Saving Throw Proficiency.'), ' Practice hardens you: you now have saving throw proficiency with the chosen ability.'),
    ]);
    expect(rule.choices).toEqual([{ id: 'ability', label: 'Attributswert', count: 1, from: { from: 'abilities', amount: 1, max: 20, saveProf: true } }]);
    expect(rule.effects).toEqual([]);
    survives(rule);
  });

  it('deutsch: „Wähle ein Attribut, in dem du keine Übung bei Rettungswürfen hast“', () => {
    const { rule } = feat('Standhaft', [
      P(I('Allgemeines Talent (Voraussetzung: Stufe 4+)')),
      P(BI('Attributswerterhöhung.'), ' Wähle ein Attribut, in dem du keine Übung bei Rettungswürfen hast. Erhöhe den gewählten Attributswert um 1, bis maximal 20.'),
      P(BI('Rettungswurfübung.'), ' Du erhältst Übung bei Rettungswürfen mit dem gewählten Attribut.'),
    ], 'de');
    expect(rule.choices).toEqual([{ id: 'ability', label: 'Attributswert', count: 1, from: { from: 'abilities', amount: 1, max: 20, saveProf: true } }]);
    expect(rule.effects).toEqual([]);
  });
});

describe('Talent: Schadensart, Waffenmeisterschaft, Werkzeuge', () => {
  it('Schadensart aus „Choose one of the following damage types“ → Wahl „damage“ neben der Attributswahl', () => {
    const { rule } = feat('Energy Focus', [
      GENERAL,
      MENTAL_ASI,
      P(BI('Focused Energy.'), ' Choose one of the following damage types: Acid, Cold, Fire, Lightning, or Thunder. Your focus bends that energy past every ward.'),
    ]);
    expect(rule.choices.map((c) => c.id)).toEqual(['ability', 'damage']);
    const dmg = rule.choices[1]!;
    expect(dmg.label).toBe('Schadensart');
    expect(dmg.from.from === 'list' && dmg.from.options.map((o) => [o.id, o.label])).toEqual([['acid', 'Säure'], ['cold', 'Kälte'], ['fire', 'Feuer'], ['lightning', 'Blitz'], ['thunder', 'Schall']]);
    expect(rule.effects).toEqual([]);
    survives(rule);
  });

  it('deutsch: „Wähle eine der folgenden Schadensarten“', () => {
    const { rule } = feat('Energiefokus', [
      P(I('Allgemeines Talent')),
      P(BI('Gebündelte Energie.'), ' Wähle eine der folgenden Schadensarten: Säure, Kälte, Feuer, Blitz oder Schall. Deine Zauber ignorieren Resistenz gegen die gewählte Art.'),
    ], 'de');
    const dmg = rule.choices.find((c) => c.id === 'damage');
    expect(dmg?.from.from === 'list' && dmg.from.options.map((o) => o.id)).toEqual(['acid', 'cold', 'fire', 'lightning', 'thunder']);
  });

  it('Waffenmeisterschaft „of one kind of Simple or Martial weapon of your choice“ → Wahl „mastery“', () => {
    const { rule } = feat('Blade Adept', [
      GENERAL,
      P(BI('Ability Score Increase.'), ' Increase your Strength or Dexterity score by 1, to a maximum of 20.'),
      P(BI('Mastery.'), ' Hours at the practice post unlock the mastery property of one kind of Simple or Martial weapon of your choice for you.'),
    ]);
    expect(rule.choices.find((c) => c.id === 'mastery')).toEqual({ id: 'mastery', label: 'Waffenmeisterschaft', count: 1, from: { from: 'weapons', categories: ['simple', 'martial'], mastery: true } });
    expect(rule.effects.filter((e) => e.t === 'prof')).toEqual([]);
    const de = feat('Klingenkenner', [P(I('Allgemeines Talent')), P(BI('Meisterschaft.'), ' Du kannst die Meisterschaftseigenschaft einer Art von Kriegswaffen deiner Wahl nutzen, sofern du darin geübt bist.')], 'de').rule;
    expect(de.choices.find((c) => c.id === 'mastery')?.from).toEqual({ from: 'weapons', categories: ['martial'], mastery: true });
  });

  it('drei Handwerkszeuge deiner Wahl aus einer Tabelle → Wahl mit diesen drei; ohne Tabelle alle Handwerkszeuge', () => {
    const { rule } = feat('Tinkerer', [
      P(I('Origin Feat')),
      P(BI('Tool Proficiency.'), ' You gain proficiency with three different Artisan’s Tools of your choice from the Quick Work table.'),
      P(BI('Quick Work.'), ' When you finish a Long Rest, you can make one simple thing from the Quick Work table.'),
      T(['Artisan’s Tools', 'Thing'], [['Carpenter’s Tools', 'Ladder'], ['Smith’s Tools', 'Pot'], ['Weaver’s Tools', 'Net']]),
    ]);
    expect(rule.choices).toEqual([{ id: 'tools', label: 'Werkzeuge', count: 3, from: { from: 'tools', only: ['carpenters-tools', 'smiths-tools', 'weavers-tools'] } }]);
    expect(rule.effects.filter((e) => e.t === 'prof')).toEqual([]);
    const plain = feat('Handy', [P(I('Origin Feat')), P(BI('Tools.'), ' You gain proficiency with two different Artisan’s Tools of your choice.')]).rule;
    const from = plain.choices[0]?.from;
    expect(plain.choices[0]?.count).toBe(2);
    expect(from?.from === 'tools' && from.only?.length).toBe(17);
    const music = feat('Busker', [P(I('Origin Feat')), P(BI('Instruments.'), ' You gain proficiency with three Musical Instruments of your choice.')]).rule;
    // Das SRD kennt nur „Musikinstrument“ allgemein: Übung darin statt einer Wahl, die nie voll würde.
    expect(music.choices).toEqual([]);
    expect(music.effects).toContainEqual({ t: 'prof', what: 'tool', ids: ['musical-instrument'] });
    const de = feat('Bastler', [P(I('Herkunftstalent')), P(BI('Werkzeugübung.'), ' Du erhältst Übung im Umgang mit drei verschiedenen Handwerkerwerkzeugen deiner Wahl.')], 'de').rule;
    expect(de.choices[0]?.count).toBe(3);
  });

  it('Werkzeug mit Artikel oder Bedingung wird erkannt statt Satzrest', () => {
    expect(toolOf('the Poisoner’s Kit')).toEqual({ id: 'poisoners-kit', known: true });
    expect(toolOf('Cook’s Utensils if you don’t already have it')).toEqual({ id: 'cooks-utensils', known: true });
    const { rule } = feat('Pot Stirrer', [P(I('Origin Feat')), P(BI('Cooking.'), ' You gain proficiency with Cook’s Utensils if you don’t already have it.')]);
    expect(rule.effects).toContainEqual({ t: 'prof', what: 'tool', ids: ['cooks-utensils'] });
  });
});

describe('Talent: Zauber (Fey-Touched-Bau)', () => {
  it('Attributswahl + gewählter Zauber nach Schule + fester Zauber, jeder einmal ohne Platz, Attribut aus der Wahl', () => {
    const { rule, hints } = feat('Glimmer Touched', [
      GENERAL,
      P('A glimmer of strange magic grants you the following benefits.'),
      MENTAL_ASI,
      P(BI('Glimmer Magic.'), ' Choose one level 1 spell from the Divination or Enchantment school of magic. Beside it, you always have that spell and the Leap of Mist spell prepared. Each of them may be cast once with no slot; you must finish a Long Rest before you can cast it in this way again. For both, your spellcasting ability is the ability increased by this feat.'),
    ], 'en', SPELLS);
    expect(rule.choices).toEqual([
      { id: 'ability', label: 'Attributswert', count: 1, from: { from: 'abilities', only: ['int', 'wis', 'cha'], amount: 1, max: 20 } },
      { id: 'spells', label: 'Zauber', count: 1, from: { from: 'spells', minLevel: 1, maxLevel: 1, mode: 'prepared', anyClass: true, schools: ['Erkenntnismagie', 'Verzauberungsmagie'], uses: 'u1b', abilityChoice: 'ability' } },
    ]);
    expect(rule.effects).toEqual([
      { t: 'uses', id: 'u1', label: 'Glimmer Magic', count: 1, rest: 'long' },
      { t: 'spell', spell: 'sp-leap', mode: 'prepared', uses: 'u1', abilityChoice: 'ability' },
      { t: 'uses', id: 'u1b', label: 'Glimmer Magic (gewählter Zauber)', count: 1, rest: 'long' },
    ]);
    expect(hints.filter((h) => h.code === 'field-missing' && /Zauber/.test(h.text))).toEqual([]);
    survives(rule);
  });

  it('unbekannter fester Zauber → Hinweis-Wirkung, keine erfundene Kennung', () => {
    const { rule, hints } = feat('Shade Touched', [
      GENERAL,
      MENTAL_ASI,
      P(BI('Shade Magic.'), ' You always have the Fading Step spell prepared. Once you cast it in this way, you can’t cast it in this way again until you finish a Long Rest.'),
    ], 'en', SPELLS);
    expect(rule.effects.filter((e) => e.t === 'spell')).toEqual([]);
    expect(rule.effects.some((e) => e.t === 'note' && /Fading Step/.test(e.text))).toBe(true);
    expect(hints.some((h) => /Fading Step/.test(h.text))).toBe(true);
  });

  it('„must finish a Long Rest before you can cast it in this way again“ ist eine Nutzung (englisch und deutsch)', () => {
    expect(parseUses('You can cast it without a spell slot, and you must finish a Long Rest before you can cast it in this way again.', 'en')).toMatchObject({ count: 1, rest: 'long' });
    expect(parseUses('Du kannst ihn ohne Zauberplatz wirken und musst eine Lange Rast beenden, bevor du ihn erneut auf diese Weise wirken kannst.', 'de')).toMatchObject({ count: 1, rest: 'long' });
    const { rule } = feat('Mind Whisper', [
      GENERAL,
      MENTAL_ASI,
      P(BI('Read Minds.'), ' Quiet thoughts drift to you: you always have the Read Minds spell prepared. It needs no slot here, but you must finish a Long Rest before you can cast it in this way again. For it, your spellcasting ability is the ability increased by this feat.'),
    ], 'en', SPELLS);
    expect(rule.effects).toEqual([
      { t: 'uses', id: 'u1', label: 'Read Minds', count: 1, rest: 'long' },
      { t: 'spell', spell: 'sp-read', mode: 'prepared', uses: 'u1', abilityChoice: 'ability' },
    ]);
  });

  it('Ritualzauber „equal to your Proficiency Bonus that have the Ritual tag“ → Anzahl ÜB, nur Rituale', () => {
    const { rule } = feat('Rite Keeper', [
      GENERAL,
      MENTAL_ASI,
      P(BI('Rites.'), ' Choose a number of level 1 spells equal to your Proficiency Bonus that have the Ritual tag. These rites stay prepared for you at all times. For them, your spellcasting ability is the ability increased by this feat.'),
    ], 'en', SPELLS);
    expect(rule.choices[1]).toEqual({ id: 'spells', label: 'Zauber', count: { pb: true }, from: { from: 'spells', minLevel: 1, maxLevel: 1, mode: 'prepared', anyClass: true, ritual: true, abilityChoice: 'ability' } });
    survives(rule);
  });

  it('„You learn the X spell“ → bekannt; deutsch „Du hast den Zauber X immer vorbereitet“', () => {
    const { rule } = feat('Hand Trick', [GENERAL, MENTAL_ASI, P(BI('Grip.'), ' You learn the Ghost Grip spell. The spell’s spellcasting ability is the ability increased by this feat.')], 'en', SPELLS);
    expect(rule.effects).toEqual([{ t: 'spell', spell: 'sp-grip', mode: 'known', abilityChoice: 'ability' }]);
    const de = feat('Gedankenflüstern', [
      P(I('Allgemeines Talent')),
      P(BI('Attributswerterhöhung.'), ' Erhöhe deinen Intelligenz-, Weisheits- oder Charismawert um 1, bis maximal 20.'),
      P(BI('Lauschen.'), ' Du hast den Zauber Gedankenlauschen immer vorbereitet. Dein Zauberattribut dafür ist das durch dieses Talent erhöhte Attribut.'),
    ], 'de', SPELLS).rule;
    expect(de.effects).toContainEqual({ t: 'spell', spell: 'sp-read', mode: 'prepared', abilityChoice: 'ability' });
  });
});
