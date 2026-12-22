# Dienst für die Spieler-App

Cloudflare Worker mit einem Durable Object „Tisch“ je Kampagne. Adresse:
https://weltwerk-spieler.weltwerk-dienst.workers.dev

- Hochladen: vorher im Hauptordner `npm run spieler:build`, dann hier `npx wrangler deploy`.
- Zum Ausprobieren auf dem eigenen Rechner: `npx wrangler dev` (Port 8787).
- Was der Dienst entscheidet (Figuren annehmen, Auflösen erlaubt?), steht als reine Funktion mit Tests in
  `../src/domain/playerTable.ts`. Die gemeinsame Sprache steht in `../src/domain/playerProtocol.ts`.

## Was der Tisch speichert

- `meta` (Prüfsummen von Schlüssel und Code), `shown`, `history`, `slAcked` (welche Stände Weltwerk gesichert hat),
  `fieldSet` (der Bogen der Spielerfigur, vom Spielleiter hochgeladen), `slSeen` (letzte Verbindung des
  Spielleiters, höchstens alle 6 Stunden geschrieben) und `writes` (heute geschriebene Figuren-Stände, jedes
  100. Mal gespeichert) als einzelne Einträge.
- Tabellen, angelegt erst, wenn es den Tisch wirklich gibt:
  - `bild(hash, typ, daten, am, von)` – `von` ist der Spieler, der es hochgeladen hat (NULL = Spielleiter).
  - `geraet(id, name, gesehen, spieler)`
  - `spieler(id, name, schluessel, erstellt, gesehen, gesperrt, offen)`, wobei `schluessel` nur die Prüfsumme ist.
    `offen` hält den Schlüssel aus dem Beitritt im Klartext, nur bis Weltwerk ihn gespeichert und mit
    `{t:'stored', keys}` bestätigt hat (er geht dazu nur an den Spielleiter, in `players.accounts[].key`). So kann
    Weltwerk „Persönlichen Link kopieren“, ohne den Link zu sperren; danach steht hier wieder nur die Prüfsumme.
    Holt Weltwerk ihn nicht ab, fällt er nach 14 Tagen weg (dann hilft „Neuer persönlicher Link“).
  - `figur(id, spieler, daten, rev, geaendert)`: eine Zeile je Figur, `daten` sind die Einträge als JSON.
    Dieselbe Tabelle hält unter der festen Kennung `gruppe-tisch` das gemeinsame Dokument der Gruppe (docs/gruppe.md). Es
    zählt nirgends als Figur, wohl aber beim Auflösen, und geht nur an Verbindungen, deren `sync` das Feld `group` trug.

## Löschwege

- „Neuer Einladungslink“ (`neuer-code`) tauscht nur den Code. Spieler, Schlüssel, Geräte und Figuren bleiben.
  Getrennt werden nur Geräte, die allein mit dem alten Code verbunden waren.
- „Tisch löschen“ (`aufloesen`) und der 60-Tage-Alarm löschen nur, wenn Weltwerk jede Figur in ihrem jetzigen Stand
  bestätigt hat (`mayDissolve`). Sonst antwortet `aufloesen` mit 409 und nennt die offenen Figuren unter `offen`,
  und der Alarm verschiebt sich um 30 Tage – aber nur bis 180 Tage nach der letzten Verbindung des Spielleiters.
  Danach löscht er sich trotzdem: ein Tisch, zu dem nie wieder ein Weltwerk kommt (Kampagne gelöscht, oder ein
  Skript, das nur Speicher belegen will), bliebe sonst für immer liegen. Die Figur liegt dann noch auf dem Gerät.
- Lässt sich der alte Tisch beim „Neuer Tisch“ oder „Tisch löschen“ nicht löschen, bleibt Weltwerk bei ihm (Fehler),
  damit die Spieler nie an einem Tisch schreiben, den Weltwerk nicht mehr abholt.
- „Entfernen“ (`spieler-entfernen`) nimmt einen Spieler samt Geräten und Figuren vom Tisch, nur wenn Weltwerk seine
  Figuren gesichert hat (`mayRemovePlayer`); die Seiten bleiben in der Kampagne, sein Platz wird frei.

## Grenzen der kostenlosen Stufe (nachgesehen am 16. 12. 2026)

Quellen: developers.cloudflare.com/durable-objects/platform/pricing, …/durable-objects/platform/limits und
…/workers/platform/limits.

| Was | Grenze (Workers Free) |
| --- | --- |
| Anfragen an Worker | 100.000 am Tag (Neubeginn 0 Uhr UTC), danach Fehler 1027 |
| CPU-Zeit je Anfrage an den Worker | 10 ms |
| Anfragen an Durable Objects | 100.000 am Tag; eingehende WebSocket-Nachrichten zählen 20:1 |
| Laufzeit Durable Objects | 13.000 GB-s am Tag |
| SQLite gelesene Zeilen | 5 Millionen am Tag |
| SQLite geschriebene Zeilen | 100.000 am Tag |
| SQLite gespeichert | 5 GB insgesamt (je Objekt widersprüchlich angegeben: 1 GB bzw. 10 GB) |
| Größte Zeile / größter Wert | 8 MB |
| Größte eingehende WebSocket-Nachricht | 32 MiB |

Wird eine Tagesgrenze überschritten, schlagen weitere Zugriffe bis 0 Uhr UTC fehl. Es kostet aber nichts.

Was der Dienst dafür tut:

- Ein push schreibt genau eine Zeile (`figur`). Ein doppelter push schreibt nichts.
- Die Frist bis zum Selbstlöschen wird höchstens alle 6 Stunden neu gesetzt.
- Bremsen je Internetanschluss: 5 neue Tische und 10 Beitritte je Minute (Ratelimit-Bindings `ANLEGEN` und
  `BEITRETEN`).
- Je Tisch höchstens 12 Spieler, 4 Figuren je Spieler, 30 Geräte und 60 Bilder des Spielleiters. Spieler dürfen
  daneben höchstens 3 Bilder haben, die noch an keiner Figur hängen (`mayStoreImage`); lose Bilder räumt der Dienst
  nach 10 Minuten weg (die App lädt das Bild darum beim „Anlegen“ noch einmal hoch).
- push ist gebremst (`takeToken`): je Verbindung erst 30, dann 1 je Sekunde (Spielleiter 60, dann 2). Und je Tisch
  höchstens 8.000 geschriebene Figuren-Stände am Tag (`countWrite`). Was darüber kommt, wird nicht angenommen und
  nicht bestätigt – es bleibt im Ausgang des Geräts und geht später wieder hinaus.
- Größen: Figur 400 KB, Gruppe 1 MB, push 64 KB, Bogen 200 KB, Bild 1,8 MB.

Geschätzter Haushalt: 6 Spieler × 4 Stunden mit 1,5 s Bündelung ergeben höchstens einige tausend Schreibzeilen je
Abend. Das liegt weit unter 100.000.
