# Konzept: Weltwerk wird visuell

Stand: 10. 12. 2026 – zum Durchsehen, noch nichts davon ist gebaut.
Beispiele sind allgemein gehalten (Kontinent, Stadt, Taverne); gemeint ist deine Welt.

## Das Grundbild

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Kopfleiste (Projekt · Welt/Kalender · beim Leiten Zeit und Ort) Mitschrift│
├────────────┬───────────────────────────────────────────┬─────────────────┤
│ Baum       │                                           │ Seite rechts    │
│ (wie jetzt)│         Karte der offenen Seite           │ (ein-/aus-      │
│            │   Pins · Regionen · Beschriftungen · Wege │  blendbar,      │
│            │                                           │  Breite ziehbar)│
│            │                                           │ Text, Reiter,   │
│            │                                           │ Seitenleiste    │
│            │  ┌─────────────────────────────────────┐  │                 │
│            │  │ Werkzeuge: Zeigen Pin Fläche Weg ... │  │                 │
│            │  └─────────────────────────────────────┘  │                 │
└────────────┴───────────────────────────────────────────┴─────────────────┘
```

- **Hat eine Seite eine Karte**, steht die Karte in der Mitte. Der Text der Seite liegt rechts und
  lässt sich ein- und ausblenden. Die Breite ist ziehbar und wird gemerkt.
- **Hat eine Seite keine Karte** (z. B. ein NPC), sieht sie aus wie heute: Text in der Mitte.
- Der Baum links bleibt, wie er ist.

## So bewegst du dich

1. Du öffnest den Kontinent. In der Mitte ist seine Karte, rechts sein Text.
2. **Einfacher Klick auf einen Pin** (z. B. eine Stadt): Rechts erscheint die **Vorschau** dieser
   Seite. Oben steht „Öffnen“ und „Zurück zu <Kontinent>“. Die Karte bleibt.
3. **Doppelklick auf den Pin**: Die Stadt-Seite öffnet sich. Die Mitte zeigt jetzt die Stadtkarte,
   rechts den Text der Stadt. Über den Pfad oben (Kontinent / Stadt) geht es zurück.
4. So geht es immer tiefer: Stadt → Taverne → die NPCs als Pins auf dem Tavernenplan.
5. Ein Pin ohne Verweis zeigt beim Klick nur seinen Namen und seine Notiz.

## Bausteine

### 1. Karte einer Seite

- Eine Karte ist ein **Reiter der Seite** (wie in LegendKeeper), z. B. „Übersicht“ und „Karte“.
  Eine Seite kann mehrere Karten haben (Oberstadt, Kanalisation).
- **Bild hochladen** (Inkarnate, Wonderdraft, Dungeondraft …). Das Bild liegt neben der
  Projektdatei wie alle Bilder.
- **Übernahme aus LegendKeeper:** Die Karten-Reiter der .lk-Sicherung samt Bild und Pins, die bisher
  übersprungen wurden. Die Pins zeigen dann auf die passenden Seiten.
- **Übernahme aus Wayfarer 1:** Bildkarten mit ihren Punkten.
- Ziehen verschiebt, Mausrad zoomt, „Alles zeigen“ passt die Karte ein.

### 2. Pins

- Pin = Position, Symbol, Farbe, Name, Notiz und **optional ein Verweis** auf eine Seite
  (wie in LegendKeeper). Name und Symbol kommen dann von der Seite, solange du nichts anderes einträgst.
- **Neuer Pin an Ort und Stelle:** Klick auf die Karte → Seite suchen oder gleich neu anlegen
  (als Unterseite der Kartenseite). So entsteht die Welt beim Zeichnen.
- Eine Seite aus dem Baum auf die Karte ziehen setzt einen Pin dorthin.
- **Verborgen** markierbar: Die Spieler sehen ihn nicht (siehe Spielersicht).

### 3. Flächen, Beschriftungen, Wege

- **Fläche** (Region, Reich, Wald): Umriss klicken, Farbe, Name, optional Verweis.
- **Beschriftung**: freier Text auf der Karte, Größe und Drehung.
- **Weg**: Linie mit Art (Straße, Pfad, Fluss, Grenze, Seeweg) und Namen.
- **Ebenen** ein-/ausblenden: Pins, Flächen, Beschriftungen, Wege.

### 4. Werkzeugleiste unten

Klein und ruhig, nur auf Karten: Zeigen · Pin · Fläche · Weg · Beschriftung · Messen · Reisen.
Beim Leiten zusätzlich „Kampf beginnen“.

### 5. Reisen

- Jede Karte bekommt einmal einen **Maßstab** (eine bekannte Strecke nachziehen und Länge eingeben).
- **Reise planen:** Ziel-Pin anklicken. Der Weg folgt eingezeichneten Wegen, wo es welche gibt, sonst
  geht er gerade. Dazu wählst du die Fortbewegung (zu Fuß, Pferd, Wagen, Schiff, Tempo nach D&D 2024).
- Weltwerk zeigt Strecke und Dauer. **„Reisen“** lässt die Zeit in der Kopfleiste vergehen, setzt den
  Ort der Gruppe auf das Ziel und schiebt eine **Gruppenmarke** auf der Karte mit.
- Zwischenhalte und „Unterwegs“ wie in Wayfarer 1 kommen später, wenn du sie willst.

### 6. Kampf

1. Auf einer Karte (z. B. dem Tavernenplan) „Kampf beginnen“.
2. Ein Fenster fragt, ob noch etwas angepasst werden soll:
   - Wer kämpft mit: die Pins auf der Karte (vorgewählt) und die Gruppe.
   - Weitere Gegner dazu, Anzahl ändern.
   - Initiative würfeln oder eintragen.
   - Ein Raster über die Karte legen (Feldgröße einstellen).
3. Dann startet die **Battlemap**: dieselbe Karte mit Raster und Spielfiguren statt Pins, eine
   Initiative-Leiste und Trefferpunkte je Figur.
4. Die **Spielersicht** wechselt automatisch auf die Battlemap.
5. „Kampf beenden“ führt zur Karte zurück. Was passiert ist, landet in der Mitschrift.

### 7. Spielersicht

- Ein **zweites Fenster** für Beamer, Fernseher oder zweiten Bildschirm. Es zeigt nur, was die
  Spieler sehen dürfen.
- Der Inhalt folgt dir oder wird gezielt gezeigt („Den Spielern zeigen“): eine Karte ohne verborgene
  Pins und Flächen, die Battlemap, ein Bild oder ein Handout.

### 8. Mitschrift

Oben rechts in der Kopfleiste wie in Wayfarer 1: ein Feld zum schnellen Festhalten. Jede Notiz
bekommt Weltzeit und Uhrzeit, Verweise per „@“ gehen auch hier und alles landet auf der Seite der
laufenden Sitzung.

## Reihenfolge – jeder Schritt ist für sich nutzbar

| Schritt | Inhalt | Danach kannst du … |
| --- | --- | --- |
| 1 | Karten-Reiter mit hochgeladenem Bild, Pins mit Verweis, Text rechts, Klick = Vorschau, Doppelklick = tiefer | durch deine Welt klicken |
| 2 | Übernahme der Karten aus LegendKeeper und Wayfarer 1 | sofort mit deinen echten Karten arbeiten |
| 3 | Flächen, Beschriftungen, Wege, Ebenen, Werkzeugleiste | Karten in Weltwerk beschriften |
| 4 | Maßstab, Messen, Reisen mit Zeit und Gruppenmarke | am Tisch reisen |
| 5 | Mitschrift oben rechts | am Tisch festhalten |
| 6 | Kampf mit Battlemap, Initiative, Trefferpunkten | Kämpfe auf der Karte führen |
| 7 | Spielersicht im zweiten Fenster | den Spielern zeigen, was sie sehen dürfen |

## Offene Fragen – erst wichtig, wenn der Schritt dran ist

- **Schritt 2:** Wie LegendKeeper Karten in der Sicherung ablegt, sehe ich mir an deiner .lk-Datei an
  (nur lesen, nichts davon kommt ins Repository).
- **Schritt 4:** Reisetempo streng nach Regelwerk (langsam/normal/schnell) oder nur Tage und Stunden?
- **Schritt 5:** Wo liegen Sitzungen – je Sitzung eine Seite im Baum (z. B. unter „Sitzungen“)?
- **Schritt 6:** Woher kommen Werte der Gegner (Trefferpunkte, Rüstungsklasse, Initiative-Bonus):
  aus Feldern und Metern der Seite, aus einem Bestiarium wie in Wayfarer 1 oder einfach eingetippt?
  Kennen die Spielerfiguren ihre Werte schon irgendwo?
- **Schritt 7:** Zweiter Bildschirm am selben Rechner, oder sollen die Spieler auf eigenen Geräten
  (Browser im WLAN) zusehen? Nebel des Krieges auf der Battlemap?
