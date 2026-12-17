// Startausrüstung aus Text (WW-02b). Alle Namen und Sätze erfunden, nur im Aufbau wie gedruckte Regeltexte.
import { describe, expect, it } from 'vitest';
import { equipKey, equipOptionsFromText, type ItemFinder } from './pasteEquip';

/** Erfundene Gegenstandsliste: deutscher Titel, englische Zweitnamen (wie die SRD-Seiten). */
const ITEMS: { id: string; title: string; aliases: string[] }[] = [
  { id: 'i-beutel', title: 'Beutel', aliases: ['Pouch'] },
  { id: 'i-reise', title: 'Kleidung, Reise', aliases: ["Clothes, Traveler's"] },
  { id: 'i-oel', title: 'Öl', aliases: ['Oil'] },
  { id: 'i-tuefter', title: 'Tüftlerwerkzeug', aliases: ["Tinker's Tools"] },
  { id: 'i-laterne', title: 'Laterne', aliases: ['Lantern'] },
  { id: 'i-buch', title: 'Buch', aliases: ['Book'] },
  { id: 'i-spielset', title: 'Spielset', aliases: ['Gaming Set'] },
  { id: 'i-topf', title: 'Topf, Eisen', aliases: ['Pot, Iron'] },
  { id: 'i-dolch', title: 'Dolch', aliases: ['Dagger'] },
  { id: 'i-pergament', title: 'Pergament', aliases: ['Parchment'] },
];
const find: ItemFinder = (name) => {
  const hits = ITEMS.filter((i) => [i.title, ...i.aliases].map(equipKey).includes(equipKey(name)));
  return hits.length === 1 ? { id: hits[0]!.id, title: hits[0]!.title } : null;
};

describe('equipOptionsFromText', () => {
  it('englisch A/B: Mengen vorn und in Klammern, umgedrehte Namen, Gold', () => {
    const r = equipOptionsFromText("Choose A or B: (A) Tinker's Tools, 2 Pouches, Oil (3 flasks), Traveler’s Clothes, Iron Pot, 9 GP; or (B) 50 GP", find);
    expect(r.options).toEqual([
      {
        id: 'A',
        items: [
          { page: 'i-tuefter', name: 'Tüftlerwerkzeug', qty: 1 },
          { page: 'i-beutel', name: 'Beutel', qty: 2 },
          { page: 'i-oel', name: 'Öl', qty: 3 },
          { page: 'i-reise', name: 'Kleidung, Reise', qty: 1 },
          { page: 'i-topf', name: 'Topf, Eisen', qty: 1 },
        ],
        gold: 9,
      },
      { id: 'B', items: [], gold: 50 },
    ]);
    expect(r.unsure).toEqual([]);
    expect(r.marked).toBe(true);
  });

  it('deutsch: „Wähle A oder B aus … und 12 GM oder (B) 40 GM“, gedruckte Namen bleiben', () => {
    const r = equipOptionsFromText('Wähle A oder B aus: (A) Laterne, Zwei Dolche, Pergament (10 Blätter) und 12 GM oder (B) 40 GM', find);
    expect(r.options).toEqual([
      { id: 'A', items: [{ page: 'i-laterne', name: 'Laterne', qty: 1 }, { page: 'i-dolch', name: 'Dolch', qty: 2 }, { page: 'i-pergament', name: 'Pergament', qty: 10 }], gold: 12 },
      { id: 'B', items: [], gold: 40 },
    ]);
  });

  it('Unbekanntes bleibt als Name und wird genannt', () => {
    const r = equipOptionsFromText('Choose A or B: (A) Glimmer Jar, 20 Moonbolts, 5 GP; or (B) 30 GP', find);
    expect(r.options[0]).toEqual({ id: 'A', items: [{ name: 'Glimmer Jar', qty: 1 }, { name: 'Moonbolts', qty: 20 }], gold: 5 });
    expect(r.unsure).toEqual(['Glimmer Jar', 'Moonbolts']);
  });

  it('Rückverweis und Zusatz in Klammern: Spielset bleibt Familie, „Buch (riddles)“ behält den Zusatz', () => {
    const r = equipOptionsFromText('Choose A or B: (A) Gaming Set (same as above), Book (riddles), Gaming Set (any), 1 GP; or (B) 50 GP', find);
    expect(r.options[0]!.items).toEqual([
      { page: 'i-spielset', name: 'Spielset', qty: 1 },
      { page: 'i-buch', name: 'Buch (riddles)', qty: 1 },
      { page: 'i-spielset', name: 'Spielset', qty: 1 },
    ]);
  });

  it('ohne Markierung eine Möglichkeit A (als unsicher erkennbar)', () => {
    const r = equipOptionsFromText('a Pouch and 10 GP', find);
    expect(r.options).toEqual([{ id: 'A', items: [{ page: 'i-beutel', name: 'Beutel', qty: 1 }], gold: 10 }]);
    expect(r.marked).toBe(false);
  });

  it('leerer oder kaputter Text ergibt nichts und wirft nie', () => {
    expect(equipOptionsFromText('', find).options).toEqual([]);
    expect(equipOptionsFromText('(A) ; or (B)', find).options).toEqual([]);
    expect(() => equipOptionsFromText('((( (A) ))) ;;; (B', find)).not.toThrow();
  });
});
