import { describe, expect, it } from 'vitest';
import { revivePage } from '../storage/store';
import { newPage, pageFromTemplate } from './pages';
import { buildTree, duplicate } from './tree';
import type { Page } from './types';

const origin = { source: 'srd-5.2.1' as const, id: 'srd-5.2.1:creatures:owlbear', hash: '0a1b2c3d' };

describe('Herkunft einer übernommenen Seite', () => {
  it('bleibt beim Laden erhalten – nur vollständig', () => {
    expect(revivePage({ id: 'a', origin })?.origin).toEqual(origin);
    expect(revivePage({ id: 'a' })).not.toHaveProperty('origin');
    expect(revivePage({ id: 'a', origin: { ...origin, source: 'anderes' } })).not.toHaveProperty('origin');
    expect(revivePage({ id: 'a', origin: { ...origin, id: '' } })).not.toHaveProperty('origin');
    expect(revivePage({ id: 'a', origin: { source: 'srd-5.2.1', id: 'x' } })).not.toHaveProperty('origin');
    // Nur die drei Angaben, nichts Fremdes.
    expect(revivePage({ id: 'a', origin: { ...origin, extra: 1 } })?.origin).toEqual(origin);
  });

  it('kommt weder mit einer Kopie noch mit einer Seite aus der Vorlage mit', () => {
    const page: Page = { ...newPage({ id: 'a', parentId: null, order: 0, now: 0, title: 'Eulenbär' }), origin };
    let n = 0;
    const copies = duplicate(buildTree([page]), 'a', 1, () => `c${++n}`);
    expect(copies).toHaveLength(1);
    expect(copies[0]).not.toHaveProperty('origin');
    const fromTemplate = pageFromTemplate({ ...page, isTemplate: true }, { id: 'b', parentId: null, order: 0, now: 1 }, () => `t${++n}`);
    expect(fromTemplate).not.toHaveProperty('origin');
  });
});
