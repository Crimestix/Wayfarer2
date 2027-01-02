# Zeitleiste: Import, schnelles Eintragen, große Mengen

Wunsch des Spielleiters (2. 1. 2027): komplette Zeitleisten, die eine KI als JSON schreibt, einfach einfügen; einzelne
Ereignisse ebenso schnell; „super leichte Bedienung“; „tausende Ereignisse“; „alles, was eine Zeit hat, sollte da irgendwie
automatisch auch reinfliegen“. Dieses Dokument ist der Vertrag. Tests nutzen nur erfundene Welten.

## 1. Format `weltwerk-zeitleiste`, Version 1

Kopf: `format`, `version` (andere Werte ablehnen, mit klarem Satz), `titel`, `seite`, `reiter`, `kalender`
(`{name, aera, monate[]}`; Schreibweisen der Schlüssel großzügig lesen), `eintraege[]`.

Eintrag: `id` (fest), `reihenfolge`, `titel`, `typ` (`zeitalter` | `zeitraum` | `ereignis`), `start`, `ende`
(`{jahr, monat, tag}`, Monat 1–12 oder `null`, Tag oder `null`), `ort`, `uebergeordnet` (id), `aktion`
(`neu` | `verknuepfen` | `aktualisieren`), `seite`, `felder` (Name → Wert), `text` (Markdown).

Großzügig beim Lesen: ein Codeblock-Rahmen (```json) und Text davor/danach stören nicht; ein einzelner Eintrag oder eine
bloße Liste von Einträgen gilt auch (dann ist das Ziel die offene Zeitleiste). Fehlende `id` → stabil aus Titel und
Startjahr gebildet; fehlende `aktion` → `neu`; fehlende `reihenfolge` → Stelle in der Liste; fehlender `typ` → aus `ende`.
Unbekannte Felder werden übergangen und genannt.

Jahr = angezeigtes Jahr in der Hauptzeitrechnung (absolut = Jahr + `offset`). Monate der Datei, die anders heißen oder anders
viele sind als im Kalender der Welt: Hinweis in der Vorschau, nie eine stille Verschiebung. Genauigkeit: ohne Monat Jahr,
ohne Tag Monat; bei Zeiträumen gilt die gröbere der beiden Seiten. Ein Zeitraum „bis Jahr X“ schließt X ein, soweit
die Ansichten das heute für die Genauigkeit „Jahr“ schon so halten – kein zweites Verständnis einführen.

## 2. Planen (rein, `src/domain/timelineImport.ts`)

`readTimelineFile(text)` → Datei oder genaue Fehler (Eintrag mit Nummer und Titel). `planTimelineImport(datei, welt,
entscheidungen)` → Plan mit je einer Zeile pro Eintrag, offenen Fragen und allen Seiten nach dem Import.

1. **Wiederfinden:** Karte mit gespeicherter `id` → ihre Seite; sonst `seite`, sonst `titel` (Groß/Klein und Leerraum
   egal, auch Zweitnamen; ohne Papierkorb und Vorlagen). Eine von Hand angelegte Karte wird übernommen statt verdoppelt, wenn
   sie dasselbe Ereignis meint: gleicher Titel im selben Jahr, gleicher Titel an derselben Seite, oder im selben Jahr an
   derselben Seite ohne eigenen Titel. Ein anderes Ereignis an derselben Seite ist eine eigene Karte. Verliert die
   übernommene Karte Titel, Datum oder Ort, steht sie unter „Wird überschrieben“.
2. **Mehrere Treffer:** offene Frage mit Auswahl (Pfad, Anfang des Texts, „neue Seite“). Ohne Antwort ist nur dieser
   Eintrag nicht importierbar; die Vorschau sagt es.
3. **Aktionen** wie in der Übergabe. `neu` auf einer gefundenen Seite: Text nur, wenn sie leer ist oder noch genau dem
   letzten Import entspricht. `verknuepfen` fasst die Seite nie an; es darf auch eine Seite meinen, die dieselbe Datei
   anlegt oder umbenennt; fehlt sie → Fehler am Eintrag mit Angebot „leer anlegen“.
   `aktualisieren` benennt um und ersetzt den Text der Hauptseite. Umbenennen über denselben Weg wie in der App, Verweise
   bleiben gültig; der alte Name wird Zweitname nur, wenn die App das beim Umbenennen auch tut.
4. **Leer löscht nie.** `text`/`felder` `null` oder leer: nichts anfassen. Banner, Zweitnamen, Arten, Reiter, Seitenleiste
   und alles Ungenannte bleiben. `felder` gehen in einen Felder-Block der Seitenleiste: gleichnamige Zeilen werden gesetzt,
   andere bleiben.
5. **Dreiwege-Abgleich:** Die Karte merkt sich die zuletzt importierten Werte (und eine Prüfsumme des Texts). Geändert
   wird nur, was sich **in der Datei** seit dem letzten Import geändert hat. Was der Spielleiter danach von Hand geändert hat,
   bleibt; ändern beide, entscheidet er in der Vorschau (Vorgabe: seins bleibt). Dieselbe Datei noch einmal: null Änderungen,
   kein neues `updatedAt`.
6. **Ort der neuen Seiten:** unter der Seite von `uebergeordnet`, sonst unter der Seite der Zeitleiste. Bestehende Seiten
   werden nie verschoben.
7. Karten, die in der Datei fehlen, bleiben. Farbe, Symbol, Gruppe, Bild und Notiz einer Karte gehören dem Spielleiter.
8. Verweise `[[…]]` und Seitentitel im Markdown wie beim Artikel-Import, auch auf Seiten, die im selben Import entstehen.
9. Ziel: zuerst die Zeitleiste, in der die Karten der Datei schon stehen (an ihren `id`s, mit passendem Titel oder Jahr) – so
   schadet es nicht, wenn Seite oder Reiter inzwischen anders heißen. Sonst `seite` + `reiter` der Datei, ohne `seite` die offene
   Zeitleiste oder die der Seite mit dem Namen aus `titel`; fehlen sie, werden sie angelegt. Einträge ohne Kopf gehen in die offene
   Zeitleiste. Im Fenster lässt sich eine andere wählen.
10. Abgewählte Einträge nehmen keinem anderen die Seite. Gleichnamige Felder eines Eintrags werden zu einer Zeile (mit Komma).
    Jahre über ±10 Milliarden oder jenseits dessen, was der Kalender genau rechnet, sind ein Fehler am Eintrag, ebenso Texte, die
    sich nicht umwandeln lassen.

## 3. Reihenfolge

Sortiert wird nach Jahr, im selben Jahr nach `reihenfolge` (Feld an der Karte, wahlfrei), Monat und Tag dienen der Anzeige.
Karten ohne `reihenfolge` ordnen sich im Jahr nach ihrer Zeit dazwischen ein; die Rechnung ist eindeutig und unabhängig von
der Ausgangsreihenfolge. Wer eine Karte von Hand umdatiert, nimmt ihr die `reihenfolge`. Gilt in Liste und Zeichnung.

## 4. Anwenden und zurücknehmen

Erst vollständig planen, dann Sicherung speichern, dann alle Seiten in einem Schwung schreiben (eine Transaktion). Scheitert
etwas, ist nichts verändert – auch im Speicher nicht. Ändert der Spielleiter dieselbe Seite während des Schreibens, gilt beides
(`domain/mergePage`: je Reiter, Karte und Feld; im Zweifel das von Hand Geänderte). Die Sicherung (Seiten vorher, angelegte Kennungen) liegt als
Einstellung in der Kampagne und überlebt einen Neustart: „Letzten Import zurücknehmen“ in der Meldung und im Menü der
Zeitleiste. Zurücknehmen erhält, was seit dem Import von Hand geändert wurde, und sagt, was deshalb blieb; angelegte Seiten
gehen in den Papierkorb, nie endgültig weg.

## 5. Fenster „Zeitleiste importieren“

Ein Feld zum Einfügen, Datei wählen oder hineinziehen; auf der offenen Zeitleiste reicht Strg+V. Danach sofort die Vorschau:
oben ein Satz („58 neu · 6 verknüpft · 2 überschrieben · 1 Frage“), Fragen zuerst, darunter die Liste nach Gruppen mit
Häkchen, gruppenweise an/aus, Suche bei vielen Einträgen, bei Überschreiben alt/neu aufklappbar. Ein Knopf: „66 Karten
übernehmen“. Nichts zu tun → „Alles ist schon da.“ Nach dem Import steht die Zeitleiste so da, dass das Neue zu sehen ist.

## 6. Schnell eintragen

- **Zeile „Jahr Titel“** in der Zeitleiste: „1204 Fall der Nordfeste“, „−340 bis −200 Zeitalter der Glut“, Enter, nächste.
  Mehrere Zeilen auf einmal einfügen geht ebenso. Tippt man einen vorhandenen Seitentitel, wird die Seite vorgeschlagen und
  verbunden; steht das Datum schon auf der Seite, reicht der Titel.
- **Von der Seite aus:** „In die Zeitleiste …“ im Menü der Seite.
- **Automatisch dazu** (je Zeitleiste ein Schalter, abgeleitet wie die Sessions, nichts wird kopiert): Seiten mit einem
  Datum in ihren Feldern (Zeitraum, Datum, Jahr, Beginn/Ende, Gegründet, Geboren/Gestorben …) und die Ereignisse des
  Kalenders. Eine Seite, die schon eine Karte hat, erscheint nicht doppelt. Für bestehende Zeitleisten aus, mit ruhigem
  Angebot „37 Seiten haben ein Datum – anzeigen“. Abgeleitetes ist erkennbar; „Festhalten“ macht eine Karte daraus.

## 7. Austausch mit der KI

„Für Claude kopieren“ im Menü der Zeitleiste: kurze Anleitung zum Format, der Kalender und die vorhandenen Einträge im selben
Format (mit ihren `id`s). Was zurückkommt, lässt sich einfügen. Von Hand angelegte Karten bekommen dabei stabile Kennungen,
ohne dass sich an ihnen sonst etwas ändert. Export und Import derselben Zeitleiste ergeben null Änderungen.

## 8. Große Mengen

Ziel: 5000 Ereignisse, Öffnen unter 1 s, Ziehen und Zoomen flüssig. Gezeichnet wird nur das Sichtbare (Liste und Zeichnung).
In weiten Ausschnitten fassen Gruppen dicht Liegendes zusammen („+37“, Klick zoomt hinein) statt hunderte Zeilen hoch zu
werden. Dazu ein Feld „Finden“ und ein Filter nach Ort in der Zeitleiste. Kleine Zeitleisten sehen aus wie bisher.

## 9. Schnittstelle der Fachlogik

**An der Karte** (`TimelineItem`, alles wahlfrei): `place` (Ort), `order` (Reihenfolge im Jahr), `importId`, `imported`
(Merkwerte des letzten Imports – nie von Hand setzen). An der Zeitleiste: `showDated?: boolean` (fehlt = noch nicht
entschieden, also anbieten; `false` = abgelehnt).

**Ändern** über `changeItem` oder `patchItem(item, patch)`: Ein neuer `start` nimmt die `order` weg. Rückgängig gibt
`order: vorher.order` mit. Nie `{ ...item, start }` von Hand bauen.

**Ordnen:** `sortedItems(items, cal)` – immer mit Kalender. `listEntries` tut das schon. Zeichnung: `itemRanks(items, cal)`
einmal je Stand rechnen und als `rank` an `laneRows` geben; leer, wenn keine Karte eine `order` trägt.

**Import** (`domain/timelineImport`, Ausführen in `storage/timelineImport`):

1. `looksLikeTimeline(text)` – schnelle Probe für Strg+V. `readTimelineFile(text)` → `{ ok: true, file }` oder
   `{ ok: false, errors: [{ n, title, text }] }` (`n` null = die Datei selbst).
2. `planTimelineImport(file, { pages: ws.all(), calendar: ws.world.calendar, open: { pageId, tabId } }, decisions, { now, makeId })`
   → Plan. Nach jeder Entscheidung neu rechnen; es wird nichts geschrieben.
   - `decisions`: `skip` (Set der Eintrags-`id`s), `pages[id]` (`{kind:'page',id}`, `{kind:'new'}`, `{kind:'none'}` = nur Karte),
     `sides[id][konflikt.key]` (`'mine'` Vorgabe, `'file'`), `target` (`{kind:'tab',pageId,tabId}`, `tabId` null = neuer Reiter;
     `{kind:'new'}`).
   - `rows[]`: `status` (`question`, `error`, `conflict`, `new`, `link`, `overwrite`, `change`, `same`), `included`, `when`, `page`,
     `problem`, `options` und `offers` (Antworten), `changes` (alt/neu), `conflicts`, `hints`.
   - `target.options` nicht leer = erst das Ziel klären; bis dahin kommt nichts mit. Dazu `notes`, `missing`, `counts`, `work`
     (Zahl auf dem Knopf; 0 = „Alles ist schon da.“), `importSummary(plan)` für den Satz oben.
3. `flushEditors()`, offene Seiten schließen wie in `LkTimelineCatchUp`, dann `await runTimelineImport(ws, file, open, decisions, env)`.
   Plant gegen den Stand von jetzt, sichert, schreibt alles in einem Schwung; wirft bei einem Fehler, dann ist nichts verändert.
   `plan.cards` sind die Kennungen der neuen und geänderten Karten (zum Zeigen), `plan.target` das Ziel.
4. `await loadTimelineBackup(ws)` → Sicherung (`title`, `at`, `pageId`, `tabId`) oder null: Menüpunkt zeigen oder nicht.
   `await undoTimelineImport(ws, now)` → `TimelineUndo`; `undoText(undo)` (`domain/timelineUndo`) ist die Meldung.
   Gesichert ist immer der letzte Import, der etwas geändert hat.

**Für Claude kopieren:** `timelineForClaude({ page, tabId, timeline, cal, get })`. Eigene Karten tragen ihre Karten-Kennung als
`id`; der Import findet sie darüber wieder, deshalb wird beim Kopieren nichts geschrieben.

**ZIP und Banner** (§ 10; alles wahlfrei, ohne ZIP ändert sich nichts):

- `await readTimelineZip(bytes, { onImage?, opens? })` → `{ read, load }` (`opens(bytes)` öffnet ein Bild probeweise, im Fenster mit
  `createImageBitmap`; höchstens vier Bilder sind zugleich ausgepackt, und das Lesen gibt das Fenster etwa alle 40 ms frei): `read` wie bei `readTimelineFile`, dazu `file.images` (Pfad →
  `{ ok: true, kind, hash }` oder `{ ok: false, problem }`; `null` = ohne ZIP gelesen). `load(pfad)` packt ein Bild aus; behalten
  wird keines. `imageKind` und `imageHash` in `domain/timelineZip`.
- `decisions.banners[id] = true` setzt oder ersetzt. `world.imageHashes` (Datei → Prüfsumme) aus `imageHashes(ws)`; was fehlt, nennt
  `plan.unknownImages`, `learnImages(ws, dateien)` liest es nach, dann neu planen.
- `rows[].banner`: `offer` (`'replace'`, `'set'` oder null), `on` (wird gesetzt), `before` (jetzige Datei), `from` (dieselbe Seite
  bekommt ihr Bild schon von diesem Eintrag), `by` (dieser Eintrag überstimmt es: sein Bild ist danach zu sehen), `problem`. `rows[].home` ist der Status ohne die Antwort zum Banner – danach
  ordnet die Vorschau, damit keine Zeile beim Anhaken springt.
- `plan.banners` (je Seite eins, auch wenn zwei Einträge sie meinen), `plan.warnings` (fehlende und unlesbare Bilder, als Satz in `warningText`), `plan.bannerNote` (der eine Satz ohne ZIP), `plan.images` (zu speichern).
- `runTimelineImport(ws, file, open, decisions, env, { load, onSaved? })` speichert die Bilder vor dem Schreiben. Was gespeichert
  ist, steht in der Einstellung `timeline-import.images` und wird nach Abbruch oder Zurücknehmen wieder benutzt.
- An der Karte: `imported.banner` (`hash`, `file`), `imported.offered` (ein Bild wurde angeboten, aber nicht übernommen) und `imported.pictured` (hat schon einmal ein Bild bekommen).
- `ui/Picture` zeichnet große Bilder klein (erst beim Hinsehen, höchstens zwei zugleich) – für Karten, Liste und Vorschau.

**Fenster** (`ui/TimelineImport`): `app.openTimelineImport({ text?, file?, open? })` öffnet es von überall, `file` auch als ZIP. `domain/timelineImportView`
ordnet die Zeilen in Abschnitte. `ui/timelineImportOps`: `revealCards` (Karten zeigen), `undoLastImport`, `copyForClaude`.
Offene Seiten bleiben offen; ihre Editoren laden danach neu (`reloadEditors`).

**Schnell eintragen** (`domain/timelineQuick`; `now` nur mitgeben, wenn die Welt eine Uhr hat):

- `readQuickLine(cal, text, pages, now?)` bzw. `readQuickLines` → `{ title, when, fromPage, pages, problem }`. `problem` null =
  eintragbar; mehrere `pages` = nachfragen. `addQuickLine(timeline, id, line, { pageId, laneId })` trägt ein.
- `pageWhen(cal, page, now?)` → Datum der Seite und das Feld, aus dem es stammt (für „In die Zeitleiste …“).
- `derivedItems(cal, { pages, events, now, homeId, titleOf }, timeline)` → abgeleitete Karten (`item.id` beginnt mit `seite:` oder
  `kalender:`, `from` nennt die Herkunft); eine Wiederholung steht einmal, an ihrem ersten Tag. `derivedPageItems(…).length` für das
  Angebot. `keepDerived(timeline, derived, id)` ist „Festhalten“.

**Festlegungen:** Ein Zeitraum endet wie bisher am Anfang des genannten Jahrs, Monats oder Tags und zeigt es als Ende. Hat eine
Seite schon eigenen Text, den kein Import geschrieben hat, gilt er bei `neu` als Konflikt (Vorgabe: bleibt). Gleichnamige Felder
werden beim ersten Import gesetzt und als Überschreiben gezeigt. Wurde eine importierte Karte gelöscht, kommt sie beim nächsten
Import wieder; wurde ihre Seite gelöscht oder gelöst, bleibt das so.

**Große Mengen** (`domain/timelineDense`, `domain/timelineFind`): Ab 100 Ereignissen in einer Gruppe oder 300 insgesamt packt
`packDense` über die ganze Zeitleiste, nur vom Maßstab abhängig; höchstens 8 (große Karten: 4) Zeilen, der Rest steht als „+37“
in einer eigenen Zeile darüber. Klick zoomt hinein; liegt alles zur selben Zeit, erscheint eine Liste. Das gewählte Ereignis
bekommt immer eine Zeile. Darunter zeichnet alles wie bisher (`laneRows`). Die Liste zeichnet ab 120 Einträgen nur das
Sichtbare – Einträge deshalb nie über das DOM suchen, sondern `reveal` setzen (in `TimelineView`: `setFound({ id })`). Der Filter
nach Ort gilt nur für die Anzeige und fällt weg, sobald Neues oder Gefundenes sonst unsichtbar bliebe.

## 10. ZIP und Banner (neue Fassung der Übergabe, 2. 1. 2027)

Importiert wird ein ZIP: eine `.json` auf oberster Ebene und daneben der Ordner mit Bannern. Eine JSON allein geht weiter.
Lesen: `domain/zipRead` (`openZip`, `isUnsafePath`, `zipPath`), nichts Fremdes. Liegt oben keine JSON, aber genau eine in einem
Unterordner (das Archiv wurde samt Ordner gepackt), gilt diese; Pfade zählen immer vom Ort der JSON. Mehrere JSON auf derselben
Ebene: klarer Satz, kein Raten. WebP, PNG und JPG, erkannt am Inhalt, nicht an der Endung.

Feld `banner` am Eintrag (Pfad). Pfade mit `..`, führendem `/` oder Laufwerk: Fehler mit Nummer und Titel des Eintrags.

1. Das Bild kommt in den Bilderordner der Kampagne und wird Banner der Seite, bei allen drei Aktionen. Die Karte zeigt es
   sichtbar, auch in einer kleinen Gruppe; hat sie ein eigenes Bild, bleibt das. Eine Karte ohne Seite trägt das Bild selbst.
2. **Hat die Seite schon ein Banner, bleibt es.** In der Vorschau je Eintrag „Banner ersetzen“ (aus) und ein Schalter für alle.
   Das gilt auch für ein Banner aus einem früheren Import, wenn im ZIP inzwischen ein anderes Bild liegt: nur anbieten.
3. Fehlt das Feld, wird nie ein Banner gelöscht. „Für Claude kopieren“ nennt keine Banner.
4. Die Karte merkt sich die Prüfsumme des zuletzt übernommenen Bilds: Dieselbe Datei noch einmal ergibt null Änderungen und
   speichert kein Bild ein zweites Mal – auch mit eingeschaltetem „ersetzen“, wenn es schon dasselbe Bild ist. Hat der
   Spielleiter das Banner danach entfernt, bleibt es weg, bis er „Banner setzen“ anhakt. Dasselbe gilt, wenn er die Karte von
   ihrer Seite gelöst oder an eine andere gehängt hat, und wenn das Bild bisher nur angeboten war: Von selbst kommt nur das
   erste Bild einer Karte. Hängt die Datei selbst die Karte an eine andere Seite, fängt es dort neu an.
5. Fehlt ein Bild im ZIP oder ist es kein lesbares Bild (auch abgeschnitten oder innen zerstört): Eintrag trotzdem importieren, in der Vorschau und danach als Warnung
   auflisten, nichts merken – liegt es beim nächsten Mal dabei, kommt es dazu. Ohne ZIP genau ein ruhiger Satz statt
   einer Warnung je Eintrag; ein späterer Import des ZIPs ergänzt die Banner.
6. Bilder werden vor dem gemeinsamen Schreiben gespeichert; scheitert eines, ist keine Seite verändert und der Eintrag genannt.
   Zurücknehmen bringt das frühere Banner zurück, außer es wurde seither von Hand geändert.
7. Die Vorschau zeigt je Eintrag ein kleines Bild (klein gerechnet, erst beim Hinsehen), bei „ersetzen“ alt und neu. Hinein
   kommt das ZIP wie die JSON: wählen, hineinziehen, als kopierte Datei mit Strg+V, auch über „Dateien importieren“.

**In der Oberfläche:** `rows[].own` = Karte oder Seite sind von Hand anders als in der Datei (nur bei `same`); `alreadyText(plan)` nennt
die Zahl. In `counts` zählt ein Fehler mit `offers` als Frage. Am Spieltisch zeigt der Reiter „Zeitleiste“ dieselbe `TimelineView` wie
im Wiki; die Seite dahinter ruht so lange. Text, der früher am Tisch in diesen
Reiter geschrieben wurde, bietet die Schnellzeile als eigenen Reiter an (`moveTextToOwnTab`).

**Karten und Kopf:** In kleinen Gruppen steht das Bild (66 × 30) an Stelle des Symbols, in großen über dem Text, auf breiten
Zeiträumen füllt es die Fläche; ragt von einer Karte nur ein schmaler Rest herein, steht dort das Symbol, damit der Titel lesbar
bleibt (`rangeText`); beim Darüberfahren erscheint es groß. Zeitalter-Bänder bleiben schmal und zeigen ihr Bild nur beim
Darüberfahren und in der Liste. Platz dafür rechnet `pictureSpace` in `domain/timelineViews`. Über der Zeitleiste liegt das Banner der
Seite hinter Titel und Reitern und läuft aus, statt als Streifen Höhe zu kosten.

**Meldungen:** Solange eine Zeitleiste offen ist, stehen sie in einer Zeile unter ihr (`ui/noticeSlot`), nie über den Karten und am
Spieltisch nie in der Nachbarspalte; schwebend nur, während ein Fenster offen ist. `Notice.details` ist eine aufklappbare Liste.

**Zwei Bilder für eine Seite:** Der Eintrag, der die Seite beschreibt, geht vor dem, der sie nur verknüpft, sonst der frühere; beim
anderen wird „Banner ersetzen“ angeboten. Sind beide angehakt, gilt das letzte; ist es schon das Banner der Seite, bleiben Datei und
Ausschnitt unberührt. In der installierten App liest „Dateien importieren“ ein gewähltes ZIP über den
Rust-Befehl `zip_file_read` (nur `.zip`, höchstens 1 GB).
