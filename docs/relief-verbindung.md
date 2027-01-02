# Verbindung zu RELIEF

RELIEF ist die 3D-Karte der Welt und läuft im Browser. Weltwerk startet sie und gibt ihr einen Lesestand der offenen
Kampagne. Entscheidung des Spielleiters am 2. 1. 2027: Weltwerk darf RELIEF starten und bekommt dafür eine lokale
Schnittstelle. Dieser erste Schritt **liest nur**: an der Kampagne ändert sich nichts.

## Ablauf

1. Klick auf „RELIEF“ in der Kopfleiste. Beim ersten Mal wird die RELIEF-Datei gewählt (sie liegt nicht im Repository,
   denn sie enthält die Karten der Welt); gemerkt wird sie je Rechner. Wechseln: „Mehr → Andere RELIEF-Datei öffnen …“.
2. Die Rust-Seite (`src-tauri/src/bridge.rs`) öffnet einen Dienst auf `127.0.0.1:47811` und den Standardbrowser.
   Der Anschluss ist fest, weil der Browser die Welt von RELIEF je Adresse speichert.
3. Die Oberfläche (`src/ui/reliefLink.ts`) schickt den Stand, danach nur Änderungen. Was hinausgeht, steht in
   `src/domain/reliefBridge.ts`.
4. Wird die Kampagne oder Weltwerk geschlossen, zeigt RELIEF „Getrennt“. Ein neuer Klick verbindet das offene Fenster wieder.

## Nachrichten (Fassung 1)

Abruf: `GET /api/nachrichten?nach=<Nummer>` wartet bis zu 20 Sekunden und liefert `{bis, nachrichten}`. Wer einen
überholten Stand hat, bekommt den vollständigen.

| Art | Inhalt |
| --- | --- |
| `stand` | Kampagne, alle Seiten in Kurzform, Weltzeit |
| `seiten` | `neu` (ganze Kurzformen) und `weg` (Kennungen) |
| `welt` | Zeit, Datum, Monde, Ort der Gruppe |
| `antwort` | zu einem Wunsch: `ok`, sonst `grund` |

Kurzform: Titel, Zweitnamen, Bereich, Sorte, Arten, Kurzfassung, Banner, `liegtIn`, `istBei` (Personen nach Tagesablauf).
Nie dabei: der Text der Seite, Vorlagen, Papierkorb, Gegenstände, Zauber, Regelwerk.

Wünsche: `POST /api/befehl` mit `{id, art: "seite.oeffnen", seite}`. Bilder: `GET /api/bild/<Datei>`.

## Schutz

Nur der eigene Rechner erreicht den Dienst. Geprüft werden Host, Herkunft und – unter `/api/` – ein Schlüssel, der bei
jedem Start neu entsteht. Andere Webseiten bekommen keine Freigabe.

## Noch offen

Feste Kennung je Kampagne, Weltdatei `welt.relief` samt Export, Weltzeit und Ort der Gruppe aus RELIEF ändern, Seiten anlegen.
