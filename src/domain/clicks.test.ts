import { describe, expect, it } from 'vitest';
import { countClick } from './clicks';

describe('Klicks zählen', () => {
  it('zwei schnelle Klicks auf denselben Pin sind ein Doppelklick', () => {
    const a = countClick(null, 'p', 1000);
    expect(a.count).toBe(1);
    expect(countClick(a, 'p', 1300).count).toBe(2);
  });

  it('zu langsam oder anderer Pin: wieder ein einfacher Klick', () => {
    const a = countClick(null, 'p', 1000);
    expect(countClick(a, 'p', 1600).count).toBe(1);
    expect(countClick(a, 'q', 1200).count).toBe(1);
  });

  it('ein dritter schneller Klick zählt weiter', () => {
    const b = countClick(countClick(null, 'p', 0), 'p', 200);
    expect(countClick(b, 'p', 400).count).toBe(3);
  });
});
