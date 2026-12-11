import { describe, expect, it } from 'vitest';
import { EMPTY_MAP, newLabel, newPin, newShape, replaceImage, type PageMap } from './map';

const base: PageMap = {
  ...EMPTY_MAP,
  file: 'alt.png',
  width: 1000,
  height: 500,
  pins: [newPin({ id: 'p', x: 100, y: 50 })],
  labels: [newLabel({ id: 'l', x: 500, y: 250 })],
  shapes: [newShape({ id: 's', kind: 'path', points: [[0, 0], [1000, 500]] })],
  party: { x: 200, y: 100 },
  scale: { perPixel: 2, unit: 'km' },
};

describe('Kartenbild ersetzen', () => {
  it('doppelt so große Fassung: alles zieht mit, der Maßstab wird umgerechnet', () => {
    const { map, scaleKept } = replaceImage(base, { file: 'neu.png', width: 2000, height: 1000 });
    expect(map.file).toBe('neu.png');
    expect([map.pins[0]?.x, map.pins[0]?.y]).toEqual([200, 100]);
    expect([map.labels[0]?.x, map.labels[0]?.y]).toEqual([1000, 500]);
    expect(map.shapes[0]?.points).toEqual([[0, 0], [2000, 1000]]);
    expect(map.party).toEqual({ x: 400, y: 200 });
    expect(map.scale).toEqual({ perPixel: 1, unit: 'km' });
    expect(scaleKept).toBe(true);
  });

  it('anderes Seitenverhältnis: alles zieht mit, der Maßstab fällt weg', () => {
    const { map, scaleKept } = replaceImage(base, { file: 'neu.png', width: 1000, height: 1000 });
    expect([map.pins[0]?.x, map.pins[0]?.y]).toEqual([100, 100]);
    expect(map.scale).toBeNull();
    expect(scaleKept).toBe(false);
  });

  it('gleich große Fassung: nur das Bild wechselt', () => {
    const { map } = replaceImage(base, { file: 'neu.png', width: 1000, height: 500 });
    expect(map.pins).toEqual(base.pins);
    expect(map.scale).toEqual(base.scale);
  });

  it('schlichte Karte bekommt ein Bild – die Pins bleiben an ihren Stellen', () => {
    const plain: PageMap = { ...EMPTY_MAP, plain: true, width: 1600, height: 1000, pins: [newPin({ id: 'p', x: 800, y: 500 })] };
    const { map } = replaceImage(plain, { file: 'bild.png', width: 3200, height: 2000 });
    expect(map.plain).toBe(false);
    expect([map.pins[0]?.x, map.pins[0]?.y]).toEqual([1600, 1000]);
  });

  it('leere Karte bekommt das Bild einfach', () => {
    const { map } = replaceImage(EMPTY_MAP, { file: 'bild.png', width: 800, height: 600 });
    expect([map.file, map.width, map.height]).toEqual(['bild.png', 800, 600]);
  });
});
