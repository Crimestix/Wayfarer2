// @vitest-environment jsdom
import { msLimit } from '../domain/testLimit';
import { Editor, getSchema, type JSONContent } from '@tiptap/core';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, it } from 'vitest';
import { findFieldSets } from '../domain/stats';
import { buildTree } from '../domain/tree';
import { searchPages } from '../domain/search';
import { SRD_CATEGORIES, type SrdStructure } from '../domain/srdFormat';
import { canonical, planSrdImport, untouchedSinceImport, type SrdSnapshot } from '../domain/srdImport';
import type { Page } from '../domain/types';
import { Column, Columns, Smart } from './Blocks';
import { TextAlignment } from './format';
import { Callout, PageLink, Secret } from './nodes';
import { Statblock } from './Statblock';
import { STATBLOCK } from '../domain/statblock';

// Der echte Datenstand (öffentliches SRD 5.2.1, CC-BY-4.0) – keine Kampagnendaten.
const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => Object.entries(files).find(([path]) => path.endsWith(`/${name}.json`))?.[1];
const structure = byName('structure') as SrdStructure;
const snapshot: SrdSnapshot = {};
for (const c of SRD_CATEGORIES) {
  const f = byName(c);
  if (f) (snapshot as Record<string, unknown>)[c] = f;
}

// Dieselben Bausteine wie der Editor (ohne Menüs und Kürzel, die den Inhalt nicht berühren).
const extensions = [
  StarterKit.configure({ link: { openOnClick: false, autolink: true }, heading: { levels: [1, 2, 3] } }),
  TaskList, TaskItem.configure({ nested: true }), TableKit.configure({ table: { resizable: true } }),
  Details.configure({ persist: true }), DetailsSummary, DetailsContent, Secret, Callout, Columns, Column, Smart, PageLink, TextAlignment, Statblock,
];

const t0 = performance.now();
const plan = planSrdImport(snapshot, structure, [], [], 1);
const planMs = performance.now() - t0;

// Ganzer Datenstand (1700 Seiten): auf langsamen Rechnern (Mac-Bau bei GitHub) mehr Zeit lassen.
describe('Übernahme des echten Datenstands', { timeout: 60_000 }, () => {
  it('alle Seiten, alle Verweise aufgelöst, in vertretbarer Zeit', () => {
    const pages = plan.pages;
    expect(pages.length).toBeGreaterThan(1600);
    expect(plan.report.unresolved).toBe(0);
    expect(plan.report.counts.new).toBe(pages.length);
    expect(new Set(pages.map((p) => p.id)).size).toBe(pages.length);
    const ids = new Set(pages.map((p) => p.id));
    for (const p of pages) if (p.parentId !== null) expect(ids.has(p.parentId), p.id).toBe(true);
    // Messung (Node, ohne Ablage): Planen, Baum, Feldlisten, Suche, zweiter Durchgang.
    // Median aus fünf Läufen.
    const time = (fn: () => unknown) => {
      const runs: number[] = [];
      for (let i = 0; i < 5; i++) {
        const s = performance.now();
        fn();
        runs.push(performance.now() - s);
      }
      return Math.round(runs.sort((a, b) => a - b)[2] ?? 0);
    };
    const tree = time(() => buildTree(pages));
    const sets = time(() => findFieldSets(pages));
    // Nach einem Tastendruck: eine Seite ist neu, alle anderen sind dieselben Objekte.
    const typed = () => pages.map((p, i) => (i === 5 ? { ...p, content: { ...p.content } } : p));
    const setsTyped = time(() => findFieldSets(typed()));
    const treeTyped = time(() => buildTree(typed()));
    const searchTyped = time(() => searchPages(typed(), 'zerfetzen'));
    const search = time(() => searchPages(pages, 'Eulenbär'));
    const searchText = time(() => searchPages(pages, 'zerfetzen'));
    const again = time(() => planSrdImport(snapshot, structure, pages, plan.imported, 2));
    const bytes = JSON.stringify(pages).length;
    console.info(
      `SRD-Übernahme: ${pages.length} Seiten, ${(bytes / 1e6).toFixed(1)} MB; planen ${Math.round(planMs)} ms, erneut planen ${again} ms, ` +
        `Baum ${tree} ms, Feldlisten ${sets} ms, Suche Titel ${search} ms, Suche Text ${searchText} ms; ` +
        `nach einem Tastendruck: Feldlisten ${setsTyped} ms, Baum ${treeTyped} ms, Suche ${searchTyped} ms`,
    );
    expect(planMs).toBeLessThan(msLimit(5000));
  });

  it('zweite Übernahme ändert nichts', () => {
    const again = planSrdImport(snapshot, structure, plan.pages, plan.imported, 2);
    expect(again.pages).toEqual([]);
    expect(again.report.counts.same).toBe(plan.pages.length);
  });

  it('jede Seite ist gültig im Schema des Editors und kommt unverändert wieder heraus', () => {
    const schema = getSchema(extensions);
    for (const p of plan.pages) {
      const node = schema.nodeFromJSON(p.content);
      expect(() => node.check(), p.id).not.toThrow();
      expect(canonical(node.toJSON()), p.id).toBe(canonical(p.content));
    }
  });

  it('keine Seite hat zwei Verweiszeilen mit derselben Bezeichnung (Waffen: Eigenschaften, Meisterschaft)', () => {
    for (const p of plan.pages) {
      const labels = (p.content.content ?? []).flatMap((n) => {
        const first = n.type === 'paragraph' ? n.content?.[0] : undefined;
        const next = n.type === 'paragraph' ? n.content?.[1] : undefined;
        const bold = first?.marks?.some((m) => m.type === 'bold') && next?.type === 'pageLink';
        return bold && typeof first?.text === 'string' ? [first.text] : [];
      });
      expect(labels.length, `${p.id}: ${labels.join(' | ')}`).toBe(new Set(labels).size);
    }
    const sword = plan.pages.find((p) => p.title === 'Langschwert');
    expect(JSON.stringify(sword?.content).split('Meisterschaft:').length - 1).toBe(1);
  });

  it('im echten Editor geöffnet bleibt die Prüfsumme gleich', () => {
    const editor = new Editor({ extensions });
    // Von jeder Sorte etwas: Wesen, Zauber, Klassen (mit Stufen), Gegenstände, Regeln mit Tabellen, Vorlagen.
    const creatures = ['aboleth', 'owlbear', 'adult-red-dragon', 'lich', 'vampire', 'sphinx-of-valor', 'mage'].map((s) => `srd521-creatures-${s}`);
    const sample = plan.pages.filter(
      (_, i) => i % 7 === 0 || _.isTemplate || _.id.startsWith('srd521-classes-') || _.id === 'srd521-page-field-sets' || creatures.includes(_.id),
    );
    expect(sample.filter((p) => creatures.includes(p.id))).toHaveLength(creatures.length);
    for (const p of sample) {
      editor.commands.setContent(p.content as JSONContent, { emitUpdate: false });
      const opened: Page = { ...p, content: editor.getJSON() as Page['content'] };
      if (!untouchedSinceImport(opened)) {
        const a = canonical(p.content), b = canonical(opened.content);
        let i = 0;
        while (a[i] === b[i]) i++;
        console.log('DIFF', p.id, '\n', a.slice(i - 300, i + 200), '\n----\n', b.slice(i - 300, i + 200));
      }
      expect(untouchedSinceImport(opened), p.id).toBe(true);
    }
    editor.destroy();
  });

  it('Wesen stehen im Wertekasten; Verweise auf Zustände und Zauber darin sind aufgelöst', () => {
    const creatures = plan.pages.filter((p) => p.origin?.id.startsWith('srd-5.2.1:creatures:'));
    expect(creatures).toHaveLength(330);
    const ids = new Set(plan.pages.map((p) => p.id));
    let inFrame = 0;
    for (const p of creatures) {
      const top = p.content.content ?? [];
      expect(top[0]?.type, p.id).toBe(STATBLOCK);
      // Keine alten Abschnitte außerhalb des Kastens.
      expect(top.slice(1).some((n) => n.type === 'heading'), p.id).toBe(false);
      const visit = (n: { type?: string; attrs?: Record<string, unknown>; content?: unknown[] }) => {
        if (n.type === 'pageLink') {
          inFrame++;
          expect(ids.has(String(n.attrs?.['id'])), `${p.id} → ${String(n.attrs?.['id'])}`).toBe(true);
        }
        (n.content as (typeof n)[] | undefined)?.forEach(visit);
      };
      visit(top[0]!);
    }
    expect(inFrame).toBeGreaterThan(300);
    const lich = plan.pages.find((p) => p.id === 'srd521-creatures-lich');
    const heads = (lich?.content.content?.[0]?.content ?? []).filter((n) => n.type === 'heading').map((n) => n.content?.[0]?.text);
    expect(heads).toEqual(['Merkmale', 'Aktionen', 'Reaktionen', 'Legendäre Aktionen']);
  });
});
