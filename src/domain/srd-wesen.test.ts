import { describe, expect, it } from 'vitest';
import {
  checkSrdLinks, collectSrdRefs, ownSrdIds, srdSpaceOf, validateSrdFile, validateSrdStructure,
  type SrdCreature, type SrdEntry, type SrdFile, type SrdStructure,
} from './srdFormat';

// Datenstand liegt neben dem Programm; hier nur gelesen (eager, wie in srdFormat.test.ts).
const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];

const structure = byName('structure') as SrdStructure;
const creatures = byName('creatures') as SrdFile<'creatures'>;

describe('Datenstand: Wesen (SRD 5.2.1)', () => {
  it('Datei ist gültig', () => {
    expect(validateSrdStructure(structure)).toEqual([]);
    expect(validateSrdFile(creatures, 'creatures')).toEqual([]);
  });

  it('alle 330 Wertekästen des deutschen PDFs, jede Kennung einmal', () => {
    expect(creatures.entries).toHaveLength(330);
    expect(new Set(creatures.entries.map((e) => e.id)).size).toBe(330);
    expect(new Set(creatures.entries.map((e) => e.nameEn)).size).toBe(330);
  });

  it('jedes Wesen hängt unter der Gruppe seines Typs und hat brauchbare Werte', () => {
    const groups = new Set(structure.groups.map((g) => g.id));
    for (const e of creatures.entries as SrdCreature[]) {
      expect(e.parent, e.id).toBe(`srd-5.2.1:group:creatures-${e.typeKey}`);
      expect(groups.has(e.parent), e.parent).toBe(true);
      expect(e.ac, e.id).toBeGreaterThan(0);
      expect(e.hp.avg, e.id).toBeGreaterThan(0);
      expect(e.hp.dice, e.id).toMatch(/^\d+W\d+([+−]\d+)?$/);
      expect(e.sizes.length, e.id).toBeGreaterThan(0);
      expect(e.actions.length + e.traits.length + e.bonusActions.length + e.reactions.length, e.id).toBeGreaterThan(0);
      expect(e.cr, e.id).toMatch(/^\d+(\/\d+)?$/);
      expect(Number.isFinite(e.crValue) && e.xp >= 0 && e.pb >= 2, e.id).toBe(true);
      // Nie „—“ als Wert; fehlend ist leer.
      for (const v of [e.skills, e.vulnerabilities, e.resistances, e.immunities, e.gear, e.senses, e.languages]) expect(v).not.toMatch(/^[—−-]$/);
    }
  });

  it('jedes Wesen hat seine Kopfzeile wie gedruckt (Größe gebeugt, Gesinnung)', () => {
    const all = creatures.entries as SrdCreature[];
    for (const e of all) {
      expect(e.header, e.id).toMatch(new RegExp(`^${e.size.split(' oder ')[0]}`));
      expect(e.header.includes(e.alignment), e.id).toBe(true);
    }
    expect(all.find((e) => e.nameEn === 'Aboleth')?.header).toBe('Große Aberration, rechtschaffen böse');
    expect(all.find((e) => e.nameEn === 'Owlbear')?.header).toBe('Große Monstrosität, gesinnungslos');
  });

  it('legendäre Resistenz ist ein Merkmal mit Gebrauch; legendäre Aktionen mit Einleitung', () => {
    const all = creatures.entries as SrdCreature[];
    const lr = all.flatMap((e) => e.traits.filter((t) => t.name === 'Legendäre Resistenz'));
    expect(lr.length).toBeGreaterThan(20);
    for (const t of lr) expect(t.usage, JSON.stringify(t)).toMatch(/^\d+-mal täglich/);
    for (const e of all.filter((x) => x.legendary)) {
      expect(JSON.stringify(e.legendary?.intro), e.id).toContain('Anwendungen legendärer Aktionen:');
      expect(e.legendary?.items.length, e.id).toBeGreaterThan(0);
    }
  });

  it('TP-Würfel ergeben den Durchschnitt (Druckfehler im deutschen PDF berichtigt)', () => {
    for (const e of creatures.entries as SrdCreature[]) {
      const m = /^(\d+)W(\d+)(?:([+−])(\d+))?$/.exec(e.hp.dice);
      if (!m) continue;
      const bonus = m[3] ? (m[3] === '+' ? 1 : -1) * Number(m[4]) : 0;
      expect(Math.floor((Number(m[1]) * (Number(m[2]) + 1)) / 2 + bonus), e.id).toBe(e.hp.avg);
    }
  });

  it('Unterpunkte stehen als Liste im übergeordneten Eintrag (Vampirschwächen, Brüllen)', () => {
    const all = creatures.entries as SrdCreature[];
    const byEn = (n: string) => all.find((e) => e.nameEn === n);
    for (const e of all)
      for (const it of [...e.traits, ...e.actions, ...e.bonusActions, ...e.reactions, ...(e.legendary?.items ?? [])]) {
        const last = it.body[it.body.length - 1];
        expect(last?.type === 'p' && /:"\]$/.test(JSON.stringify(last.c)), `${e.id} ${it.name}`).toBe(false);
      }
    expect(byEn('Vampire')?.traits.map((t) => t.name)).not.toContain('Sonnenlicht');
    expect(byEn('Sphinx of Valor')?.actions.map((t) => t.name)).not.toContain('Zweites Brüllen');
    expect(JSON.stringify(byEn('Sphinx of Valor')?.actions)).toContain('Zweites Brüllen:');
  });

  it('jeder genannte Zauber in einer Zauberliste ist verlinkt (auch „Licht“, „Fliegen“)', () => {
    if (!byName('spells')) return;
    const text = JSON.stringify(creatures.entries);
    expect(text).toContain('"id":"srd-5.2.1:spells:light"');
    expect(text).toContain('"id":"srd-5.2.1:spells:fly","text":"Fliegen"');
  });

  it('kein Rest aus dem PDF-Auszug im Text', () => {
    const strings: string[] = [];
    const walk = (x: unknown): void => {
      if (typeof x === 'string') strings.push(x);
      else if (Array.isArray(x)) x.forEach(walk);
      else if (typeof x === 'object' && x !== null) for (const [k, v] of Object.entries(x)) if (k !== 'id' && k !== 'nameEn') walk(v);
    };
    walk(creatures.entries);
    const text = strings.join(' | ');
    expect(text).not.toMatch(/­/); // weiches Trennzeichen
    expect(text).not.toMatch(/Systemreferenzdokument/);
    expect(text).not.toMatch(/[a-zäöüß][A-ZÄÖÜ][a-zäöüß]/); // weggefallener Trennstrich („ZerfetzenAngriffe“)
  });

  it('Verweise zeigen auf vorhandene Einträge (soweit deren Datei schon da ist)', () => {
    const known = new Set<string>();
    for (const g of [...structure.groups, ...structure.pages, ...structure.fieldSets, ...structure.templates]) known.add(g.id);
    const present = new Set<string>();
    for (const [path, raw] of Object.entries(files)) {
      const f = raw as Partial<SrdFile>;
      if (path.endsWith('/structure.json') || !Array.isArray(f.entries)) continue;
      present.add(String(f.category));
      for (const e of f.entries as SrdEntry[]) for (const id of ownSrdIds(e)) known.add(id);
    }
    const values = (creatures.entries as SrdCreature[]).map((e) => ({ at: e.id, value: e }));
    const problems = checkSrdLinks(values, known).filter((p) => present.has(String(srdSpaceOf(p.text.replace('Verweis ins Leere: ', '')))));
    expect(problems).toEqual([]);
    // Wesen verweisen nur auf Zustände und Zauber (und ihre Gruppe).
    const spaces = new Set([...collectSrdRefs(creatures.entries)].map((id) => srdSpaceOf(id)));
    for (const s of spaces) expect(['creatures', 'group', 'conditions', 'spells']).toContain(s);
  });
});
