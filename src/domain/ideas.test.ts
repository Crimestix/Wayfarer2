import { describe, expect, it } from 'vitest';
import { addIdea, appendParagraph, editIdea, ideaTitle, ideaToParagraph, removeAppended, removeIdea, restoreIdea, reviveIdeas, sameNode, undoSceneAction, undoTakeInto } from './ideas';
import { newPage } from './pages';
import { EMPTY_STORY, reviveStory } from './questions';
import { EMPTY_DOC, type DocNode, type Page } from './types';

// Erfundene Einfälle für eine erfundene Geschichte um eine Glocke.
const para = (text: string): DocNode => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });

describe('Ideen', () => {
  it('legt neue Ideen vorn an, ohne leere und doppelte', () => {
    let s = addIdea(EMPTY_STORY, 'a', '  Die Glocke läutet rückwärts  ', 1);
    s = addIdea(s, 'b', 'Ein Rabe bringt den Schlüssel', 2);
    expect(s.ideas.map((i) => i.id)).toEqual(['b', 'a']);
    expect(s.ideas[1]).toEqual({ id: 'a', text: 'Die Glocke läutet rückwärts', createdAt: 1, updatedAt: 1 });
    expect(addIdea(s, 'c', '   ', 3)).toBe(s);
    expect(addIdea(s, 'a', 'Noch einmal', 3)).toBe(s);
    expect(EMPTY_STORY.ideas).toEqual([]);
  });

  it('ändert Text, lässt auch leeren Text stehen', () => {
    const s = addIdea(EMPTY_STORY, 'a', 'Turm', 1);
    const edited = editIdea(s, 'a', 'Turm ohne Treppe', 5);
    expect(edited.ideas[0]).toMatchObject({ text: 'Turm ohne Treppe', createdAt: 1, updatedAt: 5 });
    expect(editIdea(edited, 'a', 'Turm ohne Treppe', 6)).toBe(edited);
    expect(editIdea(edited, 'fehlt', 'x', 6)).toBe(edited);
    expect(editIdea(edited, 'a', '', 7).ideas).toHaveLength(1);
  });

  it('nimmt heraus und holt an die alte Stelle zurück', () => {
    let s = addIdea(EMPTY_STORY, 'a', 'eins', 1);
    s = addIdea(s, 'b', 'zwei', 2);
    s = addIdea(s, 'c', 'drei', 3);
    const { story, removed } = removeIdea(s, 'b');
    expect(story.ideas.map((i) => i.id)).toEqual(['c', 'a']);
    expect(removed).toEqual({ idea: s.ideas[1], index: 1 });
    expect(restoreIdea(story, removed!.idea, removed!.index)).toEqual(s);
    expect(restoreIdea(s, removed!.idea, 0)).toBe(s);
    expect(removeIdea(s, 'fehlt')).toEqual({ story: s, removed: null });
  });

  it('macht aus einer Idee einen Absatz', () => {
    expect(ideaToParagraph('  Ein Rabe  ')).toEqual(para('Ein Rabe'));
    expect(ideaToParagraph('Zeile eins\nZeile zwei')).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Zeile eins' }, { type: 'hardBreak' }, { type: 'text', text: 'Zeile zwei' }],
    });
    expect(ideaToParagraph('   ')).toEqual({ type: 'paragraph' });
  });

  it('hängt den Absatz ans Ende und nimmt genau ihn wieder heraus', () => {
    const before = doc(para('Die Gruppe erreicht den Turm.'));
    const { doc: after, appended } = appendParagraph(before, para('Ein Rabe'));
    expect(after.content).toEqual([para('Die Gruppe erreicht den Turm.'), para('Ein Rabe')]);
    expect(appended).toMatchObject({ at: 1, replacedEmpty: false });
    expect(removeAppended(after, appended)).toEqual(before);
    // Inzwischen umgeschrieben: der Text bleibt, wie er ist.
    const changed = { ...after, content: [para('Die Gruppe erreicht den Turm.'), para('Ein Rabe krächzt')] };
    expect(removeAppended(changed, appended)).toBeNull();
    // Davor etwas eingefügt: der Absatz wird trotzdem gefunden.
    const shifted = { ...after, content: [para('Neu oben'), ...(after.content ?? [])] };
    expect(removeAppended(shifted, appended)?.content).toEqual([para('Neu oben'), para('Die Gruppe erreicht den Turm.')]);
  });

  it('findet den Absatz auch, nachdem der Editor ihn gespeichert hat (leere Attribute, andere Schlüsselreihenfolge)', () => {
    const before = doc(para('Die Gruppe erreicht den Turm.'));
    const { doc: after, appended } = appendParagraph(before, ideaToParagraph('Ein Rabe\nkrächzt'));
    // So schreibt der Editor jeden Absatz zurück: mit `attrs: { textAlign: null }`, die Schlüssel in eigener Reihenfolge.
    const saved: DocNode = {
      type: 'doc',
      content: (after.content ?? []).map((n) => ({ attrs: { textAlign: null }, ...n })),
    };
    expect(sameNode(saved.content?.[1], appended.paragraph)).toBe(true);
    expect(removeAppended(saved, appended)?.content).toEqual([{ attrs: { textAlign: null }, ...para('Die Gruppe erreicht den Turm.') }]);
    // Eine echte Ausrichtung ist eine Änderung.
    expect(sameNode({ ...para('Ein Rabe'), attrs: { textAlign: 'center' } }, para('Ein Rabe'))).toBe(false);
  });

  it('nimmt nie einen gleich lautenden Absatz anderswo im Text heraus', () => {
    const before = doc(para('Hinterhalt'), para('Die Gruppe rastet.'));
    const { doc: after, appended } = appendParagraph(before, para('Hinterhalt'));
    // Der angehängte Absatz wurde umgeschrieben; der eigene Absatz „Hinterhalt“ oben bleibt unberührt.
    const edited = { ...after, content: [para('Hinterhalt'), para('Die Gruppe rastet.'), para('Hinterhalt am Fluss')] };
    expect(removeAppended(edited, appended)).toBeNull();
    // Auch dahinter neu getippt: der angehängte steht umgeschrieben an seiner Stelle – nichts wird herausgenommen.
    const typedAfter = { ...after, content: [...(edited.content ?? []), para('Hinterhalt')] };
    expect(removeAppended(typedAfter, appended)).toBeNull();
    // Davor ein Absatz weggefallen: der unveränderte angehängte Absatz wird an seiner verschobenen Stelle gefunden.
    const shrunk = { ...after, content: [para('Die Gruppe rastet.'), para('Hinterhalt')] };
    expect(removeAppended(shrunk, appended)?.content).toEqual([para('Die Gruppe rastet.')]);
  });

  it('Zurücknehmen nach dem Übernehmen: die Idee kommt nur zurück, wenn der Absatz herausgenommen wurde', () => {
    const { doc: after, appended } = appendParagraph(doc(para('Am Ufer.')), para('Der Fährmann lügt'));
    expect(undoTakeInto({ content: after }, appended)).toEqual({ content: doc(para('Am Ufer.')), restoreIdea: true });
    const edited = doc(para('Am Ufer.'), para('Der Fährmann lügt nie'));
    expect(undoTakeInto({ content: edited }, appended)).toEqual({ content: null, restoreIdea: false });
    // Die Seite gibt es nicht mehr: die Idee kommt zurück, sonst wäre ihr Text nirgends.
    expect(undoTakeInto(undefined, appended)).toEqual({ content: null, restoreIdea: true });
  });

  it('Zurücknehmen nach „Als Szene anlegen“: ganz weg nur, wenn die Szene unberührt ist', () => {
    const scene: Page = { ...newPage({ id: 's', parentId: null, order: 0, now: 1, title: 'Der Fährmann', story: true }), storyKind: 'scene' };
    const other = newPage({ id: 'o', parentId: null, order: 1, now: 1, title: 'Ufer', story: true });
    expect(undoSceneAction(scene, scene, [scene, other])).toBe('remove');
    // Selbst geändert.
    const changed = { ...scene, summary: 'anders' };
    expect(undoSceneAction(scene, changed, [changed, other])).toBe('trash');
    // Eine Unterseite darunter (auch im Papierkorb) – die Szene selbst ist unverändert.
    const child = { ...newPage({ id: 'c', parentId: 's', order: 0, now: 2, title: 'Danach', story: true }) };
    expect(undoSceneAction(scene, scene, [scene, child])).toBe('trash');
    expect(undoSceneAction(scene, scene, [scene, { ...child, deletedAt: 3 }])).toBe('trash');
    // Von einer anderen Seite mit „@“ verwiesen.
    const linking = { ...other, content: doc({ type: 'paragraph', content: [{ type: 'pageLink', attrs: { id: 's' } }] }) };
    expect(undoSceneAction(scene, scene, [scene, linking])).toBe('trash');
    // Schon weg oder im Papierkorb: nichts zu tun.
    expect(undoSceneAction(scene, undefined, [other])).toBe('none');
    expect(undoSceneAction(scene, { ...scene, deletedAt: 5 }, [other])).toBe('none');
  });

  it('ersetzt den leeren Absatz am Ende eines neuen Textes und bringt ihn zurück', () => {
    const { doc: after, appended } = appendParagraph(EMPTY_DOC, para('Ein Rabe'));
    expect(after.content).toEqual([para('Ein Rabe')]);
    expect(appended.replacedEmpty).toBe(true);
    expect(removeAppended(after, appended)).toEqual(EMPTY_DOC);
    const noContent = appendParagraph({ type: 'doc' }, para('x'));
    expect(noContent.doc.content).toEqual([para('x')]);
    expect(removeAppended(noContent.doc, noContent.appended)).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });

  it('kürzt den Titel an einer Wortgrenze', () => {
    expect(ideaTitle('Ein Rabe bringt den Schlüssel')).toBe('Ein Rabe bringt den Schlüssel');
    expect(ideaTitle('Erste Zeile\nzweite Zeile')).toBe('Erste Zeile');
    const long = 'Die Glocke im Turm läutet jede Nacht rückwärts, und niemand im Dorf weiß, warum das so ist';
    const t = ideaTitle(long);
    expect(t.endsWith(' …')).toBe(true);
    expect(t.length).toBeLessThanOrEqual(62);
    expect(long.startsWith(t.slice(0, -2))).toBe(true);
    expect(t).toBe('Die Glocke im Turm läutet jede Nacht rückwärts, und niemand …');
    expect(ideaTitle('x'.repeat(80))).toBe(`${'x'.repeat(60)} …`);
  });

  it('liest Gespeichertes nachsichtig', () => {
    expect(reviveIdeas('kaputt')).toEqual([]);
    expect(
      reviveIdeas([{ id: 'a', text: 'Rabe', createdAt: 2 }, { id: 'a', text: 'doppelt' }, { text: 'ohne ID' }, 7, { id: 'b', text: 3, createdAt: 'gestern', updatedAt: 4 }]),
    ).toEqual([
      { id: 'a', text: 'Rabe', createdAt: 2, updatedAt: 2 },
      { id: 'b', text: '', createdAt: 0, updatedAt: 4 },
    ]);
    const s = addIdea(EMPTY_STORY, 'a', 'Rabe', 1);
    expect(reviveStory(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(reviveStory({ questions: [], ideas: [] })).toBe(EMPTY_STORY);
    expect(reviveStory({ questions: [], ideas: 'nein' })).toBe(EMPTY_STORY);
  });
});
