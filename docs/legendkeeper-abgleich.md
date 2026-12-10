# LegendKeeper-Abgleich

Stand: 10. 12. 2026. Quellen:
- Hilfeseiten und Änderungsprotokoll von LegendKeeper (legendkeeper.com/help, /changelog)
- der Aufbau einer echten .lk-Sicherung (nur gelesen, nichts davon liegt im Repository)

Ziel: lernen, was LegendKeeper richtig macht. Weltwerk bleibt ein eigenes Programm mit eigenem Code
und eigenen Daten, damit du es unabhängig weiterentwickeln kannst.

## Was LegendKeeper richtig macht – und was wir daraus lernen

| LegendKeeper | Warum es gut ist | Für Weltwerk |
| --- | --- | --- |
| Alles ist eine Seite; Karte, Tafel und Zeitleiste sind **Reiter** einer Seite | Ein Baum für alles, nichts muss man woanders suchen | Karten werden Reiter, keine eigene Kartenliste |
| Kein Lese-/Schreibwechsel, Editor immer offen | Schreiben ohne Hürde | haben wir schon |
| **Klick auf Pin = Vorschau** daneben, **Doppelklick/Umschalt-Klick = öffnen** | Man bleibt auf der Karte und geht trotzdem tiefer | genau so übernehmen |
| Pins **optional** mit Seite verknüpft; „**Sync**“ übernimmt Name, Symbol, Farbe der Seite | Eine Änderung an der Seite wirkt auf alle Pins | übernehmen |
| Seite aus dem Baum **auf die Karte ziehen** = verknüpfter Pin | Welt entsteht beim Anordnen | übernehmen |
| Werkzeugleiste unten: Pin · Beschriftung · Fläche · Weg · Messen; **Werkzeug festhalten** für viele Pins hintereinander | Wenige, klare Werkzeuge | übernehmen |
| Fläche: Linksklick setzt Punkt, Rechtsklick nimmt den letzten zurück, Klick auf den ersten Punkt schließt; **Strg rastet an Nachbarflächen ein** | Saubere gemeinsame Grenzen ohne Gefummel | übernehmen |
| **Sichtbarkeit je Zoomstufe** für jedes Objekt | Der Kontinent bleibt übersichtlich, Details erscheinen beim Hineinzoomen | übernehmen |
| Kartenleiste links (Reiter „Karte“): alle Objekte als Liste, **Gruppen**, ausblenden, „nur diese Gruppe“ | Ordnung bei vielen Pins | übernehmen |
| **Maßstab einmal eichen** (bekannte Strecke nachziehen), danach Messen, Fläche, Weglänge, Maßstabsleiste | Ein Schritt, danach stimmen alle Zahlen | übernehmen |
| **Navigation**: Start und Ziel klicken, Route folgt den Wegen, Dauer aus Tempo | Reiseplanung auf der Karte | übernehmen und **mit Weltzeit und Ort der Gruppe verbinden** (fehlt LegendKeeper) |
| **Nebel des Krieges** mit Aufdecken/Zudecken-Pinsel und „Spielersicht“ | Spieler sehen nur Entdecktes | übernehmen, später |
| **Bildebenen** auf der Karte (Detailkarte einer Stadt in die Weltkarte gelegt) | Mehr Schärfe an einer Stelle | später |
| Sehr große Bilder (bis 14 000 px) werden **in Kacheln** geladen | Flüssiges Zoomen | übernehmen (Kacheln beim Hochladen erzeugen) |
| **Kartenblock** in Seite oder Seitenleiste, zentriert auf den Pin der Seite | „Wo liegt das?“ auf einen Blick | später |
| Rückgängig/Wiederholen auf der Karte, Mehrfachauswahl mit Umschalt-Ziehen | Fehler sind billig | übernehmen |
| Vorlagen geben auch **Pin-Aussehen** vor | Alle Tavernen sehen gleich aus | übernehmen (passt zu „Vorlagenänderungen angleichen“) |

## Wie LegendKeeper es technisch löst (aus Datenformat und Verhalten abgelesen)

- **Text:** Die Knoten in der Sicherung (`panel`, `mediaSingle`, `bodiedExtension`, `extension` mit
  `extensionKey`) stammen aus dem Dokumentformat des freien Atlassian-Editors. Das ist wie TipTap ein
  ProseMirror-Editor. Unsere Wahl (TipTap/ProseMirror) ist also dieselbe Grundlage.
- **Karten:** Kartenbild mit Grenzen (`min_x/max_x/min_y/max_y`), `max_zoom` und Koordinaten der
  Objekte im selben System. Das ist eine Kachelkarte mit einfachem, flachem Koordinatensystem, wie sie
  freie Kartenbibliotheken (Leaflet, „CRS.Simple“) bieten. Der Maßstab steht als
  `realUnitsPerMapUnit` + Einheit dabei.
- **Objekte auf der Karte** liegen alle in einer Liste. Pins haben Position, Symbol, Farbe, Form,
  Verweis (`uri`) und Sichtbarkeit. Wege haben eine Punktliste (`polyline`) mit Strichart, Stärke und
  Krümmung. Flächen haben ein `polygon` mit Füllung, Muster und Rand. Die Reihenfolge ergibt sich aus
  einem Sortierschlüssel (`rank`) – dieselbe Idee wie unsere Positionen im Baum.
- **Tafeln:** Die Daten haben den Aufbau der freien Zeichenbibliothek tldraw (`shapesV2`, `typeName`).
- **Zeitleisten:** Spuren (`lanes`) mit Ereignissen (Start, Detailstufe, Verweis, Farbe, Bild).
- **Kalender:** Monate mit Länge, Schalttage mit Regel, Wochentage, Zeitalter, Monde mit Phase und
  Verschiebung, eigenes Datumsformat, Stunden je Tag.

Für Weltwerk heißt das: dieselben Ideen mit freien Bausteinen.
- **Karten:** Leaflet (frei, BSD-Lizenz) mit flachem Koordinatensystem. Kacheln erzeugt die Rust-Seite
  beim Hochladen.
- **Tafeln:** Excalidraw (frei, MIT). tldraw verlangt seit Version 3 eine Lizenz.

Wichtig: Wir übernehmen **keinen Code** von LegendKeeper. Wir nutzen nur dieselben öffentlichen
Bibliotheken oder gleichwertige.

## Was Weltwerk heute schon hat

Baum mit Symbolen, Ziehen, Papierkorb · Seite = Textfeld (TipTap) · „/“-Menü, „@“-Verweise, Kürzel ·
Auswahlleiste · Reiter · Vorlagen, Seitenart, **Vorlagenänderungen angleichen** · Banner · Seitenleiste
(Bild, Felder, Meter, Skala) · Suche (Strg+K) · „Wird erwähnt in“ · Vorschau beim Darüberfahren ·
Schnelllinks als Kacheln mit Baum-Ausschnitt · Kategorien auf der Startseite · Kalender mit Monden ·
Kopfleiste zum Leiten (Zeit, Ort der Gruppe) · Übernahme aus LegendKeeper (Text, Reiter,
Seitenleiste, Bilder).

## Was LegendKeeper hat und Weltwerk noch fehlt

**Groß (das visuelle Konzept):** Karten mit allem oben Genannten – siehe `konzept-visuell.md`.

**Mittel:**
- Zeitleisten (Spuren, Ereignisse, Zoom von Zeitaltern bis Tagen); in deiner Sicherung: 7
- Tafeln (Verschwörungswand mit Karten von Seiten, Pfeilen, Notizen); in deiner Sicherung: 2
- Übernahme der LegendKeeper-Kalender (3 in deiner Sicherung)
- Versionsverlauf je Seite (Stände ansehen, einzelne Reiter wiederherstellen)

**Klein:**
- Automatisch verknüpfen: vorhandene Seitennamen im Text anbieten
- `^` im „@“-Menü: neue Seite direkt aus einer Vorlage anlegen
- „Ausschneiden und als Seite anlegen“: Markierten Text zur neuen Seite machen
- Würfel im Text (`2d6+3`, `DC15`) zum Anklicken
- Seite sperren gegen versehentliches Ändern
- Mehrfachauswahl im Baum
- Meter mit Rechtsklick-Einstellungen (Farbe, Form, Höchstwert zeigen)
- Blöcke zwischen Text und Seitenleiste ziehen
- Spalten-Layout
- Ein Verweis darf auf einen bestimmten Reiter zeigen

**Gibt es bei LegendKeeper nicht – hier wird Weltwerk besser:**
- Kopfleiste zum Leiten: Weltzeit, Monde, Ort der Gruppe
- Reisen, die **Zeit vergehen lassen** und den Ort der Gruppe setzen
- Kampf mit Battlemap, Initiative und Trefferpunkten
  - Bei LegendKeeper ist das seit 2024 ein offener Wunsch der Nutzer.
- Mitschrift während der Sitzung
- Spielersicht als eigenes Fenster am Tisch
- Skala (Haltung) als Baustein
