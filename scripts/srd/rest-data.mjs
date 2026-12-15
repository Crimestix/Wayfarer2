// Feste Daten für die Umsetzung von Regeln, Zuständen, Spezies, Hintergründen und Talenten (deutsches SRD 5.2.1).
// Englische Namen (für Kennung und Zweitnamen) aus dem englischen SRD 5.2.1 und den 5e-bits-Daten; deutsche Namen wie
// im deutschen PDF gedruckt. Nur Zuordnungen und Gliederung – der Text selbst kommt immer aus dem PDF.

/**
 * Kapitel des Regelteils: deutsche Überschrift, englischer Name, Seiten (gedruckt), Abschnitte (eigene Unterseiten)
 * und deren Unterabschnitte (Überschrift 2 im Abschnitt). `skip`: Abschnitte, die andere Teile des Datenstands
 * abdecken (Klassen, Zauber, Gegenstände, Wesen) – sie beenden nur den vorigen Abschnitt.
 */
export const CHAPTERS = [
  {
    de: 'Die Spielregeln', en: 'Playing the Game', from: 5, to: 21,
    sections: [
      { de: 'Spielrhythmus', en: 'Rhythm of Play' },
      { de: 'Die sechs Attribute', en: 'The Six Abilities' },
      { de: 'W20-Prüfungen', en: 'D20 Tests', sub: ['Attributswürfe', 'Rettungswürfe', 'Angriffswürfe', 'Vorteil und Nachteil'] },
      { de: 'Übung', en: 'Proficiency' },
      { de: 'Aktionen', en: 'Actions', sub: ['Bonusaktionen', 'Reaktionen'] },
      { de: 'Soziale Interaktion', en: 'Social Interaction' },
      { de: 'Erkundung', en: 'Exploration', sub: ['Lichtverhältnisse und Sicht', 'Sich verstecken', 'Mit Gegenständen interagieren', 'Gefahren', 'Reisen'] },
      {
        de: 'Kampf', en: 'Combat',
        sub: ['Der Kampfablauf', 'Bewegung und Positionierung', 'Einen Angriff ausführen', 'Fernkampfangriffe', 'Nahkampfangriffe', 'Berittener Kampf', 'Unterwasserkampf'],
      },
      {
        de: 'Schaden und Heilung', en: 'Damage and Healing',
        sub: ['Trefferpunkte', 'Schadenswürfe', 'Kritische Treffer', 'Rettungswürfe und Schaden', 'Schadensarten', 'Resistenz und Anfälligkeit', 'Immunität', 'Heilung', 'Auf 0 Trefferpunkte sinken', 'Temporäre Trefferpunkte'],
      },
    ],
  },
  {
    de: 'Charaktererstellung', en: 'Character Creation', from: 22, to: 32,
    sections: [
      { de: 'Einen Charakterbogen wählen', en: 'Choose a Character Sheet' },
      { de: 'Deinen Charakter erstellen', en: 'Create Your Character' },
      { de: 'Stufenaufstiege', en: 'Level Advancement' },
      { de: 'Auf höheren Stufen beginnen', en: 'Starting at Higher Levels' },
      { de: 'Klassenkombinationen', en: 'Multiclassing' },
      { de: 'Requisiten', en: 'Trinkets' },
    ],
  },
  {
    de: 'Charakterherkunft', en: 'Character Origins', from: 93, to: 93,
    sections: [
      { de: 'Charakterhintergründe', en: 'Character Backgrounds', stopAt: 'Beschreibungen der Hintergründe' },
      { de: 'Charakterspezies', en: 'Character Species', to: 94, stopAt: 'Beschreibungen der Spezies' },
    ],
  },
  // Einleitung des Kapitels steht als erste Seite in der Gruppe „Talente“ (sonst zwei gleichnamige Seiten nebeneinander).
  { de: 'Talente', en: 'Feats', from: 98, to: 98, stopAt: 'Herkunftstalente', sections: [], parent: 'feats', order: 0 },
  {
    de: 'Ausrüstung', en: 'Equipment', from: 101, to: 117,
    sections: [
      { de: 'Münzen', en: 'Coins' },
      { de: 'Waffen', en: 'Weapons' },
      { de: 'Rüstung', en: 'Armor' },
      { de: 'Werkzeug', en: 'Tools' },
      { de: 'Abenteurerausrüstung', en: 'Adventuring Gear' },
      { de: 'Reittiere und Fahrzeuge', en: 'Mounts and Vehicles' },
      { de: 'Lebenshaltungskosten', en: 'Lifestyle Expenses' },
      { de: 'Essen, Trinken und Unterkunft', en: 'Food, Drink, and Lodging' },
      { de: 'Mietlinge', en: 'Hirelings' },
      { de: 'Zauberwirken', en: 'Spellcasting' },
      { de: 'Magische Gegenstände', en: 'Magic Items' },
      { de: 'Nichtmagische Gegenstände herstellen', en: 'Crafting Nonmagical Items' },
      { de: 'Heiltränke brauen', en: 'Brewing Potions of Healing' },
      { de: 'Zauberschriftrollen verfassen', en: 'Scribing Spell Scrolls' },
    ],
  },
  {
    de: 'Zauber', en: 'Spells', from: 118, to: 122,
    sections: [
      { de: 'Zauber erhalten', en: 'Gaining Spells' },
      { de: 'Zauber wirken', en: 'Casting Spells', stopAt: 'Beschreibungen der Zauber' },
    ],
  },
  { de: 'Regelglossar', en: 'Rules Glossary', from: 203, to: 221, stopAt: 'Abenteuer', sections: [] },
  {
    de: 'Werkzeugkasten fürs Spiel', en: 'Gameplay Toolbox', from: 222, to: 235,
    sections: [
      { de: 'Reisegeschwindigkeit', en: 'Travel Pace' },
      { de: 'Einen Hintergrund erschaffen', en: 'Creating a Background' },
      { de: 'Flüche und magische Krankheiten', en: 'Curses and Magical Contagions' },
      { de: 'Umgebungseffekte', en: 'Environmental Effects' },
      { de: 'Furcht und psychischer Stress', en: 'Fear and Mental Stress' },
      { de: 'Gift', en: 'Poison' },
      { de: 'Fallen', en: 'Traps' },
      { de: 'Kampfbegegnungen', en: 'Combat Encounters' },
    ],
  },
  {
    de: 'Magische Gegenstände', en: 'Magic Items', from: 236, to: 242,
    sections: [
      { de: 'Kategorien magischer Gegenstände', en: 'Magic Item Categories' },
      { de: 'Seltenheit magischer Gegenstände', en: 'Magic Item Rarity' },
      { de: 'Einen magischen Gegenstand aktivieren', en: 'Activating a Magic Item' },
      { de: '„Nächstes Morgengrauen“', en: 'The Next Dawn' },
      { de: 'Verfluchte Gegenstände', en: 'Cursed Items' },
      { de: 'Haltbarkeit magischer Gegenstände', en: 'Magic Item Resilience' },
      { de: 'Magische Gegenstände herstellen', en: 'Crafting Magic Items' },
      { de: 'Intelligente magische Gegenstände', en: 'Sentient Magic Items', stopAt: 'Magische Gegenstände A–Z' },
    ],
  },
  {
    de: 'Monster', en: 'Monsters', from: 295, to: 300,
    sections: [
      { de: 'Übersicht: Wertekästen', en: 'Stat Block Overview' },
      { de: 'Elemente von Wertekästen', en: 'Parts of a Stat Block' },
      { de: 'Ein Monster spielen', en: 'Running a Monster', stopAt: 'Monster von A–Z' },
    ],
  },
];

/** Regelglossar: Überschrift wie gedruckt (mit Schlagwort) → englischer Name (ohne Schlagwort). */
export const GLOSSARY = [
  ['Abenteuer', 'Adventure'], ['Abrunden', 'Round Down'], ['Aktion', 'Action'], ['Anfälligkeit', 'Vulnerability'],
  ['Angriff (Aktion)', 'Attack'], ['Angriffswurf', 'Attack Roll'], ['Attributswert und -modifikator', 'Ability Score and Modifier'],
  ['Attributswurf', 'Ability Check'], ['Ausströmung (Wirkungsbereich)', 'Emanation'], ['Ausweichen (Aktion)', 'Dodge'],
  ['Beeinflussen (Aktion)', 'Influence'], ['Begegnung', 'Encounter'], ['Besessenheit', 'Possession'], ['Besetzter Bereich', 'Occupied Space'],
  ['Betäubt (Zustand)', 'Stunned'], ['Bewegungsrate', 'Speed'], ['Bewusstlos (Zustand)', 'Unconscious'], ['Bezaubert (Zustand)', 'Charmed'],
  ['Blind (Zustand)', 'Blinded'], ['Blindsicht', 'Blindsight'], ['Blutig', 'Bloodied'], ['Bonusaktion', 'Bonus Action'],
  ['Brand (Gefahr)', 'Burning'], ['Charakterbogen', 'Character Sheet'], ['Dämmriges Licht', 'Dim Light'], ['Deckung', 'Cover'],
  ['Dehydrierung (Gefahr)', 'Dehydration'], ['Dunkelheit', 'Darkness'], ['Dunkelsicht', 'Darkvision'], ['Einstimmung', 'Attunement'],
  ['Erfahrungspunkte', 'Experience Points'], ['Erschöpfung (Zustand)', 'Exhaustion'], ['Erschütterungssinn', 'Tremorsense'],
  ['Erstickung (Gefahr)', 'Suffocation'], ['Expertise', 'Expertise'], ['Feindlich gesinnt (Haltung)', 'Hostile'], ['Fertigkeit', 'Skill'],
  ['Festgesetzt (Zustand)', 'Restrained'], ['Fliegen', 'Flying'], ['Flüche', 'Curses'], ['Flugbewegungsrate', 'Fly Speed'],
  ['Freier Bereich', 'Unoccupied Space'], ['Freundlich gesinnt (Haltung)', 'Friendly'], ['Gefahr', 'Hazard'], ['Gegenstand', 'Object'],
  ['Gegenstände zerstören', 'Breaking Objects'], ['Gegner', 'Enemy'], ['Gelähmt (Zustand)', 'Paralyzed'], ['Gelegenheitsangriffe', 'Opportunity Attacks'],
  ['Gepackt (Zustand)', 'Grappled'], ['Gepackt halten', 'Grappling'], ['Gesinnung', 'Alignment'], ['Gestaltwandeln', 'Shape-Shifting'],
  ['Gleichgültig (Haltung)', 'Indifferent'], ['Gleichzeitige Effekte', 'Simultaneous Effects'], ['Grabbewegungsrate', 'Burrow Speed'],
  ['Größe', 'Size'], ['Haltung', 'Attitude'], ['Heilung', 'Healing'], ['Heldische Inspiration', 'Heroic Inspiration'], ['Helfen (Aktion)', 'Help'],
  ['Helles Licht', 'Bright Light'], ['Herausforderungsgrad', 'Challenge Rating'], ['Hochsprung', 'High Jump'], ['Illusionen', 'Illusions'],
  ['Immunität', 'Immunity'], ['Improvisierte Waffen', 'Improvised Weapons'], ['Initiative', 'Initiative'], ['Kampagne', 'Campaign'],
  ['Kampfunfähig (Zustand)', 'Incapacitated'], ['Kegel (Wirkungsbereich)', 'Cone'], ['Kletterbewegungsrate', 'Climb Speed'], ['Klettern', 'Climbing'],
  ['Komplett verschleiert', 'Heavily Obscured'], ['Konzentration', 'Concentration'], ['Kreatur', 'Creature'],
  ['Kreaturen in den Zustand Bewusstlos versetzen', 'Knocking Out a Creature'], ['Kreaturentyp', 'Creature Type'], ['Kriechen', 'Crawling'],
  ['Kritischer Treffer', 'Critical Hit'], ['Kugel (Wirkungsbereich)', 'Sphere'], ['Kurze Rast', 'Short Rest'], ['Lange Rast', 'Long Rest'],
  ['Leicht verschleiert', 'Lightly Obscured'], ['Liegend (Zustand)', 'Prone'], ['Linie (Wirkungsbereich)', 'Line'], ['Magie (Aktion)', 'Magic'],
  ['Magischer Effekt', 'Magical Effect'], ['Monster', 'Monster'], ['Nachteil', 'Disadvantage'], ['Nahkampfreichweite', 'Reach'],
  ['Nichtspielercharakter', 'Nonplayer Character'], ['Passive Wahrnehmung', 'Passive Perception'], ['Pro Tag', 'Per Day'], ['Reaktion', 'Reaction'],
  ['Resistenz', 'Resistance'], ['Rettungswurf', 'Saving Throw'], ['Ritual', 'Ritual'], ['Rückzug (Aktion)', 'Disengage'], ['Rüstungsklasse', 'Armor Class'],
  ['Rüstungsvertrautheit', 'Armor Training'], ['RW', 'Save'], ['Schaden', 'Damage'], ['Schadensarten', 'Damage Types'],
  ['Schadensschwellenwert', 'Damage Threshold'], ['Schadenswurf', 'Damage Roll'], ['Schweben', 'Hover'], ['Schwieriges Gelände', 'Difficult Terrain'],
  ['Schwierigkeitsgrad', 'Difficulty Class'], ['Schwimmbewegungsrate', 'Swim Speed'], ['Schwimmen', 'Swimming'], ['Spielercharakter', 'Player Character'],
  ['Springen', 'Jumping'], ['Spurt (Aktion)', 'Dash'], ['Stabil', 'Stable'], ['Studieren (Aktion)', 'Study'], ['Sturz (Gefahr)', 'Falling'],
  ['Suchen (Aktion)', 'Search'], ['Taub (Zustand)', 'Deafened'], ['Telepathie', 'Telepathy'], ['Teleportation', 'Teleportation'],
  ['Temporäre Trefferpunkte', 'Temporary Hit Points'], ['Todesrettungswurf', 'Death Saving Throw'], ['Tot', 'Dead'], ['Traglast', 'Carrying Capacity'],
  ['Trefferpunkte', 'Hit Points'], ['Trefferpunktewürfel', 'Hit Point Dice'], ['Überraschung', 'Surprise'], ['Übung', 'Proficiency'],
  ['Unsichtbar (Zustand)', 'Invisible'], ['Unterernährung (Gefahr)', 'Malnutrition'], ['Verängstigt (Zustand)', 'Frightened'], ['Verbündeter', 'Ally'],
  ['Vergiftet (Zustand)', 'Poisoned'], ['Verstecken (Aktion)', 'Hide'], ['Versteinert (Zustand)', 'Petrified'], ['Verwenden (Aktion)', 'Utilize'],
  ['Vorbereiten (Aktion)', 'Ready'], ['Vorteil', 'Advantage'], ['W20-Prüfung', 'D20 Test'], ['Waffe', 'Weapon'], ['Waffenangriff', 'Weapon Attack'],
  ['Waffenloser Angriff', 'Unarmed Strike'], ['Wahrer Blick', 'Truesight'], ['Weitsprung', 'Long Jump'], ['Wertekasten', 'Stat Block'],
  ['Wirkungsbereich', 'Area of Effect'], ['Würfel (Wirkungsbereich)', 'Cube'], ['Zauber', 'Spell'], ['Zauberangriff', 'Spell Attack'],
  ['Zauberfokus', 'Spellcasting Focus'], ['Zaubertrick', 'Cantrip'], ['Ziel', 'Target'], ['Zustand', 'Condition'], ['Zylinder (Wirkungsbereich)', 'Cylinder'],
];

/** Hintergründe: deutscher Name → englischer Name (5e-bits). */
export const BACKGROUNDS = [
  ['Akolyth', 'Acolyte'], ['Krimineller', 'Criminal'], ['Soldat', 'Soldier'], ['Weiser', 'Sage'],
];

/** Spezies: deutscher Name → englischer Name, Merkmale (Labels wie gedruckt, in Druckreihenfolge). */
export const SPECIES = [
  { de: 'Drachenblütiger', en: 'Dragonborn', traits: ['Drakonische Abstammung', 'Drakonischer Flug', 'Dunkelsicht', 'Schadensresistenz', 'Odemwaffe'] },
  { de: 'Elf', en: 'Elf', traits: ['Dunkelsicht', 'Elfische Abstammung', 'Feenblut', 'Scharfe Sinne', 'Trance'] },
  { de: 'Gnom', en: 'Gnome', traits: ['Dunkelsicht', 'Gnomische Abstammung', 'Gnomische Gerissenheit'], sub: ['Felsengnom', 'Waldgnom'] },
  { de: 'Goliath', en: 'Goliath', traits: ['Große Gestalt', 'Kräftiger Körperbau', 'Riesische Abstammung'] },
  { de: 'Halbling', en: 'Halfling', traits: ['Angeborene Verstohlenheit', 'Halblingsgewandtheit', 'Halblingsglück', 'Tapferkeit'] },
  { de: 'Mensch', en: 'Human', traits: ['Einfallsreich', 'Geschickt', 'Vielseitig'] },
  { de: 'Ork', en: 'Orc', traits: ['Adrenalinrausch', 'Dunkelsicht', 'Durchhaltevermögen'] },
  { de: 'Tiefling', en: 'Tiefling', traits: ['Außerweltliche Präsenz', 'Dunkelsicht', 'Unholdisches Erbe'] },
  { de: 'Zwerg', en: 'Dwarf', traits: ['Dunkelsicht', 'Steingespür', 'Zwergische Unverwüstlichkeit', 'Zwergische Zähigkeit'] },
];

/**
 * Tabellen der Spezies (im Absatztext zerfallen, daher von Hand aus dem PDF): Merkmal, in dessen Text sie stehen,
 * Titel, Kopf, Zeilen. `cells`: Bruchstücke, an denen die zerfallenen Zeilen im Text erkannt und entfernt werden.
 */
export const SPECIES_TABLES = [
  {
    species: 'Drachenblütiger', trait: 'Drakonische Abstammung', title: 'Drakonische Ahnen',
    head: ['Drache', 'Schadensart'],
    rows: [
      ['Blau', 'Blitz'], ['Bronze', 'Blitz'], ['Gold', 'Feuer'], ['Grün', 'Gift'], ['Kupfer', 'Säure'],
      ['Messing', 'Feuer'], ['Rot', 'Feuer'], ['Schwarz', 'Säure'], ['Silber', 'Kälte'], ['Weiß', 'Kälte'],
    ],
  },
  {
    species: 'Elf', trait: 'Elfische Abstammung', title: 'Elfische Abstammungen',
    head: ['Abstammung', '1. Stufe', '3. Stufe', '5. Stufe'],
    rows: [
      ['Drow', 'Die Reichweite deiner Dunkelsicht ist auf 36 Meter erhöht. Außerdem kennst du den Zaubertrick Tanzende Lichter.', 'Feenfeuer', 'Dunkelheit'],
      ['Hochelf', 'Du kennst den Zaubertrick Taschenspielerei. Wann immer du eine lange Rast beendest, kannst du diesen Zaubertrick durch einen anderen Zaubertrick von der Zauberliste des Magiers ersetzen.', 'Magie entdecken', 'Nebelschritt'],
      ['Waldelf', 'Deine Bewegungsrate ist auf zehn Meter erhöht. Außerdem kennst du den Zaubertrick Druidenkunst.', 'Lange Schritte', 'Spurloses Gehen'],
    ],
  },
  {
    species: 'Tiefling', trait: 'Unholdisches Erbe', title: 'Unholdisches Erbe',
    head: ['Erbe', '1. Stufe', '3. Stufe', '5. Stufe'],
    rows: [
      ['Abyssisch', 'Du bist gegen Giftschaden resistent. Außerdem kennst du den Zaubertrick Gift versprühen.', 'Strahl der Übelkeit', 'Person festhalten'],
      ['Chthonisch', 'Du bist gegen nekrotischen Schaden resistent. Außerdem kennst du den Zaubertrick Kalte Hand.', 'Falsches Leben', 'Schwächestrahl'],
      ['Infernalisch', 'Du bist gegen Feuerschaden resistent. Außerdem kennst du den Zaubertrick Feuerpfeil.', 'Höllischer Tadel', 'Dunkelheit'],
    ],
  },
];

/** Talente: deutscher Name → englischer Name (5e-bits), Kategorie. */
export const FEATS = [
  ['Begabt', 'Skilled', 'origin'], ['Eingeweihter der Magie', 'Magic Initiate', 'origin'], ['Wachsam', 'Alert', 'origin'],
  ['Wilder Angreifer', 'Savage Attacker', 'origin'],
  ['Attributswerterhöhung', 'Ability Score Improvement', 'general'], ['Ringer', 'Grappler', 'general'],
  ['Bogenschießen', 'Archery', 'fighting-style'], ['Kampf mit großen Waffen', 'Great Weapon Fighting', 'fighting-style'],
  ['Verteidigung', 'Defense', 'fighting-style'], ['Zwei-Waffen-Kampf', 'Two-Weapon Fighting', 'fighting-style'],
  ['Gabe des Dimensionsreisens', 'Boon of Dimensional Travel', 'epic-boon'], ['Gabe der Kampffertigkeit', 'Boon of Combat Prowess', 'epic-boon'],
  ['Gabe des Nachtgeists', 'Boon of the Night Spirit', 'epic-boon'], ['Gabe des Schicksals', 'Boon of Fate', 'epic-boon'],
  ['Gabe des Unwiderstehlichen Angriffs', 'Boon of Irresistible Offense', 'epic-boon'], ['Gabe des Wahren Blicks', 'Boon of Truesight', 'epic-boon'],
  ['Gabe der Zaubererinnerung', 'Boon of Spell Recall', 'epic-boon'],
];

export const FEAT_GROUPS = { origin: 'Herkunftstalente', general: 'Allgemeine Talente', 'fighting-style': 'Kampfstil-Talente', 'epic-boon': 'Epische-Gabe-Talente' };

export const ABILITIES = { Stärke: 'str', Geschicklichkeit: 'dex', Konstitution: 'con', Intelligenz: 'int', Weisheit: 'wis', Charisma: 'cha' };
