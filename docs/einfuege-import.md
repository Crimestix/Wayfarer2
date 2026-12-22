# Einfüge-Import „Aus Text übernehmen …“ – Vertrag

Stand 16. 12. 2026, mit dem Spielleiter vereinbart. Er besitzt die Bücher, markiert und kopiert **selbst** Text (D&D
Beyond oder PDF) und fügt ihn in Weltwerk ein. Weltwerk macht daraus fertige Seiten wie beim SRD-Import – Gliederung,
Werte-Block, Regelbausteine – und zeigt vorher alles in einer Vorschau.

**Grundsätze (gelten für jede Datei unten):**

- Nur **neue** Seiten. Nie wird eine vorhandene Seite geändert, überschrieben, verschoben oder gelöscht.
- Nie Daten verlieren: Jeder eingefügte Satz landet auf einer Seite (als Text, als Wert oder beides). Was als Wert
  erkannt und deshalb aus dem Text genommen wird, ist ausdrücklich in `consumed` aufgeführt; alles andere bleibt Text.
- Nie einschränken: Unsicheres ist ein Hinweis (`PasteHint`), nie ein Hindernis. Art, Ziel, Titel und Doppel-Wahl sind
  vor dem Anlegen änderbar. Nichts ist Pflicht.
- Nichts erfinden: Eine Regel-Wirkung entsteht nur aus einem gedruckten Satz. Nicht Gefundenes bleibt auf der Vorgabe
  von `emptyRule` mit Hinweis `field-missing`.
- Der Text bleibt in seiner Sprache (Englisch bleibt Englisch). Übersetzt wird nichts; nur die Regel-**Kennungen**
  (Fertigkeit `stealth`, Schaden `cold` …) sind sprachunabhängig.
- Öffentliches Repository: Tests nur mit erfundenen Texten (`src/domain/__fixtures__/pasteSamples.ts`) oder SRD 5.2.1
  aus `content/srd-5.2.1`. Nie Text aus Spielerhandbuch, Xanathar, Tasha … eintippen oder nachahmen. Kein Zugriff auf
  D&D Beyond, kein Abgrasen, kein Herunterladen.
- Fachlogik rein in `src/domain/paste*.ts` mit vitest; die Komponente rechnet nicht. TypeScript strikt, keine `any`.

## 0. Kette und Dateien

```
Zwischenablage (text/html, text/plain)
  └─ UI: DOMParser → htmlTreeFromDom(doc.body)            → PasteHtmlNode | null
pasteParse(html, text)                                     → PasteDoc          KERN-A
pasteEntries(doc)                                          → PasteEntry[]      KERN-A
  (retypeEntry, joinWithPrevious – Änderungen des Spielleiters)
buildPasteContext(pages, makeId, now, near?)               → PasteContext      KERN-B
inferRules(entry)                                          → PasteInference    KERN-B (von entryToPages gerufen)
entryToPages(entry, ctx)                                   → PasteDraftSet     KERN-B
planPasteImport(sets, choices, pages, now)                 → PastePlan         KERN-B
  └─ UI: ws.put(plan.pages, { immediate: true })  · Zurücknehmen: ws.put(undoPasteImport(plan.created, get, now))
```

Alle Typen: `src/domain/pasteTypes.ts` (gehört dem Vertrag). Stubs liegen an (leere Ergebnisse, `tsc` grün).

### Entscheidung: HTML-Bereinigung ohne DOM im Kern

Der Kern bekommt einen **schlichten Baum** (`PasteHtmlNode`), kein DOM. Gründe:

1. vitest läuft mit `environment: 'node'` (vite.config.ts); dort gibt es kein `DOMParser`. Der Kern bleibt damit in jedem
   Test ohne Umgebungswechsel prüfbar, Tests können Bäume auch von Hand bauen.
2. Einen eigenen HTML-Zerleger zu schreiben wäre fehleranfällig (D&D Beyond liefert verschachtelte `span`/`div`,
   Entitäten, Windows-Fragmentkopf `<!--StartFragment-->`). Der Browser bzw. die Webview von Tauri zerlegt das
   zuverlässig – also macht das das UI mit `new DOMParser().parseFromString(html, 'text/html')`.
3. Keine neue Abhängigkeit. `htmlTreeFromDom` (KERN-A, `pasteHtml.ts`) liest nur die Schnittstelle des übergebenen
   Knotens (`DomLike`: nodeType, nodeName, nodeValue, childNodes, getAttribute) – keine globalen DOM-Namen. Tests von
   `htmlTreeFromDom` nutzen jsdom (schon Entwicklungs-Abhängigkeit, siehe `src/editor/*.test.ts`) mit der Kopfzeile
   `// @vitest-environment jsdom`; alle anderen Tests bleiben in `node`.

## 1. Gliederung: `pasteParse(html, text) → PasteDoc` (KERN-A)

`html !== null` (und der Baum hat Text) → HTML-Weg (`htmlToBlocks`), sonst Klartext-Weg (`healPdfLines` +
`plainToBlocks`). `doc.lang` aus `detectLanguage` über den ganzen Text.

### 1.1 HTML (`pasteHtml.ts`)

- `htmlTreeFromDom`: Kommentare, `script`, `style`, `head`, `meta`, `link`, `button`, `svg`, `img` fallen weg, ebenso
  unsichtbare Elemente samt Inhalt (Attribut `hidden`, `aria-hidden="true"`, `display:none`, `visibility:hidden`). Tags
  klein. Attribute nur `style`, `class`, `colspan`, `rowspan`. Text unverändert (Entitäten sind schon aufgelöst).
- `htmlToBlocks`:
  - `h1`–`h6` → `h` mit Ebene. `p`, `div` mit Text, `blockquote` → `p`. `<br><br>` trennt Absätze; ein einzelnes `<br>`
    wird ein Leerzeichen – außer vor einem fetten „Etikett:“ (`<br><strong>Range:</strong> …`), dort trennt es auch.
  - `ul`/`ol` > `li` → Liste (verschachtelt erlaubt).
  - `table` → `table`: `caption` oder fetter Absatz direkt davor (wenn er auf „Spells“/„Zauber“/„Table“/„Tabelle“
    endet) → `caption`; erste Zeile aus `th` oder in `thead` → `head`; `colspan` wird mit leeren Zellen aufgefüllt;
    alle Zeilen gleich breit.
  - Marken: `strong`, `b`, `font-weight ≥ 600`/`bold` → `b`; `em`, `i`, `font-style: italic` → `i`. Nachbarn mit
    gleichen Marken verschmelzen; Leerraum geglättet (keine doppelten, keine am Rand eines Absatzes).
  - Links (`a`): nur der Text bleibt. Leere Absätze und reine Leerzeichen fallen weg.
- Klartext im HTML (`pasteParse`): steht aller Text in `<pre>`, oder ergibt das HTML nur einen Absatz ohne jede
  Struktur, während der Klartext ≥ 3 Zeilen hat, gilt der Klartext-Weg (1.2) – so bleiben Zeilen und Spalten erhalten.

### 1.2 Klartext / PDF (`pastePlain.ts`)

- `healPdfLines(text, lang)`:
  - Zeilenenden vereinheitlichen. Eine kurze Zeile (≤ 60 Zeichen, ohne Satzzeichen am Ende), die **mindestens zweimal
    gleich** vorkommt (auch mit angehängter Seitenzahl „Elaris Compendium 41“), ist Kopf-/Fußzeile und fällt weg →
    Hinweis `pdf-cleaned` (mit der Zeile im Text) – aber nur, wenn sie **mindestens einmal an einem Seitenwechsel**
    steht: trägt eine Seitenzahl, steht neben einer Seitenzahl, einem Seitenvorschub (`\f`), am Anfang/Ende des Texts
    oder neben einer solchen Kopf-/Fußzeile. **Nie** Kopf-/Fußzeile sind Zeilen, die Daten tragen: bekannte Kopfzeilen
    („Range: 60 feet“, „Zeitaufwand: Aktion“, „Größe: Klein“), Grad-, Art- und Kategorie-Zeilen, Merkmal-Überschriften.
  - Seitenzahlen: „Seite 4“, „– 5 –“ immer; eine Zeile **nur mit einer Zahl** nur neben einer Leerzeile, dem Rand des
    Texts oder einer Kopf-/Fußzeile – und nie, wenn daneben eine kurze Zelle ohne Satzende oder eine weitere Zahl steht
    (Tabellen aus dem PDF: „Charges⏎3⏎Weight⏎2“ bleibt).
  - Trennstrich am Zeilenende: `Buchstabe-⏎kleinbuchstabe` → zusammen ohne Strich („verbor-⏎genen“ → „verborgenen“).
    **Bleibt** mit Strich, wenn das nächste Wort ein Bindewort ist (de: und, oder, bis, sowie; en: and, or, to) →
    „Feuer- und“; oder groß beginnt („Nord-⏎Süd“ → „Nord-Süd“, „Kerzen-⏎stummel“ → „Kerzenstummel“).
- `plainToBlocks(lines, lang)`:
  - Leerzeile = Absatzgrenze. Sonst gehören Folgezeilen zum Absatz, außer die Zeile endet mit `.`, `:`, `!`, `?` und die
    nächste beginnt groß **und** ist kurz genug, um eine Überschrift oder Kopfzeile zu sein (siehe unten).
  - Kopfzeilen der Art `Wort(e): Wert` (Casting Time, Range, Zeitaufwand, Reichweite, Weight, Gewicht …) bleiben eigene
    Absätze; der Teil bis `:` wird `b` (damit KERN-B dasselbe sieht wie bei HTML).
  - Grad-Zeile eines Zaubers („Erkenntnismagie des 2. Grades (…)“, „Level 2 Divination (…)“) und Art-Zeile eines
    Gegenstands („Wundersamer Gegenstand, ungewöhnlich (…)“) bleiben eigene Absätze.
  - Merkmal-Überschriften `Level 3: Name` / `Stufe 3: Name` / `3rd-Level Feature` sind eigene Zeilen → `h` Ebene 3.
  - Titel: die erste nicht leere Zeile → `h` Ebene 1, wenn sie kurz ist (≤ 60 Zeichen) und nicht mit Satzzeichen endet.
    Weitere geratene Überschriften (kurz, ohne Satzende, gefolgt von einem Absatz) → `h` Ebene 2 + Hinweis
    `heading-unsure`. Steht davor nur ein Satzende (keine Leerzeile, kein Titel, keine Tabelle, keine Kopfzeile), muss
    die Zeile wie eine Überschrift gebaut sein: jedes Wort groß außer kleinen Bindewörtern, das letzte kein Artikel und
    keine Präposition („Die Fischer“ ja, „Die Kreatur muss dann einen erfolgreichen“ nein).
  - Listen: Zeilen mit `•`, `-`, `–`, `1.`/`1)` am Anfang.
  - Tabellen: ≥ 2 Folgezeilen, die sich an Läufen von ≥ 2 Leerzeichen (oder Tab) in gleich viele (≥ 2) Spalten teilen.
    Erste Zeile ist `head`, wenn sie keine Zahl in Spalte 1 hat. Immer Hinweis `table-unsure`. Teilt es sich nicht
    sauber (PDF hat Spalten zu einfachen Leerzeichen gemacht): Absätze + Hinweis `table-unsure` („Tabelle nicht
    erkannt – als Text übernommen“).
  - Satzende-Leerraum glätten. Nie ein Wort ändern.

### 1.3 Sprache

`detectLanguage(text)`: Zählen von Kennwörtern. en: the, you, your, of, and, Level, Casting Time, Range, Duration,
Proficiency, Rest, Action, feet. de: der, die, das, und, du, dein, Stufe, Zeitaufwand, Reichweite, Wirkungsdauer, Übung,
Rast, Aktion, Meter, Umlaute/ß zählen doppelt. Mehrheit mit Vorsprung ≥ 30 % → `sure`; sonst Mehrheit (Gleichstand:
`de`) `unsure` + Hinweis `lang-unsure` im Doc. Jeder Eintrag bekommt seine eigene Sprache (gemischte Einfügungen).

### 1.4 Hinweis beim Einfügen

`looksStructured(html, text)`: geprüft werden höchstens die ersten 20 000 Zeichen Klartext (ein ganzes Kapitel friert
das Einfügen nicht ein; `plainToBlocks` rechnet ohnehin linear); ≥ 600 Zeichen **und** (≥ 2 Stufen-Überschriften `Level n:`/`Stufe n:` **oder** eine
Zauber-Grad-Zeile mit ≥ 2 Kopfzeilen **oder** Titel + ≥ 3 Überschriften). Nur für den Hinweis im Editor.

## 2. Einträge: `pasteEntries(doc) → PasteEntry[]` (KERN-A)

### 2.1 Aufteilen

- Kandidaten-Titel: die oberste Überschriftsebene im Dokument. Kommt sie genau einmal vor, ist sie der Titel eines
  einzigen Eintrags; die Ebenen darunter sind Teile.
- Kommt die oberste Ebene mehrfach vor (mehrere Zauber, Talente, Gegenstände hintereinander) → je Überschrift ein
  Eintrag.
- Zauber-Folgen ohne Überschriften (PDF): eine kurze Zeile, der unmittelbar eine Grad-Zeile folgt, beginnt einen
  Eintrag.
- Text vor dem ersten Titel → eigener Eintrag `page` mit Titel aus dem ersten Satz (≤ 60 Zeichen) und Hinweis
  `loose-text`. „Mit vorherigem zusammenlegen“ am nächsten Eintrag: der **hintere** bleibt Grundlage (Titel, Art,
  Sicherheit, Schlüssel und Wahl), der lose Text steht vorn als Einleitung. Zwei echte Einträge: der vordere bleibt,
  der Titel des hinteren wird `h` Ebene 2. Ohne jede Überschrift: ein Eintrag, Titel = erste Zeile.
- `key` = `e<Index>`; `title` = Text der Überschrift ohne Marken, Leerraum geglättet; `blocks` = alles danach bis zum
  nächsten Eintrag.

### 2.2 Art erkennen (erste passende Regel gewinnt; `sure`, wenn das Muster eindeutig ist)

| Art | Muster (en / de), meist in den ersten 3 Bausteinen |
|---|---|
| `spell` | Grad-Zeile: `Level n <Schule>`, `<Schule> Cantrip` / `<Schule> des n. Grades`, `<Schule>-Zaubertrick`, `Zaubertrick der <Schule>`, `n. Grad, <Schule>`; dazu ≥ 2 von Casting Time/Range/Components/Duration bzw. Zeitaufwand/Reichweite/Komponenten/Wirkungsdauer |
| `subclass` | Zeile `<Klasse> Subclass` / `<Klasse>-Unterklasse` / `Unterklasse des/der <Klasse>` **oder** Teile `Level n:`/`Stufe n:` (Überschrift H3–H5 oder Absatzanfang) mit kleinster Stufe ≥ 2 und kein Klassenkopf – **unabhängig vom Namen** („Battle Master“, „Thief“); Kopf in `hgroup.subitems-list-details-header` mit Teilen; Eintrag unter „X Subclasses“ mit Teilen |
| `class` | `Core <Name> Traits` / `Hit Point Die` / `Trefferpunktwürfel` / Stufentabelle mit Spalte `Class Features`/`Klassenmerkmale`, Teile ab `Level 1:` |
| `feat` | Zeile `Origin Feat`, `General Feat`, `Fighting Style Feat`, `Epic Boon Feat` / `Herkunftstalent`, `Allgemeines Talent`, `Kampfstil-Talent`, `Epische Gabe`; optional `(Prerequisite: …)` / `(Voraussetzung: …)` |
| `background` | ≥ 2 Kopfzeilen von Ability Scores, Feat, Skill Proficiencies, Tool Proficiency, Equipment / Attributswerte, Talent, Fertigkeitsübungen, Werkzeugübung, Ausrüstung |
| `species` | ≥ 2 Kopfzeilen von Creature Type, Size, Speed / Kreaturtyp, Größe, Bewegungsrate |
| `item` | Zeile `<Art>, <Seltenheit>` mit Art Wondrous Item, Armor, Weapon, Ring, Potion, Rod, Scroll, Staff, Wand / Wundersamer Gegenstand, Rüstung, Waffe, Ring, Trank, Zepter, Schriftrolle, Stab, Zauberstab und Seltenheit Common…Artifact / gewöhnlich…Artefakt; optional `(Requires Attunement …)` / `(erfordert Einstimmung …)` |
| `page` | sonst; `kindSure: 'unsure'` + Hinweis `kind-unsure`, wenn ein schwaches Muster da war |

### 2.3 Teile, Einleitung, Elternname

- Klasse, Unterklasse: Teile = Überschriften unter dem Titel (`style: 'heading'`), `level` aus `Level n:` / `Stufe n:`
  / `n. Stufe:` / `nth-Level` (Name ohne diesen Vorsatz). Unterklasse ohne Überschriften (PDF): Absätze, die mit
  `Level n: Name` beginnen.
- Spezies, Talent: Teile = Absätze, die mit einem fetten (oder fett-kursiven) Lauf enden auf `.` oder `:` beginnen
  (`style: 'lead'`); im PDF: `Name. Satz…` mit ≤ 5 Wörtern vor dem Punkt, nur wenn ≥ 2 solche Absätze folgen.
- `intro` = alles vor dem ersten Teil.
- `parentName` (nur Unterklasse), in dieser Reihenfolge: gedruckte Unterklassen-Zeile im Eintrag; `listParent`
  (Überschrift „X Subclasses“/„X-Unterklassen“ davor oder ganze Klassenseite im selben Einfügen); häufigster
  Klassenname im Text – zuerst das starke Zeichen „<Klasse> Level“ (Tabellenkopf „Fighter Level“, „your Rogue
  level“, „Stufe als Kämpfer“, „Kämpferstufe“) im ganzen Eintrag, dann die Häufigkeit (Bard/Bards/Bard’s,
  Fighter/Fighters, Kämpfer/Kämpfers, Barden …; ein Name in beiden Sprachen wie „Paladin“ zählt einmal; Sätze mit
  „spell list“/„Zauberliste“ zählen nicht; erst Einleitung, dann ganzer Eintrag; nur eindeutig) + Hinweis „Klasse
  aus dem Text geschlossen“ und Ziel unsicher (`parentSure: 'unsure'`); sonst – nennen alle anderen Unterklassen dieses
  Einfügens dieselbe Klasse – deren Klasse + Hinweis. Sonst null.
- `retypeEntry(entry, kind)` rechnet Teile/`parentName` für die neue Art neu; `joinWithPrevious` legt zwei Einträge
  zusammen (zweiter Titel wird `h` Ebene 2).

## 3. Abbildung: `entryToPages(entry, ctx) → PasteDraftSet` (KERN-B)

### 3.1 Kontext

`buildPasteContext(pages, makeId, now, near?)` sucht in lebenden Seiten (nicht im Papierkorb) Feldlisten des SRD:
Werte-Blöcke mit `stats.define` und Kennung `srd521-fs-<key>` für `spell`, `item`, `feature`, `species`,
`background`, `feat`, `class` (über `blockSources`). `fieldSets[key] = { ref: {page: <Seite>, key: <Block-Kennung>},
fields: <Kopie der Felder> }`. Vorlagen des SRD: lebende Seiten `srd521-template-<art>` (spell, item, class,
subclass, feature, species, background, feat) → `kindIds` und Symbol.

### 3.2 Seiten je Art

Gemeinsam (wie srdImport, FORMAT.md § 5): `content = docOf([...])` – Werte-Block ganz oben (`{type:'wwBlock',
attrs:{data:{id:'<id>-stats', kind:'stats', stats:{title:'', def: fieldSet.ref, fields: fieldSet.fields, values}}}}`,
Werte über `srdFieldId(key)`, leere weg, `dropDerived` wie srdImport), dann Regelbaustein(e) (`ruleBlockNode`,
Kennung `<id>-rule`), dann Stufen-Block (`<id>-levels`), dann Text (`pasteBlocksToDoc` der nicht verbrauchten
Bausteine), am Ende ein leerer Absatz. `pasteBlocksToDoc`: Abbildung wie `srdBlocksToDoc` (FORMAT.md § 3), `b`+`i`
→ beide Marken, Überschrift Ebene 1 → 2, Ebene 5/6 → 4, Tabellen gleich breit mit `colspan/rowspan/colwidth`.
**Fehlt die Feldliste**: kein Werte-Block, stattdessen Seitenleisten-Block `fields` (Zeilen „Name: Wert“ mit deutschen
Feldnamen) + Hinweis `fieldset-missing`. Kein `origin`. `aliases` leer (Titel wie gedruckt).

| Art | Oberste Seite | Unterseiten |
|---|---|---|
| `spell` | Werte (Feldliste spell: Grad, Schule, Zeitaufwand, Reichweite, Komponenten, Wirkungsdauer, Konzentration „Ja/Nein“, Ritual „Ja/Nein“); Verweiszeile **„Klassen: “** (fett) mit `pageLink` je Klassenname, der eindeutig eine lebende Seite im Regelwerk ist (Titel oder Zweitname, ohne Groß/klein), sonst schlichter Text; Text ohne `spell.consumed` (Absatz „Using a Higher-Level Spell Slot“/„Auf höheren Graden“ bleibt Text) | – |
| `item` | Werte (Feldliste item: Kategorie, Seltenheit, Einstimmung, Gewicht, Preis); Text ohne die verbrauchte Kopfzeile | – |
| `class` | Werte (Feldliste class), Baustein `class`, Stufen-Block aus der Stufentabelle (s. u.), Einleitung | je Teil eine Seite: Werte (Feldliste feature: „Stufe“), Baustein `feature` (falls erkannt), Text; Ordnung = Stufe·100 + Index |
| `subclass` | Baustein `subclass`, Stufen-Block `<id>-levels` wie beim SRD (Titel = Unterklasse, ab kleinster Stufe bis 20, eine Spalte „Merkmale“ `paste-c-merkmale` mit Verweisen auf die Merkmal-Unterseiten je Stufe), Einleitung (Tabelle immer vorbereiteter Zauber bleibt auch als Text) | je Teil eine Seite wie bei `class` |
| `species` | Werte (Feldliste species), Baustein `species`, Einleitung, `h2` „Merkmale“ (de) / „Traits“ (en), je Teil ein Absatz `**Name:** Rest` (fett, wie SRD-Spezies) und direkt danach – wenn erkannt – Baustein `feature` mit Kennung `<id>-rule-<srdNameSlug(name)>` | – |
| `background` | Werte (Feldliste background), Baustein `background`, Verweiszeile „Talent: “ mit Link, wenn das Talent eindeutig eine Seite ist; Text ohne verbrauchte Kopfzeilen | – |
| `feat` | Werte (Feldliste feat: Kategorie, Voraussetzung, Wiederholbar), Baustein `feat` mit den Wirkungen/Wahlen der Teile; Text vollständig | – |
| `page` | nur Text | – |

**Stufentabelle → Stufen-Block** (`Levels`): Tabelle, deren erste Spalte Stufen 1–20 zeigt (`1`, `1st`, `1.`).
Spalten-Kennung `paste-c-<srdNameSlug(Kopf)>`; Spalte „Level/Stufe“ fällt weg; „Proficiency Bonus/Übungsbonus“ →
Zahl mit `sign`; „Class Features/Klassenmerkmale“ → Verweis-Zellen (`LevelLink`) auf die Entwürfe der Teile mit
gleichem Namen, unbekannte Namen als Text; ganz numerische Spalten → Zahl, sonst Text; „—“ leer. Die Tabelle bleibt
**nicht** zusätzlich als Text (sie ist im Block); bei Zweifel (Spalten ungleich) bleibt sie Text + Hinweis
`table-unsure`.

### 3.3 Ziel-Vorschlag (`target`, `targetOptions`)

Gesucht nur unter lebenden Seiten des Bereichs; „Seite mit Titel X“ = Titel **oder** Zweitname, ohne Groß/klein und
Leerraum am Rand (SRD-Seiten tragen den englischen Namen als Zweitnamen – „Barbarian“ findet „Barbar“). Bevorzugt
die SRD-Gruppe (`srd521-group-…`), wenn sie lebt.

| Art | Bereich | Elternseite (erste, die es gibt) |
|---|---|---|
| `spell` | spells | „Zaubertricks“ (Grad 0) / „n. Grad“ → sonst oben |
| `item` | items | Untergruppe nach Art unter „Magische Gegenstände“ (Wondrous/Wundersam → „Wundersame Gegenstände“, Ring → „Ringe“, Potion/Trank → „Tränke“, Armor → „Rüstungen“, Weapon → „Waffen“, Wand → „Zauberstäbe“, Staff → „Stäbe“, Rod → „Zepter“, Scroll → „Schriftrollen“) → „Magische Gegenstände“ → oben |
| `class` | rules | „Klassen“ → oben |
| `subclass` | rules | Unterklassen-Sammelseite der Klasse `parentName` (Unterseite der Klasse, Titel oder Zweitname endet auf „Subclass“/„-Unterklasse“, beim SRD „Kämpfer-Unterklasse“) → Seite der Klasse mit Baustein `class` (sonst irgendeine mit dem Titel; auch zweite Möglichkeit) → Klasse aus demselben Einfügen (§ 11) → „Klassen“ + Hinweis `parent-missing` → oben |
| `species` | rules | „Spezies“ |
| `background` | rules | „Hintergründe“ |
| `feat` | rules | Kategorie-Gruppe („Herkunftstalente“, „Allgemeine Talente“, „Kampfstil-Talente“, „Epische-Gabe-Talente“) → „Talente“ |
| `page` | `near.area` oder rules | `near.parentId` oder oben |

`near` (Rechtsklick): passt `near.area` zum Bereich der Art (oder Art `page`), ist `near` der Vorschlag (`sure`);
sonst die zweite Möglichkeit. `targetOptions` = Vorschlag, `near`, „oben im Bereich“ – ohne Doppel. `label` =
Pfad („Regelwerk › Klassen › Barbar“). `sure: 'unsure'`, wenn eine Stufe der Kette fehlte.

### 3.4 Doppel

`duplicate` = erste lebende Seite **im Zielbereich** mit gleichem Titel/Zweitnamen wie `entry.title` (gleiche Regel wie
oben) + Hinweis `duplicate` („Gibt es schon: Regelwerk › … – überspringen oder als neue Seite anlegen“). Nie
überschreiben, nie zusammenführen. Mit eigener Wahl gilt `duplicateFor(set, choice, pages)`: neu gesucht mit eigenem
Titel und im Bereich des eigenen Ziels (umbenannt → oft kein Doppel mehr; anderer Bereich → vielleicht eins). Liste,
Kopf rechts und `planPasteImport` nutzen sie. Gleicher Titel zweimal im selben Einfügen (gleicher Bereich, beide
angelegt) → nur ein Hinweis beim zweiten (`pasteTwins`), angelegt werden beide.

## 4. Regel-Erkennung: `inferRules(entry) → PasteInference` (KERN-B)

Jedes gesetzte Feld kommt mit `InferredField { path, label, sure, quote }`. Nicht Gefundenes: Vorgabe aus
`emptyRule(variant)` + Hinweis `field-missing` (z. B. „Größe nicht gefunden – Vorgabe Mittelgroß“). Ein Satz, der
eindeutig eine Regel ist, aber nicht passt → Wirkung `{t:'note', text: <Satz gekürzt>}` + Hinweis `field-unsure`.
Längen: Fuß → Meter mit `ft / 5 × 1,5` (30 ft → 9 m, 60 ft → 18 m); deutsche Meter wie gedruckt. Alle Bausteine
müssen `reviveRuleBlock` **unverändert** überstehen (nichts in `rest`), Kennungen der Wahlen je Seite eindeutig
(`duplicateChoiceIds` leer) – genau wie `validateSrdRules` es für das SRD prüft.

### 4.1 Satzmuster (Auszug, englisch / deutsch)

| Wirkung (ruleBlocks.ts) | en | de |
|---|---|---|
| `uses` count 1, rest long | once per Long Rest; can't … again until you finish a Long Rest | einmal pro Langer Rast; erst wieder nach einer Langen Rast |
| rest short | … Short or Long Rest | … Kurzen oder Langen Rast |
| count `{pb:true}` | a number of times equal to your Proficiency Bonus | so oft wie dein Übungsbonus; Anzahl gleich deinem Übungsbonus |
| count `{ability}` | equal to your Wisdom modifier (minimum of once) | gleich deinem Weisheitsmodifikator (mindestens einmal) |
| count n | twice / three times / n times | zweimal / dreimal / n-mal |
| unsicher | „until the next dawn“, „per day“ → rest long + `uses-unsure` | „einmal pro Tag“, „bis zum nächsten Morgengrauen“ → rest long + `uses-unsure` |
| `action` | as a Bonus Action → bonus; take a Reaction / as a Reaction → reaction; take a Magic action / as an action → action | als Bonusaktion → bonus; als Reaktion → reaction; als (Magie-)Aktion → action |
| `prof` skill | proficiency in the X skill; proficiency in X and Y | Übung in der Fertigkeit X; Übung in X und Y |
| `prof` language | speak, read, and write X | X sprechen, lesen und schreiben |
| `prof` tool / armor / weapon | proficiency with X / training with Light armor / Simple weapons | Übung mit X / Umgang mit leichter Rüstung / einfache Waffen |
| `resist` | Resistance to X damage | Resistenz gegen X-schaden / Xschaden |
| `sense` | Darkvision with a range of N feet | Dunkelsicht mit einer Reichweite von N Metern |
| `speed` add | Your Speed increases by N feet | Deine Bewegungsrate steigt um N Meter |
| `saveNote` | Advantage on saving throws against … | Vorteil bei Rettungswürfen gegen … |
| `spell` prepared, `level` | Tabelle „… Spells“ / „Zauber des …“ (Stufe, Zauber): je Zauber, der eindeutig eine Seite im Bereich Zauber ist (Titel/Zweitname) | dasselbe |
| Wahl abilities | Increase your X or Y score by 1, to a maximum of 20 | Erhöhe deinen X- oder Y-Wert um 1, höchstens auf 20 |

Namen → Kennungen: Fertigkeiten (`SKILLS`, plus englische Namen als Tabelle in pasteRules.ts), Attribute,
Schadensarten (`DAMAGE_TYPES` + englisch), Sinne, Sprachen (`LANGUAGES` + englisch; Unbekanntes wie geschrieben),
Werkzeuge (`TOOLS` + englisch; Unbekanntes wie geschrieben). Zauber in der Unterklassen-Tabelle ohne Seite →
Wirkung `note` („Immer vorbereitet ab Stufe 3: Light“) + Hinweis.

### 4.2 Kopf-Bausteine

- `class`: Angaben aus Kopfzeilen **oder** aus einer zweispaltigen Tabelle „Core … Traits“ / „Grundmerkmale …“
  (PDF macht daraus eine Tabelle). `hitDie` (Hit Point Die D8 / Trefferpunktwürfel W8), `primary`, Rettungswürfe (`prof save`), Rüstung,
  Waffen, Werkzeuge, Fertigkeitswahl (Kennung `skills`, count + only), `spellcasting` (Spellcasting Ability /
  Zauberattribut), `subclassLevel` (Zeile der Stufentabelle oder Teil mit „Subclass/Unterklasse“, sonst 3 + Hinweis).
  Startausrüstung: siehe unten (pasteEquip, wie beim Hintergrund).
- `subclass`: Wirkungen nur aus der Zaubertabelle; alles Weitere in den Teilen.
- `species`: `size` (Small/Medium/Klein/Mittelgroß; „Small or Medium“ → beide), `speed` (Meter), `creatureType` wie
  gedruckt; Dunkelsicht etc. in den Teilen.
- `background`: `abilities` (drei Attribute), `feat` (pasteRules.featRefOf: Talentseite eindeutig nach Titel oder
  Zweitname, Seiten mit Talent-Baustein zuerst; Zusatz „(Druid)“ = eindeutige Klassenseite → `param`; sonst null +
  Hinweis), Fertigkeiten, Werkzeug als `prof`. Steht das Talent im selben Einfügen, zeigt der Hintergrund auf dessen
  Entwurf (entriesToPages, Baustein und Verweiszeile). Die Verweiszeile „Talent: …“ nimmt den Wert der
  Kopfzeile (auch bei „**Feat**: Alert“ oder schlicht „Feat: Alert“).
- Startausrüstung (Hintergrund und Klasse, pasteEquip.equipOptionsFromText): „Choose A or B: (A) …; or (B) 50 GP“ /
  „Wähle A oder B aus: (A) … und 8 GM oder (B) 50 GM“ → `equipment` A, B …; Gold aus „n GP/GM“; Mengen vorn
  („2 Pouches“, „Zwei Dolche“) und in Klammern („Oil (3 flasks)“); Gegenstandsseite nach Titel/Zweitname, auch als
  Einzahl und umgedreht („Traveler’s Clothes“ → „Clothes, Traveler’s“); englischer Text bekommt den deutschen
  Seitentitel. Ohne Seite bleibt der Name (Hinweis `field-unsure`). „(same as above)“ nimmt beim Wählen das
  Werkzeug, das dieselbe Quelle wählen ließ. Der Text bleibt zusätzlich als Wert „Ausrüstung“.
- Früher Eingefügtes (Talent null, `equipment: []`): das Regelpaket (rulesPackage.completeTextRules) liest Talent-Zeile
  und Wert „Ausrüstung“ nach – nur im Paket, nie in der Seite; gesetzte Talente und gepflegte Möglichkeiten bleiben.
  Das Formular zeigt „Aus dem Text … – Übernehmen“ (schreibt erst auf Klick).
- `feat`: `category` aus der Kategorie-Zeile, `prerequisite` wie gedruckt, `minLevel` aus „Level 4+“/„Stufe 4+“,
  `repeatable` nur aus einem eindeutigen Satz: eigene Zeile oder fetter Anfang „Repeatable.“/„Wiederholbar.“ oder
  „You can take this feat more than once“ / „Du kannst dieses Talent mehrmals wählen“ (Zitat = dieser Satz; ein „not
  more than once per turn“ in einer Wirkung zählt nicht); Wirkungen und Wahlen der Teile direkt im Baustein.
- Verbraucht (`consumed`, fällt aus dem Text, Wert steht in der Seitenleiste): ein Absatz „Etikett: Wert“; eine
  Tabelle nur, wenn **jede** Zeile ein erkanntes Etikett hat (zwei Spalten, ohne Beschriftung; die Kopfzeile zählt
  dann mit). Sonst werden die erkannten Zeilen übernommen, die Tabelle bleibt im Text, und eine Kopfzeile („Cost |
  Seed“ über einer Würfeltabelle) wird nie als Wert gelesen. Die Grad-Zeile eines Zaubers fällt nur weg, wenn der
  Absatz nur aus ihr besteht (`spellLevelLine(...).whole`).
- Längen: „m“ nur direkt nach Ziffern („18 m“); Zahlwörter fest aufgezählt und nur als ganzes Wort vor
  „Meter/Metern“ („neun Meter“) – „mit einem Radius von 18 Metern“ ergibt 18, nie 1.
- Teile (`parts`): `variant: 'feature'`, `levels: [Stufe]` (falls gedruckt), Wirkungen nach 4.1; `uses`-Kennung
  `u<Teil-Index>`, `action.uses` verweist darauf. Ein Teil ohne Stufe und ohne Wirkung bekommt keinen Baustein.

### 4.3 Werte (`values`)

Zauber: `spell-level` Zahl (Zaubertrick 0), `school` wie gedruckt, `casting-time` (ohne „or Ritual“), `range`,
`components`, `duration`, `concentration` „Ja/Nein“ (Dauer beginnt mit Concentration/Konzentration), `ritual` „Ja/Nein“.
Gegenstand: `item-category`, `rarity`, `attunement` (Text in Klammern oder „Ja“/„Nein“), `weight`, `price`.
Spezies/Hintergrund/Talent/Klasse: die Kopfzeilen wie gedruckt. Merkmal: `feature-levels`.

## 5. Anlegen: `planPasteImport(sets, choices, pages, now) → PastePlan` (KERN-B)

- Je Eintrag: `include === false` → übersprungen. `duplicateFor(set, choice, pages) && onDuplicate !== 'new'` →
  übersprungen (Vorgabe; Doppel nach eigenem Titel und Ziel, siehe 3.4).
- Oberste Seite: `newPage({ id, parentId: target.parentId, order: orderAfterLast(Geschwister), area: target.area,
  title: choice.title ?? draft.title, icon, now })` + `content`, `blocks`, `kindIds` (nur lebende Vorlagen), `aliases`.
  Ein Ziel, das es nicht (mehr) gibt oder im Papierkorb liegt → oben im Bereich.
- Unterseiten: `parentId` = Kennung des Entwurfs-Elternteils, gleicher Bereich, `order` aus dem Entwurf.
- Nur neue Seiten im Ergebnis – ein Test prüft, dass keine Kennung aus `pages` vorkommt.
- `touchesRelease` = irgendeine Seite in `rules`, `spells` oder `items`.
- `undoPasteImport(created, get, now)` → dieselben Seiten mit `deletedAt: now`; `deletedRoot: true` genau für die,
  deren Elternseite nicht selbst unter `created` ist. Fehlende/schon gelöschte Seiten fallen weg. Nie endgültig löschen.
- `pasteResultText(plan)` → „3 Seiten angelegt (1 Unterklasse mit 5 Merkmalen, 2 Zauber), 1 übersprungen“.

## 6. UI (Dialog, Zugänge, Vorschau)

- **Dialog** `src/ui/PasteImport.tsx` (`PasteImportDialog`, Stub liegt an): Fenster wie SrdImport (`Dialog` aus
  `Menu.tsx`). Phase 1: großes Einfügefeld „Hier einfügen (Strg+V)“ – `onPaste` liest `text/html` und `text/plain`,
  baut `htmlTreeFromDom(new DOMParser().parseFromString(html,'text/html').body)`; kein Speichern, kein Netz.
  Phase 2: links Liste der Einträge (Titel änderbar, Art als Auswahl `PASTE_KIND_NAMES` → `retypeEntry` und neu
  `entryToPages`, Ziel als Auswahl `targetOptions` + „Andere Stelle …“ (MoveDialog-Muster), Häkchen „anlegen“,
  bei Doppel Wahl „Überspringen / Als neue Seite“, Hinweise ruhig darunter, „Mit vorherigem zusammenlegen“);
  rechts die Seite, wie sie wird (`StaticDoc` der Entwürfe, Unterseiten als Liste darunter). Unten: „Anlegen“
  (Anzahl), „Abbrechen“. Nach „Anlegen“: `flushEditors()`, **ein** `ws.put(plan.pages, {immediate:true})`,
  `app.notify({ text: pasteResultText(plan), undo })`, und wenn `plan.touchesRelease` und das Regelwerk schon
  freigegeben war: Hinweis „Regelwerk neu freigeben, damit die Spieler den neuen Stand sehen“ mit Knopf zum
  Spielerfenster. Gestaltung ruhig (Flächen, feine Linien, Gold nur für Gewähltes).
- **Zugänge**: Menü „Mehr“ (Shell.tsx, nach „Regelwerk übernehmen …“): „Aus Text übernehmen …“. Rechtsklick auf eine
  Seite in Regelwerk/Zauber/Gegenstände (Tree.tsx `menuEntries`): „Aus Text übernehmen …“ mit `near = {area,
  parentId: page.id}`. /-Menü (commands.ts): Eintrag „Aus Text übernehmen …“ in Gruppe `insert` über einen neuen
  optionalen Parameter von `slashItems` (öffnet den Dialog mit `near` der aktuellen Seite; fügt nichts in den Text
  ein). Beim Einfügen in eine **leere** neue Seite (Editor.tsx `handlePaste`, `isBlankPage`): wenn
  `looksStructured(...)`, wird **normal eingefügt** und zusätzlich ein Hinweis gezeigt „Sieht nach einem Regeltext aus
  – als Seiten übernehmen?“ mit Knopf, der den Dialog mit `initial` öffnet. Nie automatisch. Ohne `near` (in der Seite
  steht jetzt der Rohtext; die Vorschläge nach Art gelten); im Dialog steht ruhig, dass der eingefügte Text auf der
  Seite bleibt. Der Hinweis ist `soft`: er verdrängt keine stehende Meldung mit „Zurücknehmen“ oder eigenem Knopf.
- **Nichts still verwerfen:** Das Fenster gilt als „dirty“, sobald ins Feld getippt ist oder Einträge erkannt sind
  (Esc/Klick daneben fragen „Eingaben verwerfen?“). „Anderen Text einfügen“ fragt nach, sobald es eigene Wahlen gibt
  oder zusammengelegt bzw. die Art umgestellt wurde.
- **Sammelkorb:** Im Prüf-Fenster legt „Weiteren Text dazulegen (Strg+V)“ (oder Strg+V auf der Liste) weiteren Text
  dazu, siehe § 15. Über dem Einfügefeld steht eine kurze Anleitung für ganze Kapitel.
- **Tastatur:** Nach dem Erkennen hat die Liste der Einträge den Fokus (Pfeil hoch/runter wählt, Leertaste schaltet das
  Häkchen der gewählten Zeile); die Häkchen selbst liegen nicht in der Tab-Reihenfolge.

## 7. Datei-Besitz

Jede Datei hat genau einen Besitzer; andere lesen nur. Ändern am Vertrag (`pasteTypes.ts`, dieses Dokument) nur über
den Koordinator. `src/domain/__fixtures__/pasteSamples.ts`: alle dürfen **anhängen**, niemand ändert Vorhandenes.

| Besitzer | Dateien |
|---|---|
| Vertrag (Koordinator) | `src/domain/pasteTypes.ts`, `docs/einfuege-import.md`, `src/domain/__fixtures__/pasteSamples.ts` (nur anhängen), Ende-zu-Ende-Test `src/domain/pasteFlow.test.ts` (bei der Zusammenführung) |
| **KERN-A** (Gliederung) | `src/domain/pasteHtml.ts`, `pastePlain.ts`, `pasteParse.ts`, `pasteEntries.ts` + `pasteHtml.test.ts` (jsdom), `pastePlain.test.ts`, `pasteParse.test.ts`, `pasteEntries.test.ts` |
| **KERN-B** (Regeln, Seiten, Anlegen) | `src/domain/pasteRules.ts`, `pastePages.ts`, `pastePlan.ts` + `pasteRules.test.ts`, `pastePages.test.ts`, `pastePlan.test.ts` |
| **UI** | `src/ui/PasteImport.tsx`, Einträge in `src/ui/Shell.tsx` (Menü „Mehr“, Zustand des Dialogs), `src/ui/Tree.tsx` (Rechtsklick), `src/editor/commands.ts` (/-Eintrag, neuer optionaler Parameter), `src/editor/Editor.tsx` (Hinweis beim Einfügen), `src/ui/context.ts` (nur falls `Notice` einen Knopf braucht), Abschnitt `.paste-import` in `src/styles.css` |
| Nur lesen (alle) | `srdImport.ts`, `srdFormat.ts`, `srdRules.ts`, `ruleBlocks.ts`, `ruleForm.ts`, `blocks.ts`, `types.ts`, `pages.ts`, `tree.ts`, `stats.ts`, `levels.ts`, `storage/*`, `scripts/srd/*`, `content/srd-5.2.1/*` |

KERN-B baut seine Testeingaben (`PasteEntry`) **von Hand** in den eigenen Tests, damit es nicht auf KERN-A wartet;
die Kette als Ganzes prüft `pasteFlow.test.ts` bei der Zusammenführung. Das UI arbeitet gegen die Stubs (leere
Ergebnisse) und darf keine Fachlogik in die Komponente ziehen.

Prüfen: `npx tsc --noEmit` (Wurzel und `dienst`), `npx vitest run`.

## 8. Testfälle

Beispieltexte (erfunden) in `src/domain/__fixtures__/pasteSamples.ts`; Kürzel in Klammern.

### KERN-A – Gliederung

- A1 `htmlTreeFromDom` (jsdom): `<!--StartFragment--><h1>X</h1><script>…</script><p style="font-weight:700">Y</p>`
  → Kommentar und script weg, `p` behält `style`, Tags klein.
- A2 `htmlToBlocks(EN_HTML_SUBCLASS)`: `h1` „Path of the Ember Heart“, `p` kursiv „Barbarian Subclass“, 5 × `h3`
  „Level n: …“, Tabelle mit `caption` „Ember Heart Spells“, `head` [Barbarian Level, Spells], 2 Zeilen.
- A3 Marken: `<p><strong><em>Using a Higher-Level Spell Slot.</em></strong> The range…</p>` → erstes Stück `b`+`i`,
  Rest schlicht; `<span style="font-style:italic">` → `i`; Nachbarn gleicher Marken verschmolzen; keine doppelten
  Leerzeichen; `<p>&nbsp;</p>` fällt weg.
- A4 `<br>`: `a<br>b` → ein Absatz „a b“; `a<br><br>b` → zwei Absätze.
- A5 Tabelle mit `colspan="2"` → Zeile aufgefüllt, alle Zeilen gleich breit.
- A6 `healPdfLines(DE_PDF_SPELL)`: „verbor-⏎genen“ → „verborgenen“; „Kerzen-⏎stummel“ → „Kerzenstummel“; „Feuer- und
  Eis-⏎farben“ → „Feuer- und Eisfarben“; Zeile „Elaris-Kompendium 213“ kommt nur einmal vor → **bleibt** (nie Text
  verlieren, nur Wiederholtes gilt als Fußzeile).
- A7 `healPdfLines(EN_PDF_CLASS)`: „Elaris Compendium 41/42“ (gleich bis auf Seitenzahl, 2 ×) weg + Hinweis
  `pdf-cleaned`; „a number of⏎times“ → ein Absatz.
- A8 `healPdfLines(DE_PDF_ITEM)`: „Elaris-Kompendium“ (2 × gleich) weg; „Heimlich-⏎keit“ → „Heimlichkeit“.
- A9 `plainToBlocks` Tabelle: Stufentabelle aus `EN_PDF_CLASS` → `table` mit `head` [Level, Proficiency Bonus, Class
  Features, Glimmers], 3 Zeilen, Hinweis `table-unsure`; dieselben Zeilen mit einfachen Leerzeichen → Absätze + Hinweis.
- A10 `plainToBlocks` Kopfzeilen: „Zeitaufwand: Aktion oder Ritual“ → eigener Absatz, „Zeitaufwand:“ fett.
- A11 `plainToBlocks` Merkmale: „Level 1: Wick Sense“ → `h` Ebene 3; Titel „Lanternkeeper“ → `h` Ebene 1.
- A12 `detectLanguage`: EN-Proben → en/sure; DE-Proben → de/sure; „Level 3“ allein → unsicher.
- A13 `pasteParse(null, DE_PLAIN_LORE)` → `h` Ebene 1 „Die Brückenwächter von Varn“ + **ein** Absatz „Seit … Steinbrücke.
  Niemand weiß, wer sie bezahlt.“ (Folgezeile endet selbst mit Satzzeichen → keine Überschrift → zusammengefügt).
- A14 `pasteParse(html, text)`: HTML hat Vorrang; leeres HTML (nur Leerraum) → Klartext-Weg.
- A15 `pasteEntries(EN_HTML_SPELLS)` → 2 Einträge `spell`/sure, Titel „Lantern of Quiet Paths“, „Thistle Spark“.
- A16 `pasteEntries(EN_HTML_SUBCLASS)` → 1 Eintrag `subclass`/sure, `parentName` „Barbarian“, 5 Teile mit Stufen
  3, 3, 6, 10, 14, Namen ohne „Level n:“; die Tabelle nach dem letzten Teil gehört zu diesem letzten Teil (ein Teil
  reicht bis zur nächsten Überschrift gleicher oder höherer Ebene).
- A17 `pasteEntries(DE_HTML_SUBCLASS)` → `subclass`, `parentName` „Barbar“, lang de, 4 Teile.
- A18 `pasteEntries(DE_HTML_FEAT)` → `feat`, 2 Teile `lead` „Glutsprache“, „Warme Hände“ (Name ohne Punkt), erster
  Absatz jedes Teils ohne den Namen.
- A19 `EN_HTML_FEAT_GENERAL` → `feat`; `EN_HTML_BACKGROUND` → `background`; `DE_HTML_SPECIES` → `species` mit 3 Teilen;
  `EN_HTML_ITEM` → `item`; `DE_PDF_ITEM` → `item`; `DE_PDF_SPELL` → `spell`; `EN_PDF_CLASS` → `class` mit 2 Teilen.
- A20 `EN_HTML_LOOSE_THEN_SPELL` → 2 Einträge: `page` mit Hinweis `loose-text`, dann `spell`.
- A21 `DE_PLAIN_LORE` → 1 Eintrag `page`, kein Hinweis `kind-unsure`.
- A22 `retypeEntry(spellEntry, 'page')` → Teile leer, `kindSure` sure; `joinWithPrevious(list, 1)` → ein Eintrag, zweiter
  Titel als `h` Ebene 2 in `blocks`.
- A23 Determinismus: zweimal dieselbe Eingabe → gleiches Ergebnis (`toEqual`).

### KERN-B – Regeln, Seiten, Anlegen

- B1 `parseUses`: „a number of times equal to your Proficiency Bonus … Long Rest“ → `{pb:true}`, long, sure;
  „once per Long Rest“ → 1, long; „until you finish a Short or Long Rest“ → 1, short; „Wisdom modifier (minimum of
  once)“ → `{ability:'wis'}`; „until the next dawn“ → long, unsure; de: „so oft nutzen, wie dein Übungsbonus beträgt …
  Langen Rast“ → pb/long; „Einmal pro Langer Rast“ → 1/long; „Kurzen oder Langen Rast“ → short; „einmal pro Tag“ →
  long/unsure; „Du erhältst 1W4 temporäre Trefferpunkte“ → null.
- B2 `parseActivation`: „As a Bonus Action“ → bonus; „take a Reaction“ → reaction; „take a Magic action“ → action;
  „Als Bonusaktion“ → bonus; „Als Reaktion“ → reaction; „Als Aktion“ → action; „Bonus“ allein → null.
- B3 `inferRules` Unterklasse EN (Eintrag von Hand nach `EN_HTML_SUBCLASS`): head `subclass`; Teil „Kindled Fury“
  levels [3], uses pb/long; „Ashen Tongue“ prof skill `intimidation` + prof language Primordial; „Hearthward“ levels [6],
  resist cold, action reaction, uses 1/short; „Smoke Stride“ speed walk add 3, sense darkvision 18; „Heart of the Pyre“
  action bonus, uses 1/long. Jeder Baustein übersteht `reviveRuleBlock` unverändert; keine doppelten Wahl-Kennungen.
- B4 dasselbe deutsch (`DE_HTML_SUBCLASS`): resist cold, speed add 3 (Meter wie gedruckt), Dunkelsicht 18.
- B5 Zaubertabelle der Unterklasse: mit Zauberseiten „Light“ und „Burning Hands“ (Zweitnamen) im Kontext →
  `spell`-Wirkungen prepared mit level 3; „Heat Metal“ fehlt → Wirkung `note` + Hinweis.
- B6 `inferRules` Zauber EN „Lantern of Quiet Paths“: spell-level 2, school „Divination“, casting-time „Action“,
  ritual „Ja“, range „Self“, components „V, S, M (a candle stub)“, duration „Concentration, up to 1 hour“,
  concentration „Ja“, classes [Bard, Wizard], `higherAt` = Index des Absatzes, `consumed` = Grad-Zeile + 4 Kopfzeilen.
  „Thistle Spark“: spell-level 0, school „Evocation“, ritual „Nein“, concentration „Nein“.
- B7 Zauber DE (PDF-Gliederung von Hand): „Erkenntnismagie des 2. Grades (Barde, Magier)“ → Grad 2, Schule
  „Erkenntnismagie“, Klassen [Barde, Magier]; Zeitaufwand „Aktion“, ritual „Ja“.
- B8 Talent DE: category origin, prerequisite „“, Wirkungen prof skill `nature`, uses 1/long + action action am Teil
  „Warme Hände“. Talent EN „Moss Walker“: category general, prerequisite „Level 4+“, minLevel 4, Wahl abilities only
  [str, con] amount 1 max 20; „Soft Tread“ → keine Wirkung, kein Baustein, kein Fehler.
- B9 Hintergrund EN: abilities [dex, wis, cha], prof skill [perception, stealth], prof tool (Tinker's Tools → Schlüssel
  aus TOOLS oder wie geschrieben), feat null + Hinweis wenn „Alert“ keine Seite ist, sonst Seite (Zweitname „Alert“).
- B10 Spezies DE: size ['small'], speed 9, creatureType „Humanoide“; Teil „Dunkelsicht“ sense 18; „Waldruhe“ saveNote;
  „Sporenwolke“ action bonus + uses pb/long.
- B11 Gegenstand EN: item-category „Wondrous Item“, rarity „Rare“, attunement „Requires Attunement by a Bard or Cleric“,
  weight „2 lb.“; „Magic action“ + „until the next dawn“ → Gegenstand-Baustein mit Nutzung „Einmal bis zum
  Morgengrauen“ und Aktion daran (seit 17. 12. 2026, siehe „Gegenstände rechnen“).
- B12 Nichts erfinden: `page`-Eintrag → head null, parts [], values []; Klasse ohne Trefferwürfel-Zeile → hitDie 8 +
  Hinweis `field-missing`.
- B13 `buildPasteContext` mit erfundener Mini-Kampagne (Feldlisten-Seite mit `srd521-fs-spell` define, Vorlage
  `srd521-template-spell`) → `fieldSets.spell.ref` zeigt auf diese Seite; Feldliste im Papierkorb zählt nicht.
- B14 `entryToPages` Zauber mit Feldliste: erster Knoten `wwBlock` stats gebunden (`def`), Werte über `srdFieldId`;
  Verweiszeile „Klassen: “ mit `pageLink` auf die Seite „Magier“ (Zweitname „Wizard“) und Text „Bard“, wenn keine
  Seite; Text ohne verbrauchte Zeilen; letzter Knoten leerer Absatz; `kindIds` [srd521-template-spell]; Ziel
  spells › „2. Grad“.
- B15 `entryToPages` Zauber ohne Feldliste: Seitenleiste `fields` mit deutschen Namen, Hinweis `fieldset-missing`.
- B16 `entryToPages` Unterklasse: Ziel = Seite „Barbar“ (Zweitname „Barbarian“, Baustein `class`); 1 + 5 Entwürfe,
  Merkmale mit `parentDraft` = Unterklasse, Ordnung nach Stufe; ohne Klassen-Seite → „Klassen“ + `parent-missing`;
  ganz ohne → oben im Regelwerk, `sure: 'unsure'`.
- B17 `entryToPages` Klasse: Stufen-Block mit Spalten pb (sign), Glimmers (Zahl), Class Features als Verweise auf die
  Entwürfe „Wick Sense“, unbekanntes „Spellcasting“ als Text; Tabelle nicht doppelt im Text.
- B18 `entryToPages` Spezies: Absatz „**Dunkelsicht:** Du hast …“ und direkt danach Baustein `<id>-rule-dunkelsicht`.
- B19 Doppel: Seite „Thistle Spark“ im Bereich Zauber vorhanden → `duplicate` gesetzt, Hinweis; gleiche Seite nur im
  Papierkorb → kein Doppel; gleiche Seite in anderem Bereich → kein Doppel.
- B20 `near`: Rechtsklick auf „Eigene Zauber“ (spells) + Zauber → Vorschlag `near`; + Unterklasse → Vorschlag Klasse,
  `near` als zweite Möglichkeit.
- B21 `planPasteImport`: nur neue Seiten (keine vorhandene Kennung), oberste Seite hinter den Geschwistern, Unterseiten
  unter ihrem Entwurf, `area` überall gleich, `kindIds` nur lebende Vorlagen, kein `origin`; Doppel ohne Wahl
  übersprungen, mit `onDuplicate:'new'` angelegt; `include:false` übersprungen; eigener Titel übernommen; Ziel im
  Papierkorb → oben; `touchesRelease` true bei Zauber, false bei `page` in der Welt.
- B22 `undoPasteImport`: alle angelegten im Papierkorb, `deletedRoot` nur an den obersten; zweimal → beim zweiten Mal
  leer (schon gelöscht); fremde Seiten unberührt.
- B23 `pasteResultText`: „1 Seite angelegt“, „6 Seiten angelegt (1 Unterklasse mit 5 Merkmalen)“, „… , 1 übersprungen“.

### Zusammenführung (Koordinator, `pasteFlow.test.ts`)

- F1 Jedes Beispiel aus `pasteSamples.ts` durch die ganze Kette (HTML über jsdom): erwartete Arten, keine Ausnahme,
  jeder Baustein übersteht `reviveRuleBlock` unverändert, jeder Text-Satz des Beispiels steht in einer Seite (Text oder
  Wert) – nichts verloren.
- F2 Ein Plan mit allen Beispielen in einer erfundenen Mini-Kampagne mit SRD-Gruppen ändert keine vorhandene Seite
  (Vergleich mit `canonical`).

### UI (von Hand, in der App)

- U1 Menü „Mehr“ → „Aus Text übernehmen …“ öffnet den Dialog; Einfügen von HTML und von Klartext.
- U2 Art umstellen, Ziel umstellen, Titel ändern, Doppel „Als neue Seite“ – Vorschau folgt sofort.
- U3 „Anlegen“: ein Schritt, Meldung mit „Zurücknehmen“ (Seiten im Papierkorb); Hinweis „Regelwerk neu freigeben“.
- U4 Rechtsklick auf eine Seite im Regelwerk → Ziel-Vorschlag dort; /-Menü-Eintrag öffnet den Dialog.
- U5 Einfügen eines langen Regeltexts in eine leere neue Seite: Text steht normal da, Hinweis mit Knopf erscheint.
- U6 Dunkel und hell, 1280×800 und 1440×900: ruhig, nichts abgeschnitten.

## 9. Zusammenführung (16. 12. 2026)

Beim echten Durchlauf (Vorschau-Kampagne mit SRD, lokaler Dienst) ergänzt:

- **Aufteilen:** Mehrere Abschnitte in einer Kopie (z. B. Unterklasse als `h1`, danach Talent, Hintergrund, Spezies,
  Gegenstand als `h2`) werden eigene Einträge, wenn der Überschrift eine Art-Zeile folgt (Talent-Kategorie,
  Unterklasse, Gegenstand) oder gleich Kopfzeilen eines Hintergrunds/einer Spezies (mindestens zwei).
- **Elternname:** „Druiden-Unterklasse“ → „Druide“ (Plural/Genitiv wie bei „Unterklasse des …“).
- **Sprache:** Der Hinweis „Sprache nicht eindeutig“ des ganzen Texts hängt nicht mehr am ersten Eintrag; jeder
  Eintrag bestimmt seine Sprache selbst.
- **Werte wie im deutschen SRD:** Schule („Abjuration“ → „Bannmagie“), einfacher Zeitaufwand („Action“ → „Aktion“,
  „1 minute“ → „1 Minute“; mit Zusatz bleibt er, wie er gedruckt ist), Art-Zeile eines Gegenstands
  („Wondrous Item, Uncommon (Requires Attunement)“ → „Wundersamer Gegenstand“, „Ungewöhnlich“, „Ja“). Der Seitentext
  bleibt unverändert.
- **RK-Bonus:** Als Reaktion oder nur „against that attack“ wird er keine feste Wirkung.
- **Anlegen:** Elternseiten werden samt ihren Vorfahren im Baum aufgeklappt.
- **Meldung:** richtet ihre Breite nach dem Inhalt (vorher bei langen Texten eng umbrochen).
- Tests: `pasteFlow.test.ts` (F1, F2 und die Kopie mehrerer Abschnitte).

## 10. Prüfung (16. 12. 2026)

Nachgeprüft und behoben (alle mit Tests, erfundene Texte):

- PDF: Kopfzeilen der Einträge („Range: 60 feet“, „1. Grad, Hervorrufung“, „Größe: Klein“) galten bei mehreren
  Einträgen als Fußzeilen und fielen weg; Zahlen in Tabellenzellen galten als Seitenzahlen. Jetzt nur noch am
  Seitenwechsel (1.2).
- PDF: Satzanfänge nach einem Satzende wurden Überschriften („Die Kreatur muss dann einen erfolgreichen“) – jetzt
  nur Zeilen, die wie eine Überschrift gebaut sind (1.2).
- `plainToBlocks` rechnete quadratisch (40 000 Zeilen ≈ 2 s) – jetzt linear (100 000 Zeilen ≈ 0,5 s); der Hinweis
  beim Einfügen prüft höchstens 20 000 Zeichen.
- „einem Radius von 18 Metern“ ergab 1 Meter (4.2). Tabellen fielen ganz aus dem Text, sobald eine Zeile ein Etikett
  hatte, und die Kopfzeile wurde als Wert gelesen (4.2); „Rüstungsausbildung“ fehlte bei der Klasse.
- Grad-Zeile mit weiterem Text im selben Absatz verschwand samt Text; `<br>` vor fettem „Etikett:“ trennt jetzt (1.1).
- Zusammenlegen nach losem Text nahm Titel und Art des losen Texts (2.1). Talent „wiederholbar“ wegen „not more than
  once per turn“ (4.2). „Talent: : Alert“ (4.2). `<pre>` und unsichtbare Elemente (1.1).
- Doppel nach eigenem Titel/Ziel, Doppel im selben Einfügen (3.4). Hinweis beim Einfügen: kein Ziel unter der
  Rohtext-Seite, verdrängt kein „Zurücknehmen“; Rückfragen und Tastatur im Fenster (6).

## 11. D&D-Beyond-Gerüst (Befund 16. 12. 2026)

Befund des Spielleiters (echte Nutzung, englisch): Klasse nicht erkannt; Kämpfer-Unterklassen („Battle Master“ …,
ohne „Path/College/Domain“ im Namen) nicht erkannt. Vorher (rot, erfundene Beispiele `EN_DDB_*`): Ausschnitt ab
„Fighter Subclasses“ → drei Einträge `page` ohne Klasse; einzelne Unterklasse → `page`; ganze Klassenseite → **ein**
Eintrag „X Class Details“, alle Unterklassen samt Merkmalen als Merkmale der Klasse.

Aufbau einer 2024-Klassenseite (nur das Gerüst): `H1 „X Class Details“`; `TABLE` mit `CAPTION` (darin `H2 „Core X
Traits“`), Zeilen `TH|TD` (Primary Ability, Hit Point Die „D10 per X level“, Saving Throw/Skill/Weapon/Tool
Proficiencies, Armor Training, Starting Equipment); Einleitung; `H3 „Becoming a X...“` mit `H4`-Listen; Tabelle
„X Features“ (Kopf zweizeilig, „Spell Slots per Spell Level“ mit `colspan`); `H2 „X Class Features“` mit `H4 „Level n:
…“`; `H2 „X Subclasses“` + Einleitung; je Unterklasse `HGROUP.subitems-list-details-header > H2 Name + P Quelle`, dann
`DIV.subitems-list-details-item` mit kursivem Leitsatz, Beschreibung, `H4 „Level n: …“`, manchmal `H3`-Kasten.

Regeln (`pasteHtml.ts`, `pasteEntries.ts`, `pasteRules.ts`, `pastePages.ts`, `pastePlan.ts`):

- **Gliederung:** `hgroup` wird ein eigener Fluss; mit Klasse `subitems-list-details-header` tragen die Überschriften
  darin `sub` (starkes Zeichen „Unterklasse“), ein kurzer Absatz ohne Satzzeichen nach der Überschrift `source`.
  Mehrere Kopfzeilen einer Tabelle werden Spalte für Spalte zu einer zusammengelegt (kein Wort geht verloren).
- **Art:** siehe 2.2 – Teile `Level n:` ab Stufe ≥ 2 ohne Klassenkopf = Unterklasse, gleich wie sie heißt; greift
  auch ohne Attribute (Klartext/PDF, Absätze „Level 3: …“ – nur ohne Überschriften und nur mit großem Anfang des
  Namens). Sicher nur mit einem weiteren Zeichen (Quellenzeile, Klassenname im Text), sonst `subclass`/unsicher mit
  Hinweis (ein Ort mit Geschossen „Level 2: Keller“ sieht genauso aus). Core-Traits-Tabelle oder Teile ab Stufe 1 =
  Klasse.
- **Grenzen:** eine Überschrift „X Subclasses“/„X-Unterklassen“/„Unterklassen des X“ beginnt eine Liste bis zur
  nächsten höheren Überschrift; darin beginnen nur Überschriften auf der Ebene der Unterklassen-Titel einen Eintrag
  (Merkmale und `H3`-Kästen nicht). In einem Eintrag bleibt eine höhere Überschrift zwischen den Merkmalen Text des
  Merkmals davor; erst nach dem letzten Merkmal wird sie ein eigener Teil – ohne Stufe wird er keine Merkmal-Unterseite,
  sondern ein Abschnitt (H2) im Text der Klasse/Unterklasse. Eine Überschrift mit Quellenzeile darunter, der Merkmale
  folgen, beginnt einen Eintrag (Klartext: mehrere Unterklassen hintereinander, die erste wird H1, die nächsten H2).
  Eine ganze Klassenseite endet am nächsten Titel derselben oder höheren Ebene (zweite Klassenseite im selben Text).
- **Ganze Klassenseite:** die Listen-Überschrift samt Einleitung wird Text der Klasse (vor ihren Merkmalen, also auf
  der Klassenseite), **kein** Merkmal; „Level 3: X Subclass“ bleibt Merkmal. Die Unterklassen danach sind eigene
  Einträge mit `listParent` = Klasse. Steht der Klassenkopf ohne Titel vor „X Class Features“ (Auswahl ab der
  Tabelle), gehört er zur Klasse danach.
- **Liste ohne Klasse** (Ausschnitt ab „X Subclasses“): die Überschrift wird ein Eintrag `page` mit Einleitung, Hinweis
  (abwählbar) und Ziel neben den Unterklassen.
- **Titel:** „ Class Details“ fällt weg (bei einer Klasse auch „ Class Features“); „Fighter“ findet „Kämpfer“
  (Zweitname) → Doppel → übersprungen, die Unterklassen kommen trotzdem einzeln.
- **Klassenkopf:** die Tabelle „Core X Traits“ ist Kopf der Klasse (Trefferwürfel aus „D10 per X level“, Rettungswürfe,
  Übungen, Rüstung) und fällt aus dem Text, wenn alle Zeilen ein erkanntes Etikett haben – sonst bleibt sie Text.
  „Becoming a X...“ bleibt Text.
- **Quellenzeile** („Player’s Handbook“): wird bei der Art-Erkennung übersprungen; im Klartext bleibt sie unter einem
  Titel ein Absatz (`source`), keine Überschrift. Eine Art-Zeile („Wondrous Item (Book), Rare“, „General Feat“,
  „Evocation Cantrip“, „Bard Subclass“) ist nie Quellenzeile, auch in einer `hgroup`. Keine Feldliste des SRD hat ein Feld
  „Quelle“ – sie bleibt erste Zeile des Texts (nie verloren).
- **Klasse im selben Einfügen** (`entriesToPages(entries, ctx)`, statt `entryToPages` je Eintrag): kennt die
  Kampagne die Klasse nicht, kommt die Unterklasse (und die Listen-Seite) unter die neue Sammelseite („Tinkerer
  Subclass“) bzw. die neue Klasse; `planPasteImport` erlaubt als Ziel Seiten, die derselbe Plan anlegt. Wird die
  Klasse nicht angelegt, gilt die nächste Möglichkeit, die es gibt (z. B. „Klassen“).
- **UI:** bei mehr als einer Unterklasse steht unter dem Ziel ein ruhiger Knopf „Für alle Unterklassen übernehmen“
  (`targetForAllSubclasses`): das gültige Ziel dieses Eintrags wird die Wahl aller Unterklassen derselben erkannten
  Klasse (`PasteDraftSet.parentName`); der Knopf erscheint erst ab zwei solchen Geschwistern (`subclassCount(sets, key)`).

Tests: `pasteFlow.test.ts` („D&D-Beyond-Gerüst“ (a)–(d) und „Funde der zweiten Prüfung“), `pasteEntries.test.ts`, `pasteView.test.ts`.

## 12. Zauberwirken in eingefügten Klassen und Unterklassen (16. 12. 2026)

- Spalten einer eingefügten Stufentabelle bekommen feste Namen, die die Ableitung liest: „1“, „1st“, „Spell Slots per
  Spell Level 1“ → „Zauberplätze 1. Grad“; „Cantrips“ → „Zaubertricks“; „Prepared Spells“ → „Vorbereitete Zauber“;
  „Slot Level“/„Spell Slots“ (Paktmagie) → „Grad der Plätze“/„Zauberplätze“. Die Ableitung erkennt dieselben Namen
  auch an schon früher eingefügten Seiten (`slotGradeOfName`).
- Unterklasse mit Zaubertabelle (Drittel-Zauberer wie Arkaner Betrüger, Arkaner Ritter): die Tabelle wandert aus dem
  Merkmal in den Stufen-Block der Unterklasse, neben die Spalte „Merkmale“ – damit zählen ihre Plätze (Drittel in der
  Klassenkombination).
- Das Merkmal „Spellcasting“/„Zauberwirken“ bekommt die Wahlen „Zaubertricks“ und „Vorbereitete Zauber“ nach diesen
  Spalten; Zauberliste („Wizard spell list“) und Zauberattribut („Intelligence is your spellcasting ability“) aus dem
  Text, sonst ein Hinweis.

## 13. Großimport (17. 12. 2026)

Wunsch: nicht jeden Zauber einzeln einfügen. Zwei Wege, beide durch dieselbe Kette (pasteEntries → entriesToPages →
planPasteImport), mit denselben Regelbausteinen, derselben Doppel-Prüfung und demselben „Zurücknehmen“.
Nicht gebaut und nicht erlaubt: 5etools, dnd-wiki oder ähnliche Kopien, Abruf von D&D Beyond.

### 13.1 Dateien und Ordner (Paket 1)

- Zugang im Fenster „Aus Text übernehmen“: „Dateien wählen …“, „Ordner wählen …“ (Tauri-Dialog, `dialog:default`) oder
  Dateien auf das Einfügefeld ziehen. Rust-Befehl `text_files_read(paths)` (src-tauri/src/textfiles.rs) liest nur:
  `.html/.htm/.xhtml/.md/.markdown/.txt`, Ordner mit Unterordnern; übersprungen werden versteckte Ordner (`.obsidian`,
  `.trash`), Begleitordner gespeicherter Seiten (`*_files`), Dateien über 8 MB, mehr als 5000 Dateien. BOM weg, nicht
  lesbares UTF-8 ersetzt und gemeldet. Kein fs-Plugin, keine neue Abhängigkeit.
- `pasteMarkdown.ts`: `markdownToBlocks(md)` (Überschriften, Absätze, fett/kursiv, Listen, Pipe-Tabellen, Zitate und
  Obsidian-Kästen, `[[Seite|Text]]`, Codeblöcke als Text mit Hinweis `table-unsure`; Vorspann `aliases`/`tags`).
  `pasteParseMarkdown(md)` → PasteDoc mit `source: 'markdown'`. Zeilen, die mit einer Marke beginnen („**Range:** …“),
  sind eigene Absätze; umbrochene Zeilen ohne Satzende werden zusammengefügt.
- `htmlMainContent(tree)` (pasteHtml.ts): ganze gespeicherte Seite → `<main>`/`role=main`, sonst die tiefste Stelle mit
  ≥ 80 % des Inhaltstexts; Menüs, Randspalten, Fußzeilen, Formulare und Rahmen-Klassen fallen weg. Eingefügter Text
  wird ähnlich bereinigt (`htmlClipContent`, § 15).
- `pasteBulk.ts`: `bulkEntries(files)` (Schlüssel `f<Datei>e<Eintrag>`, Herkunft je Eintrag, Titel aus dem Dateinamen,
  wenn vorn keine Überschrift steht, Zweitnamen des Vorspanns an den ersten Eintrag über `PasteEntry.aliases`),
  `bulkDefaultChoices` (Seiten ohne Regelbezug und der zweite gleichnamige Eintrag abgewählt vorbelegt – nur
  vorbelegt), `bulkSummary` / `bulkSummaryText` („412 werden angelegt · 37 gibt es schon (übersprungen) · 18 bitte
  prüfen“). Ab 20 Einträgen zeigt die Vorschau die Sammelzeile; die Liste zeigt zuerst „Bitte prüfen“ (unsichere
  Hinweise), darunter die Arten eingeklappt.
- Leistung: `pagesNamed` nutzt ein Namensverzeichnis je Seitenliste, `targetLabel` ein Kennungs-Verzeichnis
  (Seitenlisten gelten als unveränderlich, die Länge sichert ab). 500 Einträge gegen 3000 Seiten: unter 0,1 s.

### 13.2 Open5e (Paket 2)

- api.open5e.com v2 (geprüft 17. 12.): 24 Bücher, CORS `*`, `limit` frei, `next`-Verweis, Filter `document__key`.
  `srd-2024` ist das SRD 5.2 (CC-BY-4.0) – liegt schon deutsch vor, daher abgewählt vorbelegt. Der Gewinn sind die
  Drittverlags-Bände (Deep Magic 515 Zauber, Vault of Magic 1063 Gegenstände, Tome of Heroes, Level Up A5E …), fast
  alle für 5e 2014 – die Auswahl sagt das je Buch.
- `open5e.ts` (rein): Prüffunktionen je Art (kaputte Datensätze gezählt), Umformung zu kleinen Markdown-Dateien mit den
  englischen Kopfzeilen, die inferRules liest (Grad-Zeile, Casting Time … „or Ritual“, Components mit Material,
  Duration mit „Concentration, …“, „Using a Higher-Level Spell Slot.“; Gegenstand „Category, rarity (requires
  attunement …)“; Talent „General Feat (Prerequisite: …)“ mit Vorteilen als Liste). Jede Seite endet mit
  „Quelle: Buch (Verlag) – Lizenz; über Open5e“. Danach bulkEntries wie bei Dateien.
- `src/ui/open5eClient.ts`: Seiten zu 500, nur Adressen von api.open5e.com, 429/5xx bis zu dreimal wiederholt,
  abbrechbar. `src/ui/Open5eImport.tsx`: Bücher mit Verlag, Regelstand, Lizenz; Arten Zauber, Magische Gegenstände,
  Talente. CSP bleibt `null` (falls später eine gesetzt wird: `connect-src https://api.open5e.com`).
- Doppel: über Titel und Zweitnamen – „Acid Arrow“ trifft die deutsche SRD-Seite mit dem Zweitnamen und wird
  übersprungen, der deutsche Name bleibt vorn.
- Neu erkannte Gegenstandsarten (auch beim Einfügen): „Shield“/„Schild“, „Ammunition“/„Munition“.
- Offen: Klassen, Unterklassen, Spezies, Hintergründe aus Open5e; eigene Quellenseite je Buch; Merken übernommener
  Kennungen (`open5e.imported`), Klammer-Varianten („Adamantine Armor (Breastplate)“) gegen den Grundnamen.

## 14. Zeitweise Vorteile und kleine Satzmuster (17. 12. 2026, 0.1.27)

- **Zeitweise Vorteile:** Eine Einleitung mit „benefits below“, „following benefits“, „benefits … as detailed below“
  bzw. „folgende Vorteile/Vorzüge“ gilt zusammen mit einer Bedingung (while, when, for 10 minutes …; nicht „when you
  reach level N“ oder „when you finish a Long Rest“) oder einer Aktionsart als bedingt – auch, wenn sie mit „.“
  endet. Ihre fetten Unterpunkte werden keine Dauerwirkung mehr (auch kein RK-Bonus, keine Übung; nur RK ohne Rüstung
  bleibt), sondern ein kurzer eigener Hinweis „Nur zeitweise (Etikett): Fliegen 12 m.“.
- **Neue Muster:** Zustandsimmunität („Immunity to the Charmed and Frightened conditions“ / „immun gegen die Zustände …“,
  Erschöpfung nur als Hinweis); Resistenz „alle außer A und B“ (13 Arten ohne die genannten) und „eine der folgenden
  Arten deiner Wahl“ (Wahl `resistance` aus einer Liste mit je einer Resistenz); Initiative „When you roll Initiative,
  add your X modifier“; gestaffelte Bewegung („by another 5 feet when you reach levels 6 and 14“ / „ab Stufe 6 und 14
  um je weitere 1,5 Meter“ → `speed` mit `level`); Attributserhöhung ohne „score“; Werkzeug-Satzreste („this Gaming
  Set“, „the Poisoner's Kit“, kaputte Apostrophe) → das Werkzeug selbst; „a Swim Speed equal to (twice) your Speed“ /
  „in Höhe deiner (doppelten) Bewegungsrate“ → neue Wirkung `speedEqual {mode: fly|swim|climb, factor: 1|2}` (nur
  ohne Bedingung); „speak telepathically … within 60 feet“ → Sinn `telepathy`.
- **`speedEqual`** ist eine eigene Art (kein Feld an `speed`): ältere Spieler-Apps heben unbekannte Arten in `rest`
  auf, unbekannte Felder würden sie verwerfen. Die Ableitung rechnet sie nach der fertigen Gehbewegung; eine höhere
  gesetzte Bewegung derselben Art gilt weiter. SRD: Kletteraffe, Vagabund, Gabe der Tiefen (SUPERSEDED-Einträge, damit
  „Regelbausteine nachtragen“ unbearbeitete alte Bausteine ergänzt).
- **Nachbessern:** ergänzt an eingefügten Merkmalen nur diese neuen Muster (auf freiem Platz, idempotent). Eine früher
  fälschlich dauerhaft gespeicherte Wirkung wird nie entfernt – die Vorschau zeigt „Wirkt vermutlich nur zeitweise“
  (`planTemporaryNotes`), der Spielleiter entscheidet. Satzreste als Werkzeug-Übung („the …“, „if you don't …“) werden
  genannt und nur mit Haken durch die saubere Übung ersetzt.

## 15. Ganze Kapitel hereinholen (17. 12. 2026)

Ziel: ein Buchkapitel aus dem eigenen D&D-Beyond-Konto in wenigen Durchgängen, ohne Müllseiten und ohne verschmutzte
Einträge. Kein Abruf, keine Durchsuchung von D&D Beyond – nur, was der Spielleiter selbst markiert, kopiert oder speichert.

**Anleitung (steht so auch im Fenster):**

1. Ganze Kapitel: jede Kapitelseite im Browser mit Strg+S („Webseite, vollständig“ oder „nur HTML“) in **einen** Ordner
   speichern, dann im Fenster „Ordner wählen …“. Was es in der Kampagne schon gibt (auch SRD-Seiten), wird übersprungen;
   Abschnitte ohne Regelbezug sind abgewählt vorbelegt.
2. Oder einfügen: auf der Seite Strg+A, Strg+C, im Fenster Strg+V. Weitere Stellen oder Seiten im Prüf-Fenster mit
   „Weiteren Text dazulegen (Strg+V)“ (oder einfach Strg+V auf der Liste) dazulegen, am Ende alles zusammen anlegen.

**Bausteine:**

- **Strg+A sauber** (`htmlClipContent`, `clipContent`, `pasteParseClip` – pasteHtml.ts/pasteParse.ts): eingefügtes HTML
  wird wie beim Großimport bereinigt. Steht `<main>` bzw. `role="main"` darin (ganze Seite markiert), gilt nur das; bei
  echter Teilauswahl wird nicht abgestiegen. Es fallen Kopfmenü (`header` ohne Titel, `nav`, Rollen `navigation`,
  `banner` …), Brotkrumen, die Blätterleiste („Previous/Next“, „Zurück/Weiter“ – nur Verweise) und die Fußzeile weg.
  Randkästen (`aside`, Klasse „…-sidebar“) bleiben im Inhalt – auch beim Großimport innerhalb von `<main>`. Fiel etwas
  weg, gilt der Klartext des bereinigten Baums. Der Hinweis beim Einfügen in eine Seite (`looksStructured`) schaut
  ebenso nur auf den Inhalt.
- **Abschnitte** (`sectionStarts` in pasteEntries.ts): eine Überschrift, die höher steht als die Überschrift des
  Eintrags davor (H2 „Artefakte“ nach Gegenständen in H3), beginnt einen eigenen losen Eintrag (Art „Seite“, Hinweis
  `section`). Danach beginnt auch jede Überschrift derselben Ebene einen. Nicht in Listen von Unterklassen und nicht in
  den Merkmalen von Klassen/Unterklassen. Großimport: abgewählt (wie alle Seiten ohne Regelbezug); Einfügen: nur leere
  Abschnitte (bloß die Überschrift, „B“) abgewählt. „Mit vorherigem zusammenlegen“ stellt das frühere Verhalten her.
- **Gestaffelte Seltenheit** (`itemLine`): „Weapon (any), uncommon (+1), rare (+2), or very rare (+3)“ samt
  Einstimmung in Klammern, deutsch „… selten (+2) oder sehr selten (+3)“; „rarity varies“ → „Seltenheit variiert“.
- **Nur eine Liste** (`isNameListOnly`, Hinweis `list-only`): besteht ein Eintrag zu ≥ 70 % aus Tabellen mit Namensspalte
  und Zauber- bzw. Gegenstandsköpfen (mindestens 5 Zeilen), heißt es „Nur eine Liste – für ganze Einträge das
  Buchkapitel oder die Einzelseiten einfügen.“ Es werden keine Platzhalterseiten erfunden.
- **Sammelkorb** (`basketAdd`, `basketNextIndex`, `pasteDefaultChoices` in pasteBulk.ts): weitere Einfügungen kommen
  hinten dazu, Schlüssel `f<n>e<j>` (n hinter allen Dateien, früheren Einfügungen und vergebenen Herkunftsangaben, auch
  nach dem Zusammenlegen), Herkunft „Einfügung n“ je Eintrag (sichtbar ab der zweiten). Vorhandene Wahlen und
  Zusammenlegungen bleiben; ein neuer Eintrag, den es im Korb schon gibt (`pasteTwins`), ist abgewählt vorbelegt.
  Alles wird gemeinsam angelegt, mit einem „Zurücknehmen“. Die Rückfrage vor dem Verwerfen bleibt.
- Offen: ein Entwurf des Korbs über das Schließen des Fensters hinaus.

## 16. Rettungswurf-SG und Werte aus der Klassentabelle (17. 12. 2026)

Zwei neue Wirkungen im Regelbaustein, beide nur zur Anzeige (nichts wird gesperrt):

- **Rettungswurf-SG** (`saveDc`): Attribut, Zauber-SG der Klasse oder die Attributs-Wahl eines Talents, dazu der
  Rettungswurf des Ziels. Erkannt werden die kurzen Regelformeln „DC equals 8 plus your … modifier and Proficiency
  Bonus“, „against your spell save DC“, „8 plus the modifier of the ability increased by this feat“, deutsch
  „SG 8 plus dein …modifikator plus dein Übungsbonus“ und „Zauberrettungswurf-SG“ (nicht, wenn der SG nur erhöht wird).
  Zwei Attribute zur Wahl („Strength or Dexterity modifier (your choice)“): das erste, dazu ein Hinweis.
- **Wert aus der Klassentabelle** (`columnValue`): Merkmale von Klassen und Unterklassen, die auf eine Spalte zeigen
  („shown in the … column“, „your Rage Damage bonus“, „your Martial Arts die“, „Spalte „…““, „deinem
  Kampfkünste-Würfel“). Aufgelöst über die eigene Tabelle, die Stufen-Blöcke der Kampagne und die SRD-Namen
  (Kampfrausch-Schaden, Kampfkünste, Hinterhältiger Angriff, Bardenwürfel); ein ausdrücklich genannter Name ohne Treffer
  wird ein Hinweis. „a number of d6s equal to …“ setzt den Würfel (`die: 6` → „3W6“). Anzahl-Spalten (vorbereitete
  Zauber, Plätze, Übungsbonus) und Spalten, die das Merkmal schon zählt, bleiben weg. Code: `src/domain/pasteValues.ts`,
  Aufruf in `pasteRules.ts` (`partRule`, `featHead`, `columnValuesOfParts`).

**Nachbessern** ergänzt beide an schon eingefügten Merkmalen (nur auf freiem Platz, idempotent, von Hand Gesetztes
bleibt). In der Kopie der Kampagne betrifft das 47 Seiten (37 mit SG, 11 mit Spaltenwert).

**Zauber:** „im Vorteil bei …rettungswürfen“, „Bonus auf …rettungswürfe“ und „+N“ davor gelten nicht mehr als
Rettungswurf gegen den Zauber (Hast, Gasförmige Gestalt; Tiere beschwören findet jetzt den Geschicklichkeitswurf).

## 17. Temporäre TP und Heilung aus Spalte, Stufe oder Trefferwürfel (17. 12. 2026)

Zwei neue Wirkungen, beide ein Knopf am Bogen (Reiter Aktionen und Fenster des Merkmals):

- **Temporäre TP** (`tempHp`): „gain(s) (a number of) Temporary Hit Points equal to …“, „gains 1d10 Temporary Hit
  Points“, „These Temporary Hit Points equal …“, deutsch „temporäre Trefferpunkte in Höhe von …“ und „1W10 temporäre
  Trefferpunkte“. Der Knopf setzt die temporären TP auf den höheren Wert – nie addiert, nie gesenkt.
- **Heilung** (`healFrom`), wo `action.heal` nicht reicht: „regain Hit Points equal to a roll of your X die“ (Würfel aus
  der Spalte, auch „two rolls of …“ und „the number rolled“ nach „roll your X die“), „… equal to twice / three times your
  Cleric level“, deutsch „in Höhe des Fünffachen deiner Klerikerstufe“; „expend one of your Hit Point Dice … regain“
  bzw. „gib einen Trefferwürfel aus … zurück“ gibt einen eigenen Trefferwürfel aus (zählt `hd/<Klasse>`). Was
  `parseHeal` schon fasst (1W10 + Kämpferstufe, Vorräte), bleibt dort.

Der Betrag wird nur übernommen, wenn jeder Summand bekannt ist (Würfel, Spaltenwürfel, Attributsmodifikator, n ×
Klassen- bzw. Charakterstufe, Übungsbonus, Zahl, „minimum of n“ / „mindestens n“; beim Talent „the modifier of the
ability you increased with this feat“ = dessen Attributs-Wahl). Halbe Stufe, Zaubergrad, „half its Hit Point maximum“,
Regeneration zu Beginn jedes Zuges, Beschworenes und fremde Trefferwürfel („its Hit Point Dice“) bleiben Text. Je Satz
ein Knopf, benannt nach dem fetten Etikett („Vitality Surge.“); benannte Möglichkeiten, die beim Einsatz gewählt werden
(„Refreshing Step.“), bekommen je einen eigenen Knopf. Verbraucht ein Satz „one use of your Channel Divinity / Wild
Shape / Bardic Inspiration“ oder „a Focus Point“, zählt der Knopf diesen fremden Vorrat, sonst den eigenen Zähler. Hat
das Merkmal nur diese eine Wirkung, übernimmt sie die Aktionsart und ersetzt die schlichte Aktion. Code:
`src/domain/pasteGain.ts`, Aufruf in `pasteRules.ts` (`partRule`, `featHead`, `resolveGainColumns`).

**Nachbessern** ergänzt beide an schon eingefügten Merkmalen (ein Knopf je Name nur auf freiem Platz, der Zähler zeigt
auf den vorhandenen; eine von Hand angelegte Heilwirkung bleibt allein; idempotent). In der Kopie der Kampagne
betrifft das 21 Seiten (16 mit temporären TP, 5 mit Heilung), dazu 7 SRD-Merkmale über „Regelbausteine nachtragen“.

## Würfe: Vorteil, Bonus, Mindestwurf, Übung oder Expertise (17. 12. 2026)

Vier neue Wirkungen, jede eine eigene Art (ältere Spieler-Apps heben sie unverändert in `rest` auf):

- **Vorteil** (`advantage`): „you have/gain Advantage on Initiative rolls / on Wisdom (Perception) checks / on all
  Charisma checks / on attack rolls … / on Death Saving Throws“, deutsch „bei Initiativewürfen (Stärkewürfen (Athletik))
  im Vorteil“. Steht eine Einschränkung dahinter („while …“, „that involves …“, „against …“, „for 1 hour“) oder gilt der
  Satz nur zeitweise, kommt der Satz als Bedingung mit (`note`, am Bogen „V*“ mit Hinweis) statt zu verschwinden.
  Vorteil für Ziel, Verbündete oder „a willing creature“, „next attack“, „D20 Test“ und „if you have Advantage“ bleiben
  Text. Todesrettungswürfe werden kein Hinweis für alle Rettungswürfe mehr.
- **Bonus auf Würfe** (`checkBonus`): „add half your Proficiency Bonus … to any ability check … that uses a skill
  proficiency you lack“ (nur ohne Übung; ohne „skill“ für alle Attributswürfe), „bonus to your Intelligence (Arcana or
  Religion) checks … equals your Wisdom modifier (minimum +1)“, „you can reroll it with a bonus equal to your X level“
  (nur Hinweis, der Wert bleibt).
- **Mindestwurf** (`rollFloor`): „treat a d20 roll of 9 or lower as a 10“ (geübte Fertigkeiten), deutsch „einen
  W20-Wurf von 9 oder weniger als 10“; „total … is less than your Strength score“ = Ergebnis mindestens Attributswert.
- **Rettungswürfe + Attribut** (`saveBonusAbility`): „bonus to saving throws equal to your Charisma modifier (minimum
  +1)“, deutsch „Bonus in Höhe deines Charismamodifikators … auf Rettungswürfe“.

Wurf-Regeln mit „whenever …“ gelten dauerhaft, nur nicht hinter einer zeitweisen Einleitung oder als Aktion. Talente
mit „if you already have proficiency … you gain Expertise“ bekommen die Wahl `{ from: 'skills', profOrExpertise: true }`
unter der alten Kennung `expertise` – gespeicherte Wahlen bleiben gültig. Code: `src/domain/pasteRolls.ts`, Aufruf in
`pasteRules.ts` (`effectsOfSentence`, `partRule`).

**Nachbessern** ergänzt nur (Plätze `effectSlot` je Art und Ziel; bei Talenten kommt `profOrExpertise` an die
vorhandene Wahl gleicher Kennung; idempotent). In der Kopie der Kampagne rechnen danach 16 eingefügte Seiten mehr
(14 mit Vorteil, 2 Talente mit Übung oder Expertise), dazu 8 SRD-Merkmale über „Regelbausteine nachtragen“.
Tests: `src/domain/rollRules.test.ts`, `src/domain/pasteRules.test.ts` („Würfe aus dem Text“).

## Wahlen aus fetten Etiketten und feste Zauber in Merkmalen (17. 12. 2026)

Keine neue Wirkungsart – nur Erkennung (`pasteRules.ts`), darum ändern sich Freigabepaket und Spieler-App nicht.

- **Listenwahl aus fetten Etiketten:** nach einer Einleitung mit „one of the following (options of your choice)“ /
  „eine der folgenden“ werden die fett beginnenden Absätze (ab 2) die Möglichkeiten einer Wahl `from: 'list'`; jede
  Möglichkeit bekommt die dauerhaften Wirkungen ihres eigenen Absatzes (Sätze mit Bedingung oder Aktionsart fallen weg).
  „Resistenz gegen A, B oder C“ wird eine Wahl in der Möglichkeit. Ebenso eine Tabelle direkt nach „Choose one …“ mit
  Spalte Resistenz bzw. Zaubertrick/Zauber (erste Spalte = Name; „X is your spellcasting ability for this cantrip“ setzt
  das Zauberattribut). Fällt die Wahl bei jedem Einsatz („Whenever you activate your Rage …“, „When you mark …“, „use it
  for …“, Aktionsart in der Einleitung), bleibt sie Text mit Hinweis. Kennung der Wahl = Name des Merkmals (`slugOf`),
  der Möglichkeiten = ihr Name; Wahlen in einer Möglichkeit tragen deren Kennung davor.
- **Feste Zauber im Satz** jetzt auch in Merkmalen von Klassen, Unterklassen und Spezies (`featPartSpells` mit
  `feature`): „You always have the X (and Y) spell(s) prepared“, „You always have X prepared“, „You (also) learn the X
  cantrip“, deutsch „den Zauber/die Zauber … immer vorbereitet“. Namen über Titel und Zweitnamen der Zauberseiten
  (`spellNamesOf`: „Protection from Evil and Good“ bleibt ganz, „Detect Magic*“ ohne Sternchen); ohne Seite ein Hinweis.
  Die Nutzung des Merkmals hängt nur dann am Zauber, wenn ein Satz ihn (oder „it/them“) ohne Zauberplatz wirken lässt
  und dieser oder die zwei folgenden „once“ bzw. eine Rast nennen; „each of these spells … that spell in this way“ gibt
  jedem Zauber eine eigene Nutzung. „Your spellcasting ability for it is X“ setzt das Zauberattribut.
- **Expertise in den gewählten Fertigkeiten:** „… and in two of the following skills of your choice: A, B, C, or D. You
  have Expertise in those two skills“ (auch „in one of those skills“) → Fertigkeitenwahl und Expertisewahl aus denselben.
- **Nachbessern:** neue Wahlen (freie Kennung) und Zauber an eingefügten Merkmalen; die Nutzung eines neuen Zaubers
  zeigt auf den vorhandenen Zähler des Merkmals. Neu `planSpellNoteRepair`: Hinweise „Immer vorbereitet (ab Stufe n): X“
  bzw. „Bekannt: X“ bekommen zusätzlich die echte Wirkung `spell` (gleiche Stufe), sobald die Zauberseite existiert –
  der Hinweis bleibt stehen. Idempotent, nur Bausteine `<Seite>-rule`.

In der Kopie der Kampagne bekommen danach 26 eingefügte Seiten mehr (3 Listenwahlen: Aspect of the Wilds, Dread
Allegiance, Transmuter's Stone; 19 Merkmale mit festen Zaubern; 3 Unterklassen-Köpfe mit 12 von 42 Zauber-Hinweisen,
deren Seite es schon gibt; 1 Expertisewahl). Die übrigen 30 Hinweise werden zu Zaubern, sobald die Zauber eingefügt sind.
Tests: `src/domain/pasteSpellsOptions.test.ts`.

## Gegenstände rechnen (17. 12. 2026)

Eingefügte Gegenstände (auch über Open5e und den Großimport, alles läuft durch `inferRules`) bekommen jetzt einen
**Gegenstand-Baustein** `<Seite>-rule` direkt nach den Werten – vorher hatten sie keinen. Tränke und Schriftrollen nicht.

- **Bedingung** aus der Einstimmung: „Requires Attunement“ / „erfordert Einstimmung“ → angelegt und eingestimmt, sonst
  angelegt. **Grundgegenstand** aus der Kategorie: „Weapon (any …)“ / „Armor (…)“ → wählbar, „(Schild)“ → Schild,
  ein Name in Klammern mit vorhandener Seite → genau diese.
- **Sätze** (`pastedItemSentences` → `itemEffectsFromText`, englisch und deutsch): Flug-, Schwimm-, Kletter- und
  Grabbewegung in Fuß/Metern oder „equal to your Speed“ (`speedEqual`); Dunkelsicht, Blindsicht, Erschütterungssinn,
  Wahrer Blick, Telepathie; Resistenz in Listen und anderer Wortstellung, Immunität gegen Schaden und Zustände (nur
  dauerhaft: nichts mit Aktion, Dauer oder Bedingung); Sprachen (`prof` language); Magic action / Bonus Action /
  Reaction → je eine Aktion; „once … until the next dawn“ ohne Ladungen → Nutzung `dawn` (`dawn-2` …), Lange Rast,
  an der Aktion bzw. dem Zauber des Satzes oder des Satzes davor; Ladungen wie bisher (eine gewürfelte Anzahl bleibt
  Hinweis); RK-Bonus nur ohne Rüstung (neue Art `acBonusUnarmored`, mit `shieldOk`, wenn ein Schild nicht stört), feste
  RK ohne Rüstung als `acBase` (sonst Hinweis); feste SG bzw. fester Angriff eines Zaubers aus dem Gegenstand („save
  DC 15“, „+7 to hit“, „Rettungswurf-SG 15“) als neue Art `spellDc` {spell, dc?, attack?} neben dem Zauber.
- **Zaubernamen**: kursiv gesetzte Namen und bekannte Titel bzw. Zweitnamen der Zauberseiten (`spellRefsIn`, nur
  eindeutige Namen, längste zuerst) – „Frost Glimmer“ findet so die deutsche Seite mit diesem Zweitnamen.
- **Ableitung**: `acBonusUnarmored` zählt nur ohne Körperrüstung (und ohne Schild, außer `shieldOk`); `spellDc` gibt
  dem Zauber dieser Quelle `dc`/`attack`, die der Bogen vor den Werten der Figur zeigt (`castOf`). Ältere Spieler-Apps
  heben beide Arten unverändert in `rest` auf.
- **Nachbessern** (`planItemRefresh`, Gruppe „Gegenstände“): früher eingefügte Gegenstandsseiten ohne jeden
  Regelbaustein bekommen den Baustein, den das Einfügen heute anlegen würde; Kategorie und Einstimmung aus dem
  Werte-Block bzw. den Feldern der Seitenleiste. Text bleibt Byte für Byte, Vorschau und Zurücknehmen wie bei den
  anderen Schritten, ein zweiter Lauf findet nichts. Von Hand angelegte Bausteine bleiben unberührt. Vorschau:
  „Neuer Gegenstand-Baustein (wirkt: angelegt …)“, Grundgegenstand und die Wirkungen.
- **Nachbessern älterer Gegenstand-Bausteine** (`planItemRepair`, 18. 12.): ein eingefügter Baustein `<Seite>-rule`
  wird nach den Regeln der Merkmale ergänzt (`mergeFeatureAdditive`: neue Wahlen, Nutzungen nur ohne vorhandene,
  Aktionen, neue Zauber, sonst nur Satzmuster, die der Erkenner früher nicht kannte – etwa Telepathie mit Reichweite –,
  alles nur auf freiem Platz). Nur ein **unveränderter** Baustein: jede seiner Wirkungen und Wahlen muss auch in der
  heutigen Lesung stehen, sonst bleibt die Seite ganz, wie sie ist. Bedingung und Grundgegenstand nie angefasst.
  Messung an der Lesekopie (18. 12.): dort gibt es keine eingefügten Gegenstandsseiten (alle 456 Seiten im Bereich
  Gegenstände sind SRD) – also 0 Vorschläge; ein zweiter Lauf des ganzen Nachbesserns ändert nichts.
- **SRD**: dieselben Muster in `srdItemRule`; 119 der 258 magischen Gegenstände rechnen mehr (56 bekommen erstmals einen
  Baustein, 63 einen reicheren). Die alten Stände stehen in `srdSuperseded.ts`, „Regelbausteine nachtragen“ ergänzt
  unbearbeitete Bausteine.

Tests: `src/domain/itemText.test.ts`, `pasteRules.test.ts` (Gegenstand), `pasteRefresh.test.ts` (`planItemRefresh`),
`pasteRepairItems.test.ts` (`planItemRepair`),
`magicItems.test.ts` (RK ohne Rüstung, feste SG), `srdItems.test.ts`.

## Vorräte: zurückholen, Plätze zurückholen, Preise (17. 12. 2026)

Neue Wirkungen (eigene Arten, ältere Fassungen behalten sie unverändert im Rest): `refill` (eine Nutzung gegen einen
Platz ab Grad N, einen Paktmagie-Platz oder N aus einem anderen Vorrat zurückholen), `slotRecovery` (Plätze bis zu einer
Summe von Graden, der Hälfte der Höchstzahl oder alle), `convert` (Punkte ⇄ Plätze nach Tabelle), `onInitiative`
(Vorrat bei der Initiative auffüllen bis N) und `optionAction` (Möglichkeit mit Preis als eigene Aktion; auch in den
Wirkungen einer Wahl-Möglichkeit, z. B. Metamagie).

Erkennung (`src/domain/pasteResources.ts`, nur feste Formeln): „unless you expend a spell slot of level N+“, „restore
your use … by expending“, „es sei denn, du verbrauchst …“, „sofern du nicht … verbrauchst“, „indem du einen Zauberplatz
des N. Grades verbrauchst“; Vorräte Kampfrausch, Bardische Inspiration, Göttliche Macht fokussieren, Tiergestalt,
Durchschnaufen, Überlegenheitswürfel, Zaubereipunkte, Fokuspunkte (mit Zahlwörtern). Psionische Energiewürfel nicht:
kein Baustein führt sie als benannten Zähler, ein Verweis zeigte ins Leere – der Satz bleibt Text.
Plätze zurück: „half your … level (round up)“ / „Hälfte deiner …stufe (aufgerundet)“, „keiner darf den 6. Grad“,
„none of them can be level 6+“ bzw. „… level 6 or higher“,
Paktmagie „Hälfte deines Maximums“ bzw. „alle“. Preise: „Cost: N Sorcery Points“, „expend N Focus Points to“, fette
Unterpunkte mit Preis, „(Kosten: 1W6)“ als Hinweis, Unterpunkte „(unten beschrieben)“ eines Merkmals mit eigenem
Vorrat. Tabelle „Spell Slot Level | … Cost | Min. … Level“ → `convert`.

Nachbessern ergänzt diese Wirkungen nur (eigener Platzschlüssel je Art, wiederholbar). Lesekopie (nur gelesen): 33
eingefügte Merkmale bekämen etwas dazu (28 × Zurückholen, 5 × Preis, 1 × Umwandeln).

Bei der Initiative auffüllen nur ohne eigene Nutzung: hat das Merkmal selbst „einmal je Langer Rast“, bleibt der Satz
Text (der Knopf am Bogen verbraucht keine Nutzung und füllte sonst in jedem Kampf auf). Beim Nachbessern zeigen alle
Zähler-Verweise der neuen Lesung (`refill`, `onInitiative`, `optionAction`, `slotRecovery`, `convert`, `tempHp`,
`healFrom`, `spell`) auf den Zähler des Bausteins: umbenannt, vorhanden oder – bei genau einem – auf diesen; passt
keiner, fällt die Wirkung weg (nie verwaist gespeichert).

## Schutz vor falschen Dauerwirkungen (Prüfung 17. 12. 2026)

- **Attributserhöhung** nur, wenn zwischen „Your/Increase your“ und „increases by/by N“ ausschließlich Attributsnamen
  stehen (mit „and/or“, „score“, „-wert“). „… bonus to your AC equal to your Wisdom modifier, and your Speed increases by
  10 feet“ erhöht keine Weisheit.
- **Wurf-Regeln** (`checkBonus`, `rollFloor`, `saveBonusAbility`) gelten nur dauerhaft ohne Bedingung im Satz („While …“,
  „For 1 minute …“, „until …“ machen sie zeitweise); Zeitpunkte wie „Whenever you make …“ zählen nicht als Bedingung.
  Bekommt ein anderer den Bonus („Each creature … gains“), entsteht nichts; „You and your allies …“ gilt weiter.
- **„you gain an additional benefit …“** unter einer Bedingung ist eine bedingte Einleitung wie „the following benefits“.
- **Vorteil mit Zweck** („… checks to identify …“) bekommt die Bedingung als Hinweis.
- **Halber Übungsbonus** nur „ungeübt“, wenn der Satz es sagt („that doesn't already use …“, „nicht geübt“).
- **Geheimnisse** (`??`) liest das Nachlesen nie mit (`docToPasteBlocks`): was dort steht, käme sonst über den
  Regelbaustein zu den Spielern.
- **Art-Zeile**: die Klammer wird mit bekannten Wörtern übersetzt („Weapon (any sword)“ → „Waffe (beliebiges Schwert)“).

## Zusätzlicher Schaden und verwandte Wirkungen (22. 12. 2026)

`src/domain/pasteDamage.ts` liest je Absatz (und je fettem Vorteil, unter dessen Namen):

- `extraDamage`: „takes/deals an extra NdM“, „extra … damage equal to …“ (Würfel, Attributsmodifikator, Übungsbonus, ganze
  oder halbe Klassenstufe, „one roll of your X die“ → Spalte), Schadensart auch aus dem Folgesatz, Stufen auch aus dem
  nächsten Absatz. Jede Bedingung steht als `note` dabei („einmal pro Zug, im Kampfrausch“, „kostet eine Nutzung“,
  „nur zeitweise“; nicht Erkanntes: „Bedingung siehe Text“) – ohne `note` rechnet der Bogen dauerhaft, das gibt es nur
  bei einem Satz ganz ohne Bedingung. Schaden von Begleitern und Verbündeten wird nie einer der Figur.
  „mit einer Waffe mit der Eigenschaft Schwer“ wird die Waffengruppe `heavy` und zählt nur bei solchen Waffen.
- `critRange` (gegen ein bestimmtes Ziel oder zeitweise nur Hinweis), `spellBonus` (Schaden, Heilung, SG, Angriff),
  `attunement`, `damageFloor`, `attackStyle` (waffenlos mit anderem Attribut), `senseAdd`.

**Möglichkeiten** (`optionsOfPart`): ein Teil „… Options“ darf statt Unterüberschriften auch fette Etiketten haben. Jede
Möglichkeit bringt eine `optionAction` mit ihrem Preis mit (genannter Vorrat, sonst eine Nutzung des gleichnamigen
Merkmals). „Select one of the following … domains“ wird eine Wahl mit den Zaubern der vorhandenen Domänen-Seiten; die
Zauber werden dabei kopiert, eine später ergänzte Domäne füllt Nachbessern nicht nach.

**Nachbessern** ergänzt all das nur auf freiem Platz; eine vorhandene Wahl behält ihre Möglichkeiten, nur solche ganz ohne
Wirkung werden gefüllt. Von Hand bleibt: Schaden in Höhe eines ausgegebenen Würfels („equal to the roll“).
