import { describe, expect, it } from 'vitest';
import { mergeEntries, P, viewOf, type CharEntries } from './charDoc';
import { equipAlreadyOwned } from './character';
import { revertChanges } from './entryDraft';
import { giveItem, takeItem, type Booker } from './group';
import { isPack, PACK_CONTENTS, unpackChanges } from './packs';
import { buildRulesPackage, rulesLookup, type RulesPage } from './rulesPackage';
import { reviveRulesIndex } from './rulesClient';
import { addItemChanges, itemChanges, stampChanges, type CharChanges } from './sheet';
import { addFromRulesChanges, itemPlayChanges } from './sheetPlay';
import { SRD_CATEGORIES, type SrdStructure } from './srdFormat';
import { planSrdImport, type SrdSnapshot } from './srdImport';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const PAGES: RulesPage[] = reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(planSrdImport(snapshot, byName('structure') as SrdStructure, [], [], 1000).pages, { now: 0 }).index)))!.pages;
const SRD = rulesLookup(PAGES);
const EXPLORER = 'srd521-equipment-explorers-pack';

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);
const inv = (e: CharEntries) => viewOf(e).inventory;
const ids = () => {
  let n = 0;
  return () => `neu${++n}`;
};
const pack = (id: string, qty = 1) => ({ ...addFromRulesChanges(id, SRD.page(EXPLORER)!), [P.item(id, 'qty')]: qty });

describe('Ausrüstungspakete', () => {
  it('jedes Paket des SRD ist bekannt; Inhalt hat Seiten und wiegt so viel wie das Paket', () => {
    const packs = PAGES.filter((p) => p.item && /-pack$/.test(p.id));
    expect(packs.map((p) => p.id).sort()).toEqual(PACK_CONTENTS.map((p) => p.page).sort());
    for (const p of PACK_CONTENTS) {
      expect(isPack({ ref: null, name: SRD.page(p.page)!.title })).toBe(true);
      const kg = p.parts.reduce((n, x) => {
        expect(SRD.page(x.page)?.title, x.page).toBe(x.name);
        return n + (SRD.page(x.page)!.item?.weight ?? 0) * x.qty;
      }, 0);
      expect(kg, p.page).toBeCloseTo(SRD.page(p.page)!.item!.weight!, 2);
    }
  });

  it('das letzte Paket verschwindet, alles liegt im Rucksack; „Rückgängig“ stellt es genau wieder her', () => {
    const e = apply({}, addItemChanges('truhe', 'Truhe'), pack('p'), itemPlayChanges('p', { container: 'truhe' }), itemChanges('p', { note: 'vom Händler' }));
    const u = unpackChanges(SRD, e, 'p', ids())!;
    const after = apply(e, u.changes);
    expect(inv(after).some((x) => x.id === 'p')).toBe(false);
    const box = inv(after).find((x) => x.id === u.box)!;
    expect(box).toMatchObject({ name: 'Rucksack', container: 'truhe', note: 'vom Händler', qty: 1 });
    const rest = inv(after).filter((x) => x.id !== u.box && x.id !== 'truhe');
    expect(rest.every((x) => x.container === u.box && x.ref !== null)).toBe(true);
    expect(rest.map((x) => [x.name, x.qty])).toContainEqual(['Rationen', 10]);
    expect(inv(apply(after, revertChanges(e, u.changes)))).toEqual(inv(e));
  });

  it('zwei Pakete: eines bleibt, das zweite bekommt eigene Kennungen', () => {
    const e = apply({}, pack('p', 2));
    const one = apply(e, unpackChanges(SRD, e, 'p', ids())!.changes);
    expect(inv(one).find((x) => x.id === 'p')?.qty).toBe(1);
    const two = apply(one, unpackChanges(SRD, one, 'p', ids())!.changes);
    expect(inv(two).filter((x) => x.name === 'Rucksack')).toHaveLength(2);
    expect(inv(two).filter((x) => x.name === 'Rationen').map((x) => x.qty)).toEqual([10, 10]);
  });

  it('zwei Geräte packen dasselbe aus: alles nur einmal', () => {
    const e = apply({}, pack('p'));
    const both = apply(e, unpackChanges(SRD, e, 'p', ids())!.changes, unpackChanges(SRD, e, 'p', ids())!.changes);
    expect(inv(both)).toHaveLength(8);
  });

  it('ohne Regelwerk mit Namen; was kein Paket ist, bleibt', () => {
    const e = apply({}, addItemChanges('p', 'Priesterausrüstung'), addItemChanges('x', 'Diebeswerkzeug'));
    const u = unpackChanges(null, e, 'p', ids())!;
    expect(inv(apply(e, u.changes)).map((x) => x.name)).toContain('Weihwasser');
    expect(unpackChanges(null, e, 'x', ids())).toBeNull();
  });

  it('Startausrüstung ausgepackt zählt weiter als Startausrüstung', () => {
    const e = apply({}, pack('eqab12-3'));
    const after = apply(e, unpackChanges(SRD, e, 'eqab12-3', ids())!.changes);
    expect(inv(after).every((x) => x.id.startsWith('eqab12-'))).toBe(true);
    const cls = PAGES.filter((p) => p.rules.some((r) => r.rule.variant === 'class'));
    expect(cls.length).toBeGreaterThan(0);
    for (const c of cls) expect(equipAlreadyOwned(SRD, after, c.id)).toEqual([]);
  });

  it('der volle Rucksack wandert samt Inhalt in die Gruppe und zurück', () => {
    const id = ids();
    const b: Booker = { who: 'Eins', id, now: 5 };
    const e = apply({}, pack('p'));
    const char = apply(e, unpackChanges(SRD, e, 'p', id)!.changes);
    const give = giveItem({ e: char, id: 'c1' } as Parameters<typeof giveItem>[0], {}, 'p-1', 1, b)!;
    const group = apply({}, give.group);
    const left = apply(char, give.char);
    expect(inv(left)).toHaveLength(0);
    const boxId = Object.keys(give.group).map((p) => /^inv\/([^/]+)\/name$/.exec(p)).find((m) => m && give.group[m[0]] === 'Rucksack')![1]!;
    const back = takeItem({ e: left, id: 'c1' } as Parameters<typeof takeItem>[0], group, boxId, 1, b)!;
    const names = inv(apply(left, back.char)).map((x) => `${x.qty} ${x.name}`).sort();
    expect(names).toEqual(inv(char).map((x) => `${x.qty} ${x.name}`).sort());
  });
});
