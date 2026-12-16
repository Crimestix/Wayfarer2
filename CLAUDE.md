# Weltwerk (früher „Wayfarer 2“)

Werkzeug eines Spielleiters für seine Pen-&-Paper-Kampagne (D&D 2024, Welt „Elaris“). Installierte
Desktop-App für Windows (Vorbereiten) und macOS (Leiten am MacBook Air 13", etwa 1440×900).
Ein Nutzer: der Spielleiter. Name des Programms seit 9. 12. 2026: **Weltwerk** (Repository und
interne Kennung `wayfarer2` bleiben, damit Daten und Einstellungen erhalten bleiben). Alle sichtbaren Texte deutsch, Antworten an ihn immer deutsch – er
programmiert nicht.

## Warum ein Neubau

Wayfarer 1 (Repository `Crimestix/Wayfarer`) war ein Probelauf. Entscheidung des Spielleiters am
9. 12. 2026: „Wayfarer war ein guter Probelauf. Aber wir sollten neu starten. Ein komplett neues
Programm. Der Rest kommt Stück für Stück wieder dazu. Wayfarer ist aktuell zu voll, zu überladen
und nicht mehr nutzbar.“

Wayfarer 1 bleibt Ideenquelle. Code, Aufbau und Oberfläche werden nicht übernommen, nur gezielt
einzelne Rechnungen, wenn ein Stück auf Wunsch zurückkommt.

## Der Kern: LegendKeeper, mit mehr für den Spielleiter

„LegendKeeper hat einen perfekten Ansatz für das perfekte Worldbuilding-Tool, nur zu wenig Optionen
für einen Spielleiter.“ Bedienung, Aussehen, Kürzel und Bausteine von LegendKeeper dürfen 1:1
nachgebaut werden (Programm nur für ihn und Freunde) – mit freien Bausteinen, nie mit
LegendKeepers eigenem Programmcode.

Erste Version = nur der Kern, sonst nichts:

- **Baum links:** jede Seite kann Unterseiten haben (keine Sorte „Ordner“), Symbol je Seite,
  neue Seite an Ort und Stelle, umbenennen, ziehen, Rechtsklick-Menü, Tastatur, Papierkorb.
- **Die Seite ist das Textfeld:** kein Wechsel zwischen Lesen und Schreiben. Editor **TipTap**
  (ProseMirror) wie LegendKeeper; Titel direkt beschreibbar; „/“-Menü, „@“-Verweise (auch auf
  noch nicht vorhandene Seiten), Kürzel `??` Geheimnis, `!!` Hinweis, `>>` Aufklapper, `[]`
  Aufgabe, `===` Tabelle.
- **Vorlagen sind Seiten** (eigener Bereich im Baum); eine neue Seite fragt „Leere Seite“ oder
  Vorlage.
- **Banner** über dem Titel, **Seitenleiste** mit Blöcken: Bild, Felder („Name: Wert“), **Meter**
  (Balken, Kreis, Halbkreis, Anzeige, Bewertung, Marken).
- **Suche** (Strg+K), **„Wird erwähnt in“**, Vorschau beim Darüberfahren über einen Verweis.

Alles Weitere (Übernahme aus LegendKeeper, Chronik, Mitschrift, Zeit, Karten …) kommt erst, wenn
der Spielleiter es ausdrücklich will – Stück für Stück.

## Vorbereiten und Leiten (Entscheidung 10. 12. 2026)

„Vorbereiten ist der Wiki-Teil, Leiten ist der VTT-Teil“ – leicht, schnell, unaufdringlich.

- **Am Spieltisch wird nichts zweimal gebaut:** er zeigt dieselben Seiten, Karten und Bausteine
  wie das Wiki. Verlangt eine Idee eigene Pflege neben den Seiten, ist sie falsch.
- **Spieltisch** (Modus Leiten): startet leer, Flächen rasten ein wie Fenster (Hälften, Viertel,
  Vollbild, Reiter): Seite, Karte mit Route und „Zeit verstreichen lassen“, einzelner Baustein,
  Mitschrift, Uhr. Aufstellungen lassen sich je Ort merken und werden nur angeboten, nie geladen.
- **Ordnung ohne Schachteln:** der Baum bleibt frei. Arten sind eigene Vorlagen (keine, eine oder
  mehrere je Seite; Unterarten = Unterseiten der Vorlage), viele Seiten auf einmal zuweisbar –
  dabei wird nie Text verändert. Zweitnamen; „Erscheint auch unter“ zeigt dieselbe Seite an
  weiteren Stellen im Baum.
- Gemerkt für später, nur auf Wunsch: mitdenkende Bausteine (`/laden`, Zufallstabelle, Musik am
  Ort), Ereignisse mit Datum, Fäden über Verweise an Hinweisen, Nebel und Spielerfenster, Kampf.

## Grundsätze (gelten weiter)

- **Geschichte und Welt schreibt der Spielleiter** – nie eine KI, nie Weltwerk. Keine
  mitgelieferten Beispielinhalte, keine mitgelieferten Vorlagen.
- **Nie einschränken, nur Hinweise.** Nichts filtert weg, nichts ist Pflicht.
- **Geschichte zuerst:** Neues entsteht an Ort und Stelle beim Schreiben.
- **Nicht überladen:** keine Funktion ohne ausdrücklichen Wunsch. Lieber weniger, dafür flüssig.
- **Nie Daten verlieren:** was geschrieben ist, wird gespeichert, bevor etwas anderes passiert.

## Technik

- Tauri 2 + React + TypeScript (strikt, keine `any`). Bezeichner englisch, sichtbare Texte deutsch.
- Editor: TipTap.
- **Spielstand in einer Datenbank-Datei** (Entscheidung 9. 12.): eine Datei je Kampagne im
  Kampagnenordner (SQLite über die Rust-Seite), Bilder daneben.
- Fachlogik als reine Funktionen mit Tests; Komponenten rechnen nicht selbst.
- **Spieler-App** (ab 16. 12.): Dienst in `dienst/` (Cloudflare Worker, kostenlose Stufe, ein Durable Object je
  Tisch; `npx wrangler deploy` im Ordner dienst, vorher `npm run spieler:build`), Web-App in `spieler/`, gemeinsame
  Sprache in `src/domain/playerProtocol.ts`. Adresse: https://weltwerk-spieler.weltwerk-dienst.workers.dev. Es geht
  nur hinaus, was der Spielleiter ausdrücklich zeigt (Titel, Bild) – nie Seitentext, nie Geheimnisse.
- Keine Abhängigkeiten ohne guten Grund.

## Gestaltung: ruhig

Flächen statt Kästen, feine Linien, kleine Radien. Eine Schrift (Inter); Seiten sehen aus wie in
LegendKeeper (Titel fett in Inter, kurzer Pfad, Reiter mit Symbol – Wunsch 9. 12.), die Zierschrift
nur noch für Startseite und Kalender. Keine Versalien mit Sperrung. Gold nur für Gewähltes und Verweise, Rot nur für Gefahr.
Dunkel als Vorgabe, hell als zweite Fassung. Keine Bilder als Schmuck in Arbeitsflächen. Für
Desktop gebaut (1280×800 bis 1920×1080).

## Ablage

Das Repository ist **öffentlich**. Nie einen Spielstand, eine Sicherung oder Schlüssel einchecken,
auch nicht als Testmaterial; Tests nutzen erfundene Welten, Platzhaltertexte nennen nie Namen.
Commit und Hochladen darf ohne Rückfrage geschehen; Nachrichten enden mit der Zeile
`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
