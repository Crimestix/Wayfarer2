import { describe, expect, it } from 'vitest';
import {
  addCellLink, addColumn, cellLinks, cellOf, cellText, dropOrphanColumn, editColumn, emptyLevels, hiddenRows, levelRange, moveColumn, offerNewLink, orphanColumns, removeCellLink, removeColumn,
  restoreColumn, reviveLevels, setCellText, setLevelRange, shownLevels, type LevelColumn, type Levels,
} from './levels';

const ub: LevelColumn = { id: 'ub', name: 'Übungsbonus', type: 'number', sign: true };
const dice: LevelColumn = { id: 'w', name: 'Kampfkunst', type: 'text' };
const feats: LevelColumn = { id: 'm', name: 'Merkmale', type: 'refs' };
const base = (): Levels => ({ ...emptyLevels(), columns: [ub, dice, feats] });

describe('Stufen laden', () => {
  it('repariert Falsches, ohne Brauchbares zu verlieren', () => {
    expect(reviveLevels(null)).toEqual(emptyLevels());
    const l = reviveLevels({
      title: 'Mönch',
      first: 3,
      last: 'x',
      columns: [ub, { id: 'ub', name: 'doppelt' }, { name: 'ohne Kennung' }, { id: 'q', type: 'quatsch', sign: 'ja' }],
      rows: [
        { level: 5, cells: { ub: 3, w: '1W8', m: [{ id: 'p1', label: 'Angriff' }, { id: '' }, 7], leer: '  ', x: null } },
        { level: 1, cells: { ub: 2 } },
        { level: 5, cells: { ub: 99, q: 'neu' } },
        { level: 2.5, cells: { ub: 1 } },
        { level: 7, cells: {} },
      ],
      gone: { alt: 'Alt', x: 3 },
    });
    expect(l).toEqual({
      title: 'Mönch',
      first: 3,
      last: 20,
      columns: [ub, { id: 'q', name: '', type: 'number' }],
      rows: [
        { level: 1, cells: { ub: 2 } },
        { level: 5, cells: { ub: 3, w: '1W8', m: [{ id: 'p1', label: 'Angriff' }], q: 'neu' } },
      ],
      gone: { alt: 'Alt' },
    });
  });

  it('der Bereich bleibt brauchbar', () => {
    expect(levelRange(5, 2)).toEqual({ first: 5, last: 5 });
    expect(levelRange(1, 20000)).toEqual({ first: 1, last: 100 });
    expect(levelRange(0.4, 3.6)).toEqual({ first: 0, last: 4 });
    expect(shownLevels({ first: 3, last: 6 })).toEqual([3, 4, 5, 6]);
  });
});

describe('Zellen', () => {
  it('Zahl, Text und Leeres; nur Stufen mit Inhalt werden gespeichert', () => {
    let l = setCellText(base(), 5, ub, '+3');
    l = setCellText(l, 1, ub, '2');
    l = setCellText(l, 5, dice, ' 1W8 ');
    expect(l.rows).toEqual([
      { level: 1, cells: { ub: 2 } },
      { level: 5, cells: { ub: 3, w: '1W8' } },
    ]);
    // Unlesbares in einer Zahlenspalte bleibt als Text stehen.
    expect(cellOf(setCellText(l, 2, ub, 'viel'), 2, 'ub')).toBe('viel');
    l = setCellText(l, 1, ub, '—');
    l = setCellText(l, 5, dice, '');
    expect(l.rows).toEqual([{ level: 5, cells: { ub: 3 } }]);
    expect(setCellText(base(), 4, ub, '')).toEqual(base());
  });

  it('Verweise: anhängen ohne Doppel, entfernen', () => {
    let l = addCellLink(base(), 1, 'm', { id: 'p1', label: 'Kampfrausch' });
    l = addCellLink(l, 1, 'm', { id: 'p2', label: 'Ungerüstete Verteidigung' });
    expect(addCellLink(l, 1, 'm', { id: 'p1', label: 'anders' })).toBe(l);
    expect(cellLinks(cellOf(l, 1, 'm')).map((x) => x.id)).toEqual(['p1', 'p2']);
    l = removeCellLink(l, 1, 'm', 'p1');
    l = removeCellLink(l, 1, 'm', 'p2');
    expect(l.rows).toEqual([]);
    expect(cellLinks('Text')).toEqual([]);
  });

  it('Anzeige mit Vorzeichen und Titeln', () => {
    expect(cellText(2, ub)).toBe('+2');
    expect(cellText(-1, ub)).toBe('−1');
    expect(cellText(1.5, dice)).toBe('1,5');
    expect(cellText([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], feats)).toBe('A, B');
    expect(cellText(undefined, ub)).toBe('');
  });

  it('Stufen außerhalb des Bereichs bleiben gespeichert', () => {
    const l = setLevelRange(setCellText(base(), 18, ub, '6'), 1, 10);
    expect(l.rows).toHaveLength(1);
    expect(hiddenRows(l)).toEqual([18]);
    expect(hiddenRows(setLevelRange(l, 1, 20))).toEqual([]);
  });
});

describe('Spalten', () => {
  it('anlegen, ändern, verschieben', () => {
    let n = 0;
    let l = addColumn(emptyLevels(), { name: 'Wut', type: 'number' }, () => `c${++n}`);
    l = addColumn(l, { name: 'Schaden', type: 'text' }, () => `c${++n}`);
    expect(l.columns.map((c) => c.id)).toEqual(['c1', 'c2']);
    l = editColumn(l, 'c1', { sign: true, name: 'Kampfrausch' });
    expect(l.columns[0]).toEqual({ id: 'c1', name: 'Kampfrausch', type: 'number', sign: true });
    expect(editColumn(l, 'c1', { sign: undefined }).columns[0]).toEqual({ id: 'c1', name: 'Kampfrausch', type: 'number' });
    l = moveColumn(l, 'c2', -1);
    expect(l.columns.map((c) => c.id)).toEqual(['c2', 'c1']);
    expect(moveColumn(l, 'c2', -1)).toBe(l);
  });

  it('Entfernen behält die Zellen; zurückholen oder ausdrücklich verwerfen', () => {
    let l = setCellText(setCellText(base(), 1, dice, '1W6'), 5, dice, '1W8');
    l = removeColumn(l, 'w');
    expect(l.columns.map((c) => c.id)).toEqual(['ub', 'm']);
    expect(l.rows).toHaveLength(2);
    expect(orphanColumns(l)).toEqual([{ id: 'w', name: 'Kampfkunst', count: 2 }]);
    const back = restoreColumn(l, 'w');
    expect(back.columns[2]).toEqual({ id: 'w', name: 'Kampfkunst', type: 'text' });
    expect(back.gone).toBeUndefined();
    const dropped = dropOrphanColumn(l, 'w');
    expect(dropped.rows).toEqual([]);
    expect(dropped.gone).toBeUndefined();
    // Eine Spalte ohne Zellen hinterlässt nichts.
    expect(removeColumn(base(), 'ub').gone).toBeUndefined();
  });
});

describe('Verweise im Stufen-Block', () => {
  it('bietet „als Unterseite anlegen“ nur ohne Treffer gleichen Titels an', () => {
    expect(offerNewLink([], 'Runenzauber')).toBe(true);
    expect(offerNewLink([{ title: 'Runenzauber' }], ' runenzauber ')).toBe(false);
    expect(offerNewLink([{ title: 'Runenzauberei' }], 'Runenzauber')).toBe(true);
    expect(offerNewLink([], '  ')).toBe(false);
  });

  it('ein Zusatz am Verweis („einmalig“) bleibt beim Laden und Anhängen erhalten und erscheint im Text', () => {
    const raw = { ...base(), rows: [{ level: 2, cells: { m: [{ id: 'a', label: 'Tatendrang', note: 'einmalig' }, { id: 'b', label: 'B', note: '  ' }] } }] };
    const l = reviveLevels(raw);
    expect(cellOf(l, 2, 'm')).toEqual([{ id: 'a', label: 'Tatendrang', note: 'einmalig' }, { id: 'b', label: 'B' }]);
    expect(cellText(cellOf(l, 2, 'm'), feats)).toBe('Tatendrang (einmalig), B');
    expect(cellOf(addCellLink(base(), 9, 'm', { id: 'c', label: 'C', note: 'eine Anwendung' }), 9, 'm')).toEqual([{ id: 'c', label: 'C', note: 'eine Anwendung' }]);
  });

  it('zählen für „Wird erwähnt in“, nicht für Beteiligte einer Szene', async () => {
    const { linkedIds, mentionedIn } = await import('./links');
    const { newPage } = await import('./pages');
    const l = addCellLink(base(), 3, 'm', { id: 'merkmal', label: 'Merkmal' });
    const doc = { type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { id: 'b', kind: 'levels', levels: l } } }] };
    expect([...linkedIds(doc, { embeds: true })]).toEqual(['merkmal']);
    expect([...linkedIds(doc)]).toEqual([]);
    const klasse = { ...newPage({ id: 'k', parentId: null, order: 0, now: 0, title: 'Klasse' }), content: doc };
    expect(mentionedIn([klasse], 'merkmal').map((p) => p.id)).toEqual(['k']);
  });
});
