// Tabellen aus dem deutschen SRD 5.2.1, die im Absatztext zerfallen. Inhalt immer aus dem PDF: entweder aus der
// -raw-Fassung (`raw`: Muster je Tabellenzeile, `cont`: Folgezeilen gehören zur letzten Zelle, `skip`: wiederholte
// Kopfzeilen), aus der Layout-Fassung (`n` Zeilen, ohne `raw`) oder – wo beides zerfällt – von Hand abgeschrieben
// (`rows`). `page`: gedruckte Seite des Titels; `pnth`/`rnth`: wievielter Treffer des Titels auf der Seite bzw. in
// der -raw-Fassung; `sweep`: Seiten, auf denen verstreute Reste der Tabelle entfernt werden.
// `drop`: Tabelle gehört zu einem anderen Teil des Datenstands (Gegenstände); sie wird bis `until` übersprungen.

/** Markiert eine Zeile als eigenen Absatz (nie mit Nachbarzeilen verbunden): Formeln, Kopfzeilen von Fallen. */
const OWN = '\u0003';

/** Zeile vor jeder Marke teilen (Wortlaut unverändert); fehlt eine Marke, bricht der Lauf ab. */
function splitAt(line, marks) {
  const out = [];
  let rest = line;
  for (const m of marks) {
    const k = rest.indexOf(m);
    if (k <= 0) throw new Error(`„${m}“ fehlt in „${line.slice(0, 60)} …“`);
    out.push(rest.slice(0, k).trim());
    rest = rest.slice(k).trim();
  }
  return [...out, rest];
}

/**
 * Ausbesserungen vor dem Zerlegen:
 * - { page, match, count?, replace(text) → Zeilen }: zerfallene Zeilen ersetzen;
 * - { page, match, until?, toPage?, before, replace?(Zeilen) }: Kasten mitten im Satz vor die Zeile `before` stellen;
 * - { fn(list, warn) }: Ausbesserung über mehrere Seiten.
 */
export const PATCHES = [
  // zweispaltige Aufzählungen von Glossarbegriffen
  { page: 13, match: /^Blindsicht\s+Dunkelsicht$/, count: 3, replace: () => ['• Blindsicht • Dunkelsicht • Erschütterungssinn • Wahrer Blick'] },
  { page: 13, match: /^Brand\s+Dehydrierung$/, count: 5, replace: () => ['• Brand • Dehydrierung • Erstickung • Sturz • Unterernährung'] },
  { page: 203, match: /^Angriff Ausweichen Beeinflussen Helfen$/, count: 5, replace: () => ['• Angriff • Ausweichen • Beeinflussen • Helfen • Magie wirken • Rückzug • Spurt • Studieren • Suchen • Verstecken • Verwenden • Vorbereiten'] },
  { page: 211, match: /^Aberration Celestisch Drache Elementar Feenwesen$/, count: 5, replace: () => ['• Aberration • Celestisch • Drache • Elementar • Feenwesen • Humanoide • Konstrukt • Monstrosität • Pflanze • Riese • Schlick • Tier • Unhold • Untoter'] },
  { page: 220, match: /^Ausströmung Kegel$/, count: 5, replace: () => ['• Ausströmung • Kegel • Kugel • Linie • Würfel • Zylinder'] },
  { page: 221, match: /^Betäubt Bewusstlos Bezaubert Blind Erschöpft$/, count: 5, replace: () => ['• Betäubt • Bewusstlos • Bezaubert • Blind • Erschöpft • Festgesetzt • Gelähmt • Gepackt • Kampfunfähig • Liegend • Taub • Unsichtbar • Verängstigt • Vergiftet • Versteinert'] },
  // Seite 227 („Furcht und psychischer Stress“): Überschrift, Spalten und zwei Tabellen sind im Textauszug verschränkt;
  // die Absätze werden hier in Lesereihenfolge gebracht (Wortlaut unverändert aus dem Auszug).
  {
    page: 227, match: /^Furcht und psychischer$/, count: 'page',
    replace: (t) => {
      const L = t.split('\n');
      const f = (p) => {
        const l = L.find((x) => x.startsWith(p));
        if (!l) throw new Error(`Seite 227: Zeile „${p}“ fehlt`);
        return l;
      };
      return [
        'Furcht und psychischer Stress', f('Abenteurer sind aufgrund'), f('Wenn du planst'),
        'Furcht-Effekte', f('Wann immer die Charaktere'), 'Beispiele für Furcht-SG', f('Normalerweise wiederholt'),
        f('Nach deinem Ermessen könnte'), f('• Die verängstigte Kreatur muss'), f('• Angriffswürfe gegen'), f('• Die verängstigte Kreatur kann'),
        'Effekte von psychischem Stress', f('Wenn ein Charakter einem Effekt'), f('In der Tabelle „Beispieleffekte'), 'Beispieleffekte von psychischem Stress',
        'Verlängerte Effekte', `${f('Psychischer Stress kann auch')} ${f('haben. Erwäge')}`,
        `${f('Kurzfristige Effekte')} ${f('Minuten lang verängstigt')}`,
        `${f('Langfristige Effekte')} ${f('lang bei einigen')}`,
        `${f('Dauerhafte Effekte')} ${f('Gefühle besänftigen unterdrücken.')}`,
      ];
    },
  },

  // Kapitel „Ausrüstung“: Gegenstände selbst (Waffen, Rüstungen, Werkzeuge, Abenteurerausrüstung, Reittiere, Fahrzeuge)
  // gehören zu den Gegenständen, nicht zu den Regeln. Herausgeschnitten wird nur, was ab dem Titel bis vor die nächste
  // Regelüberschrift reicht.
  { page: 102, from: /^Waffen$/ }, // Tabelle „Waffen“ füllt die ganze Seite
  { page: 104, from: /^Rüstung$/, nth: 1 }, // Tabelle „Rüstung“ bis Seitenende
  { page: 105, from: /^Alchemistenausrüstung \(50 GM\)$/, toPage: 106, until: /^Abenteurerausrüstung$/ },
  { page: 106, from: /^Alchemistenfeuer \(50 GM\)$/, toPage: 113, until: /^Reittiere und Fahrzeuge$/ },
  { page: 113, from: /^Reittiere und andere Tiere$/, toPage: 114, until: /^Große Fahrzeuge$/ },

  // Seite 212: letzter Punkt der Aufzählung „Die Rast unterbrechen“ ist umbrochen
  { page: 212, match: /^• Initiative auswürfeln • .* körperliche$/, count: 2, replace: (t) => [t.replace('\n', ' ')] },
  // Seite 236 („Kategorien magischer Gegenstände“): Tabelle und rechte Spalte sind im Textauszug verschränkt; Absätze
  // in Lesereihenfolge (linke, dann rechte Spalte), Wortlaut unverändert aus dem Auszug.
  {
    page: 236, match: /^Magische$/, count: 'page',
    replace: (t) => {
      const L = t.split('\n');
      const f = (p) => {
        const l = L.find((x) => x.startsWith(p));
        if (!l) throw new Error(`Seite 236: Zeile „${p}“ fehlt`);
        return l;
      };
      const j = (...ps) => ps.map(f).join(' ');
      return [
        'Magische', 'Gegenstände', f('Magische Gegenstände sind in den Horten'),
        'Kategorien magischer Gegenstände', f('Jeder magische Gegenstand gehört'),
        'Kategorien magischer Gegenstände', // Titel der Tabelle
        'Ringe', f('Ein Gegenstand der Kategorie „Ring“'),
        'Rüstung', f('Ein Gegenstand der Kategorie „Rüstungen“'), f('Bei manchen magischen Rüstungen'),
        'Schriftrollen', f('Ein Gegenstand der Kategorie „Schriftrolle“'), f('Eine Schriftrolle verwenden'), f('Jede Kreatur, die eine geschriebene'),
        'Stäbe', j('Gegenstände der Kategorie „Stäbe“', 'und verdreht.'), j('Ein Stab kann als nichtmagischer', 'als arkaner Fokus verwendet'),
        'Tränke', j('Ein Gegenstand der Kategorie „Tränke“', 'magisches Gebräu', 'muss, oder ein Öl', 'Gegenstand aufgetragen'),
        j('Einen Trank verwenden', 'eine Bonusaktion. Das Auftragen'), f('Tränke mischen'),
        j('Wenn ein Charakter zwei Tränke', 'für jeden weiteren', 'die Ergebnisse.', 'sofort offensichtlich', 'sie offenbar werden.'),
      ];
    },
  },
  // Seite 296: Kasten „Ein Monster spielen“ steht mitten in „Elemente von Wertekästen“; er wird als eigener Abschnitt
  // hinter dessen Ende (Seite 299) gestellt.
  { page: 296, match: /^Ein Monster spielen$/, until: /^Gesinnung$/, toPage: 299 },

  // Kästen, die im Textauszug mitten in einem Satz stehen: hinter das Ende des Abschnitts, in dem sie gedruckt sind.
  // Seite 5: „Ausnahmen ersetzen allgemeine Regeln“ steht in Schritt 3 des Spielrhythmus („… und beschreiben, | was dahinter liegt“).
  { page: 5, match: /^Ausnahmen ersetzen allgemeine Regeln$/, until: /^$/, before: /^Die sechs Attribute$/ },
  // Seite 15: „Auf einem Raster spielen“ steht in „Auch die Merkmale | des Charakters …“; ans Ende von „Bewegung und
  // Positionierung“. Die Regeln des Kastens stehen im Auszug in einer Zeile und werden an ihren Bezeichnungen geteilt.
  {
    page: 15, match: /^Auf einem Raster spielen$/, until: /^$/, toPage: 16, before: /^Einen Angriff ausführen$/,
    replace: (L) => [L[0], L[1], ...splitAt(L[2], ['Bewegungsrate: Bewege', 'Ein Quadrat betreten: ', 'Ecken: ', 'Reichweite: Um'])],
  },
  // Seite 19: „Kreaturen in den Zustand Bewusstlos versetzen“ steht im Beispiel zur Heilung („Wenn du bei | 14 aktuellen …“).
  {
    page: 19, match: /^Kreaturen in den Zustand Bewusstlos$/, until: /^$/, toPage: 20, before: /^Auf 0 Trefferpunkte sinken$/,
    replace: (L) => [`${L[0]} ${L[1]}`, ...L.slice(2)],
  },
  // Seite 222: Tabelle „Reisegelände“ steht in „Einen Hintergrund erschaffen“ („… anpassen, | um bestimmte Themen …“);
  // sie gehört zur Reisegeschwindigkeit davor.
  { page: 222, match: /^Reisegelände$/, before: /^Einen Hintergrund erschaffen$/ },

  // Formeln stehen im PDF je auf einer eigenen Zeile; im Auszug laufen sie in den nächsten Absatz.
  { page: 26, match: /^Nahkampfangriffsbonus = /, count: 2, replace: (t) => t.split('\n').map((x) => OWN + x) },
  { page: 26, match: /^Zauberrettungswurf-SG = 8 \+ Zauberwirken-Attributsmodifikator/, count: 2, replace: (t) => t.split('\n').map((x) => OWN + x) },
  { page: 121, match: /^Zauberrettungswurf-SG = 8 \+ dein Übungsbonus \+ dein Zauberwirken-$/, count: 2, replace: (t) => [OWN + t.replace('-\n', '-')] },
  { page: 121, match: /^Zauberangriff-Modifikator = dein Übungsbonus \+ dein Zauberwirken-$/, count: 2, replace: (t) => [OWN + t.replace('-\n', '-')] },
  {
    page: 222, match: /^Kilometer pro Stunde = Bewegungsrate ÷ 10 /, count: 3,
    replace: (t) => {
      const [a, b, c] = t.split('\n');
      return [...splitAt(`${a} ${b}`, ['Kilometer pro Tag (normale']), ...splitAt(c, ['Langsame Geschwindigkeit = '])].map((x) => OWN + x);
    },
  },

  // Seiten 230–233 (Beispielfallen): „Auslöser: …“ und „Wirkungsdauer: …“ stehen im Auszug teils in einer Zeile und
  // laufen in die Beschreibung; sie werden zwei eigene Absätze. Folgezeilen ohne Satzzeichen am Ende gehören noch dazu.
  {
    page: 230,
    fn: (list, warn) => {
      let n = 0;
      for (let pg = 230; pg <= 233; pg++) {
        const L = list[pg - 1];
        for (let i = 0; i < L.length; i++) {
          if (!/^Auslöser: Eine Kreatur /.test(L[i])) continue;
          let head = L[i];
          let j = i + 1;
          for (; j < L.length; j++) {
            if (L[j].trim() === '') continue;
            if (/[.!?:]$/.test(L[j].trim())) break;
            head = `${head} ${L[j].trim()}`;
          }
          const parts = head.includes(' Wirkungsdauer: ') ? splitAt(head, ['Wirkungsdauer: ']) : [head];
          L.splice(i, j - i, ...parts.map((x) => OWN + x));
          n++;
        }
      }
      if (n !== 8) warn(`Beispielfallen: ${n} Kopfzeilen statt 8`);
    },
  },
];

const AB = '(Stärke|Geschicklichkeit|Konstitution|Intelligenz|Weisheit|Charisma)';
const CLASSES = '(Barbar|Barde|Druide|Hexenmeister|Kämpfer|Kleriker|Magier|Mönch|Paladin|Schurke|Waldläufer|Zauberer)';

export const TABLES = [
  // ---------------------------------------------------------------- Die Spielregeln
  { page: 5, title: 'Attributsbeschreibungen', head: ['Attribut', 'Der Wert misst ...'], raw: `${AB} (.+)`, cont: true, n: 6, tail: 1, skip: 'Attribut Der Wert misst \\.\\.\\.' },
  { page: 6, title: 'Attributswerte', head: ['Wert', 'Bedeutung'], raw: '(\\d+(?:–\\d+)?) (Dies .+)', cont: true, n: 7, skip: 'Wert Bedeutung', rnth: 1 },
  {
    page: 6, title: 'Attributsmodifikatoren', pnth: 1, head: ['Wert', 'Modifikator'], sweep: [6],
    rows: [['1', '−5'], ['2–3', '−4'], ['4–5', '−3'], ['6–7', '−2'], ['8–9', '−1'], ['10–11', '+0'], ['12–13', '+1'], ['14–15', '+2'], ['16–17', '+3'], ['18–19', '+4'], ['20–21', '+5'], ['22–23', '+6'], ['24–25', '+7'], ['26–27', '+8'], ['28–29', '+9'], ['30', '+10']],
    extra: ['20 –21', '24 –25', '10 –11', '14 –15'],
  },
  { page: 7, title: 'Beispiele für Attributswürfe', head: ['Attribut', 'Würfeln, um ...'], raw: `${AB} (.+)`, cont: true, n: 6, tail: 1, skip: 'Attribut Würfeln, um \\.\\.\\.' },
  {
    page: 7, title: 'Typische Schwierigkeitsgrade', head: ['Schwierigkeit', 'SG'], sweep: [7],
    rows: [['Sehr einfach', '5'], ['Einfach', '10'], ['Mittel', '15'], ['Schwer', '20'], ['Sehr schwer', '25'], ['Fast unmöglich', '30']],
  },
  { page: 7, title: 'Beispiele für Rettungswürfe', head: ['Attribut', 'Würfeln, um ...'], raw: `${AB} (.+)`, cont: true, n: 6, skip: 'Attribut Würfeln, um \\.\\.\\.', sweep: [7] },
  {
    page: 8, title: 'Angriffswurf-Attribute', head: ['Attribut', 'Angriffsart'],
    rows: [
      ['Stärke', 'Nahkampfangriff mit einer Waffe oder waffenloser Angriff (siehe „Regelglossar“)'],
      ['Geschicklichkeit', 'Fernkampfangriff mit einer Waffe'],
      ['Variiert', 'Zauberangriff (das verwendete Attribut wird vom Merkmal Zauberwirken des Zauberwirkers bestimmt, wie unter „Zauber“ erläutert)'],
    ],
    extra: ['GeschickFernkampfangriff', 'lichkeit'],
  },
  {
    page: 9, title: 'Übungsbonus', head: ['Stufe oder HG', 'Bonus'], sweep: [9],
    rows: [['Bis zu 4', '+2'], ['5–8', '+3'], ['9–12', '+4'], ['13–16', '+5'], ['17–20', '+6'], ['21–24', '+7'], ['25–28', '+8'], ['29–30', '+9']],
  },
  {
    page: 10, title: 'Fertigkeiten', head: ['Fertigkeit', 'Attribut', 'Beispielanwendungen'], sweep: [10], sweepAll: true,
    rows: [
      ['Akrobatik', 'Geschicklichkeit', 'In einer heiklen Situation auf den Füßen bleiben, ein akrobatisches Kunststück vollführen'],
      ['Arkane Kunde', 'Intelligenz', 'Dir Wissen über Zauber, magische Gegenstände und die Existenzebenen ins Gedächtnis rufen'],
      ['Athletik', 'Stärke', 'Weiter springen als gewöhnlich, in rauer See über Wasser bleiben oder etwas zerstören'],
      ['Auftreten', 'Charisma', 'Schauspielern, eine Geschichte erzählen, Musik spielen oder tanzen'],
      ['Einschüchtern', 'Charisma', 'Jemanden so beeindrucken oder bedrohen, dass er tut, was du von ihm willst'],
      ['Fingerfertigkeit', 'Geschicklichkeit', 'Jemanden bestehlen, einen Gegenstand in der Hand verbergen oder Taschenspielertricks ausführen'],
      ['Geschichte', 'Intelligenz', 'Dir Wissen über historische Ereignisse und Persönlichkeiten, Nationen und Kulturen ins Gedächtnis rufen'],
      ['Heilkunde', 'Weisheit', 'Eine Krankheit diagnostizieren oder feststellen, woran ein Toter gestorben ist'],
      ['Heimlichkeit', 'Geschicklichkeit', 'Unbemerkt bleiben, indem du dich leise bewegst und hinter Dingen versteckst'],
      ['Mit Tieren umgehen', 'Weisheit', 'Ein Tier beruhigen, trainieren oder zu einem bestimmten Verhalten bewegen'],
      ['Motiv erkennen', 'Weisheit', 'Stimmung und Absichten einer Person erfassen'],
      ['Nachforschungen', 'Intelligenz', 'Obskure Informationen in Büchern finden oder erschließen, wie etwas funktioniert'],
      ['Naturkunde', 'Intelligenz', 'Dir Wissen über Gelände, Pflanzen, Tiere und Wetter ins Gedächtnis rufen'],
      ['Religion', 'Intelligenz', 'Dir Wissen über Götter, religiöse Rituale und heilige Symbole ins Gedächtnis rufen'],
      ['Täuschen', 'Charisma', 'Überzeugend eine Lüge vortragen oder dich verkleiden'],
      ['Überlebenskunst', 'Weisheit', 'Spuren folgen, Nahrung suchen, Pfade finden oder natürliche Gefahren vermeiden'],
      ['Überzeugen', 'Charisma', 'Jemanden ehrlich und geschickt von etwas überzeugen'],
      ['Wahrnehmung', 'Weisheit', 'Durch Kombinieren von Sinneseindrücken etwas bemerken, was einem eigentlich leicht entgeht'],
    ],
  },
  {
    page: 10, title: 'Aktionen', pnth: 1, head: ['Aktion', 'Zusammenfassung'], sweep: [10, 11], sweepAll: true,
    rows: [
      ['Angriff', 'Du führst einen Angriff mit einer Waffe oder einen waffenlosen Angriff aus.'],
      ['Ausweichen', 'Bis zum Beginn deines nächsten Zugs sind Angriffswürfe gegen dich im Nachteil, und du bist bei Geschicklichkeitsrettungswürfen im Vorteil. Du verlierst diesen Vorzug, wenn du kampfunfähig bist oder deine Bewegungsrate 0 beträgt.'],
      ['Beeinflussen', 'Du führst einen Charismawurf (Auftreten, Einschüchtern, Täuschen oder Überzeugen) oder einen Weisheitswurf (Mit Tieren umgehen) aus, um die Haltung einer Kreatur zu ändern.'],
      ['Helfen', 'Du unterstützt den Attributswurf oder den Angriffswurf einer anderen Kreatur, oder du leistest Erste Hilfe.'],
      ['Magie wirken', 'Du wirkst einen Zauber, verwendest einen magischen Gegenstand oder setzt ein magisches Merkmal ein.'],
      ['Rückzug', 'Deine Bewegung provoziert im verbleibenden Zug keine Gelegenheitsangriffe.'],
      ['Spurt', 'Für den Rest deines Zugs hast du zusätzliche Bewegung in Höhe deiner Bewegungsrate.'],
      ['Studieren', 'Du führst einen Intelligenzwurf (Arkane Kunde, Geschichte, Nachforschungen, Naturkunde oder Religion) aus.'],
      ['Suchen', 'Du führst einen Weisheitswurf (Heilkunde, Motiv erkennen, Überlebenskunst, Wahrnehmung) aus.'],
      ['Verstecken', 'Du führst einen Geschicklichkeitswurf (Heimlichkeit) aus.'],
      ['Verwenden', 'Du verwendest einen nichtmagischen Gegenstand.'],
      ['Vorbereiten', 'Du bereitest eine Aktion vor, um sie als Antwort auf einen von dir definierten Auslöser auszuführen.'],
    ],
  },
  {
    page: 14, title: 'Reisegeschwindigkeit', pnth: 1, head: ['Geschwindigkeit', 'Strecke pro Minute', 'Strecke pro Stunde', 'Strecke pro Tag'], sweep: [14],
    rows: [['Schnell', '120 m', '6,4 km', '48 km'], ['Normal', '90 m', '4,8 km', '38,4 km'], ['Langsam', '60 m', '3,2 km', '28,8 km']],
    extra: ['Geschwindig', 'keit', 'Zurückgelegte', 'pro', '...'], junk: 'Geschwindig.*Strecke pro \\.\\.\\.',
  },
  {
    page: 16, title: 'Kreaturengröße und Bereich', head: ['Größe', 'Bereich (Meter)', 'Bereich (Quadrate)'], sweep: [16],
    rows: [
      ['Winzig', '0,75 m x 0,75 m', '4 pro Quadrat'], ['Klein', '1,5 m x 1,5 m', '1 Quadrat'], ['Mittel', '1,5 m x 1,5 m', '1 Quadrat'],
      ['Groß', '3 m x 3 m', '4 Quadrate (2 x 2)'], ['Riesig', '4,5 m x 4,5 m', '9 Quadrate (3 x 3)'], ['Gigantisch', '6 m x 6 m', '16 Quadrate (4 x 4)'],
    ],
    extra: ['3mx3m', '6mx6m'],
  },
  {
    page: 17, title: 'Deckung', pnth: 1, head: ['Grad', 'Vorzug für das Ziel', 'Erhalten durch ...'], sweep: [17, 18], sweepAll: true,
    rows: [
      ['Teil', 'Bonus von +2 auf RK und Geschicklichkeitsrettungswürfe', '... andere Kreatur oder Gegenstand, mindestens die Hälfte des Ziels ist verdeckt'],
      ['Dreiviertel', 'Bonus von +5 auf RK und Geschicklichkeitsrettungswürfe', '... Gegenstand, mindestens drei Viertel des Ziels sind verdeckt'],
      ['Vollständig', 'Kann nicht zum direkten Ziel werden', '... Gegenstand, das gesamte Ziel ist verdeckt'],
    ],
    extra: ['Drei-viertel', 'Geschicklichoder', 'Geschicklich', 'keitsrettungswürfe'], junk: 'Drei-viertel Bonus von .*',
  },
  // ---------------------------------------------------------------- Charaktererstellung
  {
    page: 22, title: 'Klassenüberblick', head: ['Klasse', 'Vorliebe', 'Hauptattribut', 'Komplexität'], sweep: [22], sweepAll: true,
    rows: [
      ['Barbar', 'Kampf', 'Stärke', 'Mittel'], ['Barde', 'Auftreten', 'Charisma', 'Hoch'], ['Druide', 'Naturkunde', 'Weisheit', 'Hoch'],
      ['Hexenmeister', 'Okkulte Überlieferungen', 'Charisma', 'Hoch'], ['Kämpfer', 'Waffen', 'Stärke oder Geschicklichkeit', 'Niedrig'],
      ['Kleriker', 'Götter', 'Weisheit', 'Mittel'], ['Magier', 'Zauberbücher', 'Intelligenz', 'Mittel'],
      ['Mönch', 'Waffenloser Kampf', 'Geschicklichkeit und Weisheit', 'Hoch'], ['Paladin', 'Verteidigung', 'Stärke und Charisma', 'Mittel'],
      ['Schurke', 'Heimlichkeit', 'Geschicklichkeit', 'Niedrig'], ['Waldläufer', 'Überlebenskunst', 'Geschicklichkeit und Weisheit', 'Mittel'],
      ['Zauberer', 'Macht', 'Charisma', 'Hoch'],
    ],
    extra: ['Kom-', 'plexität', 'Hexen', 'meister', 'Über', 'ÜberCharisma', 'lieferungen', 'Überlebens', 'kunst'],
  },
  { page: 23, title: 'Attributswerte und Hintergründe', head: ['Attribut', 'Hintergrund'], raw: `${AB} (.+)`, n: 6, skip: 'Attribut Hintergrund' },
  { page: 23, title: 'Standardsprachen', head: ['1W12', 'Sprache'], raw: '(−|\\d+(?:–\\d+)?) (.+)', n: 10, skip: '1W12 Sprache', sweep: [23] },
  {
    page: 24, title: 'Seltene Sprachen', head: ['Sprache', 'Sprache'],
    rows: [['Abyssisch', 'Infernalisch'], ['Celestisch', 'Sylvanisch'], ['Diebessprache', 'Tiefensprache'], ['Druidisch', 'Urtümlich*'], ['Gemeinsprache der Unterreiche', '']],
  },
  {
    page: 24, title: 'Attributswert-Punktkosten', head: ['Wert', 'Kosten'], sweep: [24],
    rows: [['8', '0'], ['9', '1'], ['10', '2'], ['11', '3'], ['12', '4'], ['13', '5'], ['14', '7'], ['15', '9']],
  },
  { page: 24, title: 'Standardsatz nach Klassen', head: ['Klasse', 'Stä.', 'Ges.', 'Kon.', 'Int.', 'Wei.', 'Cha.'], raw: `${CLASSES} (\\d+) (\\d+) (\\d+) (\\d+) (\\d+) (\\d+)`, n: 12, skip: 'Klasse Stä\\. Ges\\. Kon\\. Int\\. Wei\\. Cha\\.', sweep: [24] },
  {
    page: 24, title: 'Attributswerte und Modifikatoren', head: ['Wert', 'Modifikator'], sweep: [24],
    raw: '(\\d+(?:–\\d+)?) ([−+]\\d+)', n: 10, skip: 'Wert Modifikator', extra: ['10 –11', '14 –15'],
  },
  {
    page: 26, title: 'Trefferpunkte auf der 1. Stufe nach Klasse', head: ['Klasse', 'Trefferpunktemaximum'], sweep: [26], sweepAll: true,
    rows: [
      ['Barbar', '12 + KON-Modifikator'], ['Kämpfer, Paladin oder Waldläufer', '10 + GES-Modifikator'],
      ['Barde, Druide, Hexenmeister, Kleriker, Mönch oder Schurke', '8 + KON-Modifikator'], ['Magier, Zauberer', '6 + KON-Modifikator'],
    ],
  },
  { page: 27, title: 'Charakterentwicklung', head: ['Stufe', 'Erfahrungspunkte', 'Übungsbonus'], raw: '(\\d+) ([\\d.]+) (\\+\\d)', n: 20, skip: 'Stufe Erfahrungspunkte Übungsbonus', sweep: [27] },
  {
    page: 27, title: 'Fixe Trefferpunkte nach Klassen', head: ['Klasse', 'Trefferpunkte pro Stufe'], sweep: [27], sweepAll: true,
    rows: [
      ['Barbar', '7 + KON-Modifikator'], ['Kämpfer, Paladin oder Waldläufer', '6 + KON-Modifikator'],
      ['Barde, Druide, Hexenmeister, Kleriker, Mönch oder Schurke', '5 + KON-Modifikator'], ['Magier, Zauberer', '4 + KON-Modifikator'],
    ],
  },
  {
    page: 28, title: 'Anfangsausrüstung auf höheren Stufen', head: ['Anfangsstufe', 'Ausrüstung und Geld', 'Magische Gegenstände'], sweep: [28], sweepAll: true,
    rows: [
      ['2–4', 'Normale Anfangsausrüstung', '1 gewöhnlicher'],
      ['5–10', '500 GM plus 1W10 × 25 GM plus normale Anfangsausrüstung', '1 gewöhnlicher, 1 ungewöhnlicher'],
      ['11–16', '5.000 GM plus 1W10 × 250 GM plus normale Anfangsausrüstung', '2 gewöhnliche, 3 ungewöhnliche, 1 seltener'],
      ['17–20', '20.000 GM plus 1W10 × 250 GM plus normale Anfangsausrüstung', '2 gewöhnliche, 4 ungewöhnliche, 3 seltene, 1 sehr seltener'],
    ],
  },
  {
    page: 30, title: 'Klassenkombinationen für Zauberwirker:', ptitle: 'Klassenkombinationen für Zauberwirker: Zauberplätze pro Zaubergrad', junk: '\\d+ [\\d−]+(?: [\\d −]+)?', head: ['Stufe', '1', '2', '3', '4', '5', '6', '7', '8', '9'], sweep: [30],
    raw: '(\\d+) (\\S+) (\\S+) (\\S+) (\\S+) (\\S+) (\\S+) (\\S+) (\\S+) (\\S+)', n: 20, skip: 'Zauberplätze pro Zaubergrad|Stufe 1 2 3 4 5 6 7 8 9',
    extra: ['Zauberplätze', 'pro', 'Zaubergrad'],
  },
  // ---------------------------------------------------------------- Ausrüstung
  { page: 101, title: 'Münzwerte', head: ['Münze', 'Wert in GM'], raw: '(.+? \\([KSEGP]M\\)) (\\S+)', n: 5, skip: 'Münze Wert in GM', sweep: [101], extra: ['Wert in GM 1/100 1/10 1/2 1 10'] },
  {
    page: 115, title: 'Essen, Trinken und Unterkunft', pnth: 1, head: ['Gegenstand', 'Kosten'], sweep: [115], sweepAll: true,
    raw: '(.+?)(?: (\\d+ [KSG]M))?', n: 20, skip: 'Gegenstand Kosten',
  },
  { page: 115, title: 'Mietlinge', pnth: 1, rnth: 1, head: ['Dienstleistung', 'Kosten'], raw: '(.+?) (\\d+ [KSG]M pro .+)', n: 3, skip: 'Dienstleistung Kosten' },
  {
    page: 115, title: 'Zauberwirken-Dienstleistungen', head: ['Zaubergrad', 'Verfügbarkeit', 'Kosten'], sweep: [115],
    raw: '(Zaubertrick|\\d+(?:–\\d+)?) (Dorf, Kleinstadt oder Stadt|Nur Kleinstadt oder Stadt|Nur Stadt) ([\\d.]+ GM)', n: 7, skip: 'Zaubergrad Verfügbarkeit Kosten',
  },
  {
    page: 117, title: 'Kosten für Zauberschriftrollen', head: ['Zaubergrad', 'Zeit', 'Kosten'], sweep: [117],
    raw: '(Zaubertrick|\\d+) (\\d+ Tage?) ([\\d.]+ GM)', n: 10, skip: 'Zaubergrad Zeit Kosten',
  },
  // ---------------------------------------------------------------- Zauber
  {
    page: 118, title: 'Vorbereiten von Zaubern nach Klasse', head: ['Klasse', 'Ändern beim ...', 'Anzahl der Zauber'], sweep: [118],
    raw: `${CLASSES} (Stufenaufstieg|Beenden einer langen Rast) (Einer|Alle)`, n: 8, skip: 'Klasse Ändern beim \\.\\.\\.|Anzahl der|Zauber',
  },
  {
    page: 119, title: 'Die Schulen der Magie', head: ['Schule', 'Typische Effekte'], sweep: [119],
    raw: '(\\S+magie|Nekromantie) (.+)', cont: true, n: 8, skip: 'Schule Typische Effekte',
  },
  // ---------------------------------------------------------------- Regelglossar
  {
    page: 204, title: 'Attributswürfe zum Beeinflussen', head: ['Attributswurf', 'Interaktion'], sweep: [204], sweepAll: true,
    rows: [
      ['Charismawurf (Auftreten)', 'Ein Monster amüsieren'],
      ['Charismawurf (Einschüchtern)', 'Ein Monster einschüchtern'],
      ['Charismawurf (Täuschen)', 'Ein Monster täuschen, das dich versteht'],
      ['Charismawurf (Überzeugen)', 'Ein Monster überzeugen, das dich versteht'],
      ['Weisheitswurf (Mit Tieren umgehen)', 'Ein Tier oder eine Monstrosität sanft überreden'],
    ],
  },
  {
    page: 216, title: 'Suchen', head: ['Fertigkeit', 'Suche nach ...'],
    rows: [
      ['Heilkunde', 'Krankheit oder Todesursache einer Kreatur'], ['Motiv erkennen', 'Geisteszustand einer Kreatur'],
      ['Überlebenskunst', 'Spuren oder Nahrung'], ['Wahrnehmung', 'Verborgene Kreatur/verborgener Gegenstand'],
    ],
  },
  { page: 206, title: 'Täglicher Wasserbedarf', head: ['Größe', 'Wassermenge'], raw: '(Winzig|Klein|Mittel|Groß|Riesig|Gigantisch) (\\d+ Liter)', n: 6, skip: 'Größe Wassermenge', sweep: [206] },
  {
    page: 207, title: 'Rüstungsklasse eines Gegenstands', head: ['RK', 'Material'], sweep: [207, 208],
    rows: [['11', 'Papier, Seil, Stoff'], ['13', 'Eis, Glas, Kristall'], ['15', 'Holz'], ['17', 'Stein'], ['19', 'Eisen, Stahl'], ['21', 'Mithral'], ['23', 'Adamant']],
  },
  {
    page: 208, title: 'Trefferpunkte eines Gegenstands', head: ['Größe', 'Zerbrechlich', 'Stabil'], sweep: [208], sweepAll: true,
    rows: [
      ['Winzig (Flasche, Schloss)', '2 (1W4)', '5 (2W4)'], ['Klein (Laute, Truhe)', '3 (1W6)', '10 (3W6)'],
      ['Mittelgroß (Fass, Kronleuchter)', '4 (1W8)', '18 (4W8)'], ['Groß (Esstisch, Karren)', '5 (1W10)', '27 (5W10)'],
    ],
  },
  {
    page: 214, title: 'Schadensarten', rnth: 2, pnth: 1, head: ['Typ', 'Beispiele'], sweep: [214], sweepAll: true,
    raw: '(Blitz|Energie|Feuer|Gift|Gleißend|Hieb|Kälte|Nekrotisch|Psychisch|Säure|Schall|Stich|Wucht) (.+)', n: 13, tail: 1, skip: 'Typ Beispiele', force: ['Gift'],
  },
  {
    page: 215, title: 'Wissensgebiete', head: ['Fertigkeit', 'Gebiete'], sweep: [215], sweepAll: true,
    rows: [
      ['Arkane Kunde', 'Zauber, magische Gegenstände, mystische Symbole, magische Traditionen, Existenzebenen und bestimmte Kreaturen (Aberrationen, Elementare, Feenwesen, Konstrukte und Monstrositäten)'],
      ['Geschichte', 'Historische Ereignisse und Völker, vergangene Zivilisationen, Kriege und bestimmte Kreaturen (Riesen und Humanoiden).'],
      ['Nachforschungen', 'Fallen, Geheimschriften, Rätsel und Apparaturen'],
      ['Naturkunde', 'Gelände, Flora, Wetter und bestimmte Kreaturen (Drachen, Pflanzen, Schlicke, Tiere)'],
      ['Religion', 'Gottheiten, religiöse Hierarchien und Riten, heilige Symbole, Kulte und bestimmte Kreaturen (celestische Wesen, Unholde und Untote)'],
    ],
    extra: ['Arkane', 'Kunde', 'Nachfor', 'schungen'],
  },
  {
    page: 217, title: 'Täglicher Nahrungsbedarf', head: ['Größe', 'Nahrung'], sweep: [217], sweepAll: true,
    rows: [['Winzig', '125 Gramm'], ['Klein', '500 Gramm'], ['Mittel', '500 Gramm'], ['Groß', '2 Kilogramm'], ['Riesig', '8 Kilogramm'], ['Gigantisch', '32 Kilogramm']],
  },
  {
    // im PDF quer gesetzt (Größen als Spalten); hier eine Zeile je Größe
    page: 217, title: 'Traglast', pnth: 1, head: ['Kreaturengröße', 'Tragen', 'Anheben/Schieben/Ziehen'],
    rows: [
      ['Winzig', 'Stä. × 3,75 kg', 'Stä. × 7,5 kg'], ['Klein/Mittelgroß', 'Stä. × 7,5 kg', 'Stä. × 15 kg'], ['Groß', 'Stä. × 15 kg', 'Stä. × 30 kg'],
      ['Riesig', 'Stä. × 30 kg', 'Stä. × 60 kg'], ['Gigantisch', 'Stä. × 60 kg', 'Stä. × 120 kg'],
    ],
    extra: ['Anheben/', 'Schieben/Ziehen'],
  },
  // ---------------------------------------------------------------- Werkzeugkasten fürs Spiel
  {
    page: 222, title: 'Reisegelände', head: ['Gelände', 'Max. Geschwindigkeit', 'Sichtungsdistanz', 'Nahrungssuche-SG', 'Navigations-SG', 'Suche-SG'],
    rows: [
      ['Arktis', 'Schnell*', '6W6 × 3 m', '20', '10', '10'], ['Küste', 'Normal', '2W10 × 3 m', '10', '5', '15'],
      ['Wüste', 'Normal', '6W6 × 3 m', '20', '10', '10'], ['Wald', 'Normal', '2W8 × 3 m', '10', '15', '15'],
      ['Grasland', 'Schnell', '6W6 × 3 m', '15', '5', '15'], ['Hügel', 'Normal', '2W10 × 3 m', '15', '10', '15'],
      ['Berg', 'Langsam', '4W10 × 3 m', '20', '15', '20'], ['Sumpf', 'Langsam', '2W8 × 3 m', '10', '15', '20'],
      ['Unterreich', 'Normal', '2W6 × 3 m', '20', '10', '20'], ['Stadt', 'Normal', '2W6 × 3 m', '20', '15', '15'],
      ['Gewässer', 'Speziell†', '6W6 × 3 m', '15', '10', '15'],
    ],
  },
  {
    page: 227, title: 'Beispiele für Furcht-SG', head: ['Beispiel', 'Rettungswurf-SG'],
    rows: [
      ['Die Charaktere öffnen einen Sarkophag, dem eine harmlose, aber furchterregende Erscheinung entweicht.', '10'],
      ['Ein Charakter löst eine magische Falle aus, die eine (nur für ihn sichtbare) illusionäre Manifestation seiner schlimmsten Ängste erzeugt.', '15'],
      ['Ein Portal zum Abyss öffnet sich und enthüllt ein albtraumhaftes Reich voller Qualen und Gemetzel.', '20'],
    ],
  },
  {
    page: 227, title: 'Beispieleffekte von psychischem Stress', head: ['Beispiel', 'Rettungswurf-SG', 'Psychischer Schaden'],
    rows: [
      ['Ein Charakter nimmt eine halluzinogene Substanz ein, die seine Wahrnehmung der Realität verzerrt.', '10', '1W6'],
      ['Ein Charakter berührt einen unholdischen Götzen, der seinen Verstand beeinträchtigt und zu zerstören droht.', '15', '3W6'],
      ['Eine magische Falle schleudert einen Charakter ins Ferne Reich, wo er bis zum Ende seines nächsten Zugs bleibt.', '20', '9W6'],
    ],
  },
  // Fallen: Tabellen ohne Titel („Auf höheren Stufen“); `ptitle` ist die erste Zeile der Tabelle im Absatztext
  {
    page: 230, ptitle: 'Stufen 5–10', head: ['Stufen', 'Wuchtschaden', 'Rettungswurf-SG'], sweep: [230],
    rows: [['5–10', '22 (4W10)', '15'], ['11–16', '55 (10W10)', '17'], ['17–20', '99 (18W10)', '19']],
  },
  {
    page: 231, ptitle: 'Stufen', head: ['Stufen', 'Feuerschaden', 'Wirkungsbereich'], sweep: [231],
    rows: [['5–10', '22 (4W10)', '9 m (Kegel)'], ['11–16', '55 (10W10)', '18 m (Kegel)'], ['17–20', '99 (18W10)', '36 m (Kegel)']],
  },
  {
    page: 232, ptitle: 'Stufen Grubentiefe Schaden', head: ['Stufen', 'Grubentiefe', 'Schaden'], extra: ['9m'],
    rows: [
      ['5–10', '9 m', '13 (3W8) Stich plus 10 (3W6) Wucht'],
      ['11–16', '18 m', '36 (8W8) Stich plus 21 (6W6) Wucht'],
      ['17–20', '36 m', '57 (13W8) Stich plus 42 (12W6) Wucht'],
    ],
  },
  {
    page: 232, ptitle: 'Stufen 5–10 11–16 17–20', head: ['Stufen', 'Grubentiefe', 'Wuchtschaden'], extra: ['9m', 'Stufen 5–10 11–16 17–20'],
    rows: [['5–10', '9 m', '10 (3W6)'], ['11–16', '18 m', '21 (6W6)'], ['17–20', '36 m', '42 (12W6)']],
  },
  {
    page: 233, ptitle: 'Stufen 5–10', head: ['Stufen', 'Giftschaden', 'Rettungswurf-SG'], sweep: [233],
    rows: [['5–10', '11 (2W10)', '13'], ['11–16', '22 (4W10)', '15'], ['17–20', '55 (10W10)', '17']],
  },
  {
    page: 234, title: 'EP-Budget pro Charakter', head: ['Stufe der Gruppe', 'Niedrig', 'Mittel', 'Hoch'], sweep: [234], sweepAll: true,
    raw: '(\\d+) ([\\d.]+) ([\\d.]+) ([\\d.]+)', n: 20, skip: '——— Begegnungsschwierigkeit ———|Niedrig Mittel Hoch|Stufe der|Gruppe',
    extra: ['Stufe der ——— Begegnungsschwierigkeit ———'],
  },
  // ---------------------------------------------------------------- Magische Gegenstände (Regelteil)
  {
    page: 236, title: 'Kategorien magischer Gegenstände', pnth: 1, eat: false, head: ['Kategorie', 'Beispiele'],
    rows: [
      ['Ringe', 'Ring der Unsichtbarkeit'], ['Rüstung', 'Lederrüstung +1, Schild +1'], ['Schriftrollen', 'Zauberschriftrolle'],
      ['Stäbe', 'Stab des Schlagens'], ['Tränke', 'Heiltrank'], ['Waffen', 'Geschoss +1, Langschwert +1'],
      ['Wundersame Gegenstände', 'Nimmervoller Beutel, Stiefel der Elfen'], ['Zauberstäbe', 'Zauberstab der Feuerbälle'], ['Zepter', 'Unbewegliches Zepter'],
    ],
  },
  { page: 237, title: 'Mischbarkeit von Tränken', head: ['1W100', 'Ergebnis'], raw: '(\\d+(?:–\\d+)?) ([A-ZÄÖÜ].+)', cont: true, n: 8, tail: 8, skip: '1W100 Ergebnis' },
  {
    page: 238, title: 'Seltenheit und Wert magischer Gegenstände', head: ['Seltenheit', 'Wert*'], pairs: true, n: 3, skip: 'Seltenheit Wert\\* Seltenheit Wert\\*',
    raw: '(Gewöhnlich|Ungewöhnlich|Selten) ([\\d.]+ GM) (Sehr selten|Legendär|Artefakt) ([\\d.]+ GM|Unbezahlbar)', extra: ['Wert*'],
  },
  {
    page: 239, title: 'Werkzeug für magische Gegenstände', head: ['Gegenstandskategorie', 'Erforderliches Werkzeug'], extra: ['Gegenstands-', 'kategorie'],
    rows: [
      ['Ring', 'Juwelierwerkzeug'],
      ['Rüstung', 'Ledererwerkzeug, Schmiedewerkzeug oder Weberwerkzeug je nach Art der Rüstung, wie in den Werkzeugbeschreibungen vermerkt'],
      ['Schriftrolle', 'Kalligrafiewerkzeug'], ['Stab', 'Holzschnitzwerkzeug'], ['Trank', 'Alchemistenausrüstung oder Kräuterkundeausrüstung'],
      ['Waffe', 'Ledererwerkzeug, Schmiedewerkzeug oder Holzschnitzwerkzeug je nach Art der Waffe, wie in den Werkzeugbeschreibungen vermerkt'],
      ['Wundersamer Gegenstand', 'Tüftlerwerkzeug oder das erforderliche Werkzeug zum Herstellen des nichtmagischen Gegenstands, auf dem der magische Gegenstand basiert'],
      ['Zauberstab', 'Holzschnitzwerkzeug'], ['Zepter', 'Holzschnitzwerkzeug'],
    ],
  },
  {
    page: 240, title: 'Herstellen magischer Gegenstände: Dauer und Kosten', rtitle: 'Herstellen magischer Gegenstände:', head: ['Seltenheit des Gegenstands', 'Dauer*', 'Kosten*'],
    raw: '(Gewöhnlich|Ungewöhnlich|Selten|Sehr selten|Legendär) (\\d+ Tage) ([\\d.]+ GM)', n: 5, skip: 'Dauer und Kosten|Seltenheit des|Gegenstands Dauer\\* Kosten\\*', extra: ['Dauer*', 'Kosten*'],
  },
  {
    page: 240, title: 'Gesinnung intelligenter magischer Gegenstände', head: ['1W100', 'Gesinnung'],
    rows: [
      ['1–15', 'Rechtschaffen gut'], ['16–35', 'Neutral gut'], ['36–50', 'Chaotisch gut'], ['51–63', 'Rechtschaffen neutral'], ['64–73', 'Neutral'],
      ['74–85', 'Chaotisch neutral'], ['86–89', 'Rechtschaffen böse'], ['90–96', 'Neutral böse'], ['97–100', 'Chaotisch böse'],
    ],
  },
  {
    page: 241, title: 'Kommunikation intelligenter magischer Gegenstände', rtitle: 'Kommunikation intelligenter magischer', head: ['1W10', 'Kommunikation'],
    raw: '(\\d+(?:–\\d+)?) (Der .+)', cont: true, n: 3, tail: 3, skip: 'Gegenstände|1W10 Kommunikation',
  },
  { page: 241, title: 'Sinne intelligenter magischer Gegenstände', head: ['1W4', 'Sinne'], raw: '(\\d) (Gehör .+)', n: 4, skip: '1W4 Sinne' },
  {
    page: 241, title: 'Besondere Ziele intelligenter magischer Gegenstände', rtitle: 'Besondere Ziele intelligenter magischer', head: ['1W10', 'Besonderes Ziel'],
    raw: '(\\d+) ([A-ZÄÖÜ][A-Za-zäöüß-]+: .+)', cont: true, n: 10, tail: 2, skip: 'Gegenstände|1W10 Besonderes Ziel',
  },
  // ---------------------------------------------------------------- Monster (Regelteil)
  {
    page: 296, title: 'Trefferwürfel nach Größe', head: ['Monstergröße', 'Trefferwürfel', 'Durchschnittlich TP pro Würfel'], n: 6,
    raw: '(Winzig|Klein|Mittelgroß|Groß|Riesig|Gigantisch) (W\\d+) (\\d+½)', skip: 'Monstergröße Trefferwürfel|Durchschnittlich TP|pro Würfel',
  },
  {
    page: 298, title: 'Erfahrungspunkte nach Herausforderungsgrad', head: ['HG', 'EP'], pairs: true, n: 17, skip: 'HG EP HG EP',
    raw: '(\\d+(?:/\\d)?) (0 oder 10|[\\d.]+) (\\d+) ([\\d.]+)',
  },
  { page: 298, title: 'Übungsbonus nach Herausforderungsgrad', head: ['HG', 'ÜB'], pairs: true, n: 4, skip: 'HG ÜB HG ÜB', raw: '(\\d+–\\d+) (\\+\\d) (\\d+–\\d+) (\\+\\d)' },
  { page: 30, title: 'Requisiten', pnth: 1, rnth: 1, head: ['1W100', 'Requisite'], raw: '(\\d+) (.+)', cont: true, n: 100, skip: '1W100 Requisite', sweep: [30, 31, 32], sweepAll: true },
];
