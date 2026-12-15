import { describe, expect, it } from 'vitest';
import {
  checkSrdLinks, collectSrdRefs, ownSrdIds, srdSlug, validateSrdFile,
  type SrdCategory, type SrdEntry, type SrdFile, type SrdId, type SrdSpell, type SrdStructure,
} from './srdFormat';

// Der echte Schnappschuss (vom Wandler scripts/srd/zauber.mjs erzeugt) und alle übrigen vorhandenen Dateien.
const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => Object.entries(files).find(([path]) => path.endsWith(`/${name}.json`))?.[1];
const raw = byName('spells');
const structure = byName('structure') as SrdStructure;
const spellFile = raw as SrdFile<'spells'>;
const spells = spellFile.entries as SrdSpell[];

const CLASS_SLUGS = ['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard'];

describe('Schnappschuss Zauber (SRD 5.2.1, deutsch)', () => {
  it('ist gültig und vollständig', () => {
    expect(validateSrdFile(raw, 'spells')).toEqual([]);
    expect(spells).toHaveLength(339);
    const perLevel = Array.from({ length: 10 }, (_, l) => spells.filter((s) => s.level === l).length);
    expect(perLevel).toEqual([27, 57, 57, 42, 34, 38, 31, 20, 17, 16]);
  });

  it('Kennungen kommen vom englischen Namen, Eltern sind die Grad-Gruppen', () => {
    const groups = new Set(structure.groups.map((g) => g.id));
    for (const s of spells) {
      expect(s.id).toBe(`srd-5.2.1:spells:${srdSlug(s.nameEn)}`);
      expect(s.parent).toBe(`srd-5.2.1:group:spells-${s.level}`);
      expect(groups.has(s.parent)).toBe(true);
      expect(s.name).not.toBe('');
    }
  });

  it('Reihenfolge wie vertraglich festgelegt (Eltern, Reihenfolge, Kennung)', () => {
    const key = (s: SrdSpell) => [s.parent, String(s.order).padStart(4, '0'), s.id].join('|');
    const keys = spells.map(key);
    expect([...keys].sort()).toEqual(keys);
  });

  it('Klassen sind Verweise auf die acht Zauberklassen; jeder Verweis hat ein Ziel', () => {
    const classIds = new Set<SrdId>(CLASS_SLUGS.map((c) => `srd-5.2.1:classes:${c}`));
    for (const s of spells) {
      expect(s.classes.length).toBeGreaterThan(0);
      for (const c of s.classes) expect(classIds.has(c)).toBe(true);
    }
    // Bekannt: Aufbau + alle vorhandenen Dateien; fehlt classes.json noch, gelten die acht Klassen als vorhanden.
    const known = new Set<SrdId>([...structure.groups, ...structure.pages, ...structure.fieldSets, ...structure.templates].map((x) => x.id));
    for (const [path, value] of Object.entries(files)) {
      if (path.endsWith('/structure.json')) continue;
      for (const e of (value as SrdFile<SrdCategory>).entries as SrdEntry[]) for (const id of ownSrdIds(e)) known.add(id);
    }
    if (!byName('classes')) for (const c of classIds) known.add(c);
    expect(checkSrdLinks(spells.map((s) => ({ at: s.id, value: s })), known)).toEqual([]);
  });

  it('Kopfdaten stimmen in sich', () => {
    for (const s of spells) {
      expect(s.concentration).toBe(s.duration.startsWith('Konzentration'));
      expect(s.ritual).toBe(/oder Ritual/.test(s.castingTime));
      expect(s.components.m).toBe(s.componentsText.includes('M'));
      expect(s.components.m).toBe(s.components.material !== undefined);
    }
  });

  it('kein Satzrest aus dem PDF (Seitenkopf, Trennzeichen, Doppelleerzeichen)', () => {
    const text = JSON.stringify(spells);
    expect(text).not.toMatch(/Systemreferenzdokument/);
    expect(text).not.toMatch(/[­‑]/);
    expect(text).not.toMatch(/ {2}/);
  });

  it('Spalten mit nur einem Leerzeichen Abstand werden richtig getrennt (Metall erhitzen / Massen-Heilendes Wort)', () => {
    const text = (en: string) => JSON.stringify(spells.find((s) => s.nameEn === en)?.body);
    expect(text('Heat Metal')).toContain('Konstitutionsrettungswurf bestehen, um den Gegenstand fallenzulassen, falls möglich.');
    expect(text('Mass Healing Word')).toContain('in Höhe von 2W4 plus deinem Zauberwirken-Attributsmodifikator zurück.');
    expect(text('Mass Healing Word')).not.toContain('Gegenstand');
  });

  it('Stichprobe Feuerball', () => {
    const f = spells.find((s) => s.nameEn === 'Fireball');
    expect(f).toMatchObject({
      name: 'Feuerball', level: 3, school: 'evocation', schoolName: 'Hervorrufungsmagie', castingTime: 'Aktion', range: '45 Meter',
      componentsText: 'V, G, M (eine Kugel aus Fledermaus-Guano und Schwefel)', duration: 'Unmittelbar', concentration: false, ritual: false,
      classes: ['srd-5.2.1:classes:sorcerer', 'srd-5.2.1:classes:wizard'],
    });
    expect(f?.body.at(-1)).toEqual({
      type: 'p',
      c: [{ type: 'b', text: 'Verwenden von Zauberplätzen höheren Grades:' }, ' Für jeden Zauberplatzgrad über dem 3. wird der Schaden um 1W6 erhöht.'],
    });
  });

  it('Verweise im Text zeigen nur auf andere Zauber', () => {
    for (const s of spells) {
      const refs = [...collectSrdRefs(s.body)];
      for (const r of refs) {
        expect(r.startsWith('srd-5.2.1:spells:')).toBe(true);
        expect(r).not.toBe(s.id);
      }
    }
  });
});
