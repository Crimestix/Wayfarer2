// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { afterEach, describe, expect, it } from 'vitest';
import { Callout, Secret, Shortcuts } from './nodes';

let editor: Editor | null = null;

function makeEditor(): Editor {
  editor = new Editor({
    extensions: [
      StarterKit,
      TaskList,
      TaskItem,
      TableKit,
      Details.configure({ persist: true }),
      DetailsSummary,
      DetailsContent,
      Secret,
      // Ohne React: einfache Darstellung statt der React-Ansicht.
      Callout.extend({ addNodeView: () => null }),
      Shortcuts,
    ],
    content: '<p></p>',
  });
  return editor;
}

/** Tippt Zeichen für Zeichen, wie über die Tastatur – so greifen die Eingaberegeln. */
function type(ed: Editor, text: string) {
  for (const ch of text) {
    const { from, to } = ed.state.selection;
    const handled = ed.view.someProp('handleTextInput', (f) => f(ed.view, from, to, ch, () => ed.state.tr.insertText(ch, from, to)));
    if (!handled) ed.view.dispatch(ed.state.tr.insertText(ch, from, to));
  }
}

const firstType = (ed: Editor) => ed.getJSON().content?.[0]?.type;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe('Kürzel am Zeilenanfang', () => {
  it('?? macht ein Geheimnis', () => {
    const ed = makeEditor();
    type(ed, '??Text');
    expect(firstType(ed)).toBe('secret');
    expect(ed.getText().trim()).toBe('Text');
  });

  it('!! macht einen Hinweis-Kasten', () => {
    const ed = makeEditor();
    type(ed, '!!');
    expect(firstType(ed)).toBe('callout');
  });

  it('>> macht einen offenen Aufklapper', () => {
    const ed = makeEditor();
    type(ed, '>>');
    const first = ed.getJSON().content?.[0];
    expect(first?.type).toBe('details');
    expect(first?.attrs?.['open']).toBe(true);
  });

  it('[] macht eine Aufgabe', () => {
    const ed = makeEditor();
    type(ed, '[]');
    expect(firstType(ed)).toBe('taskList');
  });

  it('=== macht eine Tabelle', () => {
    const ed = makeEditor();
    type(ed, '===');
    expect(ed.getJSON().content?.some((n) => n.type === 'table')).toBe(true);
  });

  it('mitten im Satz bleibt alles Text', () => {
    const ed = makeEditor();
    type(ed, 'Was?? Nein!! a>>b');
    expect(firstType(ed)).toBe('paragraph');
    expect(ed.getText()).toBe('Was?? Nein!! a>>b');
  });
});
