/** Kurztexte der Bausteine nennen Vorräte und Spalten beim Namen, nie bei der inneren Kennung. */
import { describe, expect, it } from 'vitest';
import { choiceText, effectText, withNames } from './ruleForm';
import { ruleNamesOf } from './ruleNames';
import { rulePages, sameRulePages } from './rulesRefresh';
import { newPage } from './pages';

const names = ruleNamesOf([
  { title: 'Glutkunst', levels: { title: '', first: 1, last: 20, columns: [{ id: 'paste-c-glutwuerfel', name: 'Glutwürfel', type: 'text' }], rows: [] }, rules: [{ id: 'r', rule: { variant: 'feature', levels: [1], choices: [], effects: [{ t: 'uses', id: 'glut-dice', count: 2, rest: 'long' }, { t: 'uses', id: 'u1', label: 'Egal', count: 1, rest: 'long' }] } }] },
]);
const title = withNames(() => null, () => names);

describe('Namen in Kurztexten', () => {
  it('Vorrat und Spalte anderer Seiten', () => {
    expect(effectText({ t: 'onInitiative', target: 'glut-dice', refillTo: 2 }, title)).toBe('Bei Initiative: Glutkunst auffüllen bis 2');
    expect(effectText({ t: 'columnValue', column: 'paste-c-glutwuerfel', label: 'Würfel' }, title)).toBe('Würfel: Spalte Glutwürfel');
    expect(choiceText({ id: 'a', label: 'Zauber', count: { column: 'paste-c-glutwuerfel' }, from: { from: 'skills' } }, title)).toContain('nach Spalte Glutwürfel');
    expect(names.uses.has('u1')).toBe(false);
  });
  it('ohne bekannten Namen lesbar, nie mit Vorsilbe', () => {
    expect(effectText({ t: 'columnValue', column: 'paste-c-vorbereitete-zauber', label: 'Zahl' })).toBe('Zahl: Spalte Vorbereitete zauber');
    expect(effectText({ t: 'action', activation: 'bonus', uses: 'rune-points' })).toContain('Nutzung Rune points');
  });
  it('ein noch leerer Zauber ohne Platz sagt das', () => {
    expect(effectText({ t: 'spellCast' })).toBe('Zauber ohne Zauberplatz: noch kein Zauber gewählt');
  });
});

it('Auffrischen wird neu geprüft, sobald sich eine Regelseite ändert – auch zurück', () => {
  const a = newPage({ id: 'a', parentId: null, order: 0, now: 1, title: 'A', area: 'rules' });
  const story = newPage({ id: 'b', parentId: null, order: 1, now: 1, title: 'B' });
  const checked = rulePages([a, story]);
  expect(checked.map((p) => p.id)).toEqual(['a']);
  expect(sameRulePages(checked, [a, { ...story }])).toBe(true);
  expect(sameRulePages(checked, [{ ...a }, story])).toBe(false);
});
