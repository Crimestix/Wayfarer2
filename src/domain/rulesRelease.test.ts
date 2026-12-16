import { describe, expect, it } from 'vitest';
import { RULES_WORLD } from './__fixtures__/rulesWorld';
import { bytesText, makeRelease, releaseLine, releaseState, reviveRelease, reviveSavedRules, scopeText } from './rulesRelease';

const h = (c: string) => c.repeat(64);

describe('Freigabe des Regelwerks', () => {
  const release = makeRelease({ hash: h('a'), bytes: 30_000 }, [{ hash: h('b'), bytes: 200_000 }, { hash: h('c'), bytes: 270_000 }], 1000, 1361);

  it('Verzeichnis zuerst, Bytes zusammen', () => {
    expect(release).toEqual({ index: h('a'), at: 1000, pages: 1361, bytes: 500_000, blobs: [h('a'), h('b'), h('c')] });
    expect(reviveRelease(release)).toEqual(release);
    expect(reviveRelease({ ...release, blobs: ['kurz'] })).toBeNull();
    expect(reviveSavedRules({ fingerprint: 'f1', release })).toEqual({ fingerprint: 'f1', release });
    expect(reviveSavedRules({ fingerprint: '', release })).toBeNull();
    expect(reviveSavedRules(null)).toBeNull();
  });

  it('Stand: nie, freigegeben, geändert, verloren, fremd', () => {
    const saved = { fingerprint: 'f1', release };
    expect(releaseState(null, null, 'f1')).toBe('none');
    expect(releaseState(null, undefined, 'f1')).toBe('none');
    expect(releaseState(saved, release, 'f1')).toBe('released');
    expect(releaseState(saved, undefined, 'f1')).toBe('released');
    expect(releaseState(saved, release, null)).toBe('released');
    expect(releaseState(saved, release, 'f2')).toBe('changed');
    expect(releaseState(saved, null, 'f1')).toBe('lost');
    expect(releaseState(saved, { ...release, index: h('d') }, 'f1')).toBe('other');
    expect(releaseState(null, release, 'f1')).toBe('other');
  });

  it('Zeilen auf Deutsch', () => {
    expect(bytesText(500_000)).toBe('0,5 MB');
    expect(bytesText(84_200)).toBe('84 KB');
    expect(releaseLine(release)).toMatch(/^Freigegeben am .* · 1\.361 Seiten · 0,5 MB$/);
    expect(scopeText(RULES_WORLD)).toMatch(/^\d+ Seiten · 1 Klasse · 1 Unterklasse · 1 Spezies · 1 Hintergrund · 2 Talente · \d+ Fähigkeiten$/);
  });
});
