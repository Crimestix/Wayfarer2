// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, it } from 'vitest';
import type { BlockData } from '../domain/blocks';
import { blockWriteTransaction, ExternalBlocks } from './blockWrite';
import { Smart } from './Blocks';

const stats = (hp: number): BlockData => ({ kind: 'stats', id: 'pc-x-stats', stats: { title: '', def: null, fields: [], values: { hp } } });

const create = () =>
  new Editor({
    extensions: [StarterKit, Smart, ExternalBlocks],
    content: { type: 'doc', content: [{ type: 'wwBlock', attrs: { data: stats(20) } }, { type: 'paragraph', content: [{ type: 'text', text: 'Notiz' }] }] },
  });

const hpOf = (e: Editor): unknown => {
  let hp: unknown;
  e.state.doc.descendants((n) => {
    const d = n.type.name === 'wwBlock' ? (n.attrs['data'] as BlockData) : null;
    if (d?.kind === 'stats') hp = d.stats.values['hp'];
  });
  return hp;
};

describe('blockWriteTransaction', () => {
  it('Werte von außen überstehen ein Strg+Z des Spielleiters (nicht in „Rückgängig“)', () => {
    const e = create();
    // Der Spielleiter tippt im Seitentext …
    e.chain().focus('end').insertContent(' mit Tippfehler').run();
    // … währenddessen setzt ein Spieler die TP auf 10.
    const tr = blockWriteTransaction(e.state, 'pc-x-stats', stats(10), { history: false });
    expect(tr).not.toBeNull();
    if (tr) e.view.dispatch(tr);
    expect(hpOf(e)).toBe(10);
    e.commands.undo();
    expect(e.state.doc.textContent).toBe('Notiz');
    expect(hpOf(e)).toBe(10);
    e.destroy();
  });

  it('ein eigener früherer Schritt am Block setzt den Wert von außen beim Rückgängig nicht zurück', () => {
    const e = create();
    const own = blockWriteTransaction(e.state, 'pc-x-stats', stats(15));
    if (own) e.view.dispatch(own);
    const remote = blockWriteTransaction(e.state, 'pc-x-stats', stats(10), { history: false });
    if (remote) e.view.dispatch(remote);
    e.commands.undo();
    expect(hpOf(e)).toBe(10);
    e.destroy();
  });

  it('ändert der Spielleiter den Block danach selbst, nimmt Rückgängig nur das zurück (bis zum Stand von außen)', () => {
    const e = create();
    const remote = blockWriteTransaction(e.state, 'pc-x-stats', stats(10), { history: false });
    if (remote) e.view.dispatch(remote);
    const own = blockWriteTransaction(e.state, 'pc-x-stats', stats(8));
    if (own) e.view.dispatch(own);
    expect(hpOf(e)).toBe(8);
    e.commands.undo();
    expect(hpOf(e)).toBe(10);
    e.destroy();
  });

  it('ohne Angabe bleibt die Änderung rückgängig machbar (eigene Fläche am Tisch wie bisher)', () => {
    const e = create();
    const tr = blockWriteTransaction(e.state, 'pc-x-stats', stats(12));
    if (tr) e.view.dispatch(tr);
    e.commands.undo();
    expect(hpOf(e)).toBe(20);
    e.destroy();
  });

  it('findet den Block nicht (oder doppelt) → null', () => {
    const e = create();
    expect(blockWriteTransaction(e.state, 'fehlt', stats(1))).toBeNull();
    e.destroy();
  });
});
