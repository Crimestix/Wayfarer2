// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EN_HTML_BACKGROUND, EN_HTML_SPELLS, EN_HTML_SUBCLASS } from './__fixtures__/pasteSamples';
import { htmlPlainText, htmlToBlocks, htmlTreeFromDom } from './pasteHtml';
import type { PasteBlock, PasteHtmlNode, PasteInline } from './pasteTypes';

// Alle Texte erfunden (eigene Welt); nur der Aufbau ähnelt dem, was eine Regel-Webseite in die Zwischenablage legt.

const tree = (html: string): PasteHtmlNode => htmlTreeFromDom(new DOMParser().parseFromString(html, 'text/html').body);
const blocks = (html: string): PasteBlock[] => htmlToBlocks(tree(html)).blocks;
const text = (c: readonly PasteInline[]): string => c.map((x) => x.text).join('');
const p = (...c: PasteInline[]): PasteBlock => ({ type: 'p', c });

describe('htmlTreeFromDom (A1)', () => {
  it('lässt Kommentare, script, style, Bilder und Knöpfe weg, Tags klein, nur erlaubte Attribute', () => {
    const t = tree(
      '<!--StartFragment--><H1 id="x" data-foo="1">Grauwasser</H1><script>alert(1)</script><style>p{}</style>'
      + '<p style="font-weight:700" class="lead" onclick="x()">Y</p><img src="a.png"><button>Teilen</button>'
      + '<td colspan="2">z</td><!--EndFragment-->',
    );
    expect(t).toEqual({
      t: 'el', tag: 'body', attrs: {}, children: [
        { t: 'el', tag: 'h1', attrs: {}, children: [{ t: 'text', text: 'Grauwasser' }] },
        { t: 'el', tag: 'p', attrs: { style: 'font-weight:700', class: 'lead' }, children: [{ t: 'text', text: 'Y' }] },
        { t: 'text', text: 'z' }, // td außerhalb einer Tabelle wirft der Browser selbst weg
      ],
    });
  });

  it('nimmt auch ein ganzes Dokument (head fällt weg)', () => {
    const doc = new DOMParser().parseFromString('<html><head><title>T</title></head><body><p>a</p></body></html>', 'text/html');
    const t = htmlTreeFromDom(doc);
    expect(htmlPlainText(t).trim()).toBe('a');
  });

  it('löst Entitäten nicht doppelt auf (der Browser hat es schon getan)', () => {
    const t = tree('<p>Fisch &amp; Brot&nbsp;&lt;3</p>');
    expect(blocks('<p>Fisch &amp; Brot&nbsp;&lt;3</p>')).toEqual([p({ text: 'Fisch & Brot <3' })]);
    expect(htmlPlainText(t)).toContain('Fisch & Brot');
  });
});

describe('htmlToBlocks: Gliederung', () => {
  it('A2: Unterklasse mit Überschriften, kursiver Zeile und Zaubertabelle', () => {
    const b = blocks(EN_HTML_SUBCLASS);
    expect(b[0]).toEqual({ type: 'h', level: 1, c: [{ text: 'Path of the Ember Heart' }] });
    expect(b[1]).toEqual(p({ text: 'Barbarian Subclass', i: true }));
    const h3 = b.filter((x) => x.type === 'h' && x.level === 3).map((x) => (x.type === 'h' ? text(x.c) : ''));
    expect(h3).toEqual([
      'Level 3: Kindled Fury', 'Level 3: Ashen Tongue', 'Level 6: Hearthward', 'Level 10: Smoke Stride',
      'Level 14: Heart of the Pyre',
    ]);
    const table = b[b.length - 1];
    expect(table).toEqual({
      type: 'table',
      caption: 'Ember Heart Spells',
      head: [[{ text: 'Barbarian Level' }], [{ text: 'Spells' }]],
      rows: [
        [[{ text: '3' }], [{ text: 'Light, Burning Hands' }]],
        [[{ text: '5' }], [{ text: 'Heat Metal' }]],
      ],
    });
  });

  it('h1–h6 behalten ihre Ebene, leere Überschriften fallen weg', () => {
    expect(blocks('<h2>A</h2><h4> </h4><h6>B</h6>')).toEqual([
      { type: 'h', level: 2, c: [{ text: 'A' }] },
      { type: 'h', level: 6, c: [{ text: 'B' }] },
    ]);
  });

  it('div-Verschachtelung wie auf Regel-Webseiten: Text in div wird Absatz, innere div trennen', () => {
    const b = blocks(
      '<div class="page"><div class="content"><div class="block">Vor dem Tor<div>steht ein Wächter.</div>und schläft.</div>'
      + '<blockquote>Ein Zitat aus Varn.</blockquote></div></div>',
    );
    expect(b.map((x) => (x.type === 'p' ? text(x.c) : x.type))).toEqual([
      'Vor dem Tor', 'steht ein Wächter.', 'und schläft.', 'Ein Zitat aus Varn.',
    ]);
  });

  it('Spans ohne Bedeutung verschwinden, Text bleibt in einem Absatz', () => {
    expect(blocks('<p><span class="a">Der </span><span>Fährmann</span><span> wartet.</span></p>')).toEqual([
      p({ text: 'Der Fährmann wartet.' }),
    ]);
  });
});

describe('htmlToBlocks: Marken (A3)', () => {
  it('fett+kursiv zugleich, Rest schlicht', () => {
    const b = blocks(EN_HTML_SPELLS);
    const higher = b.find((x) => x.type === 'p' && text(x.c).startsWith('Using a Higher-Level'));
    expect(higher).toEqual(p(
      { text: 'Using a Higher-Level Spell Slot.', b: true, i: true },
      { text: ' The range increases by 30 feet for each spell slot level above 2.' },
    ));
  });

  it('Leerzeichen am Rand einer Marke wandern nach außen; Kopfzeile wie „Range:“ bleibt sauber fett', () => {
    expect(blocks('<p><strong>Range: </strong>Self</p>')).toEqual([p({ text: 'Range:', b: true }, { text: ' Self' })]);
    expect(blocks('<p>Ein <em> stiller </em>Pfad</p>')).toEqual([p({ text: 'Ein ' }, { text: 'stiller', i: true }, { text: ' Pfad' })]);
  });

  it('Marken über style, auch wieder aufgehoben (font-weight:normal)', () => {
    expect(blocks('<p><span style="font-style: italic">schief</span> und <span style="font-weight: 700">dick</span></p>')).toEqual([
      p({ text: 'schief', i: true }, { text: ' und ' }, { text: 'dick', b: true }),
    ]);
    expect(blocks('<b style="font-weight:normal"><p>Kein Fett</p></b>')).toEqual([p({ text: 'Kein Fett' })]);
    expect(blocks('<p><span style="font-weight:bold"><i>beides</i></span></p>')).toEqual([p({ text: 'beides', b: true, i: true })]);
  });

  it('Nachbarn mit gleichen Marken verschmelzen, auch über ein Leerzeichen hinweg', () => {
    expect(blocks('<p><strong>Kreatur</strong><strong>typ:</strong> Feenwesen</p>')).toEqual([
      p({ text: 'Kreaturtyp:', b: true }, { text: ' Feenwesen' }),
    ]);
    expect(blocks('<p><strong>Alte</strong> <strong>Brücke</strong></p>')).toEqual([p({ text: 'Alte Brücke', b: true })]);
  });

  it('keine doppelten Leerzeichen, nbsp wird Leerzeichen, Leerabsätze fallen weg', () => {
    expect(blocks('<p>  Viel\n\n   Raum&nbsp;&nbsp;hier  </p><p>&nbsp;</p><p>   </p><p>​</p>')).toEqual([
      p({ text: 'Viel Raum hier' }),
    ]);
  });
});

describe('htmlToBlocks: Zeilenumbrüche (A4)', () => {
  it('ein <br> wird ein Leerzeichen, zwei trennen Absätze', () => {
    expect(blocks('<p>a<br>b</p>')).toEqual([p({ text: 'a b' })]);
    expect(blocks('<p>a<br><br>b</p>')).toEqual([p({ text: 'a' }), p({ text: 'b' })]);
    expect(blocks('<p>a<br> \n <br>b</p>')).toEqual([p({ text: 'a' }), p({ text: 'b' })]);
    expect(blocks('<div>a<br><br><br>b</div>')).toEqual([p({ text: 'a' }), p({ text: 'b' })]);
  });
});

describe('htmlToBlocks: Listen', () => {
  it('ul und ol, verschachtelt, mit Marken', () => {
    expect(blocks('<ul><li><strong>Erstens.</strong> Der Kahn.</li><li>Zweitens<ol><li>innen</li></ol></li></ul>')).toEqual([
      {
        type: 'ul',
        items: [
          [p({ text: 'Erstens.', b: true }, { text: ' Der Kahn.' })],
          [p({ text: 'Zweitens' }), { type: 'ol', items: [[p({ text: 'innen' })]] }],
        ],
      },
    ]);
  });

  it('leere Punkte fallen weg, Absätze im Punkt bleiben Absätze', () => {
    expect(blocks('<ol><li></li><li><p>eins</p><p>zwei</p></li></ol>')).toEqual([
      { type: 'ol', items: [[p({ text: 'eins' }), p({ text: 'zwei' })]] },
    ]);
  });
});

describe('htmlToBlocks: Tabellen', () => {
  it('A5: colspan wird aufgefüllt, alle Zeilen gleich breit', () => {
    const b = blocks(
      '<table><tr><th>Stufe</th><th>Glanz</th><th>Funken</th></tr><tr><td colspan="2">1–4</td><td>2</td></tr>'
      + '<tr><td>5</td></tr></table>',
    );
    expect(b).toEqual([{
      type: 'table',
      head: [[{ text: 'Stufe' }], [{ text: 'Glanz' }], [{ text: 'Funken' }]],
      rows: [[[{ text: '1–4' }], [], [{ text: '2' }]], [[{ text: '5' }], [], []]],
    }]);
  });

  it('rowspan füllt die Zeilen darunter mit leeren Zellen', () => {
    const b = blocks('<table><tbody><tr><td rowspan="2">A</td><td>1</td></tr><tr><td>2</td></tr></tbody></table>');
    expect(b).toEqual([{
      type: 'table', head: null, rows: [[[{ text: 'A' }], [{ text: '1' }]], [[], [{ text: '2' }]]],
    }]);
  });

  it('fetter Absatz direkt davor, der auf „Zauber“ endet, wird Beschriftung', () => {
    const b = blocks('<p><strong>Zauber des Glutherzens</strong></p><table><tr><td>3</td><td>Licht</td></tr></table>');
    expect(b).toEqual([{ type: 'table', caption: 'Zauber des Glutherzens', head: null, rows: [[[{ text: '3' }], [{ text: 'Licht' }]]] }]);
  });

  it('ein anderer fetter Absatz bleibt Absatz', () => {
    const b = blocks('<p><strong>Achtung</strong></p><table><tr><td>3</td></tr></table>');
    expect(b[0]).toEqual(p({ text: 'Achtung', b: true }));
    expect(b[1]?.type).toBe('table');
  });

  it('Zellen mit Absätzen und Marken; leere Tabellen fallen weg', () => {
    const b = blocks('<table><tr><td><p>eins</p><p><em>zwei</em></p></td></tr></table><table><tr><td> </td></tr></table>');
    expect(b).toEqual([{ type: 'table', head: null, rows: [[[{ text: 'eins ' }, { text: 'zwei', i: true }]]] }]);
  });
});

describe('htmlToBlocks: Links und Fußnoten', () => {
  it('Links: nur der Text bleibt; Fußnoten-Verweise fallen weg', () => {
    expect(blocks('<p>Siehe <a href="/x">Nebelfähre</a><sup><a href="#fn1">1</a></sup> und <a>Varn</a>.<sup>[2]</sup></p>')).toEqual([
      p({ text: 'Siehe Nebelfähre und Varn.' }),
    ]);
  });

  it('hochgestellter Text ohne Fußnote bleibt („1st“)', () => {
    expect(blocks('<p>1<sup>st</sup> level</p>')).toEqual([p({ text: '1st level' })]);
  });

  it('Hintergrund mit kursiver Wahl in der Ausrüstungszeile', () => {
    const b = blocks(EN_HTML_BACKGROUND);
    const equipment = b.find((x) => x.type === 'p' && text(x.c).startsWith('Equipment'));
    expect(equipment).toEqual(p(
      { text: 'Equipment:', b: true },
      { text: ' ' },
      { text: 'Choose A or B:', i: true },
      { text: " (A) Tinker's Tools, Lamp, 2 flasks of Oil, Traveler's Clothes, 9 GP; or (B) 50 GP" },
    ));
  });
});

describe('htmlToBlocks: Bäume von Hand (ohne DOM)', () => {
  it('arbeitet auf dem schlichten Baum', () => {
    const t: PasteHtmlNode = {
      t: 'el', tag: 'body', attrs: {}, children: [
        { t: 'el', tag: 'h3', attrs: {}, children: [{ t: 'text', text: ' Stufe 6:  Herdwacht ' }] },
        { t: 'text', text: 'loser Text' },
      ],
    };
    expect(htmlToBlocks(t)).toEqual({
      blocks: [{ type: 'h', level: 3, c: [{ text: 'Stufe 6: Herdwacht' }] }, p({ text: 'loser Text' })],
      hints: [],
    });
  });

  it('leerer Baum → keine Bausteine', () => {
    expect(htmlToBlocks({ t: 'el', tag: 'body', attrs: {}, children: [] })).toEqual({ blocks: [], hints: [] });
  });
});

describe('Funde der Prüfung', () => {
  it('unsichtbare Elemente (hidden, aria-hidden, display:none, visibility:hidden) fallen samt Inhalt weg', () => {
    const b = blocks(
      '<p>Der Fährmann wartet.<span style="display: none">Werbung für Fähren</span></p><div hidden>Menü</div>'
      + '<p><span aria-hidden="true">★</span>Er singt.<span style="visibility:hidden">Tooltip</span></p>',
    );
    expect(b).toEqual([p({ text: 'Der Fährmann wartet.' }), p({ text: 'Er singt.' })]);
  });

  it('ein einzelnes <br> vor einem fetten „Etikett:“ trennt die Kopfzeilen eines Zaubers', () => {
    const b = blocks('<p><em>Evocation Cantrip (Druid)</em><br><strong>Casting Time:</strong> Action<br><strong>Range</strong>: 60 feet<br>and more</p>');
    expect(b.map((x) => (x.type === 'p' ? text(x.c) : x.type))).toEqual(['Evocation Cantrip (Druid)', 'Casting Time: Action', 'Range: 60 feet and more']);
  });
});
