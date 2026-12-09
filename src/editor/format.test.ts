import { describe, expect, it } from 'vitest';
import { looksLikeUrl, normalizeUrl } from './format';

describe('Weblinks', () => {
  it('erkennt Adressen, aber keine Wörter', () => {
    expect(looksLikeUrl('https://beispiel.de/a')).toBe(true);
    expect(looksLikeUrl('beispiel.de')).toBe(true);
    expect(looksLikeUrl('www.beispiel.de')).toBe(true);
    expect(looksLikeUrl('Hafenstadt')).toBe(false);
    expect(looksLikeUrl('zwei Wörter.de')).toBe(false);
  });
  it('ergänzt https://', () => {
    expect(normalizeUrl('beispiel.de')).toBe('https://beispiel.de');
    expect(normalizeUrl(' http://x.de ')).toBe('http://x.de');
  });
});
