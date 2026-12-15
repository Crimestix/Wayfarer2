/**
 * Lädt den Datenstand SRD 5.2.1 (content/srd-5.2.1/de) – erst, wenn der Dialog „Regelwerk übernehmen …“ aufgeht.
 * Jede Datei ist ein eigenes Stück, das der Start des Programms nie lädt.
 */
import { SRD_CATEGORIES, SRD_FORMAT, SRD_SOURCE, type SrdCategory, type SrdStructure } from '../domain/srdFormat';
import type { SrdSnapshot } from '../domain/srdImport';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { import: 'default' });

const fileFor = (name: string) => Object.entries(files).find(([path]) => path.endsWith(`/${name}.json`))?.[1];

const fits = (raw: unknown, category?: SrdCategory): boolean => {
  if (typeof raw !== 'object' || raw === null) return false;
  const r = raw as Record<string, unknown>;
  return r['format'] === SRD_FORMAT && r['source'] === SRD_SOURCE && r['lang'] === 'de' && (category === undefined || (r['category'] === category && Array.isArray(r['entries'])));
};

export async function loadSrdSnapshot(): Promise<{ snapshot: SrdSnapshot; structure: SrdStructure }> {
  const load = fileFor('structure');
  if (!load) throw new Error('Der Datenstand fehlt in diesem Programm.');
  const structure = await load();
  if (!fits(structure)) throw new Error('Der Datenstand passt nicht zu dieser Fassung von Weltwerk.');
  const snapshot: SrdSnapshot = {};
  await Promise.all(
    SRD_CATEGORIES.map(async (c) => {
      const f = fileFor(c);
      if (!f) return;
      const raw = await f();
      if (!fits(raw, c)) throw new Error('Der Datenstand passt nicht zu dieser Fassung von Weltwerk.');
      (snapshot as Record<string, unknown>)[c] = raw;
    }),
  );
  return { snapshot, structure: structure as SrdStructure };
}
