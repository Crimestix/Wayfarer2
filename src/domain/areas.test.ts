import { describe, expect, it } from 'vitest';
import { AREA_INFO, areaFirst, flagsFor, isShelfArea, SECTION_ORDER, SHELF_AREAS } from './areas';
import { newPage } from './pages';
import { sectionOf } from './tree';
import type { Section } from './types';

const ALL: Section[] = ['world', 'story', 'templates', 'party', 'bestiary', 'items', 'spells', 'rules'];

describe('Bereiche', () => {
  it('jeder Bereich hat Namen und Ort', () => {
    for (const s of ALL) {
      expect(AREA_INFO[s].name).not.toBe('');
      expect(AREA_INFO[s].where).not.toBe('');
    }
    expect(AREA_INFO.bestiary.where).toBe('im Bestiarium');
    expect([...SECTION_ORDER].sort()).toEqual([...ALL].sort());
    expect(SECTION_ORDER).toEqual(['world', 'story', 'party', 'bestiary', 'items', 'spells', 'rules', 'templates']);
  });

  it('erkennt eigene Bereiche', () => {
    for (const a of SHELF_AREAS) expect(isShelfArea(a)).toBe(true);
    for (const x of ['world', 'story', 'templates', 'xyz', '', null, undefined, 3, {}]) expect(isShelfArea(x)).toBe(false);
  });

  it('Kennzeichen schließen sich aus und passen zu sectionOf', () => {
    for (const s of ALL) {
      const f = flagsFor(s);
      expect([f.isTemplate, f.story, f.area !== null].filter(Boolean).length).toBeLessThanOrEqual(1);
      expect(sectionOf(f)).toBe(s);
    }
  });

  it('areaFirst: Bereich zuerst, stabil, nichts fällt weg', () => {
    const list = [
      newPage({ id: 'a', parentId: null, order: 0, now: 1, title: 'Moorschleicher' }),
      newPage({ id: 'b', parentId: null, order: 0, now: 1, title: 'Flinkzahn', area: 'bestiary' }),
      newPage({ id: 'c', parentId: null, order: 0, now: 1, title: 'Szene', story: true }),
      newPage({ id: 'd', parentId: null, order: 0, now: 1, title: 'Schlammwurm', area: 'bestiary' }),
      newPage({ id: 'e', parentId: null, order: 0, now: 1, title: 'Held', area: 'party' }),
    ];
    expect(areaFirst(list, 'bestiary').map((p) => p.id)).toEqual(['b', 'd', 'a', 'c', 'e']);
    expect(areaFirst(list, 'party').map((p) => p.id)).toEqual(['e', 'a', 'b', 'c', 'd']);
    expect(areaFirst(list, 'world').map((p) => p.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(areaFirst([], 'spells')).toEqual([]);
  });

  it('neue Seite: Bereich nur ohne Vorlage und Geschichte', () => {
    expect(newPage({ id: 'a', parentId: null, order: 0, now: 1, area: 'items' }).area).toBe('items');
    expect(newPage({ id: 'a', parentId: null, order: 0, now: 1 }).area).toBeNull();
    expect(newPage({ id: 'a', parentId: null, order: 0, now: 1, area: 'items', isTemplate: true }).area).toBeNull();
    expect(newPage({ id: 'a', parentId: null, order: 0, now: 1, area: 'items', story: true }).area).toBeNull();
  });
});
