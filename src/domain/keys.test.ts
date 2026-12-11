import { describe, expect, it } from 'vitest';
import { keyLabel } from './keys';

describe('keyLabel', () => {
  it('lässt unter Windows alles, wie es ist', () => {
    expect(keyLabel('Fett (Strg+B)', false)).toBe('Fett (Strg+B)');
  });

  it('zeigt am Mac die Mac-Zeichen', () => {
    expect(keyLabel('Fett (Strg+B)', true)).toBe('Fett (⌘B)');
    expect(keyLabel('Durchgestrichen (Strg+Umschalt+S)', true)).toBe('Durchgestrichen (⇧⌘S)');
    expect(keyLabel('Strg K', true)).toBe('⌘K');
    expect(keyLabel('Strg+Alt+Pfeil', true)).toBe('⌃⌥Pfeil');
    expect(keyLabel('Strg+Eingabe speichert.', true)).toBe('⌘Eingabe speichert.');
    expect(keyLabel('Umschalt+Leertaste, Strg+A alle', true)).toBe('⇧Leertaste, ⌘A alle');
  });

  it('ändert Wörter ohne Tastenangabe nicht', () => {
    expect(keyLabel('Halt bei der Mühle', true)).toBe('Halt bei der Mühle');
  });
});
