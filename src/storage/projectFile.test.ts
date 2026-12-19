import { describe, expect, it } from 'vitest';
import { baseName, exportFileName, TEXT_EXTENSION } from './projectFile';

describe('exportFileName', () => {
  const day = new Date(2026, 11, 9, 23, 30);

  it('Name und Datum', () => {
    expect(exportFileName('Nebelreich', day)).toBe('Nebelreich 2026-12-09.weltwerk');
  });

  it('andere Endung für den Text', () => {
    expect(exportFileName('Nebelreich', day, TEXT_EXTENSION)).toBe('Nebelreich 2026-12-09.md');
  });

  it('entfernt Zeichen, die als Dateiname nicht gehen', () => {
    expect(exportFileName('Nebel: Reich / Teil 2?', day)).toBe('Nebel Reich Teil 2 2026-12-09.weltwerk');
    expect(exportFileName('Ende.', day)).toBe('Ende 2026-12-09.weltwerk');
    expect(exportFileName('a\u0007b', day)).toBe('ab 2026-12-09.weltwerk');
  });

  it('leerer Name wird „Projekt“', () => {
    expect(exportFileName('  ', day)).toBe('Projekt 2026-12-09.weltwerk');
    expect(exportFileName('???', day)).toBe('Projekt 2026-12-09.weltwerk');
  });

  it('Monat und Tag zweistellig', () => {
    expect(exportFileName('X', new Date(2027, 0, 5))).toBe('X 2027-01-05.weltwerk');
  });
});

describe('baseName', () => {
  it('Windows und macOS', () => {
    expect(baseName('C:\\Spiele\\Probe 2026-12-09.weltwerk')).toBe('Probe 2026-12-09.weltwerk');
    expect(baseName('/Users/x/Probe.weltwerk')).toBe('Probe.weltwerk');
    expect(baseName('Probe.weltwerk')).toBe('Probe.weltwerk');
  });
});
