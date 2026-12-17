import { describe, expect, it } from 'vitest';
import { pasteEntries } from './pasteEntries';
import { markdownInline, markdownPlainText, markdownToBlocks } from './pasteMarkdown';
import { pasteParseMarkdown } from './pasteParse';
import { inferRules } from './pasteRules';

const text = (c: { text: string }[]) => c.map((x) => x.text).join('');

describe('markdownInline', () => {
  it('liest fett, kursiv, beides und Links als Text', () => {
    expect(markdownInline('**Range:** 60 feet')).toEqual([{ text: 'Range:', b: true }, { text: ' 60 feet' }]);
    expect(markdownInline('*Level 2 Evocation (Wizard)*')).toEqual([{ text: 'Level 2 Evocation (Wizard)', i: true }]);
    expect(markdownInline('***Ember Sight.*** You see')).toEqual([{ text: 'Ember Sight.', b: true, i: true }, { text: ' You see' }]);
    expect(text(markdownInline('Siehe [[Glimmerpfeil|den Pfeil]] und [[Nebelsiegel]] oder [Hafen](https://example.invalid/a_b).'))).toBe(
      'Siehe den Pfeil und Nebelsiegel oder Hafen.',
    );
  });

  it('lässt einzelne Sternchen und Unterstriche im Wort stehen', () => {
    expect(text(markdownInline('2 * 3 = 6 und snake_case_name'))).toBe('2 * 3 = 6 und snake_case_name');
    expect(markdownInline('__fett__')).toEqual([{ text: 'fett', b: true }]);
  });
});

describe('markdownToBlocks', () => {
  it('Kommentare (%%…%%, <!-- -->) landen nie im Text, auch über mehrere Zeilen; ein Hinweis nennt sie', () => {
    const md = [
      '# Glimmerbolt',
      'A small bolt flies. %%Spielleiter: nur im Turm erlaubt%% It glows.',
      '',
      '%%',
      'Ganz geheim: der Bolzen ist verflucht.',
      '%%',
      '',
      'Second <!-- noch prüfen',
      'zweite Zeile --> paragraph.',
      '',
      '```',
      'Code mit %% bleibt',
      '```',
    ].join('\n');
    const r = markdownToBlocks(md);
    const all = markdownPlainText(r.blocks);
    expect(all).not.toMatch(/Spielleiter|geheim|prüfen|zweite Zeile/);
    expect(r.blocks.filter((b) => b.type === 'p').map((b) => (b.type === 'p' ? text(b.c) : ''))).toEqual(['A small bolt flies. It glows.', 'Second paragraph.', 'Code mit %% bleibt']);
    expect(r.hints.filter((h) => h.code === 'comment-dropped')).toHaveLength(1);
    expect(r.hints.find((h) => h.code === 'comment-dropped')?.text).toContain('3 Kommentare');
    // Nicht geschlossen: wie in Obsidian bis zum Ende verborgen.
    expect(markdownPlainText(markdownToBlocks('Sichtbar.\n\n%% offen\nnoch mehr').blocks)).toBe('Sichtbar.');
    // Ohne Kommentar: kein Hinweis.
    expect(markdownToBlocks('Nur Text.').hints.some((h) => h.code === 'comment-dropped')).toBe(false);
  });

  it('liest Vorspann (aliases, tags) und lässt ihn aus dem Text', () => {
    const r = markdownToBlocks('---\naliases:\n  - Glimmer Dart\n  - "Funkenpfeil"\ntags: [zauber, eigen]\nquelle: Heft\n---\n# Glimmerpfeil\nText.');
    expect(r.meta).toEqual({ aliases: ['Glimmer Dart', 'Funkenpfeil'], tags: ['zauber', 'eigen'] });
    expect(r.blocks.map((b) => b.type)).toEqual(['h', 'p']);
  });

  it('Überschriften, Zeilen mit fettem Etikett als eigene Absätze, umbrochene Zeilen zusammen', () => {
    const r = markdownToBlocks('# Titel\n**Casting Time:** Action\n**Range:** 60 feet\n\nEin langer Satz, der hier\numbrochen ist.\n');
    expect(r.blocks.map((b) => (b.type === 'h' || b.type === 'p' ? text(b.c) : b.type))).toEqual([
      'Titel', 'Casting Time: Action', 'Range: 60 feet', 'Ein langer Satz, der hier umbrochen ist.',
    ]);
  });

  it('Pipe-Tabelle mit Kopf, Liste, Zitat und Obsidian-Kasten', () => {
    const md = [
      '| Level | Feature |', '|---|:--:|', '| 3rd | Ember Path |', '| 6th | Smoke Stride \\| Ash |',
      '', '- eins', '- zwei', '  - zwei a', '', '> [!note] Merke', '> Das ist wichtig.',
    ].join('\n');
    const r = markdownToBlocks(md);
    const table = r.blocks[0];
    expect(table?.type).toBe('table');
    if (table?.type !== 'table') throw new Error('keine Tabelle');
    expect(table.head?.map(text)).toEqual(['Level', 'Feature']);
    expect(table.rows.map((row) => row.map(text))).toEqual([['3rd', 'Ember Path'], ['6th', 'Smoke Stride | Ash']]);
    const list = r.blocks[1];
    expect(list?.type).toBe('ul');
    if (list?.type !== 'ul') throw new Error('keine Liste');
    expect(list.items.length).toBe(2);
    expect(list.items[1]?.[1]?.type).toBe('ul');
    expect(r.blocks.slice(2).map((b) => (b.type === 'p' ? text(b.c) : b.type))).toEqual(['Merke', 'Das ist wichtig.']);
  });

  it('Codeblock bleibt als Text mit Hinweis, Bilder fallen weg, kein Text geht verloren', () => {
    const md = '# Wesen\n![[bild.png]]\n```statblock\nname: Probewesen\nac: 13\n```\nSchluss.';
    const r = markdownToBlocks(md);
    expect(markdownPlainText(r.blocks)).toBe('Wesen\nname: Probewesen\nac: 13\nSchluss.');
    expect(r.hints.map((h) => h.code)).toEqual(['table-unsure']);
  });
});

describe('pasteParseMarkdown → pasteEntries → inferRules', () => {
  it('erkennt einen erfundenen Zauber mit Grad und Kopfzeilen', () => {
    const md = [
      '# Glimmerpfeil', '*Level 2 Evocation (Wizard, Sorcerer)*', '', '**Casting Time:** Action', '**Range:** 90 feet',
      '**Components:** V, S', '**Duration:** Concentration, up to 1 minute', '',
      'A dart of pale light streaks toward a creature you can see within range.', '',
      '**_Using a Higher-Level Spell Slot._** The damage increases by 1d6 for each spell slot level above 2.',
    ].join('\n');
    const { doc } = pasteParseMarkdown(md);
    expect(doc.source).toBe('markdown');
    expect(doc.lang).toBe('en');
    const [e, ...rest] = pasteEntries(doc);
    expect(rest).toEqual([]);
    expect([e?.kind, e?.title]).toEqual(['spell', 'Glimmerpfeil']);
    const inf = inferRules(e!, []);
    const v = Object.fromEntries(inf.values.map((x) => [x.key, x.value]));
    expect(v['spell-level']).toBe(2);
    expect(v['concentration']).toBe('Ja');
    expect(inf.spell?.classes).toEqual(['Wizard', 'Sorcerer']);
    expect(inf.spell?.higherAt).not.toBeNull();
  });

  it('Stufentabelle einer erfundenen Unterklasse bleibt Tabelle mit Kopf', () => {
    const md = '# Path of the Probe\n*Barbarian Subclass*\n\n| Level | Feature |\n|---|---|\n| 3 | Probe Fury |\n\n## Level 3: Probe Fury\nYou can rage harder.';
    const entries = pasteEntries(pasteParseMarkdown(md).doc);
    expect(entries.map((e) => [e.kind, e.title])).toEqual([['subclass', 'Path of the Probe']]);
    expect(entries[0]?.blocks.some((b) => b.type === 'table')).toBe(true);
  });
});
