// Umsetzer „Klassen“: deutsches SRD 5.2.1 (PDF, CC-BY-4.0) → content/srd-5.2.1/de/classes.json (Vertrag: FORMAT.md).
//
// Aufruf (nur auf dem Rechner des Entwicklers; PDFs und Auszüge werden nie eingecheckt):
//   node scripts/srd/klassen.mjs --de <DE_SRD_CC_v5.2.1.pdf> --en <SRD_CC_v5.2.1.pdf> [--bits <5e-bits-2024-Ordner>] [--out <Ordner>]
//   (pdftotext muss im PATH liegen oder in PDFTOTEXT stehen.)
//
// Deutsch ist der Text; das englische PDF liefert englische Namen (Zweitnamen, Kennungen) und Gegenproben,
// 5e-bits (MIT, optional) eine weitere Gegenprobe der Unterklassen und Zaubernamen.
// Alles, was nicht sauber aufgeht, steht am Ende im Bericht (stderr) – der Umsetzer bricht nie still ab.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  SRC, buildBlocks, compactInline, joinLines, labelled, pageLines, pdfText, plainOracle, sortEntries, srdId, srdSlug, tidy,
} from './klassen-lib.mjs';

// ---------------------------------------------------------------- Aufruf

const argv = process.argv.slice(2);
const arg = (k) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const DE_PDF = arg('de') ?? process.env.SRD_DE_PDF;
const EN_PDF = arg('en') ?? process.env.SRD_EN_PDF;
const BITS = arg('bits') ?? process.env.SRD_5EBITS;
const OUT = resolve(arg('out') ?? 'content/srd-5.2.1/de');
if (!DE_PDF || !EN_PDF) {
  console.error('Aufruf: node scripts/srd/klassen.mjs --de <deutsches PDF> --en <englisches PDF> [--bits <5e-bits>] [--out <Ordner>]');
  process.exit(2);
}

const report = [];
const note = (at, text) => report.push(`${at}: ${text}`);

// ---------------------------------------------------------------- Feste Angaben je Klasse (Namen wie gedruckt)

const slots = (n) => Array.from({ length: n }, (_, i) => ({ key: `slot-${i + 1}`, name: `Zauberplätze ${i + 1}. Grad`, type: 'number' }));
const C = {
  cantrips: { key: 'cantrips', name: 'Zaubertricks', type: 'number' },
  prepared: { key: 'prepared', name: 'Vorbereitete Zauber', type: 'number' },
  channel: { key: 'channel-divinity', name: 'Göttliche Macht fokussieren', type: 'number' },
  mastery: { key: 'weapon-mastery', name: 'Waffenbeherrschung', type: 'number' },
};

/** Reihenfolge wie im deutschen PDF. `gen` = Genitiv („Hauptmerkmale des Barbaren“), `pre` = Präfix der Unterklasse. */
const CLASSES = [
  { en: 'Barbarian', de: 'Barbar', gen: 'Barbaren', table: 'Barbarenmerkmale', pre: 'Barbaren', sub: 'Pfad des Berserkers',
    cols: [{ key: 'rages', name: 'Kampfrausch-Anzahl', type: 'number' }, { key: 'rage-damage', name: 'Kampfrausch-Schaden', type: 'number', sign: true }, C.mastery] },
  { en: 'Bard', de: 'Barde', gen: 'Barden', table: 'Bardenmerkmale', pre: 'Barden', sub: 'Schule des Wissens',
    cols: [{ key: 'bardic-die', name: 'Bardenwürfel', type: 'text' }, C.cantrips, C.prepared, ...slots(9)] },
  { en: 'Druid', de: 'Druide', gen: 'Druiden', table: 'Druidenmerkmale', pre: 'Druiden', sub: 'Zirkel des Landes',
    cols: [{ key: 'wild-shape', name: 'Tiergestalt', type: 'number' }, C.cantrips, C.prepared, ...slots(9)] },
  { en: 'Warlock', de: 'Hexenmeister', gen: 'Hexenmeisters', table: 'Hexenmeistermerkmale', pre: 'Hexenmeister', sub: 'Unhold-Schutzherr',
    options: { de: 'Schauerliche-Anrufung-Optionen', en: 'Eldritch Invocation Options', feature: 'Schauerliche Anrufungen' },
    cols: [{ key: 'invocations', name: 'Schauerliche Anrufungen', type: 'number' }, C.cantrips, C.prepared,
      { key: 'pact-slots', name: 'Zauberplätze', type: 'number' }, { key: 'slot-level', name: 'Grad der Plätze', type: 'number' }] },
  { en: 'Fighter', de: 'Kämpfer', gen: 'Kämpfers', table: 'Kämpfermerkmale', pre: 'Kämpfer', sub: 'Champion',
    cols: [{ key: 'second-wind', name: 'Durchschnaufen', type: 'number' }, C.mastery] },
  { en: 'Cleric', de: 'Kleriker', gen: 'Klerikers', table: 'Klerikermerkmale', pre: 'Kleriker', sub: 'Domäne des Lebens',
    cols: [C.channel, C.cantrips, C.prepared, ...slots(9)] },
  { en: 'Wizard', de: 'Magier', gen: 'Magiers', table: 'Magiermerkmale', pre: 'Magier', sub: 'Hervorrufer',
    cols: [C.cantrips, C.prepared, ...slots(9)] },
  { en: 'Monk', de: 'Mönch', gen: 'Mönchs', table: 'Mönchsmerkmale', pre: 'Mönch', sub: 'Krieger der Offenen Hand',
    cols: [{ key: 'martial-arts', name: 'Kampfkünste', type: 'text' }, { key: 'focus-points', name: 'Fokuspunkte', type: 'number' },
      { key: 'unarmored-movement', name: 'Ungerüstete Bewegung', type: 'text' }] },
  { en: 'Paladin', de: 'Paladin', gen: 'Paladins', table: 'Paladinmerkmale', pre: 'Paladin', sub: 'Schwur der Hingabe',
    cols: [C.channel, C.prepared, ...slots(5)] },
  { en: 'Rogue', de: 'Schurke', gen: 'Schurken', table: 'Schurkenmerkmale', pre: 'Schurken', sub: 'Dieb',
    cols: [{ key: 'sneak-attack', name: 'Hinterhältiger Angriff', type: 'text' }] },
  { en: 'Ranger', de: 'Waldläufer', gen: 'Waldläufers', table: 'Waldläufermerkmale', pre: 'Waldläufer', sub: 'Jäger',
    cols: [{ key: 'favored-enemy', name: 'Erzfeind', type: 'number' }, C.prepared, ...slots(5)] },
  { en: 'Sorcerer', de: 'Zauberer', gen: 'Zauberers', table: 'Zauberermerkmale', pre: 'Zauberer', sub: 'Drakonische Zauberei',
    options: { de: 'Metamagie-Optionen', en: 'Metamagic Options', feature: 'Metamagie' },
    cols: [{ key: 'sorcery-points', name: 'Zaubereipunkte', type: 'number' }, C.cantrips, C.prepared, ...slots(9)] },
];

/** Kästen im Klassentext (Titelzeilen wie im Rohtext) und das Merkmal, zu dem sie gehören. */
const SIDEBARS = [
  { cls: 'Paladin', title: ['Deinen Schwur brechen'], feature: 'Paladin-Unterklasse' },
  { cls: 'Wizard', title: ['Das Zauberbuch erweitern oder', 'ersetzen'], feature: 'Zauberwirken' },
];

/** Tabellen im Text der Merkmale (Titel, Kopfzeilen wie im Rohtext, Spalten wie gedruckt, Zeilenmuster). */
const BODY_TABLES = [
  { title: 'Tiergestalten', skip: ['Druiden-', 'stufe', 'Bekannte', 'Gestalten Max. HG', 'Flugbewe-', 'gungsrate'],
    head: ['Druidenstufe', 'Bekannte Gestalten', 'Max. HG', 'Flugbewegungsrate'], row: /^(\d+) (\d+) (\S+) (Ja|Nein)$/ },
  ...['Gemäßigtes Land', 'Polares Land', 'Trockenes Land', 'Tropisches Land'].map((title) => ({
    title, skip: ['Druidenstufe Zauber des Zirkels'], head: ['Druidenstufe', 'Zauber des Zirkels'], row: /^(\d+) (.+)$/, spells: 2,
  })),
  { title: 'Schutz der Natur', skip: ['Land-Typ Resistenz'], head: ['Land-Typ', 'Resistenz'], row: /^(Gemäßigt|Polar|Trocken|Tropisch) (\S+)$/ },
  { title: 'Domänenzauber des Lebens', skip: ['Klerikerstufe Vorbereitete Zauber'], head: ['Klerikerstufe', 'Vorbereitete Zauber'], row: /^(\d+) (.+)$/, spells: 2, sub: true },
  { title: 'Unhold-Zauber', skip: ['Hexenmeisterstufe Zauber'], head: ['Hexenmeisterstufe', 'Zauber'], row: /^(\d+) (.+)$/, spells: 2, sub: true },
  { title: 'Schwurzauber der Hingabe', skip: ['Paladinstufe Zauber'], head: ['Paladinstufe', 'Zauber'], row: /^(\d+) (.+)$/, spells: 2, sub: true },
  { title: 'Drakonische Zauber', skip: ['Zaubererstufe Zauber'], head: ['Zaubererstufe', 'Zauber'], row: /^(\d+) (.+)$/, spells: 2, sub: true },
  { title: 'Zauberplätze erschaffen', skip: ['Zauberplatz-', 'grad', 'Zaubereipunkte­', 'kosten', 'Min.', 'Zaubererstufe'],
    head: ['Zauberplatzgrad', 'Zaubereipunktekosten', 'Min. Zaubererstufe'], row: /^(\d) (\d+) (\d+)$/ },
];
const BODY_TABLE_TITLES = new Set(BODY_TABLES.map((t) => t.title));

/**
 * Merkmale, die auf derselben Stufe zu mehreren stehen: deutscher → englischer Name (das deutsche PDF sortiert
 * anders als das englische). Gegenprobe: jede Gruppe muss vollständig und eindeutig aufgehen.
 */
const FEATURE_EN = {
  // Barbar
  Kampfrausch: 'Rage', 'Ungerüstete Verteidigung': 'Unarmored Defense', Waffenbeherrschung: 'Weapon Mastery',
  Gefahrengespür: 'Danger Sense', 'Rücksichtsloser Angriff': 'Reckless Attack', 'Barbaren-Unterklasse': 'Barbarian Subclass',
  Urwissen: 'Primal Knowledge', 'Schnelle Bewegung': 'Fast Movement', 'Zusätzlicher Angriff': 'Extra Attack',
  'Instinktiver Sprung': 'Instinctive Pounce', 'Wilder Instinkt': 'Feral Instinct',
  // Barde
  'Bardische Inspiration': 'Bardic Inspiration', Zauberwirken: 'Spellcasting', Alleskönner: 'Jack of All Trades', Expertise: 'Expertise',
  'Zusätzliches Wissen': 'Bonus Proficiencies', 'Schneidende Worte': 'Cutting Words',
  // Druide
  Druidisch: 'Druidic', 'Urtümliche Ordnung': 'Primal Order', 'Tiergestalt': 'Wild Shape', 'Wilder Gefährte': 'Wild Companion',
  'Druiden-Unterklasse': 'Druid Subclass', 'Zirkelzauber des Landes': 'Circle of the Land Spells', 'Beistand des Landes': "Land's Aid",
  // Hexenmeister
  'Schauerliche Anrufungen': 'Eldritch Invocations', Paktmagie: 'Pact Magic',
  'Segen des Dunklen Meisters': "Dark One's Blessing", 'Unhold-Zauber': 'Fiend Spells',
  // Kämpfer
  Kampfstil: 'Fighting Style', Durchschnaufen: 'Second Wind', 'Taktisches Verständnis': 'Tactical Mind', Tatendrang: 'Action Surge',
  'Kämpfer-Unterklasse': 'Fighter Subclass', Taktikwechsel: 'Tactical Shift', 'Verbesserter kritischer Treffer': 'Improved Critical',
  'Bemerkenswerter Athlet': 'Remarkable Athlete', Unbeugsamkeit: 'Indomitable', 'Taktischer Meister': 'Tactical Master',
  // Kleriker
  'Göttliche Ordnung': 'Divine Order', 'Göttliche Macht fokussieren': 'Channel Divinity', 'Kleriker-Unterklasse': 'Cleric Subclass',
  'Domänenzauber des Lebens': 'Life Domain Spells', 'Jünger des Lebens': 'Disciple of Life', 'Leben erhalten': 'Preserve Life',
  // Magier
  'Ritual-Adept': 'Ritual Adept', 'Arkane Erholung': 'Arcane Recovery', Gelehrter: 'Scholar', 'Magier-Unterklasse': 'Wizard Subclass',
  'Gelehrter der Hervorrufungsmagie': 'Evocation Savant', 'Kraftvoller Zaubertrick': 'Potent Cantrip',
  // Mönch
  Kampfkünste: 'Martial Arts', 'Mönchsfokus': "Monk's Focus", 'Ungerüstete Bewegung': 'Unarmored Movement',
  'Unglaublicher Stoffwechsel': 'Uncanny Metabolism', 'Angriffe umleiten': 'Deflect Attacks', 'Mönch-Unterklasse': 'Monk Subclass',
  'Sturz abfedern': 'Slow Fall', 'Betäubender Schlag': 'Stunning Strike', 'Mächtige Schläge': 'Empowered Strikes',
  'Erhöhter Fokus': 'Heightened Focus', Selbstwiederherstellung: 'Self-Restoration',
  // Paladin
  Handauflegen: 'Lay On Hands', 'Paladin-Niederstrecken': "Paladin's Smite", 'Paladin-Unterklasse': 'Paladin Subclass',
  'Treues Reittier': 'Faithful Steed', 'Schwurzauber der Hingabe': 'Oath of Devotion Spells', 'Heilige Waffe': 'Sacred Weapon',
  // Schurke
  Diebessprache: 'Thieves’ Cant', 'Hinterhältiger Angriff': 'Sneak Attack', 'Schurken-Unterklasse': 'Rogue Subclass', Zielsicher: 'Steady Aim',
  'Raffinierter Schlag': 'Cunning Strike', 'Unglaubliches Ausweichen': 'Uncanny Dodge', Entrinnen: 'Evasion', 'Verlässliches Talent': 'Reliable Talent',
  'Flinke Finger': 'Fast Hands', Kletteraffe: 'Second-Story Work',
  // Waldläufer
  Erzfeind: 'Favored Enemy', 'Geschickte Erkundung': 'Deft Explorer', 'Waldläufer-Unterklasse': 'Ranger Subclass',
  'Beute des Jägers': "Hunter's Prey", Jägerkunde: "Hunter's Lore",
  // Zauberer
  'Intuitive Zauberei': 'Innate Sorcery', Attributswerterhöhung: 'Ability Score Improvement', 'Quelle der Magie': 'Font of Magic', Metamagie: 'Metamagic', 'Zauberer-Unterklasse': 'Sorcerer Subclass',
  'Zaubereiauffrischung': 'Sorcerous Restoration', 'Drakonische Widerstandskraft': 'Draconic Resilience', 'Drakonische Zauber': 'Draconic Spells',
};

const VALUE = /^([+−-]?\d+(?:,\d+)?|−|—|–|\d*W\d+|[+]?\d+(?:,\d+)? m)$/;

/**
 * Von Hand geprüft: Zauber, die sich nach Grad, Schule, Listen und Kopfzeilen nicht unterscheiden lassen
 * (Kältestrahl/Säurespritzer) oder deren Beschreibungskopf der Abgleich nicht lesen kann.
 */
const SPELL_TIES = {
  Kältestrahl: 'Ray of Frost', Säurespritzer: 'Acid Splash',
  Licht: 'Light', Widerstand: 'Resistance', Springen: 'Jump', Verwünschen: 'Hex', Fliegen: 'Fly',
};
/** Andere Schreibweise desselben Zaubers an einer Stelle des deutschen PDFs. */
const SPELL_ALIAS = { Netz: 'Spinnennetz' };

const ABILITY = { Stärke: 'str', Geschicklichkeit: 'dex', Konstitution: 'con', Intelligenz: 'int', Weisheit: 'wis', Charisma: 'cha' };
const NUMBER_WORD = { eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5 };
const SCHOOL_DE = {
  Bannmagie: 'Abjuration', Beschwörungsmagie: 'Conjuration', Erkenntnismagie: 'Divination', Verzauberungsmagie: 'Enchantment',
  Hervorrufungsmagie: 'Evocation', Illusionsmagie: 'Illusion', Nekromantie: 'Necromancy', Verwandlungsmagie: 'Transmutation',
};

// ---------------------------------------------------------------- Text laden

const deRaw = pdfText(DE_PDF, 'raw');
const dePlain = pdfText(DE_PDF, 'plain');
const enRaw = pdfText(EN_PDF, 'raw');
const oracle = plainOracle(dePlain);
const DE = pageLines(deRaw, /^Systemreferenzdokument 5\.2\.1$/);
const EN = pageLines(enRaw, /^System Reference Document 5\.2\.1$/);

const findLine = (L, pred, from = 0, to = L.length) => {
  for (let i = from; i < to; i++) if (pred(L[i].t, i)) return i;
  return -1;
};

// ---------------------------------------------------------------- Englisch: Namen, Stufen, Zauberlisten

const EN_SUBCLASS = {
  Barbarian: 'Path of the Berserker', Bard: 'College of Lore', Cleric: 'Life Domain', Druid: 'Circle of the Land', Fighter: 'Champion',
  Monk: 'Warrior of the Open Hand', Paladin: 'Oath of Devotion', Ranger: 'Hunter', Rogue: 'Thief', Sorcerer: 'Draconic Sorcery',
  Warlock: 'Fiend Patron', Wizard: 'Evoker',
};
const EN_ORDER = ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'];
const enStart = {};
for (const c of EN_ORDER) enStart[c] = findLine(EN, (t) => t === `Core ${c} Traits`, 2000);
const enEnd = findLine(EN, (t) => t === 'Character Origins', enStart.Wizard);

/** Überschrift „Level 3: Name“ / „3. Stufe: Name“ (zweite Zeile, wenn kurz und ohne Satzzeichen). */
function headings(L, from, to, re) {
  const out = [];
  for (let i = from; i < to; i++) {
    const m = re.exec(L[i].t);
    if (!m) continue;
    let name = m[2];
    const next = L[i + 1]?.t ?? '';
    let span = 1;
    if (next.split(' ').length <= 2 && !/[.:!?,;]$/.test(next) && !re.test(next)) {
      name = joinLines(name, next);
      span = 2;
    }
    out.push({ i, span, level: Number(m[1]), name: tidy(name) });
  }
  return out;
}

const en = {};
EN_ORDER.forEach((c, k) => {
  const from = enStart[c];
  const to = k + 1 < EN_ORDER.length ? enStart[EN_ORDER[k + 1]] - 1 : enEnd;
  const subI = findLine(EN, (t) => t.startsWith(`${c} Subclass:`), from, to);
  const listI = findLine(EN, (t) => t === `${c} Spell List`, from, to);
  const optI = findLine(EN, (t) => t === 'Eldritch Invocation Options' || t === 'Metamagic Options', from, to);
  const featEnd = Math.min(...[subI, listI, optI].filter((x) => x >= 0));
  const hs = headings(EN, from, to, /^Level (\d+): (.+)$/);
  const cls = hs.filter((h) => h.i < featEnd);
  const sub = hs.filter((h) => h.i > subI);
  // Name der Unterklasse: Rest der Überschrift, ggf. in der nächsten Zeile
  // Name der Unterklasse (kann umbrechen): so viele Folgezeilen, bis der erwartete Name dasteht
  const want = EN_SUBCLASS[c];
  let subName = EN[subI].t.slice(`${c} Subclass:`.length).trim();
  for (let j = subI + 1; srdSlug(subName) !== srdSlug(want) && j < subI + 3; j++) subName = tidy(joinLines(subName, EN[j].t));
  if (srdSlug(subName) !== srdSlug(want)) note(c, `englische Unterklasse „${subName}“ ≠ erwartet „${want}“`);
  subName = want;
  en[c] = { from, to, cls, sub, subName, spellList: listI >= 0 ? parseSpellList(EN, listI, subI, 'en') : null };
});

/** Zauberliste: Grad → [{ name, school, flags }]. */
function parseSpellList(L, from, to, lang) {
  const levels = [];
  let cur = null;
  let pending = '';
  const headRe = lang === 'en' ? /^(?:Cantrips \(Level 0 .+ Spells\)|Level (\d) .+ Spells)$/ : /^(?:Zaubertricks \(.+ des 0\. Grades\)|.+zauber des (\d)\. Grades)$/;
  const schools = lang === 'en' ? Object.values(SCHOOL_DE) : Object.keys(SCHOOL_DE);
  const rowRe = new RegExp(`^(.*?) ?(${schools.join('|')}) (—|−|–|-|[CKRM](?:, [CKRM])*)$`);
  for (let i = from + 1; i < to; i++) {
    let t = L[i].t;
    let h = headRe.exec(t);
    if (!h && !rowRe.test(t) && L[i + 1] && headRe.test(joinLines(t, L[i + 1].t))) {
      t = joinLines(t, L[++i].t);
      h = headRe.exec(t);
    }
    if (h) {
      cur = { level: h[1] ? Number(h[1]) : 0, spells: [] };
      levels.push(cur);
      pending = '';
      continue;
    }
    if (!cur) continue;
    if (/^(Spell School Special|Zauber Schule|Beson-|derheit|Spell|School|Special)$/.test(t)) continue;
    const m = rowRe.exec(t);
    if (m) {
      const name = tidy(pending ? joinLines(pending, m[1]) : m[1]);
      const flags = m[3].length > 1 || /[CKRM]/.test(m[3]) ? m[3].split(', ').map((f) => (f === 'K' ? 'C' : f)).sort().join('') : '';
      cur.spells.push({ name, school: lang === 'en' ? m[2] : SCHOOL_DE[m[2]], flags });
      pending = '';
    } else pending = pending ? joinLines(pending, t) : t;
  }
  return levels;
}

// ---------------------------------------------------------------- Deutsch: Abschnitte je Klasse

const deStart = CLASSES.map((c) => findLine(DE, (t, i) => t === `Hauptmerkmale des ${c.gen}` && DE[i - 1].t === c.de, 1000));
const deEnd = findLine(DE, (t) => t === 'Charakterherkunft', deStart[deStart.length - 1]);
CLASSES.forEach((c, k) => {
  if (deStart[k] < 0) throw new Error(`Klasse nicht gefunden: ${c.de}`);
});

// ---------------------------------------------------------------- Zauber: deutsch ↔ englisch

const deLists = {};
CLASSES.forEach((c, k) => {
  const from = deStart[k];
  const to = k + 1 < CLASSES.length ? deStart[k + 1] - 1 : deEnd;
  const listI = findLine(DE, (t) => t === `Zauberliste des ${c.gen}`, from, to);
  const subI = findLine(DE, (t) => t.startsWith(`${c.pre}-Unterklasse:`), from, to);
  if (listI >= 0) deLists[c.en] = parseSpellList(DE, listI, subI, 'de');
});

/** Englische Zaubernamen aus 5e-bits (Gegenprobe der Schreibweise) – optional. */
const bitsSpells = BITS && existsSync(join(BITS, 'Spells.json')) ? JSON.parse(readFileSync(join(BITS, 'Spells.json'), 'utf8')) : null;
const bitsSubclasses = BITS && existsSync(join(BITS, 'Subclasses.json')) ? JSON.parse(readFileSync(join(BITS, 'Subclasses.json'), 'utf8')) : null;

/**
 * Zuordnung deutsch → englisch: gleiche Stufe; Punkte für gleiche Schule, gleiche Klassenlisten, gleiche Besonderheit
 * und gleiche Kopfzeilen der Beschreibung (Zeitaufwand, Reichweite, Komponenten, Wirkungsdauer). Die besten Paare
 * zuerst, jedes nur einmal; knappe oder schwache Zuordnungen kommen in den Bericht.
 */
function matchSpells() {
  const sig = (lists) => {
    const m = new Map();
    for (const [cls, levels] of Object.entries(lists))
      for (const { level, spells } of levels)
        for (const s of spells) {
          const e = m.get(s.name) ?? { name: s.name, level, school: s.school, flags: s.flags, classes: [] };
          e.classes.push(cls);
          m.set(s.name, e);
        }
    return m;
  };
  const enLists = Object.fromEntries(EN_ORDER.filter((c) => en[c].spellList).map((c) => [c, en[c].spellList]));
  const de = sig(deLists);
  const enS = sig(enLists);
  if (process.env.DEBUG_SPELLS) for (const m of [de, enS]) for (const e of m.values()) console.error("SIG", JSON.stringify(e));
  const deDesc = spellDescriptions(DE, 'de');
  const enDesc = spellDescriptions(EN, 'en');
  const score = (d, e) => {
    if (d.level !== e.level) return -Infinity;
    const inter = d.classes.filter((c) => e.classes.includes(c)).length;
    const jac = inter / new Set([...d.classes, ...e.classes]).size;
    const dd = (deDesc.get(d.name) ?? '').split('|');
    const ed = (enDesc.get(e.name) ?? '').split('|');
    const desc = dd.filter((x, i) => x !== '' && x === ed[i]).length;
    return (d.school === e.school ? 3 : -5) + 4 * jac + (d.flags === e.flags ? 1 : 0) + 1.5 * desc;
  };
  const pairs = [];
  for (const d of de.values())
    for (const e of enS.values()) {
      const sc = score(d, e);
      if (sc > 0) pairs.push({ d, e, sc });
    }
  pairs.sort((x, y) => y.sc - x.sc);
  const map = new Map();
  const used = new Set();
  // Gleichstand nach allen Merkmalen (zwei Zaubertricks mit gleichem Kopf): von Hand
  for (const [d, e] of Object.entries(SPELL_TIES)) {
    map.set(d, e);
    used.add(e);
  }
  for (const p of pairs) {
    if (map.has(p.d.name) || used.has(p.e.name)) continue;
    map.set(p.d.name, p.e.name);
    used.add(p.e.name);
    const runner = pairs.find((q) => q.d === p.d && q.e !== p.e && !used.has(q.e.name));
    const close = runner && runner.sc >= p.sc - 1;
    if (p.sc < 10 || close) {
      const alt = runner ? `, sonst „${runner.e.name}“ ${runner.sc.toFixed(1)}` : '';
      note('Zauber', `„${p.d.name}“ → „${p.e.name}“ nur knapp (${p.sc.toFixed(1)}${alt}) – bitte prüfen`);
    }
  }
  for (const d of de.keys()) if (!map.has(d)) note('Zauber', `„${d}“ ohne englische Entsprechung`);
  for (const n of enS.keys()) if (!used.has(n)) note('Zauber', `englischer Zauber „${n}“ ohne deutsche Entsprechung`);
  if (process.env.DEBUG_SPELLS) for (const [d, e] of map) console.error('MAP', d, '→', e, deDesc.get(d), enDesc.get(e));
  return map;
}

/** Kurzform eines Zauberkopfes: „A|9|VSM|I“ – sprachneutral (Fuß → Meter). */
function spellDescriptions(L, lang) {
  const out = new Map();
  const ct = lang === 'en' ? 'Casting Time: ' : 'Zeitaufwand: ';
  const lvl = lang === 'en' ? /^(Level \d |\w+ Cantrip \()/ : /(zauber \d\. Grades|^Zaubertrick der )/;
  for (let i = 2; i < L.length - 4; i++) {
    if (!L[i].t.startsWith(ct)) continue;
    let n = i - 1;
    while (n > i - 4 && !lvl.test(L[n].t)) n--;
    if (!lvl.test(L[n].t)) continue;
    const name = tidy(L[n - 1].t);
    const get = (p) => {
      for (let k = i; k < i + 14 && k < L.length; k++) {
        if (k > i && L[k].t.startsWith(ct)) break;
        if (L[k].t.startsWith(p)) return L[k].t.slice(p.length);
      }
      return '';
    };
    const time = L[i].t.slice(ct.length);
    const range = lang === 'en' ? get('Range: ') : get('Reichweite: ');
    const comp = lang === 'en' ? get('Components: ') : get('Komponenten: ');
    const dur = lang === 'en' ? get('Duration: ') : get('Wirkungsdauer: ');
    const num = (s) => {
      const m = /([\d.,]+) (feet|foot|Meter|Metern|miles?|Kilometer)/.exec(s);
      if (!m) return /Self|Selbst/.test(s) ? 'self' : /Touch|Berührung/.test(s) ? 'touch' : String(s.length);
      const v = parseFloat(m[1].replace(/,/g, lang === 'de' ? '.' : ''));
      return /feet|foot/.test(m[2]) ? String(Math.round(v * 0.3 * 10) / 10) : /mile/.test(m[2]) ? 'mi' + v : /Kilometer/.test(m[2]) ? 'km' + v : String(v);
    };
    const comps = comp.replace(/\(.*$/, '').replace(/G/g, 'S').replace(/[^VSM]/g, '');
    const t = /Reaction|Reaktion/.test(time) ? 'R' : /Bonus/.test(time) ? 'B' : /^Action|^Aktion/.test(time) ? 'A' : time.replace(/\D/g, '');
    const conc = /Concentration|Konzentration/.test(dur) ? 'C' : '';
    const d = conc + (dur.replace(/\D/g, '') || (/Instant|Sofort|Unmittelbar/.test(dur) ? 'I' : String(dur.length)));
    if (!out.has(name)) out.set(name, [t, num(range), comps, d].join('|'));
  }
  return out;
}

const spellEn = matchSpells();
const spellId = (deName) => {
  const e = spellEn.get(deName) ?? spellEn.get(SPELL_ALIAS[deName]);
  if (!spellEn.has(deName) && e) note('Zauber', `„${deName}“ als „${SPELL_ALIAS[deName]}“ gelesen (andere Schreibweise im PDF)`);
  return e ? srdId('spells', srdSlug(e)) : null;
};
if (bitsSpells) {
  const bitsNames = new Set(bitsSpells.map((s) => srdSlug(s.name)));
  for (const e of new Set(spellEn.values())) if (!bitsNames.has(srdSlug(e))) note('Zauber', `„${e}“ (englisches PDF) fehlt in 5e-bits unter diesem Namen`);
}

/** Zauberzeile „Befehl, Brennende Hände, …“ → Inline mit Verweisen. */
function spellInline(text, at) {
  const out = [];
  tidy(text).split(', ').forEach((n, i) => {
    if (i) out.push(', ');
    const id = spellId(n);
    if (id) out.push({ type: 'ref', id, text: n });
    else {
      note(at, `Zauber „${n}“ unbekannt – als Text gelassen`);
      out.push(n);
    }
  });
  return compactInline(out);
}

// ---------------------------------------------------------------- Deutsch: Klassen umsetzen

const entries = [];
CLASSES.forEach((c, k) => {
  const from = deStart[k];
  const to = k + 1 < CLASSES.length ? deStart[k + 1] - 1 : deEnd;
  entries.push(convertClass(c, k, from, to));
});

function convertClass(c, k, from, to) {
  const cid = srdId('classes', srdSlug(c.en));
  const at = c.de;
  const L = DE.slice(from, to);
  const idx = (pred, s = 0) => findLine(L, pred, s);

  // --- Hauptmerkmale
  const becomeI = idx((t) => /^Ein .+ werden (\.\.\.|…)$/.test(t));
  const core = coreTraits(L.slice(0, becomeI).map((l) => l.t), at);

  // --- Klassentabelle herauslösen
  const tI = idx((t) => t === c.table);
  const { table, end: tEnd, names: tableNames } = classTable(L, tI, c, at);
  const cut = new Set();
  for (let i = tI; i < tEnd; i++) cut.add(i);

  // --- Tabellen im Text herauslösen (werden Bausteine an ihrer Stelle)
  const placed = new Map(); // Zeile → Baustein
  const subSpellRows = [];
  for (let i = 0; i < L.length; i++) {
    const spec = BODY_TABLES.find((s) => s.title === L[i].t);
    if (!spec || cut.has(i)) continue;
    const r = bodyTable(L, i, spec, at);
    for (let j = i; j < r.end; j++) cut.add(j);
    placed.set(i, { block: r.block });
    if (spec.sub) subSpellRows.push(...r.spellRows);
  }

  // --- Kästen (stehen im Rohtext am Seitenende): bis zum Seitenwechsel, werden Hinweis-Kasten eines Merkmals
  const boxes = [];
  for (const box of SIDEBARS.filter((b) => b.cls === c.en)) {
    const bI = idx((t, j) => t === box.title[0] && L[j + 1]?.t === (box.title[1] ?? L[j + 1]?.t));
    if (bI < 0) {
      note(at, `Kasten „${box.title.join(' ')}“ nicht gefunden`);
      continue;
    }
    let bEnd = bI + box.title.length;
    while (bEnd < L.length && L[bEnd].page === L[bI].page && !cut.has(bEnd)) bEnd++;
    const text = L.slice(bI + box.title.length, bEnd).map((l) => l.t);
    for (let j = bI; j < bEnd; j++) cut.add(j);
    boxes.push({ feature: box.feature, block: { type: 'note', c: [{ type: 'p', c: [{ type: 'b', text: tidy(box.title.reduce((a, b) => joinLines(a, b), '')) }] }, ...buildBlocks(text, { oracle })] } });
  }

  const lines = [];
  for (let i = 0; i < L.length; i++) {
    if (placed.has(i)) lines.push({ i, it: placed.get(i) });
    else if (!cut.has(i)) lines.push({ i, it: L[i].t });
  }
  const pick = (a, b) => lines.filter((x) => x.i >= a && x.i < b).map((x) => x.it);

  const featHeadI = idx((t) => t.startsWith('Klassenmerkmale des'));
  const featHeadSpan = L[featHeadI].t === `Klassenmerkmale des ${c.gen}` ? 1 : 2;
  const subI = idx((t) => t.startsWith(`${c.pre}-Unterklasse:`));
  const listI = idx((t) => t === `Zauberliste des ${c.gen}`);
  const optI = c.options ? idx((t) => t === c.options.de) : -1;
  const featEnd = Math.min(...[subI, listI, optI].filter((x) => x >= 0));

  const hs = headings(L, 0, L.length, /^(\d+)\. Stufe: (.+)$/);
  const clsHs = hs.filter((h) => h.i > featHeadI && h.i < featEnd);
  const subHs = hs.filter((h) => h.i > subI);

  // --- Text der Klasse: „Ein … werden …“ und Einleitung der Merkmale
  const become = pick(becomeI + 1, featHeadI);
  const multiI = become.findIndex((t) => t === 'Als Charakter mit Klassenkombination');
  const firstI = become.findIndex((t) => t === 'Als Charakter der 1. Stufe');
  const blocksOf = (items, opts = {}) => buildBlocks(items, { oracle, isHeading: optionHeading, ...opts });
  const body = [
    { type: 'h', level: 2, c: [L[becomeI].t.replace(/\s*(\.\.\.|…)$/, ' …')] },
    { type: 'h', level: 3, c: ['Als Charakter der 1. Stufe'] },
    ...blocksOf(become.slice(firstI + 1, multiI)),
    { type: 'h', level: 2, c: [`Klassenmerkmale des ${c.gen}`] },
    ...blocksOf(pick(featHeadI + featHeadSpan, clsHs[0].i)),
  ];
  const multiclass = blocksOf(become.slice(multiI + 1));

  // --- Merkmale
  const enC = en[c.en];
  const feats = featureList(clsHs, featEnd, pick, enC.cls, `${at}`, cid);
  for (const b of boxes) {
    const f = feats.find((x) => x.name === b.feature);
    if (f) f.body.push(b.block);
    else note(at, `Merkmal „${b.feature}“ für einen Kasten fehlt`);
  }
  if (c.options && optI >= 0) {
    // Optionen (Anrufungen, Metamagie) gehören zum Merkmal gleichen Namens
    const f = feats.find((x) => x.name === c.options.feature);
    const optEnd = Math.min(...[subI, listI].filter((x) => x > optI));
    if (f) f.body.push({ type: 'h', level: 2, c: [c.options.de] }, ...blocksOf(pick(optI + 1, optEnd), { isHeading: optionHeading }));
    else note(at, `Merkmal „${c.options.feature}“ für ${c.options.de} fehlt`);
  }

  // --- Unterklasse
  const subName = c.sub;
  const subNameLines = L[subI].t === `${c.pre}-Unterklasse:` ? [subI + 1] : [subI];
  let nameText = tidy(L[subI].t.slice(`${c.pre}-Unterklasse:`.length));
  let after = subI + 1;
  while (nameText.replace(/\s/g, '') !== subName.replace(/\s/g, '') && after < subI + 3) nameText = tidy(joinLines(nameText, L[after++].t));
  if (nameText !== subName) note(at, `Name der Unterklasse „${nameText}“ ≠ erwartet „${subName}“`);
  void subNameLines;
  const summary = tidy(L[after].t);
  const sid = `${cid}/${srdSlug(enC.subName)}`;
  const subFeats = featureList(subHs, L.length, pick, enC.sub, `${at}/${subName}`, sid);
  for (const f of subFeats) f.levels = [f.heading];
  const subBody = blocksOf(pick(after + 1, subHs[0].i));
  // Unterklassen-Tabelle: Stufen mit Merkmalen, ggf. Zauber
  const subRows = new Map();
  for (const f of subFeats) for (const l of f.levels) (subRows.get(l) ?? subRows.set(l, { level: l, cells: { features: [] } }).get(l)).cells.features.push(f.id);
  for (const r of subSpellRows) {
    const row = subRows.get(r.level) ?? subRows.set(r.level, { level: r.level, cells: {} }).get(r.level);
    row.cells.spells = r.ids;
  }
  const subCols = [{ key: 'features', name: 'Merkmale', type: 'refs' }];
  if (subSpellRows.length) subCols.push({ key: 'spells', name: 'Zauber', type: 'refs' });
  const subTable = {
    title: subName,
    first: 3,
    last: 20,
    columns: subCols,
    rows: [...subRows.values()].sort((a, b) => a.level - b.level),
  };
  if (bitsSubclasses) {
    const b = bitsSubclasses.find((s) => s.class?.index === srdSlug(c.en));
    if (!b) note(at, 'Unterklasse fehlt in 5e-bits');
    else {
      if (srdSlug(b.name) !== srdSlug(enC.subName)) note(at, `Unterklasse: PDF „${enC.subName}“ ≠ 5e-bits „${b.name}“`);
      const a = b.features.map((f) => `${f.level}:${srdSlug(f.name)}`).sort().join(' ');
      const z = subFeats.map((f) => `${f.levels[0]}:${srdSlug(f.nameEn)}`).sort().join(' ');
      if (a !== z) note(at, `Merkmale der Unterklasse weichen von 5e-bits ab:\n    5e-bits: ${a}\n    PDF:     ${z}`);
    }
  }

  // --- Tabelle der Klasse: Merkmale den Zeilen zuordnen; Platzhalter „Unterklassenmerkmal“
  const marker = { id: `${cid}/subclass-feature`, name: 'Unterklassenmerkmal', nameEn: 'Subclass Feature', levels: [], order: 0, body: [] };
  const norm = (s) => s.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');
  for (const row of table.rows) {
    const names = tableNames.get(row.level) ?? [];
    const ids = [];
    for (const n of names) {
      if (n === 'Unterklassenmerkmal') {
        marker.levels.push(row.level);
        ids.push(marker.id);
        continue;
      }
      const cands = feats.filter((f) => (norm(n) === norm(f.name) || norm(n).startsWith(norm(f.name))) && f.heading <= row.level);
      const f = cands.sort((a, b) => b.heading - a.heading)[0];
      if (!f) {
        note(at, `Tabelle Stufe ${row.level}: „${n}“ ohne Merkmal`);
        continue;
      }
      if (!f.levels.includes(row.level)) f.levels.push(row.level);
      // Zusatz wie gedruckt („Tatendrang (einmalig)“, „Mystisches Arkanum (Zauber des 6. Grades)“) bleibt am Verweis.
      const q = /^(.*?)\s*\(([^()]+)\)$/.exec(n);
      if (q && norm(q[1]) === norm(f.name) && !/\(/.test(f.name)) {
        ids.push({ id: f.id, note: q[2].trim() });
      } else ids.push(f.id);
    }
    // Merkmale mit Überschrift auf dieser Stufe, die die Tabelle (umbrochen) nicht zeigt
    for (const f of feats)
      if (f.heading === row.level && !ids.some((x) => (typeof x === 'string' ? x : x.id) === f.id)) {
        note(at, `Tabelle Stufe ${row.level}: „${f.name}“ ergänzt (in der Tabellenzeile nicht lesbar)`);
        f.levels.push(row.level);
        ids.push(f.id);
      }
    if (ids.length) row.cells.features = ids;
  }
  for (const f of feats) {
    if (!f.levels.length) {
      note(at, `Merkmal „${f.name}“ steht in keiner Tabellenzeile`);
      f.levels.push(f.heading);
    }
    f.levels.sort((a, b) => a - b);
  }
  if (marker.levels.length) {
    marker.body = [{ type: 'refs', label: subName, items: subFeats.filter((f) => f.levels.some((l) => marker.levels.includes(l))).map((f) => ({ id: f.id })) }];
    feats.push({ ...marker, heading: marker.levels[0], seq: 1e6 });
  }
  feats.sort((a, b) => a.heading - b.heading || a.seq - b.seq);
  feats.forEach((f, i) => (f.order = (i + 1) * 10));
  subFeats.forEach((f, i) => (f.order = (i + 1) * 10));
  // Stufen-Zeilen: Spaltenreihenfolge pb, features, …
  table.rows = table.rows.map((r) => ({ level: r.level, cells: Object.fromEntries(['pb', 'features', ...c.cols.map((x) => x.key)].filter((key) => r.cells[key] !== undefined).map((key) => [key, r.cells[key]])) }));

  // --- Zauberliste
  let spellList = null;
  if (listI >= 0) {
    const deL = deLists[c.en];
    const enL = enC.spellList;
    const byLevel = deL.map(({ level, spells }) => ({
      level,
      spells: spells.map((s) => spellId(s.name)).filter((x) => {
        if (!x) note(at, 'Zauberliste: Zauber ohne englischen Namen ausgelassen');
        return x;
      }),
    }));
    for (const { level, spells } of byLevel) {
      const e = enL?.find((x) => x.level === level);
      const want = (e?.spells ?? []).map((s) => srdId('spells', srdSlug(s.name))).sort().join(' ');
      if ([...spells].sort().join(' ') !== want) note(at, `Zauberliste Grad ${level} weicht vom englischen PDF ab`);
    }
    spellList = { id: `${cid}/spell-list`, name: `Zauberliste des ${c.gen}`, nameEn: `${c.en} Spell List`, byLevel };
  }

  const cast = spellcasting(feats);
  if (!!cast.key !== !!spellList) note(at, 'Zauberattribut und Zauberliste passen nicht zusammen');
  const clean = (f) => ({ id: f.id, name: f.name, nameEn: f.nameEn, levels: f.levels, order: f.order, body: f.body });
  return {
    id: cid,
    category: 'classes',
    name: c.de,
    nameEn: c.en,
    parent: srdId('group', 'classes'),
    order: (k + 1) * 10,
    body,
    pdfPage: L[0].page,
    ...core,
    spellcasting: cast.key,
    spellcastingText: cast.text,
    multiclass,
    table,
    features: feats.map(clean),
    subclasses: [{ id: sid, name: subName, nameEn: enC.subName, summary, body: subBody, table: subTable, features: subFeats.map(clean) }],
    spellList,
  };
}

/** „**Attribut zum Zauberwirken:** Dein Attribut zum Wirken der Bardenzauber ist Charisma.“ (Zauberwirken/Paktmagie). */
function spellcasting(feats) {
  for (const f of feats)
    for (const b of f.body)
      if (b.type === 'p' && typeof b.c[0] === 'object' && b.c[0].text === 'Attribut zum Zauberwirken:') {
        const m = /ist (\S+)\.$/.exec(String(b.c[2] ?? ''));
        if (m && ABILITY[m[1]]) return { key: ABILITY[m[1]], text: m[1] };
        note(f.id, `Zauberattribut unlesbar: „${String(b.c[2])}“`);
      }
  return { key: null, text: '' };
}

/** Merkmale aus Überschriften; englische Namen über Stufe (eindeutig) oder FEATURE_EN. */
function featureList(hs, end, pick, enHs, at, base) {
  const out = [];
  const seen = new Set();
  hs.forEach((h, j) => {
    const next = j + 1 < hs.length ? hs[j + 1].i : end;
    const sameEn = enHs.filter((e) => e.level === h.level);
    const sameDe = hs.filter((x) => x.level === h.level);
    let nameEn = FEATURE_EN[h.name];
    if (sameEn.length === 1 && sameDe.length === 1) {
      if (nameEn && srdSlug(nameEn) !== srdSlug(sameEn[0].name)) note(at, `„${h.name}“: Wörterbuch „${nameEn}“ ≠ PDF „${sameEn[0].name}“`);
      nameEn = sameEn[0].name;
    } else if (!nameEn) note(at, `„${h.name}“ (Stufe ${h.level}): englischer Name unbekannt`);
    else if (!sameEn.some((e) => srdSlug(e.name) === srdSlug(nameEn))) note(at, `„${h.name}“ → „${nameEn}“ steht nicht auf Stufe ${h.level} im englischen PDF`);
    nameEn = sameEn.find((e) => srdSlug(e.name) === srdSlug(nameEn ?? ''))?.name ?? nameEn ?? h.name;
    let slug = srdSlug(nameEn);
    if (seen.has(slug)) slug = `${slug}-${h.level}`;
    seen.add(slug);
    const body = buildBlocks(pick(h.i + h.span, next), { oracle, isHeading: optionHeading, inline: featInline });
    out.push({ id: `${base}/${slug}`, name: h.name, nameEn, levels: [], order: 0, body, heading: h.level, seq: j });
  });
  if (out.length !== enHs.length) note(at, `${out.length} Merkmale, englisches PDF ${enHs.length}`);
  return out;
}

/** Eindeutige Verweise im Text der Merkmale (ein falscher Verweis wäre schlimmer als keiner). */
function featInline(text) {
  const m = /^(.*?\bdas Talent )(Attributswerterhöhung)(\b.*)$/s.exec(text);
  if (m) return compactInline([...spellRefs(m[1]), { type: 'ref', id: srdId('feats', 'ability-score-improvement'), text: m[2] }, ...spellRefs(m[3])]);
  return spellRefs(text);
}

/** „den Zauber Mit Tieren sprechen“: Name eines bekannten Zaubers direkt nach „Zauber(s)“ → Verweis. */
function spellRefs(text) {
  if (!spellRefs.re) {
    const names = [...spellEn.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'));
    spellRefs.re = new RegExp(`(\\bZaubers? )(${names.join('|')})(?![\\wäöüßÄÖÜ-])`, 'g');
  }
  const out = [];
  let last = 0;
  for (const m of text.matchAll(spellRefs.re)) {
    const start = m.index + m[1].length;
    out.push(text.slice(last, start), { type: 'ref', id: spellId(m[2]), text: m[2] });
    last = start + m[2].length;
  }
  out.push(text.slice(last));
  return compactInline(out);
}

/**
 * Überschrift innerhalb eines Merkmals (Optionen wie „Aufsteigender Schritt“): kurze Zeile ohne Satzzeichen nach
 * einem Satzende, die im Fließtext-Auszug als eigene Zeile steht.
 */
function optionHeading(line, prev) {
  if (prev !== null && !/[.!?:“”)]$/.test(prev)) return 0;
  if (/[.!?:,;“”]$/.test(line) || !/^[A-ZÄÖÜ]/.test(line) || line.split(' ').length > 6) return 0;
  if (/^[•]/.test(line) || BODY_TABLE_TITLES.has(line)) return 0;
  return oracle.whole.has(line.replace(/\s+/g, '')) ? 3 : 0;
}

/** Hauptmerkmale: Bezeichnungen wie gedruckt. */
function coreTraits(lines, at) {
  const text = tidy(lines.slice(1).reduce((a, b) => joinLines(a, b), ''));
  const labels = ['Hauptattribut', 'Trefferpunktewürfel', 'Rettungswürfe, in denen du geübt bist', 'Fertigkeiten, in denen du geübt bist',
    'Übung im Umgang mit Waffen', 'Übung im Umgang mit Werkzeug', 'Rüstungsvertrautheit', 'Anfangsausrüstung'];
  const pos = labels.map((l) => ({ l, p: text.indexOf(l) })).filter((x) => x.p >= 0).sort((a, b) => a.p - b.p);
  const v = {};
  pos.forEach((x, i) => (v[x.l] = text.slice(x.p + x.l.length, i + 1 < pos.length ? pos[i + 1].p : undefined).trim()));
  for (const l of labels) if (v[l] === undefined && l !== 'Übung im Umgang mit Werkzeug') note(at, `Hauptmerkmal „${l}“ fehlt`);
  const abil = (s) => Object.entries(ABILITY).filter(([de]) => new RegExp(`\\b${de}\\b`).test(s)).map(([, k]) => k);
  let skills = v['Fertigkeiten, in denen du geübt bist'] ?? '';
  if (/^Dire /.test(skills)) skills = skills.replace(/^Dire /, 'Drei ');
  let tools = v['Übung im Umgang mit Werkzeug'] ?? '';
  if (/^Dire /.test(tools)) {
    note(at, 'Druckfehler „Dire“ → „Drei“ (Werkzeug)');
    tools = tools.replace(/^Dire /, 'Drei ');
  }
  const choose = /^(?:Wähle )?(\S+)/i.exec(skills.replace(/^Wähle /, ''))?.[1]?.toLowerCase();
  const hd = /^1W(\d+)/.exec(v['Trefferpunktewürfel'] ?? '');
  if (!hd) note(at, 'Trefferpunktewürfel unlesbar');
  const armor = v['Rüstungsvertrautheit'] ?? '';
  return {
    hitDie: hd ? `W${hd[1]}` : '',
    hitDieSize: hd ? Number(hd[1]) : 0,
    primaryAbilityText: v['Hauptattribut'] ?? '',
    primaryAbilities: abil(v['Hauptattribut'] ?? ''),
    saves: abil(v['Rettungswürfe, in denen du geübt bist'] ?? ''),
    savesText: v['Rettungswürfe, in denen du geübt bist'] ?? '',
    skills,
    skillChoose: NUMBER_WORD[choose] ?? (note(at, `Anzahl der Fertigkeiten unlesbar: „${skills}“`), 0),
    weapons: v['Übung im Umgang mit Waffen'] ?? '',
    armor: armor === 'Keine' ? 'Keine' : armor,
    tools,
    equipment: v['Anfangsausrüstung'] ?? '',
  };
}

/** Klassentabelle: Zeilen 1–20 mit Übungsbonus, Merkmalsnamen und Spalten. */
function classTable(L, tI, c, at) {
  const k = c.cols.length;
  let i = tI + 1;
  while (i < L.length && !/^1 \+2\b/.test(L[i].t)) i++;
  const rows = [];
  const names = new Map();
  for (let level = 1; level <= 20; level++) {
    const m = new RegExp(`^${level} \\+(\\d) ?(.*)$`).exec(L[i]?.t ?? '');
    if (!m) {
      note(at, `Klassentabelle: Zeile ${level} nicht gefunden („${L[i]?.t}“)`);
      break;
    }
    let text = m[2];
    i++;
    const done = () => tail(text, k) !== null;
    while (i < L.length && (!done() || (!new RegExp(`^${level + 1} \\+\\d\\b`).test(L[i].t) && level !== 20))) {
      text = joinLines(text, L[i].t);
      i++;
    }
    const t = tail(tidy(text), k);
    if (!t) {
      note(at, `Klassentabelle: Stufe ${level} unlesbar („${text}“)`);
      continue;
    }
    const cells = { pb: Number(m[1]) };
    c.cols.forEach((col, j) => {
      const v = t.values[j];
      if (/^[−—–-]$/.test(v)) return;
      if (col.type === 'number') {
        const n = Number(v.replace('+', '').replace(',', '.'));
        if (Number.isFinite(n)) cells[col.key] = n;
        else {
          note(at, `Klassentabelle: Stufe ${level}, ${col.name}: „${v}“ keine Zahl`);
          cells[col.key] = v;
        }
      } else cells[col.key] = v;
    });
    rows.push({ level, cells });
    names.set(level, t.rest === '' || /^[−—–-]$/.test(t.rest) ? [] : t.rest.split(/, (?![^(]*\))/).map((s) => s.trim()));
  }
  const table = {
    title: c.table,
    first: 1,
    last: 20,
    columns: [{ key: 'pb', name: 'Übungsbonus', type: 'number', sign: true }, { key: 'features', name: 'Klassenmerkmale', type: 'refs' },
      ...c.cols.map((x) => ({ ...x }))],
    rows,
  };
  return { table, end: i, names };
}

/** Die letzten k Werte einer Tabellenzeile; Rest = Merkmalsnamen. */
function tail(text, k) {
  const toks = text.trim().split(' ');
  const vals = [];
  while (vals.length < k && toks.length) {
    let t = toks.pop();
    if (t === 'm' && toks.length) t = `${toks.pop()} m`;
    if (!VALUE.test(t)) return null;
    vals.unshift(t);
  }
  if (vals.length < k) return null;
  return { values: vals, rest: toks.join(' ') };
}

/** Tabelle im Text eines Merkmals → table-Baustein (Zauber als Verweise). */
function bodyTable(L, i, spec, at) {
  let j = i + 1;
  for (const s of spec.skip) {
    if (L[j]?.t === s) j++;
    else note(at, `Tabelle „${spec.title}“: Kopfzeile „${s}“ erwartet, „${L[j]?.t}“ gefunden`);
  }
  const rows = [];
  for (; j < L.length; j++) {
    const t = L[j].t;
    if (spec.skip.includes(t)) continue; // Kopf nach Spaltenwechsel
    const m = spec.row.exec(t);
    if (m) {
      rows.push(m.slice(1));
      continue;
    }
    const last = rows[rows.length - 1];
    const lastCell = last?.[last.length - 1] ?? '';
    const short = t.split(' ').length <= 2 && !/[.:!?]$/.test(t) && !BODY_TABLE_TITLES.has(t) && !/^\d+\. Stufe:/.test(t);
    if (last && (lastCell.endsWith(',') || short) && spec.spells) {
      last[last.length - 1] = joinLines(lastCell, t);
      continue;
    }
    break;
  }
  const spellRows = [];
  void 0;
  const block = {
    type: 'table',
    title: spec.title,
    head: spec.head.map((h) => [h]),
    rows: rows.map((r) => {
      if (spec.spells) {
        const text = tidy(r[spec.spells - 1]);
        const c = spellInline(text, `${at}, Tabelle „${spec.title}“`);
        spellRows.push({ level: Number(r[0]), ids: c.filter((x) => typeof x === 'object').map((x) => x.id) });
        return [...r.slice(0, spec.spells - 1).map((x) => [tidy(x)]), c];
      }
      return r.map((x) => [tidy(x)]);
    }),
  };
  if (!rows.length) note(at, `Tabelle „${spec.title}“ ohne Zeilen`);
  return { block, end: j, spellRows };
}

// ---------------------------------------------------------------- Schreiben

const file = { format: 1, source: SRC, lang: 'de', category: 'classes', entries: sortEntries(entries) };
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'classes.json'), JSON.stringify(file, null, 1) + '\n', 'utf8');

const nFeat = entries.reduce((n, e) => n + e.features.length, 0);
const nSub = entries.reduce((n, e) => n + e.subclasses.length, 0);
const nSubFeat = entries.reduce((n, e) => n + e.subclasses.reduce((m, s) => m + s.features.length, 0), 0);
const nLists = entries.filter((e) => e.spellList).length;
console.error(`classes.json: ${entries.length} Klassen, ${nFeat} Klassenmerkmale, ${nSub} Unterklassen, ${nSubFeat} Unterklassenmerkmale, ${nLists} Zauberlisten, ${spellEn.size} Zauber zugeordnet`);
if (report.length) console.error(`\nBericht (${report.length}):\n- ${report.join('\n- ')}`);
void labelled;
