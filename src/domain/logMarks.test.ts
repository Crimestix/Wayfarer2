import { describe, expect, it } from 'vitest';
import { isLogMark, markForWord, markHasStatus, markLabel, MARKS, matchMarks, statusFor, statusLabel, suggestMarks } from './logMarks';

describe('Arten der Mitschrift', () => {
  it('jede Art hat Namen, Hinweis und Platzhalter – und keine Kennung doppelt', () => {
    expect(new Set(MARKS.map((m) => m.id)).size).toBe(MARKS.length);
    for (const m of MARKS) {
      expect(m.label).not.toBe('');
      expect(m.hint).not.toBe('');
      expect(m.placeholder).not.toBe('');
    }
    expect(isLogMark('promise')).toBe(true);
    expect(isLogMark('gibt-es-nicht')).toBe(false);
    expect(markLabel(null)).toBe('Notiz');
    expect(markLabel('rumor')).toBe('Gerücht');
  });

  it('nur Abmachung und Gerücht kennen einen Stand', () => {
    expect(MARKS.filter((m) => markHasStatus(m.id)).map((m) => m.id)).toEqual(['rumor', 'promise']);
    expect(statusLabel('promise', 'open')).toBe('offen');
    expect(statusLabel('promise', 'yes')).toBe('gehalten');
    expect(statusLabel('rumor', 'no')).toBe('falsch');
    expect(statusLabel('fight', 'open')).toBe('');
    expect(statusFor('promise', undefined)).toBe('open');
    expect(statusFor('promise', 'no')).toBe('no');
    expect(statusFor('promise', 'quatsch')).toBe('open');
    expect(statusFor('fight', 'yes')).toBeNull();
    expect(statusFor(null, 'yes')).toBeNull();
  });
});

describe('„/“ sucht die Art', () => {
  it('ohne Eingabe die ersten in ihrer Reihenfolge, höchstens neun', () => {
    expect(matchMarks('').map((m) => m.id)).toEqual(MARKS.slice(0, 9).map((m) => m.id));
  });

  it('findet über Anfang von Name oder Stichwort, ohne auf Umlaute und Großschreibung zu achten', () => {
    expect(matchMarks('ger')[0]?.id).toBe('rumor');
    expect(matchMarks('Gerü')[0]?.id).toBe('rumor');
    expect(matchMarks('gerue')[0]?.id).toBe('rumor');
    expect(matchMarks('tot')[0]?.id).toBe('fate');
    expect(matchMarks('auftrag')[0]?.id).toBe('promise');
    expect(matchMarks('zeit')[0]?.id).toBe('downtime');
  });

  it('was nur irgendwo passt, kommt nach dem, was so beginnt', () => {
    const ids = matchMarks('ent').map((m) => m.id);
    expect(ids.indexOf('decision')).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf('discovery')).toBeLessThan(ids.length);
    expect(matchMarks('xyz')).toEqual([]);
  });

  it('ein Kürzel meint eine Art nur, wenn es genau oder eindeutig ist', () => {
    expect(markForWord('kampf')).toBe('fight');
    expect(markForWord('Gerücht')).toBe('rumor');
    expect(markForWord('tot')).toBe('fate');
    expect(markForWord('abm')).toBe('promise');
    expect(markForWord('e')).toBeNull();
    expect(markForWord('')).toBeNull();
    expect(markForWord('xyz')).toBeNull();
  });
});

describe('Vorschläge beim Tippen (feste Regeln)', () => {
  it('erkennt deutliche Wörter', () => {
    expect(suggestMarks('Der Wirt verspricht der Gruppe ein Zimmer')).toContain('promise');
    expect(suggestMarks('Die Wache stirbt am Tor')).toContain('fate');
    expect(suggestMarks('Angeblich spukt es in der Mühle')).toContain('rumor');
    expect(suggestMarks('Die Gruppe trifft die Händlerin')).toContain('meeting');
    expect(suggestMarks('Sie kämpfen gegen drei Wölfe')).toContain('fight');
  });

  it('schlägt bei Fragen, Verneinungen und Annahmen nichts vor', () => {
    expect(suggestMarks('Ist die Wache tot?')).toEqual([]);
    expect(suggestMarks('Die Wache stirbt nicht')).toEqual([]);
    expect(suggestMarks('Falls die Wache stirbt, geht das Tor auf')).toEqual([]);
    expect(suggestMarks('ab')).toEqual([]);
    expect(suggestMarks('Es regnet den ganzen Tag')).toEqual([]);
  });

  it('ein wörtliches Zitat wird immer angeboten, und nie mehr als drei Vorschläge', () => {
    expect(suggestMarks('„Ist die Wache tot?“')).toEqual(['quote']);
    expect(suggestMarks('Der Wirt sagt: Hier schläft niemand')).toContain('quote');
    expect(suggestMarks('Die Gruppe trifft die Wache, kämpft, findet Beute und kauft ein Pferd').length).toBeLessThanOrEqual(3);
  });
});
