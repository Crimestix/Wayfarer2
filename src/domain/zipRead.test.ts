import { describe, expect, it } from 'vitest';
import { packZip as pack, utf8 as text } from './__fixtures__/zip';
import { crc32, isUnsafePath, isZip, openZip } from './zipRead';

describe('ZIP lesen', () => {
  it('liest gepackte und ungepackte Dateien, auch mit Kommentar am Ende', async () => {
    const long = text('Nebel '.repeat(5000));
    const zip = openZip(await pack([{ name: 'a.json', data: long }, { name: 'Banner/b.webp', data: text('Bild'), store: true }], 'Notiz'));
    expect(zip.files).toEqual([{ path: 'a.json', size: long.length, crc: crc32(long) }, { path: 'Banner/b.webp', size: 4, crc: crc32(text('Bild')) }]);
    expect(await zip.read('a.json')).toEqual(long);
    expect(await zip.read('./Banner/b.webp')).toEqual(text('Bild'));
    expect(await zip.read('Banner/fehlt.webp')).toBeNull();
  });

  it('findet Umlaute, gleich wie das Packprogramm sie ablegt', async () => {
    const dos = new Uint8Array([...text('Banner/gr'), 0x81, ...text('n.png')]);
    for (const name of ['Banner/grün.png', 'Banner/grün.png'.normalize('NFD'), 'Banner\\grün.png', dos]) {
      expect(await openZip(await pack([{ name, data: text('x') }])).read('Banner/grün.png')).toEqual(text('x'));
    }
  });

  it('übergeht Ordner, Beiwerk vom Mac und Pfade nach draußen', async () => {
    const names = ['Banner/', '__MACOSX/._a.json', 'Banner/._b.webp', '.DS_Store', '../c.json', '/d.json', 'C:\\e.json', 'a.json'];
    expect(openZip(await pack(names.map((name) => ({ name, data: text('x') })))).files.map((f) => f.path)).toEqual(['a.json']);
  });

  it('meldet Beschädigtes, Verschlüsseltes und falsche Größen', async () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
    expect(crc32(text('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
    expect(crc32(new Uint8Array())).toBe(0);
    const good = await pack([{ name: 'a', data: text('Nebel'), store: true }]);
    const bent = good.slice();
    bent[32] = (bent[32] ?? 0) ^ 1;
    await expect(openZip(bent).read('a')).rejects.toThrow('beschädigt');
    await expect(openZip(await pack([{ name: 'a', data: text('x'), flags: 1 }])).read('a')).rejects.toThrow('Passwort');
    await expect(openZip(await pack([{ name: 'a', data: text('x'.repeat(9000)), size: 10 }])).read('a')).rejects.toThrow('beschädigt');
    expect(() => openZip(good.slice(0, good.length - 10))).toThrow('beschädigt');
    expect(() => openZip(new Uint8Array(text('{"format":"weltwerk-zeitleiste"}')))).toThrow('keine ZIP-Datei');
    expect(isZip(good)).toBe(true);
  });

  it('erkennt Pfade, die aus dem Archiv hinausführen', () => {
    for (const p of ['', '/a', '../a', 'a/../../b', '..\\a', '\\a', 'C:/a', 'https://x/y.png']) expect(isUnsafePath(p), p).toBe(true);
    for (const p of ['a', 'Banner/a..b.webp', './a/b.png']) expect(isUnsafePath(p), p).toBe(false);
  });
});
