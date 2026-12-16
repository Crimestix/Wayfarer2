import { describe, expect, it } from 'vitest';
import { inlineBlock } from './blocks';
import { P, type CharDoc, type Entry, type Json, type LostValue } from './charDoc';
import {
  ackOutbox,
  addHistory,
  applyCharToPage,
  characterBlock,
  characterFieldSet,
  characterSetHint,
  charOfPage,
  commitLocalEntries,
  ensureCharPage,
  HISTORY_MAX,
  HISTORY_RUNNING_MAX,
  isRunningLost,
  newCharPage,
  NO_CHARACTER_SET_HINT,
  pageChangeEntries,
  partyOffers,
  refreshDerivedStats,
  restoreEntries,
  reviveCharacterBlock,
  sheetFieldSet,
  statsBlockId,
  statsToEntries,
} from './charPage';
import { lifeOfPage } from './desk';
import { newPage } from './pages';
import type { FieldSet, StatField, Stats } from './stats';
import type { DocNode, Page } from './types';

const en = (v: Json, at: number, by = 'g1', n = 0): Entry => ({ v, s: { at, n, by } });
const stamp = (at: number, by = 'sl') => ({ at, n: 0, by });

const FIELDS: StatField[] = [
  { id: 'lvl', name: 'Stufe', type: 'number' },
  { id: 'pb', name: 'ÜB', type: 'formula', expr: 'aufrunden(Stufe / 4) + 1' },
  { id: 'hp', name: 'TP', type: 'pool' },
  { id: 'str', name: 'Stä', type: 'number' },
  { id: 'strmod', name: 'Stä-Mod', type: 'formula', expr: 'abrunden((Stä - 10) / 2)' },
  { id: 'init', name: 'Initiative', type: 'number', auto: '[Stä-Mod]' },
  { id: 'dex', name: 'Ges', type: 'number' },
];
const SET: FieldSet = { ref: { page: 'regeln', key: 'srd521-fs-character' }, title: 'Spielerfigur (5E)', pageTitle: 'Regeln', inRules: true, fields: FIELDS };
const OTHER: FieldSet = { ref: { page: 'regeln', key: 'wesen' }, title: 'Wesen', pageTitle: 'Regeln', inRules: true, fields: [{ id: 'x', name: 'RK', type: 'number' }] };
const SETS = [OTHER, SET];

const doc = (e: Record<string, Entry> = {}): CharDoc => ({ id: 'figur1', owner: 'spieler1', rev: 1, e: { name: en('Wren Ascher', 1), ...e } });
const make = (d = doc()) => newCharPage({ doc: d, ownerName: 'Ilka', sets: SETS, order: 0, now: 1 });
const statsOf = (p: Page): Stats => {
  const b = inlineBlock(p, statsBlockId(p.id));
  if (b?.kind !== 'stats') throw new Error('kein Werte-Block');
  return b.stats;
};

describe('Feldliste „Spielerfigur“', () => {
  it('findet sie über die Kennung der Übernahme, sonst über den Namen', () => {
    expect(characterFieldSet(SETS)).toBe(SET);
    const own: FieldSet = { ...SET, ref: { page: 'eigen', key: 'k1' }, title: 'Spielerfiguren' };
    expect(characterFieldSet([OTHER, own])).toBe(own);
    expect(characterFieldSet([OTHER, { ...own, title: '', pageTitle: 'Spielerfigur' }])?.ref.key).toBe('k1');
    expect(characterFieldSet([OTHER])).toBeNull();
    expect(characterSetHint([OTHER])).toBe(NO_CHARACTER_SET_HINT);
    expect(characterSetHint(SETS)).toBeNull();
  });

  it('gibt nur Felder und Anordnung als Bogen heraus', () => {
    expect(sheetFieldSet(SET)).toEqual({ title: 'Spielerfigur (5E)', fields: FIELDS, layout: null });
    expect(sheetFieldSet(null)).toBeNull();
  });
});

describe('Seite einer Figur', () => {
  it('legt pc-<id> in der Gruppe an, mit gebundenem Werte-Block und Baustein', () => {
    const p = make(doc({ [P.value('str')]: en(14, 2), [P.value('hp')]: en({ cur: 9, max: 12 }, 2) }));
    expect(p.id).toBe('pc-figur1');
    expect(p.area).toBe('party');
    expect(p.title).toBe('Wren Ascher');
    const stats = statsOf(p);
    expect(stats.def).toEqual(SET.ref);
    expect(stats.values).toEqual({ str: 14, hp: { cur: 9, max: 12 } });
    const block = characterBlock(p);
    expect(block).toMatchObject({ id: 'pc-figur1-char', owner: 'Ilka', history: [] });
    expect(charOfPage(p)).toEqual(doc({ [P.value('str')]: en(14, 2), [P.value('hp')]: en({ cur: 9, max: 12 }, 2) }));
  });

  it('legt die Seite genau einmal an', () => {
    const first = ensureCharPage([], { doc: doc(), ownerName: 'Ilka', sets: SETS, order: 0, now: 1 });
    expect(first.created).toBe(true);
    const again = ensureCharPage([first.page], { doc: doc(), ownerName: 'Ilka', sets: SETS, order: 0, now: 2 });
    expect(again.created).toBe(false);
    expect(again.page).toBe(first.page);
    // Auch im Papierkorb entsteht keine zweite.
    const trashed = { ...first.page, deletedAt: 5 };
    expect(ensureCharPage([trashed], { doc: doc(), ownerName: 'Ilka', sets: SETS, order: 0, now: 2 }).page).toBe(trashed);
  });

  it('ohne Feldliste: Werte-Block ohne Bindung', () => {
    const p = newCharPage({ doc: doc({ [P.value('str')]: en(14, 2) }), ownerName: 'Ilka', sets: [], order: 0, now: 1 });
    expect(statsOf(p)).toMatchObject({ def: null, fields: [], values: { str: 14 } });
  });

  it('speichert nie Rechnungsergebnisse', () => {
    const p = make(doc({ [P.value('strmod')]: en(5, 2), [P.value('str')]: en(16, 2), [P.value('init')]: en(3, 2) }));
    // Rechnungsfeld übergangen. Initiative ist ein eigener Wert des Spielers und bleibt, auch wenn er gerade der
    // Vorgabe (Stä-Mod 3) gleicht – der Werte-Block spiegelt die Einträge genau.
    expect(statsOf(p).values).toEqual({ str: 16, init: 3 });
    // In den Einträgen bleibt alles (nichts geht verloren).
    expect(Object.keys(charOfPage(p)?.e ?? {}).sort()).toEqual(['name', 'v/init', 'v/str', 'v/strmod']);
  });

  it('ein eigener Wert, der zufällig seiner Vorgabe gleicht, bleibt in Weltwerk wie auf dem Handy', () => {
    // Spieler: Initiative 5 von Hand (Vorgabe 3), dann Stä auf 20 – die Vorgabe ergibt nun auch 5.
    let p = make(doc({ [P.value('str')]: en(16, 2), [P.value('init')]: en(5, 3) }));
    p = applyCharToPage(p, { e: { [P.value('str')]: en(20, 4) }, rev: 2 }, SETS).page;
    expect(statsOf(p).values).toEqual({ str: 20, init: 5 });
    // Stä wieder 16: Weltwerk zeigt weiter die 5 des Spielers, nicht die Vorgabe 3.
    p = applyCharToPage(p, { e: { [P.value('str')]: en(16, 5) }, rev: 3 }, SETS).page;
    expect(statsOf(p).values).toEqual({ str: 16, init: 5 });
    // Und daraus entsteht keine Änderung des Spielleiters.
    expect(pageChangeEntries(p, p, SETS, stamp(9))).toEqual({});
  });

  it('kommt nur ein Teil der Einträge für eine fehlende Seite, bleibt ihr Stand 0 (der nächste Abgleich holt alles)', () => {
    const p = newCharPage({ doc: { ...doc({ [P.value('hp')]: en({ cur: 10, max: 20 }, 5) }), rev: 12 }, ownerName: 'Ilka', sets: SETS, order: 0, now: 1, full: false });
    expect(charOfPage(p)?.rev).toBe(0);
    expect(ensureCharPage([], { doc: { ...doc(), rev: 12 }, ownerName: '', sets: SETS, order: 0, now: 1, full: true }).page).toSatisfy((x: Page) => charOfPage(x)?.rev === 12);
  });

  it('fehlt nur der Baustein der Figur, kommt er mit einem Teil zurück – mit Stand 0 und dem Wunsch nach allem', () => {
    const full = make(doc({ [P.value('str')]: en(14, 2) }));
    // Der Spielleiter hat den Baustein gelöscht; der Werte-Block steht noch.
    const without: Page = { ...full, content: { ...full.content, content: (full.content.content ?? []).filter((n) => (n.attrs?.['data'] as { kind?: string } | undefined)?.kind !== 'character') } };
    const r = applyCharToPage(without, { e: { [P.value('hp')]: en({ cur: 10, max: 20 }, 9) }, rev: 12, full: false }, SETS);
    expect(r.ok).toBe(true);
    expect(r.needsFull).toBe(true);
    expect(charOfPage(r.page)?.rev).toBe(0);
    // Mit dem ganzen Stand gilt der Stand des Dienstes wieder.
    const again = applyCharToPage(r.page, { ...doc({ [P.value('str')]: en(14, 2), [P.value('hp')]: en({ cur: 10, max: 20 }, 9) }), rev: 12, full: true }, SETS);
    expect(again.needsFull).toBeUndefined();
    expect(charOfPage(again.page)?.rev).toBe(12);
  });

  it('ein neu angelegter Werte-Block bekommt alle Werte, nicht nur die geänderten', () => {
    const full = make(doc({ [P.value('str')]: en(14, 2) }));
    const without: Page = { ...full, content: { ...full.content, content: (full.content.content ?? []).filter((n) => (n.attrs?.['data'] as { kind?: string } | undefined)?.kind !== 'stats') } };
    const r = applyCharToPage(without, { e: { [P.value('dex')]: en(12, 9) }, rev: 2, full: false }, SETS);
    expect(statsOf(r.page).values).toEqual({ str: 14, dex: 12 });
    expect(charOfPage(r.page)?.rev).toBe(2);
  });
});

describe('Abgleich', () => {
  const slText: DocNode[] = [
    { type: 'paragraph', content: [{ type: 'text', text: 'Hat ihren Bruder in Brekka verloren.' }] },
    { type: 'secret', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Der Bruder lebt.' }] }] },
  ];
  const withText = (p: Page): Page => ({ ...p, content: { ...p.content, content: [...slText, ...(p.content.content ?? [])] } });

  it('der Seitentext des Spielleiters bleibt unberührt', () => {
    const p = withText(make());
    const r = applyCharToPage(p, { e: { [P.value('str')]: en(15, 5), notes: en('Neu', 5) }, rev: 4 }, SETS);
    expect(r.ok).toBe(true);
    const before = p.content.content ?? [];
    const after = r.page.content.content ?? [];
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(after.at(-1)).toBe(before.at(-1));
    expect(after).toHaveLength(before.length);
    expect(charOfPage(r.page)?.rev).toBe(4);
    // Kein Text der Seite steht im Baustein.
    expect(JSON.stringify(characterBlock(r.page))).not.toContain('Bruder');
  });

  it('beide ändern verschiedene Felder: beides bleibt', () => {
    let p = make();
    p = commitLocalEntries(p, { [P.value('str')]: en(15, 10, 'sl') }, SETS).page;
    p = applyCharToPage(p, { e: { [P.value('dex')]: en(13, 11) }, rev: 2 }, SETS).page;
    expect(statsOf(p).values).toEqual({ str: 15, dex: 13 });
    expect(characterBlock(p)?.history).toEqual([]);
  });

  it('beide ändern dasselbe Feld: der spätere gilt, der andere liegt im Verlauf und lässt sich zurückholen', () => {
    let p = make();
    p = commitLocalEntries(p, { [P.value('str')]: en(15, 10, 'sl') }, SETS).page;
    const r = applyCharToPage(p, { e: { [P.value('str')]: en(17, 12) }, rev: 2 }, SETS);
    expect(statsOf(r.page).values['str']).toBe(17);
    const lost = characterBlock(r.page)?.history ?? [];
    expect(lost).toEqual([{ path: 'v/str', v: 15, s: stamp(10), replacedAt: 12 }]);
    // Später eintreffender älterer Wert ändert nichts mehr, landet aber nicht doppelt im Verlauf.
    const again = applyCharToPage(r.page, { e: { [P.value('str')]: en(15, 10, 'sl') } }, SETS);
    expect(statsOf(again.page).values['str']).toBe(17);
    expect(characterBlock(again.page)?.history).toHaveLength(1);
    // Zurückholen: neuer Stempel, der alte Wert gilt wieder und geht in den Ausgang.
    const back = commitLocalEntries(again.page, restoreEntries(lost[0] as LostValue, stamp(20)), SETS).page;
    expect(statsOf(back).values['str']).toBe(15);
    expect(characterBlock(back)?.outbox).toEqual({ 'v/str': en(15, 20, 'sl') });
  });

  it('Grabstein entfernt den Wert aus dem Werte-Block', () => {
    let p = make(doc({ [P.value('str')]: en(14, 2) }));
    p = applyCharToPage(p, { e: { [P.value('str')]: en(null, 3) } }, SETS).page;
    expect(statsOf(p).values).toEqual({});
  });

  it('ergänzt fehlende Blöcke am Ende, statt etwas zu verlieren', () => {
    const bare: Page = { ...newPage({ id: 'pc-figur1', parentId: null, order: 0, now: 1, area: 'party' }), content: { type: 'doc', content: slText } };
    const r = applyCharToPage(bare, { e: doc().e, rev: 1, owner: 'spieler1' }, SETS);
    expect(r.ok).toBe(true);
    expect(r.page.content.content?.slice(0, 2)).toEqual(slText);
    expect(charOfPage(r.page)?.owner).toBe('spieler1');
    expect(r.page.title).toBe('Wren Ascher');
  });

  it('meldet ein neues Bild, holt es aber nicht selbst', () => {
    const hash = 'b'.repeat(64);
    expect(applyCharToPage(make(), { e: { img: en(hash, 3) } }, SETS).image).toBe(hash);
    expect(applyCharToPage(make(), { e: { notes: en('x', 3) } }, SETS).image).toBeUndefined();
  });

  it('ack leert den Ausgang', () => {
    let p = commitLocalEntries(make(), { [P.value('str')]: en(15, 10, 'sl'), notes: en('x', 11, 'sl') }, SETS).page;
    p = ackOutbox(p, { rev: 3, acked: { 'v/str': stamp(10) } });
    expect(characterBlock(p)?.outbox).toEqual({ notes: en('x', 11, 'sl') });
    p = ackOutbox(p, { rev: 4, acked: { notes: stamp(12) } });
    expect(characterBlock(p)?.outbox).toBeUndefined();
    expect(charOfPage(p)?.rev).toBe(4);
  });

  it('Rundreise ohne Verlust: Figur → Seite → Datei → Figur', () => {
    const d = doc({ [P.value('str')]: en(14, 2), [P.item('a1', 'name')]: en('Dolch', 3), 'lvl/1': en({ cls: 'x' }, 4), [P.value('strmod')]: en(9, 5) });
    const p = make(d);
    expect(charOfPage(p)).toEqual(d);
    const block = characterBlock(p);
    expect(reviveCharacterBlock(JSON.parse(JSON.stringify(block)))).toEqual(block);
    expect(reviveCharacterBlock({ id: 'x', char: null })).toBeNull();
  });
});

describe('Verlauf', () => {
  it('neuestes zuerst, ohne Doppel, höchstens 200', () => {
    const lost = (i: number): LostValue => ({ path: 'v/str', v: i, s: stamp(i), replacedAt: i + 1 });
    let h: LostValue[] = [];
    for (let i = 0; i < HISTORY_MAX + 30; i++) h = addHistory(h, [lost(i)]);
    expect(h).toHaveLength(HISTORY_MAX);
    expect(h[0]?.v).toBe(HISTORY_MAX + 29);
    expect(addHistory(h, [lost(HISTORY_MAX + 29)])).toHaveLength(HISTORY_MAX);
  });

  it('Zurückholen eines Teils eines entfernten eigenen Eintrags bringt seine Art mit', () => {
    const history: LostValue[] = [
      { path: 'own/o1/dmg', v: '1W6 Feuer', s: stamp(2), replacedAt: 5 },
      { path: 'own/o1/kind', v: 'attack', s: stamp(1), replacedAt: 5 },
    ];
    const entries = { 'own/o1/kind': { v: null, s: stamp(5) }, 'own/o1/dmg': { v: null, s: stamp(5) } };
    expect(restoreEntries(history[0]!, stamp(9), { history, entries })).toEqual({ 'own/o1/dmg': { v: '1W6 Feuer', s: stamp(9) }, 'own/o1/kind': { v: 'attack', s: stamp(9) } });
    // Lebt die Art noch, bleibt es beim einen Pfad.
    expect(Object.keys(restoreEntries(history[0]!, stamp(9), { history, entries: { 'own/o1/kind': { v: 'attack', s: stamp(1) } } }))).toEqual(['own/o1/dmg']);
  });

  it('Laufendes beim Spielen verdrängt keinen Text', () => {
    let h: LostValue[] = addHistory([], [{ path: 'st/backstory', v: 'Ein langer Text', s: stamp(1), replacedAt: 1 }]);
    for (let i = 0; i < 400; i++) {
      const running: LostValue[] = [
        { path: 'v/hp', v: { cur: i, max: 30 }, s: stamp(10 + i), replacedAt: 10 + i },
        { path: `use/x/y${i % 3}`, v: 1, s: stamp(10 + i), replacedAt: 10 + i },
        { path: 'st/cond-prone', v: true, s: stamp(10 + i), replacedAt: 10 + i },
      ];
      h = addHistory(h, running);
    }
    expect(h.some((l) => l.path === 'st/backstory')).toBe(true);
    expect(h.filter(isRunningLost)).toHaveLength(HISTORY_RUNNING_MAX);
    expect(isRunningLost({ path: 'v/str', v: 14 })).toBe(false);
    expect(isRunningLost({ path: 'st/note-quests', v: 'x' })).toBe(false);
  });
});

describe('Seite → Einträge', () => {
  const base: Stats = { title: '', def: SET.ref, fields: FIELDS, values: { str: 14, hp: { cur: 9, max: 12 }, dex: 12 } };

  it('liefert nur Geändertes, Entferntes als Grabstein', () => {
    const next: Stats = { ...base, values: { str: 14, hp: { cur: 4, max: 12 }, lvl: 2 } };
    expect(statsToEntries(base, next, FIELDS, stamp(30))).toEqual({
      'v/hp': en({ cur: 4, max: 12 }, 30, 'sl'),
      'v/lvl': en(2, 30, 'sl'),
      'v/dex': en(null, 30, 'sl'),
    });
    expect(statsToEntries(base, { ...base, values: { ...base.values } }, FIELDS, stamp(30))).toEqual({});
  });

  it('Rechnungen zählen nie; ein Wert gleich seiner Vorgabe gilt als entfernt', () => {
    const withInit: Stats = { ...base, values: { ...base.values, init: 5 } };
    const sameAsAuto: Stats = { ...base, values: { ...base.values, init: 2, strmod: 99 } };
    expect(statsToEntries(withInit, sameAsAuto, FIELDS, stamp(31))).toEqual({ 'v/init': en(null, 31, 'sl') });
  });

  it('Titel und Werte-Block werden Einträge, der übrige Text nie', () => {
    const p = make(doc({ [P.value('str')]: en(14, 2) }));
    const textOnly: Page = { ...p, content: { ...p.content, content: [...(p.content.content ?? []), { type: 'paragraph', content: [{ type: 'text', text: 'Geheim' }] }] } };
    expect(pageChangeEntries(p, textOnly, SETS, stamp(40))).toEqual({});
    const renamed = { ...p, title: 'Wren die Schnelle' };
    expect(pageChangeEntries(p, renamed, SETS, stamp(40))).toEqual({ name: en('Wren die Schnelle', 40, 'sl') });
    const hurt = commitLocalEntries(p, { [P.value('hp')]: en({ cur: 3, max: 12 }, 41, 'sl') }, SETS).page;
    expect(pageChangeEntries(p, hurt, SETS, stamp(42))).toEqual({ 'v/hp': en({ cur: 3, max: 12 }, 42, 'sl') });
  });
});

describe('Gebaute Figur: Werte aus dem Charakterbau im Werte-Block', () => {
  // Erfundene Ableitung: Stä 15 und TP 12/12, sobald eine Klasse gewählt ist.
  const derive = (e: Record<string, Entry>) => (e['lvl/1'] && e['lvl/1'].v !== null ? { str: 15, hp: { cur: 12, max: 12 }, init: 2 } : null);

  it('spiegelt die Regelwerte, eigene Werte gehen vor, Einträge entstehen keine', () => {
    const page = make(doc({ 'v/dex': en(14, 1) }));
    const r = applyCharToPage(page, { e: { 'lvl/1': en({ cls: 'k', hp: null }, 2), 'v/str': en(17, 2) } }, SETS, derive);
    expect(statsOf(r.page).values).toMatchObject({ str: 17, hp: { cur: 12, max: 12 }, dex: 14, init: 2 });
    expect(characterBlock(r.page)?.char.e['v/hp']).toBeUndefined();
    // Eigener Wert weg (Grabstein): die Regel steht wieder da.
    const back = applyCharToPage(r.page, { e: { 'v/str': en(null, 3) } }, SETS, derive);
    expect(statsOf(back.page).values['str']).toBe(15);
  });

  it('ohne Wahlen bleibt alles wie bisher (nur eigene Werte)', () => {
    const r = applyCharToPage(make(), { e: { 'v/dex': en(12, 2) } }, SETS, derive);
    expect(statsOf(r.page).values).toEqual({ dex: 12 });
  });

  it('eine Eingabe gleich der Regel wird kein eigener Wert, eine andere schon', () => {
    const built = applyCharToPage(make(), { e: { 'lvl/1': en({ cls: 'k', hp: null }, 2) } }, SETS, derive).page;
    const edit = (v: number): Page => {
      const b = inlineBlock(built, statsBlockId(built.id));
      if (b?.kind !== 'stats') throw new Error('kein Werte-Block');
      const stats = { ...b.stats, values: { ...b.stats.values, str: v } };
      return { ...built, content: { ...built.content, content: (built.content.content ?? []).map((n) => (n.attrs?.['data'] === b ? { ...n, attrs: { ...n.attrs, data: { ...b, stats } } } : n)) } };
    };
    expect(pageChangeEntries(built, edit(16), SETS, stamp(5), derive)).toEqual({ 'v/str': { v: 16, s: stamp(5) } });
  });

  it('refreshDerivedStats zieht nach, wenn sich nur das Regelwerk ändert – sonst null', () => {
    const built = applyCharToPage(make(), { e: { 'lvl/1': en({ cls: 'k', hp: null }, 2) } }, SETS, derive).page;
    expect(refreshDerivedStats(built, SETS, derive)).toBeNull();
    const next = refreshDerivedStats(built, SETS, () => ({ str: 9 }));
    expect(next && statsOf(next).values['str']).toBe(9);
    expect(refreshDerivedStats(make(), SETS, derive)).toBeNull();
  });
});

describe('Am Spieltisch', () => {
  it('lifeOfPage findet die TP der Figur', () => {
    const p = make(doc({ [P.value('hp')]: en({ cur: 7, max: 12 }, 2) }));
    expect(lifeOfPage(p, SETS)).toEqual({ name: 'TP', cur: 7, max: 12, write: { kind: 'stats', blockId: 'pc-figur1-stats', fieldId: 'hp', pool: true } });
  });

  it('neue Figuren werden der Gruppe nur angeboten', () => {
    const p = make();
    const other = newPage({ id: 'ort', parentId: null, order: 0, now: 1 });
    expect(partyOffers([], [p, other]).map((x) => x.id)).toEqual(['pc-figur1']);
    expect(partyOffers(['pc-figur1'], [p, other])).toEqual([]);
    expect(partyOffers([], [{ ...p, deletedAt: 3 }])).toEqual([]);
  });
});
