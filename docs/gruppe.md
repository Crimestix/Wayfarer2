# Gruppe – gemeinsames Inventar, Notizen und Questboard

Wunsch des Spielleiters (22. 12. 2026): „Mach als nächstes bitte Gruppeninventar. … Sie sollten Gruppennotizen kriegen,
ein Questboard was sie selbst anlegen können und pflegen können.“ Die Spieler führen die Gruppe selbst; der
Spielleiter sieht und ändert dasselbe in Weltwerk. Hinweise statt Sperren. Keine Geheimnisse: was hier steht, sehen alle.

## Datenweg

- **Ein Dokument je Tisch**, gebaut wie eine Figur (`CharDoc`, Einträge mit Stempel, `mergeEntries`). Kennung
  und Besitzer sind fest: `GROUP_DOC` (gültige Kennung nach `isToken`). Dieselben Nachrichten `push`/`char`/`ack`/`refused`/
  `lost`/`stored`, derselbe Ausgang (`charOutbox`), dieselben Textkonflikte (`charTexts`).
- **Wer darf:** jeder persönlich angemeldete Spieler und der Spielleiter lesen und schreiben alles. Gäste nur mit
  Einladungscode sehen nichts davon und schreiben nichts.
- **Alte Fassungen bleiben heil:** `hello` bekommt `group: { rev }` (fehlt = Dienst kann es nicht). Die Gruppe steht nie in
  `chars`. Gesendet wird sie nur an Verbindungen, deren `sync` das Feld `group` (bekannter Stand, 0 = nichts) trug; das merkt sich
  die Verbindung (Attachment, überlebt das Einschlafen). Ein altes Weltwerk und eine alte App bekommen nie eine
  Nachricht über die Gruppe. Gegen einen alten Dienst zeigt die App „Der Tisch kennt die Gruppe noch nicht“ und sendet nichts.
- **Zählt nicht als Figur:** nicht in „Spieler am Tisch“, nicht für `CHARS_PER_PLAYER`, nicht zuordenbar, bleibt beim Entfernen
  eines Spielers. Sie zählt aber für `mayDissolve`/Alarm (erst sichern, dann auflösen), sobald sie Einträge hat.
- **Neuer Tisch, gleiche Kampagne:** kennt der Dienst die Gruppe nicht (rev 0) oder einen kleineren Stand, schickt Weltwerk
  seinen ganzen Stand (Verschmelzen ist wiederholbar).
- Größengrenzen ehrlich gemeldet: je push wie bei Figuren (`PUSH_LIMIT`), das ganze Dokument eigens `GROUP_LIMIT` = 1 MB
  (Abweichung: jede Buchung bleibt stehen und braucht rund 170 Bytes, 400 KB wären nach etwa 2.000 Buchungen voll).
- Auf `sync` antwortet der Dienst, sobald der bekannte Stand ein **anderer** ist (nicht nur ein kleinerer): Weltwerk kann von
  einem früheren Tisch einen höheren mitbringen. Weltwerk merkt sich den Tisch zur `rev`; ist es ein anderer, schickt es
  `group: 0` und legt danach in den Ausgang, was `lackingAt(eigener Stand, Stand vom Dienst)` nennt.
- `gm/*` bleibt auch hier dem Spielleiter vorbehalten (derselbe `levelGuard`). Ein altes Weltwerk (bis 0.1.32) kann einen Tisch
  mit gefüllter Gruppe nicht auflösen. Der Dienst nennt den Grund, die alte Fassung zeigt ihn aber nicht („ließ sich gerade
  nicht löschen“): Weltwerk darum vor dem Dienst oder zugleich mit ihm ausliefern.
- `hello.group.players` = Zahl der nicht gesperrten Spieler am Tisch (Vorgabe für „Gleich aufteilen“; fehlt bei älteren Diensten).
  Ändert sie sich, schickt der Dienst allen verbundenen Spielern `{ t: 'seats', players }` (ältere Apps übergehen es). Die App
  schlägt nie „durch 1“ vor: kennt der Tisch erst einen Spieler, gilt 4 (`defaultParts`).
- **Platz:** ab 80 % von `GROUP_LIMIT` steht oben ein ruhiger Hinweis (`groupRoom`). Sind weniger als 30 KB frei, führt die App
  keine Züge zwischen Bogen und Gruppe mehr aus und sagt es: Der Dienst nähme sonst vielleicht nur die Hälfte an.
- Der Pfad `constructor` ist keiner (`isCharPath`), der Dienst übergeht ihn.

## Pfade (`src/domain/group.ts`, rein, mit Tests)

Kein Zähler wird überschrieben, wo zwei gleichzeitig ändern könnten: Mengen und Münzen sind **Buchungen**, der Bestand ist ihre Summe.

- `inv/<id>/ref|name|note|wt|cost|box|base|o-<Wahl>`: ein Gegenstand wie auf dem Bogen (gleiche Bedeutung wie in charDoc),
  aber ohne `qty|eq|att`. `inv/<id>/in` = Behälter in der Gruppe. Dazu `inv/<id>/who` = freier Text „Getragen von“.
- `mv/<id>/<buchung>` = `{ n, who, why }`: Änderung der Menge. `who` = Name der Figur (sonst des Spielers bzw. „Spielleitung“),
  `why` = `'put'|'take'|'set'|'new'|'drop'`. Menge = Summe der `n`. 0 = nicht mehr in der Liste (bleibt im Verlauf). Unter 0
  = zwei nahmen dasselbe letzte Stück: steht mit ruhigem Hinweis „einmal zu viel genommen“ (und von wem) da, mit „Ist geklärt“ (bucht auf 0).
- `coin/<buchung>` = `{ cp?, sp?, ep?, gp?, pp?, who, why, note? }`: Einnahme oder Ausgabe der Gruppenkasse. Stand = Summe je Sorte.
  Unter 0 = derselbe ruhige Hinweis. Verlauf „wer, wann, was“ ergibt sich von selbst.
- Weitere `why`: bei Mengen `put` = vom Bogen, `new` = neu dazu, `drop` = entfernt, `set` = gezählt oder geklärt. Bei Münzen
  `put`/`take` = vom bzw. auf den Bogen, `share` = eigener Anteil, `new` = Einnahme, `spend` = Ausgabe, `set` = geklärt,
  `swap` = gewechselt (Wert 0, steht nicht im Verlauf). Unbekannte heißen „gebucht“.
- Dazu `join` = zwei Zeilen zusammengelegt (Summe 0, steht nicht im Verlauf) und `back` = zurückgebucht, weil es am Bogen schon
  weg war (siehe unten).
- Anteile (`share`) tragen `round` (Teilung), `of` (durch wie viele) und `each` (wie viel für jeden). Die erste Buchung einer
  Teilung legt beides fest; spätere Einnahmen gehören zur nächsten. Sie endet, wenn so viele genommen haben oder kein ganzer
  Anteil mehr da ist. Beginnen zwei ohne Netz vom selben Stand aus, ist es dieselbe Teilung.
- Buchungen mit festem Schlüssel: „geklärt“, „entfernt“, „zusammengelegt“ und „zurückgebucht“ leiten die Kennung aus dem Stand
  der Buchungen ab. Tun zwei Geräte ohne Netz dasselbe, ist es eine Buchung. Züge vom und zum Bogen zählen immer einzeln. Verdrängte Buchungen (`lost`) sind darum Doppel und gehören nicht in den Verlauf (`isBooking`).
- `note/<id>/title|text|by|pin`: Notiz. Zeit = spätester Stempel. Entfernen = alle Teile null, mit „Rückgängig“.
- `quest/<id>/title|text|state|giver|place|reward|by|pin`: Quest; `state` = `'open'|'active'|'done'|'failed'`
  (Offen, Läuft, Erledigt, Gescheitert; fehlt = `open`). `qstep/<quest>/<id>/text|done|by`: Schritte zum Abhaken
  (`by` hält die Reihenfolge fest, wenn Text und Haken sich ändern).
- Reihenfolge nach erstem Stempel (stabil), Angeheftetes zuerst.

`groupView(e)` liefert alles Fertige (Gegenstände mit Menge und Gewicht, Kasse, Notizen, Quests, Verlauf); Komponenten rechnen nicht.
Unbekannte Pfade bleiben gespeichert und werden übergangen.

## Zwischen Bogen und Gruppe

Ein Zug sind zwei Änderungen, die **zusammen** auf dem Gerät gespeichert werden (eine IndexedDB-Transaktion, dieselben Ausgänge):
auf dem Bogen weniger, in der Gruppe eine Buchung – oder umgekehrt. Reine Funktionen `giveItem`, `takeItem`, `giveCoins`,
`takeCoins` liefern `{ char: CharChanges, group: CharChanges }`. Alles am Exemplar wandert mit (Notiz, Gewicht, Kosten, Grundgegenstand,
Wahlen, Behälter samt Inhalt); „angelegt“ und „eingestimmt“ enden. Teilmengen gehen. Gleiches (gleiche Seite bzw. gleicher
Name, gleiche Wahlen, keine eigene Notiz) stapelt – genauer: Seite, Name, Wahlen, Gewicht, Kosten und Grundgegenstand
gleich und am selben Platz, sonst ginge ein eigener Name oder Wert verloren. Wovon zu viel genommen wurde (unter 0), das wird
zuerst ausgeglichen, auch mit Notiz und gleich wo es liegt. Nichts verschwindet, nichts verdoppelt sich, auch ohne Netz.

„Rückgängig“ nimmt nur die Buchung zurück; die Angaben eines neu angelegten Gegenstands bleiben stehen (ohne Buchung ist er
nicht zu sehen). Sonst verlöre einer, den inzwischen jemand anders dazulegte, seinen Namen.

**Dieselbe Figur auf zwei Geräten** (`src/domain/charCounts.ts`): Mengen (`inv/*/qty`) und Münzen (`st/cp…pp`) auf dem Bogen bleiben
Endstände, damit alte Apps und Weltwerk sie lesen. Solange eine Änderung nicht bestätigt ist, merkt sich das Gerät den Stand davor
(`from`) und was in die Gruppe ging (`given`). Kommt ein fremder Stand an, rechnet es den eigenen Unterschied darauf und trägt das
Ergebnis neu ein. Reicht es nicht für beides, geht das Fehlende wieder aus der Gruppe (`back`), sonst sagt ein Hinweis, was
fehlte. Die Marke `dev/<Gerät>` an der Figur zeigt, bis wohin Änderungen eines Geräts angekommen sind, auch wenn die Bestätigung
verloren ging. Grenze: Eine alte App (bis 0.1.32) auf dem zweiten Gerät rechnet nicht um, dort gilt weiter „zuletzt geändert“;
ebenso, wenn der Spielleiter ohne Netz Mengen am Bogen ändert.

## Spieler-App

Unten ein vierter Bereich **„Gruppe“** (Bogen, Gruppe, Regeln, Gezeigt) mit drei Teilen: **Inventar**, **Quests**, **Notizen**.

- Inventar: ein Feld „Suchen oder dazulegen“ wie auf dem Bogen, Kasse mit „Einlegen oder ausgeben“, Liste, Antippen
  öffnet Einzelheiten mit „Zu mir nehmen“ (Menge). „Gleich aufteilen“ für die Kasse rechnet nur den eigenen Anteil. Auf dem Bogen im
  Gegenstandsfenster und bei den Münzen: „In die Gruppe legen“. Verlauf unten zum Aufklappen.
- Quests: Liste nach Stand, „Neue Quest“ (Titel genügt), Schritte abhaken, Stand mit einem Tipp ändern, Erledigtes zugeklappt.
- Notizen: Liste mit Anfang des Textes, Antippen öffnet das Schreibfeld. Schreiben zwei gleichzeitig (auch an Quests und Notizen
  von Gegenständen), stehen beide Texte untereinander (`joinTexts`), und das offene Fenster sagt es. Nur wenn das zusammen zu lang
  für den Tisch wäre, fragt die App – ebenfalls im Fenster.
- „20 Fackeln“ im Feld legt 20 Stück dazu (`countedName`; Maße wie „50 Fuß Seil“ nicht). Mengen lassen sich eintippen.
- Steht derselbe Gegenstand in zwei Zeilen, bietet sein Fenster „Zusammenlegen“ an (`joinTargets`, `joinItems`): gleicher Name, gleiche
  Seite und Wahlen, höchstens eine Notiz.
- In der Zeile eines Gegenstands nimmt „Nehmen“ ein Stück; „Zu mir nehmen“ mit Menge steht im Fenster. Neues, Genommenes und
  Entferntes meldet sich kurz mit „Rückgängig“. Grundgegenstand und Wahlen magischer Gegenstände wandern mit, ändern lassen
  sie sich nur auf dem Bogen.
- Punkt an „Gruppe“: ein anderes Gerät hat etwas geändert, seit man zuletzt dort war (`foreignMark`, auf dem Gerät gemerkt).
- Gemeinsame Teile: `src/group/GroupPanel.tsx`, Schnittstelle `src/group/types.ts`. `commit` bekommt eine Funktion auf dem
  neuesten Stand; Züge mit dem Bogen liefern ihr „Rückgängig“ mit (`moveWithUndo`), die Höchst-TP folgen wie sonst.
- „Gleich aufteilen“: Vorgabe ist die Zahl dessen, der die laufende Teilung begann, sonst die zuletzt selbst gewählte, sonst die
  Spieler am Tisch (sonst 4). Eine andere Zahl geht, dann steht ein ruhiger Hinweis da. „Was jetzt in der Kasse ist, neu teilen“
  beginnt von vorn.
- Ohne Figur nutzbar (dann steht der Name des Spielers), ohne Netz nutzbar.

## Weltwerk

Eine Seite „Gruppe“ (feste Kennung) im Bereich „Gruppe“ mit dem Baustein `group` – angelegt, sobald die Gruppe Einträge hat; der
Spielleiter schreibt daneben frei, sein Text geht nie hinaus. Der Baustein zeigt und ändert dasselbe wie die App
(gemeinsame Teile in `src/group/`), auch am Spieltisch. Verdrängtes (`lost`) kommt in den Verlauf. Textausgabe
(`textExport`) und Suche kennen ihn.

So ist es gebaut (`src/domain/groupPage.ts`, `src/ui/playerLink.ts`, `src/editor/GroupBlock.tsx`):

- Seite `gruppe-tisch` (= `GROUP_DOC`), Baustein `{ kind: 'group', id: 'gruppe-tisch-stand', group, table, history, outbox?, stuck? }`.
  `table` = der Tisch, an dem `group.rev` gilt. Nur dieser Baustein auf dieser Seite lebt, jede Kopie ist zum Ansehen.
- Sie entsteht mit der ersten Nachricht über die Gruppe oder wenn der Spielleiter in „Spieler am Tisch“ auf „Gruppe öffnen“ drückt
  (`openGroup`) – so legt er Beute hinein, bevor ein Spieler etwas tat. Ohne Spieler-App erscheint nichts. Im Papierkorb wird sie weitergeführt,
  nicht doppelt angelegt. Fehlt der Baustein, kommt er ans Ende der Hauptseite, und der ganze Stand wird geholt.
- Der Stand geht auf der Seite nie zurück: Holt Strg+Z einen gelöschten Baustein mit altem Stand wieder, setzt Weltwerk gleich den
  neuesten ein (`keepGroupNewest`).
- Der Stand steigt nur lückenlos: Kommt nach Stand 5 ein Teil mit Stand 8, fragt Weltwerk nach dem Ganzen. Ein `ack` hebt ihn nie.
- Verlauf („Frühere Texte“): nur Text, den eine andere Änderung wirklich verdrängte. Keine Buchungen, kein bloßes
  Weiterschreiben; eine entfernte Notiz oder Quest ist eine Zeile und kommt als Ganzes zurück.
- Zu groß Abgelehntes bleibt auf der Seite, steht in `stuck` und wird beim nächsten Verbinden noch einmal versucht.
- Textausgabe ohne „angelegt von“ und ohne Verlauf der Buchungen: dort können Namen der Spieler stehen.
- Die Suche findet Geschriebenes und vorhandene Gegenstände unter ihrem Namen und dem Titel der Regelseite, auf die sie verweisen.
