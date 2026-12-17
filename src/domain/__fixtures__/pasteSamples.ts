/**
 * Erfundene Beispieltexte für den Einfüge-Import (docs/einfuege-import.md, Testfälle). Öffentliches Repository: alle
 * Namen und Sätze sind ausgedacht (eigene Welt), nur der Aufbau folgt dem, was D&D Beyond (HTML) bzw. ein PDF (Klartext)
 * in die Zwischenablage legt. Kein Satz aus einem Buch (gleich bleiben nur kurze Satzteile, die der Erkenner braucht).
 * Gemeinsam benutzt von KERN-A und KERN-B – Änderungen nur mit allen Tests, die sich darauf verlassen.
 */

// ---------------------------------------------------------------- HTML, englisch: Unterklasse

export const EN_HTML_SUBCLASS = `
<h1>Path of the Ember Heart</h1>
<p><em>Barbarian Subclass</em></p>
<p>Barbarians of the Ember Heart keep a coal from their home hearth glowing behind their ribs.</p>
<h3>Level 3: Kindled Fury</h3>
<p>While your Rage is active, your melee weapon hits deal an extra 1d4 Fire damage. You can use this benefit a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.</p>
<h3>Level 3: Ashen Tongue</h3>
<p>You gain proficiency in the Intimidation skill, and you learn to speak, read, and write Primordial.</p>
<h3>Level 6: Hearthward</h3>
<p>You have Resistance to Cold damage. When a creature within 10 feet of you takes damage, you can take a Reaction to reduce that damage by 1d10. Once you use this feature, you can't use it again until you finish a Short or Long Rest.</p>
<h3>Level 10: Smoke Stride</h3>
<p>Your Speed increases by 10 feet, and you gain Darkvision with a range of 60 feet.</p>
<h3>Level 14: Heart of the Pyre</h3>
<p>As a Bonus Action, you can flare the coal for 1 minute. While it burns, you shed Bright Light in a 20-foot radius. You can do this once per Long Rest.</p>
<table>
  <caption>Ember Heart Spells</caption>
  <thead><tr><th>Barbarian Level</th><th>Spells</th></tr></thead>
  <tbody>
    <tr><td>3</td><td>Light, Burning Hands</td></tr>
    <tr><td>5</td><td>Heat Metal</td></tr>
  </tbody>
</table>
`;

// ---------------------------------------------------------------- HTML, deutsch: Unterklasse

export const DE_HTML_SUBCLASS = `
<h1>Pfad des Glutherzens</h1>
<p><em>Barbar-Unterklasse</em></p>
<p>Barbaren des Glutherzens tragen ein Stück Herdglut ihrer Heimat in der Brust.</p>
<h3>Stufe 3: Entfachte Wut</h3>
<p>Solange dein Kampfrausch aktiv ist, verursachen deine Nahkampftreffer zusätzlich 1W4 Feuerschaden. Du kannst diesen Vorteil so oft nutzen, wie dein Übungsbonus beträgt, und erhältst alle verbrauchten Anwendungen zurück, wenn du eine Lange Rast beendest.</p>
<h3>Stufe 6: Herdwacht</h3>
<p>Du hast Resistenz gegen Kälteschaden. Als Reaktion kannst du den Schaden einer Kreatur im Umkreis von 3 Metern um 1W10 verringern. Danach kannst du dieses Merkmal erst wieder nach einer Kurzen oder Langen Rast nutzen.</p>
<h3>Stufe 10: Rauchschritt</h3>
<p>Deine Bewegungsrate steigt um 3 Meter, und du erhältst Dunkelsicht mit einer Reichweite von 18 Metern.</p>
<h3>Stufe 14: Herz des Scheiterhaufens</h3>
<p>Als Bonusaktion lässt du die Glut für 1 Minute auflodern. Einmal pro Langer Rast.</p>
`;

// ---------------------------------------------------------------- HTML, englisch: mehrere Zauber hintereinander

export const EN_HTML_SPELLS = `
<h2>Lantern of Quiet Paths</h2>
<p><em>Level 2 Divination (Bard, Wizard)</em></p>
<p><strong>Casting Time:</strong> Action or Ritual</p>
<p><strong>Range:</strong> Self</p>
<p><strong>Components:</strong> V, S, M (a candle stub)</p>
<p><strong>Duration:</strong> Concentration, up to 1 hour</p>
<p>A pale lantern of light floats beside you and leans toward the nearest hidden door within 60 feet.</p>
<p><strong><em>Using a Higher-Level Spell Slot.</em></strong> The range increases by 30 feet for each spell slot level above 2.</p>
<h2>Thistle Spark</h2>
<p><em>Evocation Cantrip (Druid, Sorcerer)</em></p>
<p><strong>Casting Time:</strong> Action</p>
<p><strong>Range:</strong> 60 feet</p>
<p><strong>Components:</strong> V, S</p>
<p><strong>Duration:</strong> Instantaneous</p>
<p>A burr of green sparks strikes one creature you can see. Make a ranged spell attack. On a hit, the target takes 1d8 Lightning damage.</p>
<p><strong><em>Cantrip Upgrade.</em></strong> The damage increases by 1d8 when you reach levels 5, 11, and 17.</p>
`;

// ---------------------------------------------------------------- PDF-Text, deutsch: Zauber mit Trennung und Fußzeile

export const DE_PDF_SPELL = `Laterne der stillen Pfade
Erkenntnismagie des 2. Grades (Barde, Magier)
Zeitaufwand: Aktion oder Ritual
Reichweite: Selbst
Komponenten: V, G, M (ein Kerzen-
stummel)
Wirkungsdauer: Konzentration, bis zu 1 Stunde
Eine blasse Laterne aus Licht schwebt neben dir und neigt sich zur nächsten verbor-
genen Tür im Umkreis von 18 Metern. Sie leuchtet in Feuer- und Eis-
farben, solange du dich konzentrierst.
Auf höheren Graden: Die Reichweite steigt für jeden Grad über 2 um 9 Meter.
Elaris-Kompendium 213
`;

// ---------------------------------------------------------------- PDF-Text, englisch: Klasse mit Stufentabelle

export const EN_PDF_CLASS = `Lanternkeeper
Core Lanternkeeper Traits
Primary Ability    Wisdom
Hit Point Die    D8 per Lanternkeeper level
Saving Throw Proficiencies    Wisdom and Charisma
Skill Proficiencies    Choose 2: Insight, Medicine, Perception, or Survival
Weapon Proficiencies    Simple weapons
Armor Training    Light armor and Shields

Level    Proficiency Bonus    Class Features    Glimmers
1    +2    Wick Sense, Spellcasting    2
2    +2    Shade Step    2
3    +2    Lanternkeeper Subclass    3

Elaris Compendium    41

Level 1: Wick Sense
You can sense candles, lamps, and fires within 30 feet of you. You can use this feature a number of
times equal to your Wisdom modifier (minimum of once), and you regain all expended uses when you
finish a Long Rest.

Level 2: Shade Step
As a Bonus Action, you teleport up to 15 feet to an unoccupied space you can see that is in Dim Light
or Darkness.

Elaris Compendium    42
`;

// ---------------------------------------------------------------- HTML, deutsch: Talent

export const DE_HTML_FEAT = `
<h2>Funkenhüter</h2>
<p><em>Herkunftstalent</em></p>
<p>Du hast gelernt, kleine Flammen zu hüten. Du erhältst folgende Vorzüge.</p>
<p><strong><em>Glutsprache.</em></strong> Du erhältst Übung in der Fertigkeit Naturkunde.</p>
<p><strong><em>Warme Hände.</em></strong> Als Aktion kannst du eine Kreatur, die du berührst, wärmen. Sie erhält 1W4 temporäre Trefferpunkte. Du kannst dies einmal pro Langer Rast tun.</p>
`;

export const EN_HTML_FEAT_GENERAL = `
<h2>Moss Walker</h2>
<p><em>General Feat (Prerequisite: Level 4+)</em></p>
<p>You gain the following benefits.</p>
<p><strong><em>Ability Score Increase.</em></strong> Increase your Strength or Constitution score by 1, to a maximum of 20.</p>
<p><strong><em>Soft Tread.</em></strong> Difficult Terrain made of plants doesn't cost you extra movement.</p>
`;

// ---------------------------------------------------------------- HTML, englisch: Hintergrund

export const EN_HTML_BACKGROUND = `
<h2>Lamplighter</h2>
<p><strong>Ability Scores:</strong> Dexterity, Wisdom, Charisma</p>
<p><strong>Feat:</strong> Alert (see chapter 5)</p>
<p><strong>Skill Proficiencies:</strong> Perception and Stealth</p>
<p><strong>Tool Proficiency:</strong> Tinker's Tools</p>
<p><strong>Equipment:</strong> <em>Choose A or B:</em> (A) Tinker's Tools, Lamp, 2 flasks of Oil, Traveler's Clothes, 9 GP; or (B) 50 GP</p>
<p>You walked the night streets of the harbor town with a long pole and a pocket full of wicks.</p>
`;

// ---------------------------------------------------------------- HTML, deutsch: Spezies

export const DE_HTML_SPECIES = `
<h2>Moosling</h2>
<p>Mooslinge sind kleine, geduldige Leute aus den Nebelwäldern von Elaris.</p>
<p><strong>Kreaturtyp:</strong> Humanoide</p>
<p><strong>Größe:</strong> Klein (etwa 90–120 cm)</p>
<p><strong>Bewegungsrate:</strong> 9 Meter</p>
<p>Als Moosling hast du folgende Merkmale.</p>
<p><strong><em>Dunkelsicht.</em></strong> Du hast Dunkelsicht mit einer Reichweite von 18 Metern.</p>
<p><strong><em>Waldruhe.</em></strong> Du hast Vorteil bei Rettungswürfen gegen den Zustand Verängstigt.</p>
<p><strong><em>Sporenwolke.</em></strong> Als Bonusaktion stößt du eine Wolke aus Sporen aus. Du kannst dieses Merkmal so oft nutzen, wie dein Übungsbonus beträgt, und erhältst alle Anwendungen nach einer Langen Rast zurück.</p>
`;

// ---------------------------------------------------------------- HTML, englisch: magischer Gegenstand

export const EN_HTML_ITEM = `
<h2>Lantern of the Drowned Choir</h2>
<p><em>Wondrous Item, Rare (Requires Attunement by a Bard or Cleric)</em></p>
<p>This green-glass lantern hums faintly. While it is lit, you can take a Magic action to hear the last words spoken within 30 feet of it. Once used, this property can't be used again until the next dawn.</p>
<p><strong>Weight:</strong> 2 lb.</p>
`;

// ---------------------------------------------------------------- PDF-Text, deutsch: Gegenstand mit Kopfzeile

export const DE_PDF_ITEM = `Elaris-Kompendium
Mantel der Nebelfähre
Wundersamer Gegenstand, ungewöhnlich (erfordert Einstimmung)
Solange du diesen grauen Mantel trägst, hast du Vorteil bei Würfen auf Geschicklichkeit (Heimlich-
keit), wenn du dich in Nebel befindest.
Elaris-Kompendium
Einmal pro Tag kannst du als Bonusaktion für 1 Minute unsichtbar werden.
`;

// ---------------------------------------------------------------- Lose Seite (keine Regel)

export const DE_PLAIN_LORE = `Die Brückenwächter von Varn

Seit dem dritten Winter nach dem Bruch bewachen die Brückenwächter die alte Steinbrücke.
Niemand weiß, wer sie bezahlt.
`;

// ---------------------------------------------------------------- Klartext vor dem ersten Titel

export const EN_HTML_LOOSE_THEN_SPELL = `
<p>Notes from the archive, page 3.</p>
<h2>Thistle Spark</h2>
<p><em>Evocation Cantrip (Druid, Sorcerer)</em></p>
<p><strong>Casting Time:</strong> Action</p>
<p><strong>Range:</strong> 60 feet</p>
<p><strong>Components:</strong> V, S</p>
<p><strong>Duration:</strong> Instantaneous</p>
<p>A burr of green sparks strikes one creature you can see.</p>
`;

// ---------------------------------------------------------------- D&D-Beyond-Gerüst (2024-Klassenseite)
// Nur das Gerüst ist nachgebaut (Tags, Klassen-Attribute, Überschriften „Level n:“, „Core X Traits“, „X Subclasses“,
// Quellenzeile in der HGROUP). Alle Namen der Unterklassen, Merkmale und alle Sätze sind erfunden.

/** Eine Unterklasse im Gerüst von D&D Beyond (HGROUP mit Quellenzeile, dann der Inhalt im DIV). */
const ddbSub = (name: string, body: string): string => `
<hgroup class="subitems-list-details-header"><h2>${name}</h2><p>Player’s Handbook</p></hgroup>
<div class="subitems-list-details-item">${body}</div>`;

const LANTERN_WARDEN = ddbSub('Lantern Warden', `
<p><em>Keep a small flame alive where the road grows dark.</em></p>
<p>Lantern Wardens are Fighters who walk ahead of caravans with a hooded lamp and a heavy shield.</p>
<h4>Level 3: Steady Glow</h4>
<p>As a Bonus Action, you can unhood your lamp. It sheds Bright Light in a 20-foot radius for 1 minute. You can do this a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.</p>
<h4>Level 7: Ward Light</h4>
<p>You have Resistance to Necrotic damage while your lamp is unhooded.</p>
<h3>Tending the Wick</h3>
<p>Wardens trade stories about the oldest lamp on the coast road. Nobody agrees on who lit it first.</p>
<h4>Level 10: Long Shadow</h4>
<p>Your Speed increases by 10 feet while you carry the lamp.</p>`);

const RUNE_SQUIRE = ddbSub('Rune Squire', `
<p><em>Scratch small runes into every buckle.</em></p>
<p>A Rune Squire learns a handful of spells from an old armorer and keeps them stitched into a glove.</p>
<h4>Level 3: Rune Squire Spells</h4>
<p>You always have certain spells prepared after you reach particular levels in this class.</p>
<table>
  <thead><tr><th>Fighter Level</th><th>Spells</th></tr></thead>
  <tbody>
    <tr><td>3</td><td>Glimmer Thread</td></tr>
    <tr><td>5</td><td>Copper Ward</td></tr>
  </tbody>
</table>
<h4>Level 7: Etched Edge</h4>
<p>Once per Long Rest, you can etch a rune onto a weapon you hold.</p>`);

const GALE_MARSHAL = ddbSub('Gale Marshal', `
<p><em>Shout orders that carry over any storm.</em></p>
<p>Gale Marshals drill their companions on windy cliffs until every command sounds like thunder.</p>
<h4>Level 3: Carrying Voice</h4>
<p>You gain proficiency in the Persuasion skill.</p>
<h4>Level 15: Eye of the Storm</h4>
<p>As a Reaction, you can let an ally within 30 feet of you move up to half its Speed.</p>`);

/** (a) Ausschnitt ab „Fighter Subclasses“: drei Kämpfer-Unterklassen ohne Schlüsselwort im Namen. */
export const EN_DDB_FIGHTER_SUBCLASSES = `
<h2>Fighter Subclasses</h2>
<p>A Fighter subclass is a path of training. Each path below grants features at the levels listed.</p>
${LANTERN_WARDEN}
${RUNE_SQUIRE}
${GALE_MARSHAL}
`;

/** (b) Eine einzelne Unterklasse ohne die „Subclasses“-Überschrift; die Beschreibung erwähnt „Fighters“. */
export const EN_DDB_SINGLE_SUBCLASS = ddbSub('Hollow Blade', `
<p><em>Fight with the patience of an empty bell.</em></p>
<p>Hollow Blades are Fighters who train in silence. Many Fighters think they are odd, but few would face one.</p>
<h4>Level 3: Quiet Stance</h4>
<p>You gain proficiency in the Stealth skill.</p>
<h4>Level 7: Ringing Parry</h4>
<p>As a Reaction, you can add 2 to your Armor Class against one attack. Once you use this feature, you can't use it again until you finish a Short or Long Rest.</p>`);

/** (b2) Drittel-Zauberer-Unterklasse: Zaubertabelle im Merkmal „Spellcasting“ mit zweizeiliger Kopfzeile wie bei D&D Beyond. */
export const EN_DDB_THIRD_CASTER = `
<h2>Rogue Subclasses</h2>
${ddbSub('Ink Pilferer', `
<p><em>Steal words right off the page.</em></p>
<p>Ink Pilferers are Rogues who copy a few small spells into the lining of their coats.</p>
<h4>Level 3: Spellcasting</h4>
<p>You have learned to cast spells. Intelligence is your spellcasting ability for these spells. You choose them from the Wizard spell list.</p>
<table>
  <caption>Ink Pilferer Spellcasting</caption>
  <thead>
    <tr><th></th><th></th><th></th><th colspan="3">Spell Slots per Spell Level</th></tr>
    <tr><th>Rogue Level</th><th>Cantrips</th><th>Prepared Spells</th><th>1</th><th>2</th><th>3</th></tr>
  </thead>
  <tbody>
    <tr><td>3</td><td>3</td><td>3</td><td>2</td><td>—</td><td>—</td></tr>
    <tr><td>4</td><td>3</td><td>4</td><td>3</td><td>—</td><td>—</td></tr>
    <tr><td>7</td><td>3</td><td>5</td><td>4</td><td>2</td><td>—</td></tr>
    <tr><td>13</td><td>4</td><td>9</td><td>4</td><td>3</td><td>2</td></tr>
  </tbody>
</table>
<h4>Level 3: Smudged Hand</h4>
<p>You can cast a small trick of ink as a Bonus Action.</p>
<h4>Level 9: Blotted Exit</h4>
<p>You gain proficiency in the Sleight of Hand skill.</p>`)}
`;

/** Drittel-Zauberer ohne Spalte „Cantrips“ (Zaubertricks nur im Text), einzeilige Kopfzeile mit Geviertstrichen. Erfunden. */
export const EN_DDB_THIRD_CASTER_TEXT_CANTRIPS = `
<h2>Fighter Subclasses</h2>
${ddbSub('Rune Squire', `
<p><em>Carve a few sparks into your shield.</em></p>
<h4>Level 3: Spellcasting</h4>
<p>You have learned to channel small sparks. <strong>Cantrips.</strong> You know two cantrips of your choice from the Wizard spell list. A new Fighter level lets you trade one of them for a different spark. At Fighter level 10, you learn one more Wizard cantrip of your choice.</p>
<p><strong>Spellcasting Ability.</strong> Intelligence is your spellcasting ability for these spells.</p>
<table>
  <thead>
    <tr><th>Fighter Level</th><th>Spells Prepared</th><th>—Spell Slots per Spell Level— 1</th><th>2</th><th>3</th><th>4</th></tr>
  </thead>
  <tbody>
    <tr><td>3</td><td>3</td><td>2</td><td>—</td><td>—</td><td>—</td></tr>
    <tr><td>7</td><td>5</td><td>4</td><td>2</td><td>—</td><td>—</td></tr>
    <tr><td>10</td><td>7</td><td>4</td><td>3</td><td>—</td><td>—</td></tr>
    <tr><td>13</td><td>9</td><td>4</td><td>3</td><td>2</td><td>—</td></tr>
    <tr><td>19</td><td>13</td><td>4</td><td>3</td><td>3</td><td>1</td></tr>
  </tbody>
</table>
<h4>Level 7: Spark Guard</h4>
<p>You gain proficiency in the Arcana skill.</p>`)}
`;

/** Unterklasse mit Auswahl aus einem eigenen Teil und Würfelvorrat (Aufbau wie ein Kampfmeister). Erfunden. */
export const EN_DDB_DRILL_SERGEANT = `
<h2>Fighter Subclasses</h2>
${ddbSub('Drill Sergeant', `
<p><em>Bark orders, win fights.</em></p>
<h4>Level 3: Drill Command</h4>
<p>Your shouted drills are fueled by Drill Dice.</p>
<p><strong>Drills.</strong> To start, you learn three drills of your choice from the list in Drill Options; a single swing carries one drill at most. Later you gain two additional drills of your choice at Fighter levels 7, 10, and 15.</p>
<p><strong>Drill Dice.</strong> You have four Drill Dice (d8s) and spend one with every drill. A Short or Long Rest lets you regain every spent Drill Die. At Fighter levels 7 (five dice total) and 15 (six dice total) the pool of Drill Dice grows.</p>
<h4>Level 3: Drill Options</h4>
<p>The drills are listed here in alphabetical order.</p>
<h5>Brace Call</h5>
<p>When a creature hits you, you can spend one Drill Die to shout and reduce the damage.</p>
<h5>Double Time</h5>
<p>As a Bonus Action, you spend one Drill Die and move up to half your Speed.</p>
<h5>Hold the Line</h5>
<p>Prerequisite: Level 7+ Fighter</p>
<p>When an ally next to you is hit, you spend one Drill Die and add it to their AC.</p>
<h5>Rally Cry</h5>
<p>As a Bonus Action, you spend one Drill Die to give an ally Temporary Hit Points.</p>
<h4>Level 10: Sharper Drills</h4>
<p>Your Drill Die becomes a d10.</p>
<h4>Level 18: Iron Drills</h4>
<p>Your Drill Die becomes a d12.</p>`)}
`;

/** Kopf einer Klassenseite: Titel „X Class Details“ und Tabelle „Core X Traits“ (Beschriftung mit H2 darin). */
const ddbCore = (name: string, rows: [string, string][]): string => `
<h1>${name} Class Details</h1>
<table class="table-compendium">
  <caption><h2>Core ${name} Traits</h2></caption>
  <tbody>
    ${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('\n    ')}
  </tbody>
</table>`;

/** (c) Eine ganze erfundene Klasse (außerhalb des SRD) im Gerüst von D&D Beyond, mit Zauberplatz-Kopfzeile. */
export const EN_DDB_TINKERER_CLASS = `
${ddbCore('Tinkerer', [
  ['Primary Ability', 'Intelligence'],
  ['Hit Point Die', 'D6 per Tinkerer level'],
  ['Saving Throw Proficiencies', 'Constitution and Intelligence'],
  ['Skill Proficiencies', 'Choose 2: Arcana, History, Investigation, or Sleight of Hand'],
  ['Weapon Proficiencies', 'Simple weapons'],
  ['Tool Proficiencies', "Tinker's Tools"],
  ['Armor Training', 'Light armor'],
  ['Starting Equipment', 'Choose A or B: (A) Tinker’s Tools, Dagger, and 12 GP; or (B) 40 GP'],
])}
<p>Tinkerers fill their pockets with springs and spare cogs, and every problem looks to them like a broken clock.</p>
<h3>Becoming a Tinkerer...</h3>
<h4>As a Level 1 Tinkerer</h4>
<ul><li>Gain all the traits in the Core Tinkerer Traits table.</li><li>Gain the Tinkerer’s level 1 features.</li></ul>
<h4>As a Multiclass Tinkerer</h4>
<ul><li>Gain the Hit Point Die from the Core Tinkerer Traits table.</li></ul>
<table>
  <caption><h2>Tinkerer Features</h2></caption>
  <thead>
    <tr><th></th><th></th><th></th><th colspan="2">Spell Slots per Spell Level</th></tr>
    <tr><th>Level</th><th>Proficiency Bonus</th><th>Class Features</th><th>1</th><th>2</th></tr>
  </thead>
  <tbody>
    <tr><td>1</td><td>+2</td><td>Cog Sense, Spellcasting</td><td>2</td><td>—</td></tr>
    <tr><td>2</td><td>+2</td><td>Spare Parts</td><td>2</td><td>—</td></tr>
    <tr><td>3</td><td>+2</td><td>Tinkerer Subclass</td><td>3</td><td>—</td></tr>
    <tr><td>5</td><td>+3</td><td>—</td><td>4</td><td>2</td></tr>
  </tbody>
</table>
<h2>Tinkerer Class Features</h2>
<p>As a Tinkerer, you gain the following class features when you reach the specified Tinkerer levels.</p>
<h4>Level 1: Cog Sense</h4>
<p>You can tell whether an object within 10 feet of you has moving parts.</p>
<h4>Level 2: Spare Parts</h4>
<p>You always carry a pouch of spare parts. Once per Long Rest, you can mend a broken object.</p>
<h4>Level 3: Tinkerer Subclass</h4>
<p>You gain a Tinkerer subclass of your choice. A subclass is a specialization that grants you features at certain Tinkerer levels.</p>
<h2>Tinkerer Subclasses</h2>
<p>A Tinkerer subclass is a workshop tradition. Pick one of the traditions below.</p>
${ddbSub('Clockwork Choir', `
<p><em>Make the gears sing.</em></p>
<p>Members of the Clockwork Choir tune their gadgets until they hum together.</p>
<h4>Level 3: Humming Gear</h4>
<p>As a Bonus Action, you can set a gear humming for 1 minute.</p>
<h4>Level 6: Harmonic Shell</h4>
<p>You have Resistance to Thunder damage.</p>`)}
${ddbSub('Rustwright', `
<p><em>Nothing is ever truly broken.</em></p>
<p>Rustwrights love old iron and the stories it tells.</p>
<h4>Level 3: Flaking Touch</h4>
<p>You gain proficiency in the Investigation skill.</p>
<h4>Level 9: Iron Patience</h4>
<p>Once per Long Rest, you can hold an iron door shut with a touch.</p>`)}
`;

/** (d) Ganze Seite einer SRD-Klasse (Fighter) – nur das Gerüst, alle Sätze und Unterklassen erfunden. */
export const EN_DDB_FIGHTER_CLASS = `
${ddbCore('Fighter', [
  ['Primary Ability', 'Strength or Dexterity'],
  ['Hit Point Die', 'D10 per Fighter level'],
  ['Saving Throw Proficiencies', 'Strength and Constitution'],
  ['Skill Proficiencies', 'Choose 2: Acrobatics, Athletics, History, or Perception'],
  ['Weapon Proficiencies', 'Simple and Martial weapons'],
  ['Armor Training', 'Light, Medium, and Heavy armor and Shields'],
  ['Starting Equipment', 'Choose A or B: (A) Chain Mail and 4 GP; or (B) 150 GP'],
])}
<p>Fighters in this invented world guard bridges, granaries, and the odd lighthouse.</p>
<h3>Becoming a Fighter...</h3>
<h4>As a Level 1 Fighter</h4>
<ul><li>Gain all the traits in the Core Fighter Traits table.</li></ul>
<table>
  <caption><h2>Fighter Features</h2></caption>
  <thead><tr><th>Level</th><th>Proficiency Bonus</th><th>Class Features</th></tr></thead>
  <tbody>
    <tr><td>1</td><td>+2</td><td>Fighting Style, Second Wind</td></tr>
    <tr><td>3</td><td>+2</td><td>Fighter Subclass</td></tr>
  </tbody>
</table>
<h2>Fighter Class Features</h2>
<h4>Level 1: Fighting Style</h4>
<p>You pick a way of fighting that suits the bridge you guard.</p>
<h4>Level 1: Second Wind</h4>
<p>As a Bonus Action, you can catch your breath and regain a few Hit Points.</p>
<h4>Level 3: Fighter Subclass</h4>
<p>You gain a Fighter subclass of your choice.</p>
<h2>Fighter Subclasses</h2>
<p>A Fighter subclass is a path of training. Each path below grants features at the levels listed.</p>
${LANTERN_WARDEN}
${GALE_MARSHAL}
`;
