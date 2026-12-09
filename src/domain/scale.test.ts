import { describe, expect, it } from 'vitest';
import { newScale, resizeScale, reviveScale, stepColor, stepLabel } from './scale';

describe('Skala', () => {
  it('behält Namen beim Vergrößern und rückt die Wahl beim Verkleinern an den Rand', () => {
    const s = { ...newScale(), steps: ['a', 'b', 'c'], value: 2 };
    expect(resizeScale(s, 5).steps).toEqual(['a', 'b', 'c', '', '']);
    const small = resizeScale(s, 2);
    expect(small.steps).toEqual(['a', 'b']);
    expect(small.value).toBe(1);
    expect(resizeScale(s, 1).steps.length).toBe(2);
  });

  it('verläuft von der ersten zur letzten Farbe', () => {
    expect(stepColor('#000000', '#ffffff', 0, 3)).toBe('#000000');
    expect(stepColor('#000000', '#ffffff', 1, 3)).toBe('#808080');
    expect(stepColor('#000000', '#ffffff', 2, 3)).toBe('#ffffff');
  });

  it('nennt leere Stufen nach ihrer Nummer', () => {
    expect(stepLabel(['', 'Freund'], 0)).toBe('Stufe 1');
    expect(stepLabel(['', 'Freund'], 1)).toBe('Freund');
  });

  it('liest Unbrauchbares als Vorgabe', () => {
    const s = reviveScale({ steps: [1, 'x'], value: 9, from: 'rot' });
    expect(s.steps).toEqual(['', 'x']);
    expect(s.value).toBe(1);
    expect(s.from).toBe('#c0564b');
  });
});
