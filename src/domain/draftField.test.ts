import { describe, expect, it } from 'vitest';
import { draftFlush, draftReceived, draftReset, draftTyped, fieldDraft } from './draftField';

describe('draftField', () => {
  it('nur angetippt: ein neuer Stand gilt sofort, Verlassen speichert nichts', () => {
    const d = draftReceived(fieldDraft('Stand 1'), 'Stand 2');
    expect(d.draft).toBe('Stand 2');
    expect(draftFlush(d).commit).toBeNull();
  });

  it('getippt: der Entwurf bleibt, auch wenn von außen etwas kommt, und wird einmal gespeichert', () => {
    const d = draftReceived(draftTyped(fieldDraft('a'), 'ab'), 'x');
    expect(d.draft).toBe('ab');
    const f = draftFlush(d);
    expect(f.commit).toBe('ab');
    expect(draftFlush(f.next).commit).toBeNull();
  });

  it('nach dem Speichern in der Pause: das Echo nimmt kein Leerzeichen weg, ein fremder Stand gilt', () => {
    const f = draftFlush(draftTyped(fieldDraft(''), 'Hallo '));
    const echo = draftReceived(f.next, 'Hallo');
    expect(echo.draft).toBe('Hallo ');
    expect(draftFlush(echo).commit).toBeNull();
    expect(draftReceived(echo, 'Hallo Welt').draft).toBe('Hallo Welt');
  });

  it('Unbrauchbares und Escape zeigen wieder den Wert', () => {
    const f = draftFlush(draftTyped(fieldDraft('3'), 'drei'), (v) => /^\d+$/.test(v));
    expect(f).toMatchObject({ commit: null, next: { draft: '3', dirty: false } });
    expect(draftReset(draftTyped(fieldDraft('3'), '4'))).toEqual(fieldDraft('3'));
  });

  it('kam beim Tippen ein fremder Text, meldet das Speichern ihn als ungesehen – einmal', () => {
    const f = draftFlush(draftReceived(draftTyped(fieldDraft('Stand 1'), 'Stand 1 A'), 'Stand 1\nB'));
    expect(f).toMatchObject({ commit: 'Stand 1 A', unseen: 'Stand 1\nB' });
    const next = draftFlush(draftTyped(draftReceived(f.next, 'Stand 1 A'), 'Stand 1 AA'));
    expect(next).toMatchObject({ commit: 'Stand 1 AA', unseen: null });
  });

  it('das eigene Echo beim Weitertippen und ein zurückgenommener fremder Text gelten nicht als ungesehen', () => {
    const f = draftFlush(draftTyped(fieldDraft(''), 'Ha'));
    const typing = draftReceived(draftTyped(f.next, 'Hallo'), 'Ha');
    expect(draftFlush(typing)).toMatchObject({ commit: 'Hallo', unseen: null });
    expect(draftFlush(draftReceived(typing, 'fremd')).unseen).toBe('fremd');
    expect(draftFlush(draftReceived(draftReceived(typing, 'fremd'), 'Ha')).unseen).toBeNull();
  });
});
