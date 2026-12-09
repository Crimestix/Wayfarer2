// @vitest-environment jsdom
import { getSchema } from '@tiptap/core';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, it } from 'vitest';
import type { Page } from '../domain/types';
import { Callout, PageLink, Secret } from '../editor/nodes';
import { applyImageFiles, collectImageUrls, convertLkExport, lkIcon, parseLkExport } from './legendkeeper';

// Erfundene Welt – Aufbau wie eine echte LegendKeeper-Sicherung.
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const p = (text: string, marks?: unknown[]) => ({ type: 'paragraph', content: [{ type: 'text', text, marks }] });
const IMG = 'https://assets.legendkeeper.com/bild-1.png';
const BANNER = 'https://assets.legendkeeper.com/banner-1.png';

const raw = {
  version: 1,
  resources: [
    {
      id: 'b', name: 'Zweite', parentId: null, pos: 'V', iconGlyph: 'fas fa-user', isHidden: false, tags: ['Ort'],
      banner: { enabled: true, url: BANNER, yPosition: 30 },
      properties: [
        { type: 'TEXT_FIELD', title: 'ROLLE', pos: 'b', data: { fragment: doc(p('Wächter')) } },
        { type: 'IMAGE', title: 'IMAGE', pos: 'a', data: { url: IMG } },
        { type: 'TEXT_FIELD', title: 'TEXT', pos: 'c', data: { fragment: doc({ type: 'paragraph' }) } },
        { type: 'TAGS', title: 'TAGS', pos: 'd' },
        { type: 'RESOURCE_LINK', title: 'Herkunft', pos: 'e', data: { items: [{ resourceId: 'a' }] } },
      ],
      documents: [
        { name: 'Karte', type: 'map', pos: 'a', isFirst: false, content: null },
        { name: 'Geheim', type: 'page', pos: 'c', isFirst: false, isHidden: true, content: doc(p('Nur für mich')) },
        {
          name: 'Haupt', type: 'page', pos: 'b', isFirst: true, isHidden: false,
          content: doc(
            {
              type: 'infoboxPm', attrs: { extensionKey: 'block-infobox' },
              content: [{ type: 'infoboxPmRow', attrs: { value: { type: 'KEY_VALUE', data: { rows: [{ key: 'Alter', value: doc(p('40')) }] } } } }],
            },
            { type: 'heading', attrs: { level: 5 }, content: [{ type: 'text', text: 'Kopf' }] },
            { type: 'paragraph', content: [
              { type: 'text', text: 'Siehe ' , marks: [{ type: 'strong' }, { type: 'textStyle', attrs: { color: 'red' } }] },
              { type: 'mention', attrs: { id: 'a', text: 'Erste' } },
              { type: 'mention', attrs: { id: 'weg', text: 'Fehlt' } },
            ] },
            { type: 'bulletList', content: [{ type: 'listItem', content: [] }, { type: 'listItem', content: [p('Punkt')] }] },
            { type: 'panel', attrs: { panelType: 'warning' }, content: [p('Achtung')] },
            { type: 'bodiedExtension', attrs: { extensionKey: 'block-secret' }, content: [p('Verborgen')] },
            { type: 'extension', attrs: { extensionKey: 'block-image', parameters: { url: IMG } } },
            { type: 'extension', attrs: { extensionKey: 'block-subpage-index', parameters: {} } },
            { type: 'extension', attrs: { extensionKey: 'block-meter', parameters: { mode: 'bar', items: [{ name: 'Kraft', current: 9, max: 6 }] } } },
            { type: 'rule' },
            { type: 'table', content: [{ type: 'tableRow', content: [
              { type: 'tableHeader', attrs: { colspan: 1, rowspan: 1, colwidth: [120] }, content: [p('A')] },
              { type: 'tableCell', attrs: {}, content: [] },
            ] }] },
            { type: 'mediaSingle', content: [{ type: 'media', attrs: { url: IMG } }] },
            { type: 'codeBlock', content: [{ type: 'text', text: 'x  y' }] },
          ),
        },
      ],
    },
    {
      id: 'a', name: 'Erste', parentId: null, pos: 'Q', iconGlyph: 'dragon', isHidden: false, tags: [],
      banner: { enabled: false, url: '' }, properties: [], documents: [{ name: 'Main', type: 'page', pos: 'a', isFirst: true, content: doc() }],
    },
    { id: 'c', name: 'Kind', parentId: 'a', pos: 'a', iconGlyph: 'nichts', isHidden: true, tags: [], properties: [], documents: [] },
    { id: 't', name: 'Vorlage', parentId: 'templates', pos: 'a', iconGlyph: '', isHidden: false, tags: [], properties: [], documents: [] },
    { id: 't2', name: 'Unter-Vorlage', parentId: 't', pos: 'a', iconGlyph: '', isHidden: false, tags: [], properties: [], documents: [] },
    { id: 'd', name: 'Waise', parentId: 'gibt-es-nicht', pos: 'a', iconGlyph: '', isHidden: false, tags: [], properties: [], documents: [] },
  ],
};

let n = 0;
const result = convertLkExport(parseLkExport(raw), { now: 1, makeId: () => `id${++n}` });
const byId = (id: string): Page => {
  const page = result.pages.find((x) => x.id === id);
  if (!page) throw new Error(id);
  return page;
};

describe('LegendKeeper-Übernahme', () => {
  it('erkennt fremde Dateien', () => {
    expect(() => parseLkExport({ foo: 1 })).toThrow();
  });

  it('übernimmt Baum, Reihenfolge, Symbole und Verbergen', () => {
    expect(byId('a').order).toBeLessThan(byId('b').order);
    expect(byId('c').parentId).toBe('a');
    expect(byId('c').hidden).toBe(true);
    expect(byId('d').parentId).toBeNull();
    expect(byId('b').icon).toBe('user');
    expect(lkIcon('nichts')).toBe('file');
    expect(byId('t')).toMatchObject({ isTemplate: true, parentId: null });
    expect(byId('t2')).toMatchObject({ isTemplate: true, parentId: 't' });
    expect(byId('a').isTemplate).toBe(false);
  });

  it('wandelt den Text in gültige Wayfarer-Knoten um', () => {
    const schema = getSchema([
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }), TaskList, TaskItem, TableKit, Details, DetailsSummary, DetailsContent,
      Secret, Callout, PageLink, Image.extend({ addAttributes() { return { ...this.parent?.(), file: { default: null } }; } }),
    ]);
    for (const page of result.pages) expect(() => schema.nodeFromJSON(page.content).check()).not.toThrow();

    const content = byId('b').content.content ?? [];
    const types = content.map((x) => x.type);
    expect(types).toEqual([
      'heading', 'paragraph', 'bulletList', 'callout', 'secret', 'image', 'horizontalRule', 'table', 'image', 'codeBlock',
    ]);
    expect(content[0]?.attrs).toEqual({ level: 3 });
    const links = content[1]?.content ?? [];
    expect(links[0]?.marks).toEqual([{ type: 'bold' }]);
    expect(links[1]?.attrs).toEqual({ id: 'a', label: 'Erste' });
    expect(links[2]?.attrs).toEqual({ id: null, label: 'Fehlt' });
    expect(content[3]?.attrs).toEqual({ kind: 'danger' });
    // Weiterer, verborgener Reiter: eigener Reiter, Inhalt im Geheimnis.
    const tabs = byId('b').tabs;
    expect(tabs.map((t) => t.name)).toEqual(['Geheim']);
    expect(tabs[0]?.content.content?.[0]?.type).toBe('secret');
    for (const t of tabs) expect(() => schema.nodeFromJSON(t.content).check()).not.toThrow();
  });

  it('baut die Seitenleiste aus Infokasten, Meter und Eigenschaften', () => {
    const blocks = byId('b').blocks;
    expect(blocks.map((b) => b.kind)).toEqual(['fields', 'meter', 'image', 'fields']);
    const [info, meter, , props] = blocks;
    expect(info?.kind === 'fields' && info.rows.map((r) => [r.name, r.value])).toEqual([['Alter', '40']]);
    expect(meter?.kind === 'meter' && [meter.label, meter.value, meter.max]).toEqual(['Kraft', 6, 6]);
    expect(props?.kind === 'fields' && props.rows.map((r) => [r.name, r.value])).toEqual([
      ['Rolle', 'Wächter'], ['Schlagwörter', 'Ort'], ['Herkunft', 'Erste'],
    ]);
  });

  it('meldet übersprungene Karten', () => {
    expect(result.report.skippedTabs).toEqual([{ page: 'Zweite', tab: 'Karte', kind: 'map' }]);
  });

  it('setzt heruntergeladene Bilder ein', () => {
    expect(collectImageUrls(result.pages).sort()).toEqual([BANNER, IMG]);
    const done = applyImageFiles(result.pages, new Map([[IMG, 'x.webp']]));
    const page = done.find((x) => x.id === 'b');
    expect(page?.banner).toBeNull(); // Banner nicht geladen
    expect(page?.blocks.find((b) => b.kind === 'image')).toMatchObject({ file: 'x.webp' });
    const img = page?.content.content?.find((x) => x.type === 'image');
    expect(img?.attrs).toMatchObject({ file: 'x.webp', src: null });
    expect(collectImageUrls(done)).toEqual([]);
  });
});
