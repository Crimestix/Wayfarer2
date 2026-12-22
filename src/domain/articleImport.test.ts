import { describe, expect, it } from 'vitest';
import { articleNodes, dropCommonFolder, planArticles, readArticle } from './articleImport';
import { newPage } from './pages';
import { buildTree } from './tree';
import type { DocNode, Page } from './types';

const ids = () => {
  let n = 0;
  return () => `n${++n}`;
};
const plan = (files: { name: string; text: string }[], pages: Page[] = []) =>
  planArticles(dropCommonFolder(files).map(readArticle), buildTree(pages), pages, 'world', ids(), 5);
const flat = (n: DocNode): string => (n.text ?? (n.type === 'pageLink' ? `<${String(n.attrs?.['id'])}:${String(n.attrs?.['label'])}>` : (n.content ?? []).map(flat).join('')));

describe('Artikel aus Markdown', () => {
  it('Titel aus der ersten Überschrift, Zweitnamen und Felder aus dem Vorspann', () => {
    const a = readArticle({ name: 'x/ort_1.md', text: '---\naliases: [Alt, Neu]\nregion: "Nord"\ntags:\n  - stadt\n  - hafen\ncssclass: wide\n---\n# Der Hafen\n\nText.' });
    expect(a).toMatchObject({ title: 'Der Hafen', aliases: ['Alt', 'Neu'], fields: [['region', 'Nord'], ['Tags', 'stadt, hafen']] });
    expect(a.body.join('\n').trim()).toBe('Text.');
    expect(readArticle({ name: 'Ein Ort.md', text: 'Nur Text' }).title).toBe('Ein Ort');
  });

  it('Bausteine: Kästen, Zitat, Code, Aufgaben, Linie, Überschriften', () => {
    const nodes = articleNodes(
      ['## Zwei', 'Text **fett** und `a*b*`.', '', '> [!warning] Achtung', '> Vorsicht', '', '> Zitat', '', '> [!secret]', '> Geheim', '', '```js', 'x = 1', '', 'y', '```', '- [ ] offen', '- [x] fertig', '  - drunter', '', '---', '', 'Unter', '---', '#### Vier'],
      () => null,
    );
    expect(nodes.map((n) => n.type)).toEqual(['heading', 'paragraph', 'callout', 'blockquote', 'secret', 'codeBlock', 'taskList', 'horizontalRule', 'heading', 'heading']);
    expect(nodes[2]!.attrs).toEqual({ kind: 'danger' });
    expect(flat(nodes[5]!)).toBe('x = 1\n\ny');
    expect(nodes[6]!.content!.map((n) => n.attrs!['checked'])).toEqual([false, true]);
    expect(nodes[9]!.attrs).toEqual({ level: 3 });
    expect(nodes[1]!.content).toContainEqual({ type: 'text', text: 'a*b*', marks: [{ type: 'code' }] });
  });

  it('Verweise finden Dateien und vorhandene Seiten, Unbekanntes bleibt als Text', () => {
    const old = newPage({ id: 'alt', parentId: null, order: 0, now: 1, title: 'Alte Seite' });
    const p = plan(
      [
        { name: 'A.md', text: 'Zu [[B|dem B]], [[B|ihr]], [B](./B.md#x), [[Alte Seite]], [[Fehlt]], [Netz](https://example.org/a_b_c).\n\n| a | b |\n|---|---|\n| [[B\\|zwei]] | ![[bild.png]] |' },
        { name: 'B.md', text: 'b' },
      ],
      [old],
    );
    const a = p.pages.find((x) => x.title === 'A')!;
    const b = p.idOf['B']!;
    expect(flat(a.content)).toBe(`Zu dem <${b}:B>, ihr (<${b}:B>), <${b}:B>, <alt:Alte Seite>, Fehlt, Netz.abzwei (<${b}:B>)[Bild: bild.png]`);
    expect(JSON.stringify(a.content)).toContain('"href":"https://example.org/a_b_c"');
    expect(p.missing).toEqual(['Fehlt']);
    expect(a.order).toBe(1);
  });

  it('Ordner werden Oberseiten; eine gleichnamige Datei ist die Ordnerseite', () => {
    const p = plan([
      { name: 'Welt/Orte/Taverne.md', text: 't' },
      { name: 'Welt/Orte/Hafen/Hafen.md', text: 'h' },
      { name: 'Welt/Orte/Hafen/Kai.md', text: 'k' },
      { name: 'Welt/Leute.md', text: 'l' },
      { name: 'Welt/Leute/Zoe.md', text: 'z' },
    ]);
    const title = (id: string | null) => p.pages.find((x) => x.id === id)?.title ?? null;
    expect(Object.fromEntries(p.pages.map((x) => [x.title, title(x.parentId)]))).toEqual({ Orte: null, Leute: null, Hafen: 'Orte', Taverne: 'Orte', Kai: 'Hafen', Zoe: 'Leute' });
    expect(new Set(p.pages.map((x) => x.id)).size).toBe(6);
  });
});
