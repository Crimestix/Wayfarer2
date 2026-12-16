import { describe, expect, it } from 'vitest';
import { P, type CharDoc, type Entry, type Json } from './charDoc';
import { characterBlock, commitLocalEntries, newCharPage } from './charPage';
import {
  charImageBlockId,
  charPages,
  dropFromOutbox,
  freshOffers,
  knownRevs,
  missingCharImages,
  nextRootOrder,
  ownCharBlock,
  ownerName,
  pathLabel,
  pendingPushes,
  splitEntries,
  unsecuredChars,
  valueText,
  withCharImage,
  withLost,
} from './charLink';
import { newPage } from './pages';
import type { FieldSet, StatField } from './stats';
import type { Page } from './types';

const en = (v: Json, at: number, by = 'g1'): Entry => ({ v, s: { at, n: 0, by } });
const FIELDS: StatField[] = [
  { id: 'lvl', name: 'Stufe', type: 'number' },
  { id: 'str', name: 'Stä', type: 'number' },
];
const SET: FieldSet = { ref: { page: 'regeln', key: 'srd521-fs-character' }, title: 'Spielerfigur', pageTitle: 'Regeln', inRules: true, fields: FIELDS };
const doc = (id: string, rev: number, e: Record<string, Entry> = {}): CharDoc => ({ id, owner: 'sp1', rev, e: { name: en(`Figur ${id}`, 1), ...e } });
const make = (id: string, rev = 1): Page => newCharPage({ doc: doc(id, rev), ownerName: 'Ilka', sets: [SET], order: 0, now: 1 });

describe('Figuren der Kampagne', () => {
  it('zählt nur den Baustein auf der eigenen Seite', () => {
    const own = make('a', 3);
    const copy: Page = { ...own, id: 'irgendwo' };
    expect(ownCharBlock(own)?.char.id).toBe('a');
    expect(ownCharBlock(copy)).toBeUndefined();
    expect(charPages([own, copy]).map((c) => c.page.id)).toEqual(['pc-a']);
    expect(knownRevs([own, copy, make('b', 7)])).toEqual({ a: 3, b: 7 });
  });

  it('meldet ungesicherte Figuren: beim Dienst neuer oder in Weltwerk unbekannt', () => {
    const pages = [make('a', 3), make('b', 7)];
    expect(unsecuredChars({ a: 3, b: 5 }, pages)).toEqual([]);
    expect(unsecuredChars({ a: 4, b: 7, c: 1 }, pages)).toEqual(['a', 'c']);
  });

  it('legt beim Dienst Verdrängtes in den Verlauf, ohne Werte zu ändern', () => {
    const page = make('a', 3);
    const lost = [{ path: 'v/str', v: 12, s: { at: 4, n: 0, by: 'g1' }, replacedAt: 9 }];
    const next = withLost(page, lost);
    expect(characterBlock(next)?.history).toEqual(lost);
    expect(characterBlock(next)?.char).toEqual(characterBlock(page)?.char);
    expect(withLost(next, lost)).toBe(next);
  });

  it('schickt den Ausgang in Stücken unter der Grenze', () => {
    const big: Record<string, Entry> = {};
    for (let i = 0; i < 50; i++) big[`v/f${i}`] = en('x'.repeat(100), 2, 'sl');
    const parts = splitEntries(big, 2000);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.flatMap((p) => Object.keys(p)).sort()).toEqual(Object.keys(big).sort());
    for (const p of parts) expect(JSON.stringify({ t: 'push', char: 'a', e: p }).length).toBeLessThan(2000);

    const page = commitLocalEntries(make('a'), { [P.value('str')]: en(14, 5, 'sl') }, [SET]).page;
    expect(pendingPushes([page, make('b')])).toEqual([{ t: 'push', char: 'a', e: { 'v/str': en(14, 5, 'sl') } }]);
  });

  it('nimmt abgelehnte Pfade aus dem Ausgang, der Wert bleibt auf der Seite', () => {
    const page = commitLocalEntries(make('a'), { [P.value('str')]: en(14, 5, 'sl'), [P.value('lvl')]: en(2, 5, 'sl') }, [SET]).page;
    const one = dropFromOutbox(page, ['v/str']);
    expect(Object.keys(characterBlock(one)?.outbox ?? {})).toEqual(['v/lvl']);
    expect(characterBlock(one)?.char.e['v/str']?.v).toBe(14);
    expect(characterBlock(dropFromOutbox(page, []))?.outbox).toBeUndefined();
  });
});

describe('Kleinigkeiten', () => {
  it('Name des Spielers, Platz der neuen Seite', () => {
    expect(ownerName([{ id: 'sp1', name: 'Ilka', createdAt: 0, lastSeen: 0, online: false, blocked: false, devices: [], chars: [] }], 'sp1')).toBe('Ilka');
    expect(ownerName([], 'sp1')).toBe('');
    const a = newPage({ id: 'x', parentId: null, order: 4, now: 1 });
    const b = newPage({ id: 'y', parentId: 'x', order: 9, now: 1 });
    expect(nextRootOrder([a, b])).toBe(5);
  });

  it('Bild der Figur in die Seitenleiste, andere Blöcke bleiben', () => {
    const page: Page = { ...make('a'), blocks: [{ id: 'm', kind: 'meter', style: 'bar', label: 'TP', value: 1, max: 2 }] };
    const withImg = withCharImage(page, 'bild.jpg');
    expect(withImg.blocks.map((b) => b.id)).toEqual([charImageBlockId('pc-a'), 'm']);
    expect(withCharImage(withImg, 'neu.jpg').blocks[0]).toMatchObject({ kind: 'image', file: 'neu.jpg' });
    expect(withCharImage(withImg, null).blocks.map((b) => b.id)).toEqual(['m']);
  });

  it('bietet neue Figuren an, nie die der Gruppe oder weggeklickte', () => {
    const pages = [make('a'), make('b'), make('c')];
    expect(freshOffers(['pc-a'], pages, ['pc-c']).map((p) => p.id)).toEqual(['pc-b']);
  });

  it('beschriftet Pfade und Werte für den Verlauf', () => {
    const e = { 'inv/i1/name': en('Seil', 1) };
    expect(pathLabel('v/str', FIELDS, e)).toBe('Stä');
    expect(pathLabel('inv/i1/qty', FIELDS, e)).toBe('Inventar · Seil · Menge');
    expect(pathLabel('st/tempHp', FIELDS, e)).toBe('Temporäre TP');
    expect(pathLabel('zz/unbekannt', FIELDS, e)).toBe('zz/unbekannt');
    expect(pathLabel('abil/wis', FIELDS, e)).toBe('Attribute · Grundwert Weisheit');
    expect(pathLabel('choice/k1/skills/1', FIELDS, e)).toBe('Charakterbau · Wahl (Stufe 1)');
    expect(pathLabel('lvl/2', FIELDS, e)).toBe('Charakterbau · Klasse auf Stufe 2');
    expect(pathLabel('st/cond-poisoned', FIELDS, e)).toBe('Zustand · Vergiftet');
    expect(pathLabel('st/defenses', FIELDS, e)).toBe('Eigene Verteidigungen');
    expect(pathLabel('slot/2', FIELDS, e)).toBe('Zauberplätze 2. Grad verbraucht');
    expect(pathLabel('inv/i1/box', FIELDS, e)).toBe('Inventar · Seil · Behälter');
    // Entfernter eigener Eintrag: Name aus dem Verlauf, Teil dabei; Zauber und Nutzungen mit Seitentitel.
    const gone = { 'own/o1/name': en(null, 5), 'own/o1/kind': en(null, 5) };
    const history = [{ path: 'own/o1/name', v: 'Feuerpeitsche', s: { at: 2, n: 0, by: 'p' }, replacedAt: 5 }];
    const pageTitle = (id: string) => (id === 'sp-1' ? 'Magisches Geschoss' : id === 'ft-1' ? 'Kampfrausch' : undefined);
    expect(pathLabel('own/o1/dmg', FIELDS, gone, { history })).toBe('Eigener Eintrag · Feuerpeitsche · Schaden');
    expect(pathLabel('own/o1/kind', FIELDS, gone, { history })).toBe('Eigener Eintrag · Feuerpeitsche · Art');
    expect(pathLabel('spell/sp-1', FIELDS, e, { pageTitle })).toBe('Zauber von Hand · Magisches Geschoss');
    expect(pathLabel('use/ft-1/rage', FIELDS, e, { pageTitle })).toBe('Nutzungen · Kampfrausch');
    expect(pathLabel('umax/ft-1/rage', FIELDS, e, { pageTitle })).toBe('Nutzungen (Höchstzahl) · Kampfrausch');
    expect(valueText({ cur: 3, max: 9 })).toBe('3 / 9');
    expect(valueText(null)).toBe('(entfernt)');
    expect(valueText(1.5)).toBe('1,5');
  });
});

describe('Bilder der Figuren', () => {
  it('meldet Bilder, die noch nicht im Kampagnenordner liegen, bis sie geholt sind', () => {
    const h1 = 'a'.repeat(64);
    const h2 = 'b'.repeat(64);
    const withImg = (id: string, h: string) => newCharPage({ doc: doc(id, 1, { [P.image]: en(h, 2) }), ownerName: '', sets: [SET], order: 0, now: 1 });
    const pages = [withImg('a', h1), withImg('b', h2), make('c')];
    expect(missingCharImages(pages, {})).toEqual([
      { page: 'pc-a', hash: h1 },
      { page: 'pc-b', hash: h2 },
    ]);
    // Geholt: nicht mehr gemeldet; beim Dienst nicht mehr vorhanden: auch nicht (sonst bliebe der Tisch für immer).
    expect(missingCharImages(pages, { [h1]: 'bild.jpg' }, new Set([h2]))).toEqual([]);
  });
});
