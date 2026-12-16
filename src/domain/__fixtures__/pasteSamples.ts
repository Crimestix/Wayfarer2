/**
 * Erfundene Beispieltexte für den Einfüge-Import (docs/einfuege-import.md, Testfälle). Öffentliches Repository: alle
 * Namen und Sätze sind ausgedacht (eigene Welt), nur der Aufbau folgt dem, was D&D Beyond (HTML) bzw. ein PDF (Klartext)
 * in die Zwischenablage legt. Kein Satz aus einem Buch. Gemeinsam benutzt von KERN-A und KERN-B – nur ergänzen, nie
 * einen vorhandenen Text ändern (andere Tests verlassen sich darauf).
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
