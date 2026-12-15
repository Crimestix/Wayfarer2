import { describe, expect, it } from 'vitest';
import { blockSources } from './blocks';
import { lifeOfPage } from './desk';
import { formulaResults } from './formula';
import { lifeOf } from './stats';
import { linkedIds, plainText } from './links';
import { newPage } from './pages';
import { searchPages } from './search';
import {
  addEntry, adoptSections, bookBlank, bookEditText, bookInput, bookOrder, bookText, bookView, canAdopt, dissolve, ENTRY_MARKS, entryNodes, firstPlaceholder, frameOf, frameOutline, frameProblem, frameRoles,
  entryRange, isSlot, lifeAdjust, missingKinds, moveEntry, moveEntryToSection, moveSection, removeEntry, removeSection,
 restoreNodes, sectionInsertIndex, sectionNodes, statblockNode, statInlineNodes, STATBLOCK, type BookSeg, type BookView,
} from './statblock';
import type { StatField, StatLayout, Stats } from './stats';
import type { DocNode, Page } from './types';

// Eine erfundene Welt: Felder und Anordnung wie in einem Buch, ohne Regelwerk.
const F = (id: string, name: string, type: StatField['type'] = 'text', more: Partial<StatField> = {}): StatField => ({ id, name, type, ...more });
const fields: StatField[] = [
  F('kopf', 'Kopfzeile'),
  F('gr', 'Größe'),
  F('art', 'Art'),
  F('ges', 'Gesinnung'),
  F('rk', 'RK', 'number'),
  F('ini', 'Initiative', 'number', { sign: true }),
  F('iniw', 'Initiativewert', 'number'),
  F('tp', 'TP', 'pool', { life: true }),
  F('kraft', 'Kraft', 'number'),
  F('kraft-mod', 'Kraft-Mod', 'formula', { expr: 'abrunden((Kraft - 10) / 2)', sign: true }),
  F('kraft-rw', 'Kraft-RW', 'number', { sign: true }),
  F('ep', 'EP', 'number'),
  F('ep-hort', 'EP im Hort', 'number'),
  F('hg', 'HG'),
  F('notiz', 'Notiz'),
  F('kaputt', 'Kaputt', 'formula', { expr: 'Quatsch + 1' }),
];
const layout: StatLayout = {
  parts: [
    { kind: 'subtitle', tpl: [{ first: [[{ f: 'kopf' }], [{ f: 'gr' }, ', ', { f: 'art' }, ', ', { f: 'ges' }]] }] },
    {
      kind: 'lines',
      lines: [
        { label: 'RK', tpl: [{ f: 'rk' }] },
        { label: 'Initiative', join: true, tpl: [{ f: 'ini' }, { opt: [' (', { f: 'iniw' }, ')'] }] },
        { label: 'TP', tpl: [{ f: 'tp' }] },
      ],
    },
    { kind: 'grid', grid: { heads: ['Mod', 'RW'], split: 3, rows: ['A', 'B', 'C', 'D', 'E'].map((l, i) => ({ label: l, fields: i === 0 ? ['kraft', 'kraft-mod', 'kraft-rw'] : ['fehlt'] })).concat([{ label: 'F', fields: ['kraft'] }]) } },
    { kind: 'lines', lines: [{ label: 'HG', tpl: [{ f: 'hg' }, { opt: [' (EP ', { f: 'ep' }, { opt: [' oder ', { f: 'ep-hort' }, ' im Hort'] }, ')'] }] }, { label: 'Kaputt', tpl: [{ f: 'kaputt' }] }] },
  ],
  sections: [
    { key: 'traits', title: 'Merkmale', initial: true },
    { key: 'actions', title: 'Aktionen', initial: true, presets: [{ label: 'Nahkampf', name: '[Angriff]', body: [[{ type: 'i', text: 'Treffer:' }, ' [5] Schaden.']] }] },
    { key: 'legendary', title: 'Legendäre Aktionen', intro: [[{ type: 'b', text: 'Anwendungen legendärer Aktionen:' }, ' [3]. Danach …']] },
    { key: 'mythic', title: 'Mythische Aktionen' },
    { key: 'lair', title: 'Hortaktionen' },
  ],
  entryEnd: ':',
};
const kinds = layout.sections;
const stats = (values: Stats['values']): Stats => ({ title: '', def: null, fields, values });
const view = (values: Stats['values'], opened: string[] = [], showAll = false): BookView => {
  const s = stats(values);
  return bookView(layout, fields, s, formulaResults(s, fields), new Set(opened), showAll);
};
const segText = (segs: readonly BookSeg[]) => segs.map((s) => (s.t === 'text' ? s.text : s.empty ? '–' : s.text)).join('');
const lines = (v: BookView) => v.parts.flatMap((p) => (p.kind === 'lines' ? p.lines.map((l) => `${l.label} ${segText(l.segs)}`.trim()) : p.kind === 'subtitle' ? [`~${segText(p.segs)}`] : []));

const full = { kopf: 'Großer Drache, böse', gr: 'Groß', art: 'Drache', ges: 'böse', rk: 17, ini: 7, iniw: 17, tp: { cur: 150, max: 150 }, kraft: 21, 'kraft-rw': 5, ep: 5900, 'ep-hort': 7200, hg: '10' };

describe('Kopf wie im Buch', () => {
  it('zeigt Zeilen mit Werten, Klammern nur mit allen Werten darin, Tausenderpunkt und echtes Minus', () => {
    expect(lines(view(full))).toEqual(['~Großer Drache, böse', 'RK 17', 'Initiative +7 (17)', 'TP 150', 'HG 10 (EP 5.900 oder 7.200 im Hort)']);
    const { ['ep-hort']: _, iniw: __, ...less } = full;
    expect(lines(view({ ...less, ini: -1 }))).toContain('Initiative −1');
    expect(lines(view(less))).toContain('HG 10 (EP 5.900)');
    const { ep: ___, ...noEp } = full;
    expect(lines(view(noEp))).toContain('HG 10');
  });

  it('wählt bei „first“ die erste vollständige Möglichkeit, sonst die mit einem Wert, sonst nichts', () => {
    const { kopf: _, ...noHead } = full;
    expect(lines(view(noHead))[0]).toBe('~Groß, Drache, böse');
    expect(lines(view({ gr: 'Groß' }))[0]).toBe('~Groß, –, –');
    expect(view({}).parts.some((p) => p.kind === 'subtitle')).toBe(false);
  });

  it('rechnet Rechnungen, zeigt Hinweise und Vorräte', () => {
    const v = view({ ...full, tp: { cur: 120, max: 150 } });
    expect(lines(v)).toContain('TP 120 / 150');
    const grid = v.parts.find((p) => p.kind === 'grid');
    if (grid?.kind !== 'grid') throw new Error('kein Raster');
    expect(segText(grid.halves[0]![0]!.cells)).toBe('21+5+5');
    const kaputt = view({ ...full }).parts.flatMap((p) => (p.kind === 'lines' ? p.lines : [])).find((l) => l.label === 'Kaputt');
    expect(kaputt).toBeUndefined();
    const all = view({}, [], true).parts.flatMap((p) => (p.kind === 'lines' ? p.lines : [])).find((l) => l.label === 'Kaputt');
    const seg = all?.segs[0];
    expect(seg?.t === 'field' && seg.calc && seg.empty && seg.hint?.startsWith('Rechnung:')).toBe(true);
  });

  it('teilt das Raster in 3 + 3 und zeigt fehlende Felder als „–“', () => {
    const grid = view({}).parts.find((p) => p.kind === 'grid');
    if (grid?.kind !== 'grid') throw new Error('kein Raster');
    expect(grid.heads).toEqual(['Mod', 'RW']);
    expect(grid.halves.map((h) => h.map((r) => r.label))).toEqual([['A', 'B', 'C'], ['D', 'E', 'F']]);
    expect(segText(grid.halves[0]![1]!.cells)).toBe('–––');
    expect(grid.halves[1]![2]!.cells).toHaveLength(3);
  });

  it('nennt nicht angeordnete Felder als „Weitere Werte“ und Verborgenes für „+ Wert“', () => {
    const v = view({ ...full, notiz: 'riecht nach Schwefel' });
    expect(v.rest.map((f) => f.id)).toEqual(['notiz']);
    const rest = v.parts[v.parts.length - 1];
    expect(rest?.kind === 'lines' && rest.rest).toBe(true);
    expect(lines(v)).toContain('Notiz riecht nach Schwefel');
    // Kopfzeile gezeigt → Größe, Art, Gesinnung gelten als gezeigt (eine Unterzeile, eine Quelle) – nicht unter
    // „+ Wert“ und nicht unter „Weitere Werte“. Rechnungen nie.
    expect(v.hidden.map((f) => f.id)).toEqual([]);
    expect(lines(v).some((l) => l.startsWith('Größe'))).toBe(false);
    expect(view({}).hidden.map((f) => f.id)).toContain('notiz');
    // Ohne Kopfzeile kommt die Unterzeile aus Größe, Art, Gesinnung – die Kopfzeile bleibt über „+ Wert“ erreichbar
    // und geht vor, sobald sie geöffnet ist.
    const { kopf: _k, ...noHead } = full;
    expect(view(noHead).hidden.map((f) => f.id)).toEqual(['kopf', 'notiz']);
    expect(lines(view(noHead, ['kopf']))[0]).toBe('~–');
  });

  it('öffnet Zeilen mit „+ Wert“ und zeigt mit „alle“ jede Zeile mit „–“', () => {
    expect(lines(view({ hg: '1' }))).toEqual(['HG 1']);
    expect(lines(view({ hg: '1' }, ['rk']))).toEqual(['RK –', 'HG 1']);
    expect(lines(view({ hg: '1' }, ['ep']))).toContain('HG 1 (EP –)');
    // Geöffnet, aber sonst nirgends zu sehen: unter den weiteren Werten.
    expect(lines(view({ hg: '1' }, ['notiz']))).toContain('Notiz –');

    const all = lines(view({}, [], true));
    expect(all).toContain('RK –');
    expect(all).toContain('HG – (EP – oder – im Hort)');
    expect(all[0]).toBe('~–');
  });

  it('zeigt Zeilen mit „always“ auch leer, und Zahlen mit Vorgabe-Rechnung mit ihrem Ergebnis', () => {
    const l2: StatLayout = { ...layout, parts: [{ kind: 'lines', lines: [{ label: 'Notiz', always: true, tpl: [{ f: 'notiz' }] }, { label: 'RW', tpl: [{ f: 'rw2' }] }] }] };
    const f2 = [...fields, F('rw2', 'RW2', 'number', { sign: true, auto: '[Kraft-Mod]' })];
    const v = (values: Stats['values']) => {
      const s: Stats = { title: '', def: null, fields: f2, values };
      return bookView(l2, f2, s, formulaResults(s, f2), new Set(), false);
    };
    expect(lines(v({}))).toEqual(['Notiz –']);
    expect(lines(v({ kraft: 21 })).slice(0, 2)).toEqual(['Notiz –', 'RW +5']);
    expect(lines(v({ kraft: 21, rw2: 9 })).slice(0, 2)).toEqual(['Notiz –', 'RW +9']);
    expect(bookText(f2[f2.length - 1]!, undefined, { value: -1 })).toBe('−1');
  });

  it('ordnet die Werte für Enter und Tab wie gesehen, ohne Rechnungen', () => {

    expect(bookOrder(view(full))).toEqual(['kopf', 'rk', 'ini', 'iniw', 'tp', 'kraft', 'kraft-rw', 'hg', 'ep', 'ep-hort']);
  });

  it('schreibt Werte wie im Buch', () => {
    expect(bookText(F('x', 'X', 'number'), 12345)).toBe('12.345');
    expect(bookText(F('x', 'X', 'number', { sign: true }), -1)).toBe('−1');
    expect(bookText(F('x', 'X', 'number', { sign: true }), 0)).toBe('+0');
    expect(bookText(F('x', 'X', 'pool'), { cur: 150, max: 150 })).toBe('150');
    expect(bookText(F('x', 'X', 'pool'), { cur: 0, max: 1500 })).toBe('0 / 1.500');
    expect(bookText(F('x', 'X'), '  ')).toBe('');
    expect(bookText(F('x', 'X', 'formula', { sign: true }), undefined, { value: 3 })).toBe('+3');
    expect(bookText(F('x', 'X', 'formula'), undefined, { hint: 'Rechnung: leer' })).toBe('');
  });

  it('erkennt einen frischen Kasten und gibt Werte zum Bearbeiten lesbar zurück', () => {
    expect(bookBlank(layout, fields, stats({}))).toBe(true);
    expect(bookBlank(layout, fields, stats({ notiz: 'nur ungenannt' }))).toBe(true);
    expect(bookBlank(layout, fields, stats({ rk: 3 }))).toBe(false);
    expect(bookEditText(F('x', 'X', 'number'), 5900)).toBe('5900');
    expect(bookEditText(F('x', 'X', 'number', { sign: true }), 7)).toBe('+7');
    expect(bookEditText(F('x', 'X', 'pool'), { cur: 120, max: 150 })).toBe('120/150');
    expect(bookEditText(F('x', 'X', 'pool'), { cur: 150, max: 150 })).toBe('150');
    expect(bookEditText(F('x', 'X'), undefined)).toBe('');
  });

  it('hebt einen vollen Vorrat mit einer Zahl ganz an; am Tisch zieht „−7“ ab', () => {
    const tp = F('tp', 'TP', 'pool');
    expect(bookInput(tp, { cur: 150, max: 150 }, '180')).toEqual({ cur: 180, max: 180 });
    expect(bookInput(tp, { cur: 120, max: 150 }, '130')).toBe('130');
    expect(bookInput(tp, { cur: 150, max: 150 }, '-7')).toBe('-7');
    expect(lifeAdjust(tp, { cur: 10, max: 10 }, '−7')).toBe('−7');
    expect(lifeAdjust(F('lp', 'LP', 'number'), 12, '−7')).toBe('5');
    expect(lifeAdjust(F('lp', 'LP', 'number'), 12, 'x')).toBeNull();
  });
});

// ---------------------------------------------------------------- Rahmen

const text = (t: string, marks?: string[]): DocNode => (marks ? { type: 'text', text: t, marks: marks.map((type) => ({ type })) } : { type: 'text', text: t });
const p = (...content: DocNode[]): DocNode => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
const h = (t: string, level = 3): DocNode => ({ type: 'heading', attrs: { level }, content: [text(t)] });
const entry = (name: string, rest = ' Tut etwas.') => p(text(name, ['bold', 'italic']), text(rest));
const statsNode = (id = 's1', values: Stats['values'] = {}): DocNode => ({ type: 'wwBlock', attrs: { data: { id, kind: 'stats', stats: { title: '', def: null, fields, values } } } });
const frame = (...rest: DocNode[]) => statblockNode(statsNode(), rest);
const names = (n: DocNode) => (n.content ?? []).map((c) => (c.type === 'wwBlock' ? '#' : c.type === 'heading' ? `H:${(c.content ?? []).map((x) => x.text).join('')}` : (c.content ?? [])[0]?.text ?? '¶'));

describe('Rahmen', () => {
  const f = frame(p(text('vorn')), h('Merkmale'), entry('Amphibisch:'), p(text('weiter')), h('Aktionen'), entry('Biss:'), entry('Klaue:'), h('Legendäre Aktionen'), p(text('Anwendungen:', ['bold']), text(' 3.')), entry('Peitsche:'), h('Eigenes'));

  it('erkennt Rollen und Abschnitte', () => {
    expect(frameRoles(f)).toEqual(['stats', 'lead', 'heading', 'entry', 'cont', 'heading', 'entry', 'entry', 'heading', 'intro', 'entry', 'heading']);
    expect(frameOutline(f, kinds).map((s) => [s.at, s.end, s.kind])).toEqual([[2, 5, 'traits'], [5, 8, 'actions'], [8, 11, 'legendary'], [11, 12, null]]);
    // Umbenannt = eigene Art.
    expect(frameOutline(frame(h('Merkmale der Bestie')), kinds)[0]?.kind).toBeNull();
    // Groß/klein und Leerzeichen sind egal.
    expect(frameOutline(frame(h('  legendäre   aktionen ')), kinds)[0]?.kind).toBe('legendary');
  });

  it('setzt neue Abschnitte in der Reihenfolge des Buches ein', () => {
    // Mythische Aktionen nach Legendären, vor Hortaktionen.
    const g = frame(h('Aktionen'), h('Legendäre Aktionen'), p(), h('Hortaktionen'));
    expect(sectionInsertIndex(g, kinds, 'mythic')).toBe(4);
    expect(sectionInsertIndex(g, kinds, 'traits')).toBe(1);
    // Eigene am Ende; ohne spätere Art hinter die letzte bekannte, vor Eigenes.
    expect(sectionInsertIndex(f, kinds, null)).toBe(12);
    expect(sectionInsertIndex(f, kinds, 'lair')).toBe(11);
    expect(sectionInsertIndex(frame(), kinds, 'traits')).toBe(1);
    expect(missingKinds(f, kinds).map((k) => k.key)).toEqual(['mythic', 'lair']);
  });

  it('baut Abschnitte und Einträge aus dem kleinen Format', () => {
    expect(statInlineNodes(['a ', { type: 'b', text: 'fett' }, { type: 'i', text: 'schräg' }, ''])).toEqual([text('a '), text('fett', ['bold']), text('schräg', ['italic'])]);
    const legendary = sectionNodes(kinds[2]!);
    expect(legendary.map((n) => n.type)).toEqual(['heading', 'paragraph', 'paragraph']);
    expect(legendary[0]).toEqual(h('Legendäre Aktionen'));
    expect(legendary[2]).toEqual({ type: 'paragraph' });
    expect(firstPlaceholder(legendary)).toEqual({ node: 1, from: 33, to: 36 });
    const e = entryNodes({ name: 'Legendäre Resistenz', usage: '3-mal täglich', body: [['Besteht.'], ['Zweiter.']] }, ':');
    expect(e).toEqual([p(text('Legendäre Resistenz (3-mal täglich):', ['bold', 'italic']), text(' '), text('Besteht.')), p(text('Zweiter.'))]);
    expect(e[0]!.content![0]!.marks).toEqual(ENTRY_MARKS);
    expect(firstPlaceholder(entryNodes(kinds[1]!.presets![0]!, ':'))).toEqual({ node: 0, from: 0, to: 9 });
    expect(firstPlaceholder([p(text('nichts'))])).toBeNull();
    // Verweise zählen als ein Zeichen.
    expect(firstPlaceholder([p({ type: 'pageLink', attrs: { id: 'x' } }, text(' [a]'))])).toEqual({ node: 0, from: 2, to: 5 });
  });

  it('schiebt, entfernt und holt Abschnitte zurück', () => {
    expect(names(moveSection(f, 5, -1)!).slice(2, 8)).toEqual(['H:Aktionen', 'Biss:', 'Klaue:', 'H:Merkmale', 'Amphibisch:', 'weiter']);
    expect(moveSection(f, 2, -1)).toBeNull();
    expect(moveSection(f, 11, 1)).toBeNull();
    const r = removeSection(f, 5);
    expect(r.removed).toHaveLength(3);
    expect(r.index).toBe(5);
    expect(names(r.frame)).not.toContain('Biss:');
    expect(restoreNodes(r.frame, r.index, r.removed)).toEqual(f);
  });

  it('schiebt Einträge mit Alt+Pfeil, über Überschriften hinweg, nicht über die Ränder', () => {
    // Klaue vor Biss.
    expect(names(moveEntry(f, 7, -1)!).slice(5, 8)).toEqual(['H:Aktionen', 'Klaue:', 'Biss:']);
    // Biss nach oben ans Ende der Merkmale.
    expect(names(moveEntry(f, 6, -1)!).slice(2, 7)).toEqual(['H:Merkmale', 'Amphibisch:', 'weiter', 'Biss:', 'H:Aktionen']);
    // Amphibisch (mit Fortsetzung) nach unten an den Anfang der Aktionen.
    expect(names(moveEntry(f, 3, 1)!).slice(2, 7)).toEqual(['H:Merkmale', 'H:Aktionen', 'Amphibisch:', 'weiter', 'Biss:']);
    // Klaue nach unten: hinter die Einleitung der Legendären Aktionen.
    expect(names(moveEntry(f, 7, 1)!).slice(7, 11)).toEqual(['H:Legendäre Aktionen', 'Anwendungen:', 'Klaue:', 'Peitsche:']);
    expect(moveEntry(f, 3, -1)).toBeNull();
    expect(moveEntry(frame(h('A'), entry('X:')), 2, 1)).toBeNull();
    expect(moveEntry(f, 4, 1)).toBeNull();
  });

  it('setzt einen Eintrag ans Ende eines Abschnitts, an die Stelle eines leeren Absatzes', () => {
    const g = frame(h('Merkmale'), p(), h('Aktionen'));
    const r = addEntry(g, 1, [entry('Neu:')]);
    expect(names(r.frame)).toEqual(['#', 'H:Merkmale', 'Neu:', 'H:Aktionen']);
    expect(r.index).toBe(2);
    const r2 = addEntry(f, 5, [entry('Neu:')]);
    expect(names(r2.frame).slice(5, 9)).toEqual(['H:Aktionen', 'Biss:', 'Klaue:', 'Neu:']);
  });

  it('mit den Arten: die Einleitung ist nur so lang wie die der Art; die leere Zeile danach ist Platz für einen Eintrag', () => {
    // Neuer Abschnitt „Legendäre Aktionen“: Überschrift, Einleitung, leere Zeile – getippt wird dort ein Eintrag.
    const g = frame(...sectionNodes(kinds[2]!));
    expect(frameRoles(g, kinds)).toEqual(['stats', 'heading', 'intro', 'cont']);
    expect(isSlot(g, 3, frameRoles(g, kinds))).toBe(true);
    // Ohne Arten wie bisher (alles vor dem ersten Eintrag ist Einleitung).
    expect(frameRoles(g)).toEqual(['stats', 'heading', 'intro', 'intro']);
    // Text ohne fett-kursiven Namen nach der Einleitung sieht nicht wie die Einleitung aus.
    const typed = frame(...sectionNodes(kinds[2]!).slice(0, 2), p(text('Schlag. Der Wurm schlägt zu.')));
    expect(frameRoles(typed, kinds)[3]).toBe('cont');
    // Eigene Abschnitte und Arten ohne Einleitung haben keine; ein Eintrag bleibt ein Eintrag.
    expect(frameRoles(frame(h('Eigenes'), p(text('Notiz')), p()), kinds)).toEqual(['stats', 'heading', 'cont', 'cont']);
    expect(frameRoles(f, kinds)).toEqual(frameRoles(f));
    // Eine leere Einleitung zählt nicht; leere Zeilen hinter Einträgen sind auch Platz.
    expect(isSlot(f, 3, frameRoles(f, kinds))).toBe(false);
    const h2 = frame(h('Aktionen'), entry('Biss:'), p());
    expect(isSlot(h2, 3, frameRoles(h2, kinds))).toBe(true);
  });

  it('entfernt Einträge und setzt sie in einen anderen Abschnitt (mit Fortsetzungen)', () => {
    expect(entryRange(f, 4)).toEqual({ start: 3, end: 5 });
    expect(entryRange(f, 2)).toBeNull();
    const r = removeEntry(f, 3);
    expect(r.removed.map((n) => (n.content ?? [])[0]?.text)).toEqual(['Amphibisch:', 'weiter']);
    expect(names(r.frame).slice(2, 4)).toEqual(['H:Merkmale', 'H:Aktionen']);
    expect(removeEntry(f, 4).removed).toEqual([]);
    // Amphibisch (mit Fortsetzung) ans Ende der Aktionen.
    const m = moveEntryToSection(f, 3, 5)!;
    expect(names(m.frame).slice(2, 8)).toEqual(['H:Merkmale', 'H:Aktionen', 'Biss:', 'Klaue:', 'Amphibisch:', 'weiter']);
    expect(m.index).toBe(6);
    // Peitsche nach oben in die Merkmale.
    const up = moveEntryToSection(f, 10, 2)!;
    expect(names(up.frame).slice(2, 6)).toEqual(['H:Merkmale', 'Amphibisch:', 'weiter', 'Peitsche:']);
    // In einen leeren Abschnitt: an die Stelle seiner leeren Zeile.
    const g = frame(h('Aktionen'), entry('Biss:'), h('Reaktionen'), p());
    expect(names(moveEntryToSection(g, 2, 3)!.frame)).toEqual(['#', 'H:Aktionen', 'H:Reaktionen', 'Biss:']);
    expect(moveEntryToSection(f, 3, 4)).toBeNull();
    expect(moveEntryToSection(f, 4, 5)).toBeNull();
  });

  it('löst sich verlustfrei auf und meldet Probleme', () => {
    expect(dissolve(f)).toEqual(f.content);
    expect(frameProblem(f)).toBeNull();
    expect(frameProblem({ type: STATBLOCK, content: [p(text('x'))] })).toBe('no-stats');
    expect(frameProblem(frame(p(), frame()))).toBe('nested');
    expect(frameProblem(frame({ type: 'blockquote', content: [frame()] }))).toBe('nested');
  });
});

// ---------------------------------------------------------------- Seiten aus 0.1.12

describe('Übernehmen', () => {
  const old = (): DocNode => ({
    type: 'doc',
    content: [
      p(text('Davor')),
      statsNode('s1'),
      p(),
      h('Merkmale', 2),
      p(text('Amphibisch:', ['bold']), text(' Atmet.')),
      p(text('Zweiter Absatz.')),
      h('Aktionen', 2),
      p(text('Biss:', ['bold']), text(' Treffer.')),
      h('Legendäre Aktionen', 2),
      p(text('Anwendungen legendärer Aktionen:', ['bold']), text(' 3.')),
      p(text('Peitsche:', ['bold']), text(' Schlägt.')),
      p(),
      h('Geschichte', 2),
      p(text('Lebt im See.')),
    ],
  });
  const plain = (nodes: readonly DocNode[]) => nodes.map((n) => (n.type === 'wwBlock' ? '#' : JSON.stringify((n.content ?? []).map((x) => x.text)))).join('|');

  it('holt die Abschnitte in den Rahmen – Text und Reihenfolge bleiben', () => {
    const doc = old();
    const out = adoptSections(doc, 's1', kinds)!;
    expect(out.content?.map((n) => n.type)).toEqual(['paragraph', STATBLOCK, 'paragraph', 'heading', 'paragraph']);
    const fr = out.content![1]!;
    expect(frameRoles(fr)).toEqual(['stats', 'lead', 'heading', 'entry', 'cont', 'heading', 'entry', 'heading', 'intro', 'entry']);
    expect(fr.content!.filter((n) => n.type === 'heading').every((n) => n.attrs?.['level'] === 3)).toBe(true);
    expect(fr.content![3]!.content![0]!.marks).toEqual(ENTRY_MARKS);
    expect(fr.content![8]!.content![0]!.marks).toEqual([{ type: 'bold' }]);
    // Aufgelöst: gleicher Text in gleicher Reihenfolge; außerhalb unberührt (dieselben Objekte).
    expect(plain([out.content![0]!, ...dissolve(fr), ...out.content!.slice(2)])).toBe(plain(doc.content!));
    expect(out.content![0]).toBe(doc.content![0]);
    expect(out.content![3]).toBe(doc.content![12]);
    expect(canAdopt(doc, 's1', kinds)).toBe(true);
  });

  it('übernimmt nichts ohne passende Überschrift in der Nähe', () => {
    const doc: DocNode = { type: 'doc', content: [statsNode('s1'), p(text('a')), p(text('b')), p(text('c')), h('Merkmale')] };
    expect(adoptSections(doc, 's1', kinds)).toBeNull();
    expect(adoptSections({ type: 'doc', content: [statsNode('s1'), h('Geschichte'), h('Merkmale')] }, 's1', kinds)).toBeNull();
    expect(adoptSections(old(), 'anderer', kinds)).toBeNull();
    expect(canAdopt(old(), 's1', [])).toBe(false);
    // Schon im Rahmen: nicht noch einmal.
    expect(adoptSections(adoptSections(old(), 's1', kinds)!, 's1', kinds)).toBeNull();
  });

  it('findet den Rahmen eines Werte-Blocks in jeder Tiefe', () => {
    const fr = frame(h('Merkmale'));
    const page = { content: { type: 'doc', content: [{ type: 'wwColumns', content: [{ type: 'wwColumn', content: [fr] }] }] }, tabs: [] } satisfies Pick<Page, 'content' | 'tabs'>;
    expect(frameOf(page, 's1')).toBe(fr);
    expect(frameOf(page, 's2')).toBeNull();
  });
});

// ---------------------------------------------------------------- Text, Suche, Verweise, Lebenspunkte

describe('Rahmen im übrigen Weltwerk', () => {
  const values = { hg: '10', notiz: 'Dunkelsicht 36 m', tp: { cur: 40, max: 150 } };
  const fr = statblockNode(statsNode('s1', values), [h('Aktionen'), p(text('Griff:', ['bold', 'italic']), text(' Ziel ist '), { type: 'pageLink', attrs: { id: 'gepackt', label: 'Gepackt' } }, text('.'))]);
  const page: Page = { ...newPage({ id: 'w', parentId: null, order: 0, now: 0, title: 'Seeschlange', area: null }), content: { type: 'doc', content: [fr] } };

  it('zählt Werte nur auf Wunsch zum Text – die Suche findet sie', () => {
    expect(plainText(page.content, { stats: true })).toContain('Notiz Dunkelsicht 36 m');
    expect(plainText(page.content, { stats: true })).toContain('TP 150');
    expect(plainText(page.content)).not.toContain('Dunkelsicht');
    expect(plainText(page.content)).toContain('Griff: Ziel ist Gepackt.');
    expect(searchPages([page], 'Dunkelsicht').map((x) => x.page.id)).toEqual(['w']);
  });

  it('findet Verweise in Einträgen und den Werte-Block im Rahmen', () => {
    expect(linkedIds(page.content).has('gepackt')).toBe(true);
    const found = blockSources(page);
    expect(found.map((b) => b.id)).toEqual(['s1']);
    const b = found[0]!;
    expect(b.kind === 'stats' && lifeOf(b.stats, b.stats.fields)?.cur).toBe(40);
    expect(lifeOfPage(page, [])).toMatchObject({ cur: 40, max: 150, write: { kind: 'stats', blockId: 's1', fieldId: 'tp' } });
  });
});

