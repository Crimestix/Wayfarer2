# Konzept: Weltwerk wird visuell

Stand: 10. 12. 2026, überarbeitet nach dem LegendKeeper-Abgleich (`legendkeeper-abgleich.md`).
Noch nichts davon ist gebaut. Beispiele sind allgemein gehalten (Kontinent, Stadt, Taverne).

Grundidee: Karten funktionieren **wie in LegendKeeper**, das dort schon gut gelöst ist. Dazu kommt,
was LegendKeeper fehlt, wenn man am Tisch leitet: Weltzeit, Reisen mit Zeit, Kampf, Mitschrift und
Spielersicht.

## Das Grundbild

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Kopfleiste (Projekt · Welt/Kalender · beim Leiten Zeit und Ort) Mitschrift│
├────────────┬───────────────────────────────────────────┬─────────────────┤
│ Seiten │   │                                           │ Seite rechts    │
│ Karte      │         Karte der offenen Seite           │ (Vorschau beim  │
│ (Objekt-   │   Pins · Flächen · Beschriftungen · Wege  │  Klick auf Pin; │
│  liste)    │                                           │  ein-/ausblend- │
│            │                                           │  bar, Breite    │
│            │  ┌─────────────────────────────────────┐  │  ziehbar)       │
│            │  │ Pin Text Fläche Weg Messen Route Nebel│ │                 │
│            │  └─────────────────────────────────────┘  │                 │
└────────────┴───────────────────────────────────────────┴─────────────────┘
```

- Eine Karte ist ein **Reiter** einer Seite (wie in LegendKeeper). Eine Seite kann mehrere Karten
  haben (Oberstadt, Kanalisation). Ist ein Kartenreiter offen, steht die Karte in der Mitte.
- Rechts liegt der Text der Seite. Er lässt sich ein- und ausblenden, die Breite ist ziehbar.
- **Hat eine Seite keine Karte** (z. B. ein NPC), sieht sie aus wie heute: Text in der Mitte.
- Links bekommt der Baum, solange eine Karte offen ist, einen zweiten Reiter **„Karte“**. Dort stehen
  alle Objekte der Karte als Liste mit Gruppen. Gruppen lassen sich ausblenden oder allein zeigen.
  Ein Klick auf einen Eintrag fliegt zum Objekt.

## So bewegst du dich

1. Du öffnest den Kontinent: Karte in der Mitte, Text rechts.
2. **Klick auf einen Pin** (z. B. eine Stadt): Rechts erscheint die **Vorschau** dieser Seite mit
   ihren Reitern. Die Karte bleibt.
3. **Doppelklick oder Umschalt-Klick**: Die Stadt-Seite öffnet sich. Die Mitte zeigt die Stadtkarte,
   rechts steht der Text der Stadt. Der Pfad oben (Kontinent / Stadt) führt zurück.
4. So geht es beliebig tief: Kontinent → Stadt → Taverne → NPCs als Pins auf dem Tavernenplan.
5. Ein Pin ohne Verweis zeigt beim Klick nur Name und Notiz.

## Karten

### Bild

- **Hochladen** (Inkarnate, Wonderdraft, Dungeondraft …), auch sehr große Bilder. Beim Hochladen
  zerlegt Weltwerk das Bild in **Kacheln**. Dann bleibt Zoomen auch bei 14 000 Pixeln flüssig.
- **„Alles zeigen“** passt die Karte ein. Ziehen verschiebt, das Mausrad zoomt stufenlos.
- **Übernahme aus LegendKeeper** (Schritt 2):
  - deine Karten-Reiter (129, davon 72 mit Bild)
  - Pins, Wege und Flächen in Form und Farbe
  - der Maßstab jeder Karte

  Die Bilder lädt Weltwerk einmal herunter, wie schon bei der Übernahme der Seiten.
- **Übernahme aus Wayfarer 1:** Bildkarten mit ihren Punkten.

### Pins

- Ein Pin hat Position, Symbol, Form (Nadel, Kreis, Schild, Fahne …), Farbe, Name und Notiz.
- Der Verweis auf eine Seite oder einen bestimmten Reiter ist **optional**.
- **„Mit Seite abgleichen“** (Sync): Name, Symbol und Farbe kommen von der Seite. Die Vorlage der
  Seite kann das **Pin-Aussehen** vorgeben, z. B. sehen alle Tavernen gleich aus.
- **Setzen:**
  - Pin-Werkzeug wählen, auf die Karte klicken und einen Namen eintippen. Ein passender Seitenname
    wird gleich vorgeschlagen. Die Seite lässt sich auch an Ort und Stelle neu anlegen, als Unterseite
    der Kartenseite.
  - Oder eine **Seite aus dem Baum auf die Karte ziehen**. Das ergibt einen verknüpften Pin.
- **Beschriftung:** immer, beim Darüberfahren oder nie.
- **Verborgen** markierbar: Spieler sehen den Pin nicht (siehe Spielersicht).

### Flächen, Wege, Beschriftungen

- **Fläche:**
  - Linksklick setzt einen Punkt, Rechtsklick nimmt den letzten zurück, ein Klick auf den ersten
    Punkt schließt die Fläche.
  - Füllfarbe, Deckkraft, Muster, Rand, Name und optional ein Verweis.
  - Mit **Strg** rastet der Rand an der Nachbarfläche ein. So entstehen gemeinsame Grenzen ohne Lücken.
- **Weg:**
  - Punkte setzen, mit Doppelklick oder Enter beenden.
  - Art (Straße, Pfad, Fluss, Grenze, Seeweg), Strichart, Stärke, Name und Verweis.
  - Nach dem Eichen zeigt jeder Weg seine Länge.
- **Beschriftung:** freier Text mit Größe, Biegung und Sperrung, für Gebirge, Meere und Reiche.
- **Sichtbarkeit je Zoomstufe** für jedes Objekt. Weit weg siehst du nur Reiche und Städte, beim
  Hineinzoomen erscheinen Dörfer und Höhlen.

### Bedienung

- Die **Werkzeugleiste unten** ist klein und ruhig: Zeigen · Pin · Beschriftung · Fläche · Weg ·
  Messen · Route · Nebel. Beim Leiten kommt **„Kampf beginnen“** dazu.
- **Werkzeug festhalten**, um viele Pins hintereinander zu setzen.
- **Umschalt-Ziehen** wählt mehrere Objekte aus, die du dann gemeinsam färben, verschieben oder
  löschen kannst.
- **Rückgängig/Wiederholen** (Strg+Z / Strg+Umschalt+Z), Duplizieren (Strg+D).
- **Rechtsklick** auf ein Objekt: Verweis setzen oder lösen, Farbe, Gruppe, verbergen.

## Messen und Reisen

- **Eichen:** Mit dem Mess-Werkzeug eine bekannte Strecke ziehen und die Länge eingeben (km oder
  Meilen). Danach zeigt die Karte eine Maßstabsleiste, jede Messung, Weglängen und Flächengrößen.
  Übernommene LegendKeeper-Karten bringen ihren Maßstab mit.
- **Route** (wie LegendKeeper):
  - Start und Ziel anklicken. Die Route folgt den eingezeichneten Wegen, Pins dienen als Wegpunkte.
  - Dazu kommen Strecke und Wegbeschreibung, und mit gewählter Fortbewegung (zu Fuß, Pferd, Wagen,
    Schiff; Tempo nach D&D 2024) auch die Dauer.
- **Neu gegenüber LegendKeeper:** **„Reise antreten“**
  - lässt die Zeit in der Kopfleiste vergehen
  - setzt den Ort der Gruppe auf das Ziel
  - schiebt eine Gruppenmarke über die Karte
  - schreibt die Reise in die Mitschrift

## Nebel des Krieges und Spielersicht

- **Nebel** (wie LegendKeeper):
  - Die ganze Karte ist erst bedeckt.
  - Pinsel zum Aufdecken und Zudecken mit Größe, dazu Aufdecken per Umriss.
  - „Alles aufdecken“ und „Alles zudecken“.
  - Objekte unter dem Nebel sehen die Spieler nicht.
- **„Spielersicht“-Schalter** in Weltwerk: So sehen es die Spieler.
- **Spielerfenster** (neu): Ein zweites Fenster für Beamer, Fernseher oder zweiten Bildschirm.
  - Es zeigt nur, was die Spieler sehen dürfen: die Karte mit Nebel, ohne Verborgenes.
  - Außerdem die Battlemap im Kampf oder ein Bild bzw. Handout.
  - „Den Spielern zeigen“ schickt etwas gezielt hinüber.

## Kampf (gibt es bei LegendKeeper nicht)

1. Auf einer Karte, z. B. dem Tavernenplan, „Kampf beginnen“ wählen.
2. Ein Fenster fragt, ob noch etwas angepasst werden soll:
   - Wer kämpft mit? Vorgewählt sind die Pins im sichtbaren Ausschnitt und die Gruppe.
   - Weitere Gegner dazu oder Anzahl ändern.
   - Initiative würfeln oder eintragen.
   - Raster über die Karte legen und Feldgröße einstellen.
3. Die **Battlemap** startet: dieselbe Karte mit Raster und Spielfiguren statt Pins, eine
   Initiative-Leiste und Trefferpunkte je Figur. Trefferpunkte nutzen die Meter der Seite, wenn es
   welche gibt.
4. Das Spielerfenster wechselt auf die Battlemap.
5. „Kampf beenden“ führt zur Karte zurück. Was passiert ist, landet in der Mitschrift.

## Mitschrift (gibt es bei LegendKeeper nicht)

Oben rechts in der Kopfleiste wie in Wayfarer 1: ein Feld zum schnellen Festhalten.
- Jede Notiz bekommt Weltzeit und Uhrzeit.
- „@“-Verweise gehen auch hier.
- Alles landet auf der Seite der laufenden Sitzung.

## Reihenfolge – jeder Schritt ist für sich nutzbar

| Schritt | Inhalt | Danach kannst du … |
| --- | --- | --- |
| 1 | Kartenreiter mit Bild (Kacheln), Pins mit Verweis und Abgleich, Seite auf Karte ziehen, Klick = Vorschau rechts, Doppelklick = hinein, Text rechts ein-/ausblendbar | durch deine Welt klicken |
| 2 | Übernahme der Karten aus LegendKeeper (Bilder, Pins, Wege, Flächen, Maßstab) und aus Wayfarer 1 | sofort mit deinen echten Karten arbeiten |
| 3 | Flächen, Wege, Beschriftungen, Sichtbarkeit je Zoomstufe, Kartenleiste mit Gruppen, Rückgängig, Mehrfachauswahl | Karten in Weltwerk fertig gestalten |
| 4 | Eichen, Messen, Route, „Reise antreten“ mit Weltzeit und Gruppenmarke | am Tisch reisen |
| 5 | Mitschrift oben rechts | am Tisch festhalten |
| 6 | Nebel, Spielersicht, Spielerfenster | den Spielern zeigen, was sie sehen dürfen |
| 7 | Kampf mit Battlemap, Initiative, Trefferpunkten | Kämpfe auf der Karte führen |

Danach, nur auf Wunsch: Zeitleisten, Tafeln, Kalender-Übernahme, Versionsverlauf und die kleinen
Dinge aus dem Abgleich.

## Technik (für später, wenn du selbst weiterbaust)

- Karten: **Leaflet** (frei, BSD-Lizenz) mit flachem Koordinatensystem. LegendKeeper speichert seine
  Karten genauso. Die Kacheln erzeugt die Rust-Seite beim Hochladen und legt sie neben die Bilder.
- Kartendaten liegen in der Projektdatei beim Reiter, Objekte in einer Liste mit Sortierschlüssel.
- Rechnungen (Route, Längen, Flächen, Reisedauer, Initiative) sind reine Funktionen mit Tests, wie
  bisher.

## Offene Fragen – erst wichtig, wenn der Schritt dran ist

- **Schritt 4:** Reisetempo streng nach Regelwerk (langsam/normal/schnell) oder einfach Tage und Stunden?
- **Schritt 5:** Wo liegen Sitzungen? Zum Beispiel je Sitzung eine Seite unter „Sitzungen“?
- **Schritt 6:** Spieler am zweiten Bildschirm am selben Rechner oder auf eigenen Geräten im WLAN?
- **Schritt 7:** Woher kommen die Werte der Gegner (Trefferpunkte, Rüstungsklasse, Initiative)? Aus
  Feldern und Metern der Seite, aus einem Bestiarium wie in Wayfarer 1 oder eingetippt?
