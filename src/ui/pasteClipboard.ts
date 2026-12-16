/**
 * Zwischenablage für „Aus Text übernehmen …“: HTML mit dem DOMParser des Browsers in den schlichten Baum (der Kern
 * kennt kein DOM), und der Hinweis beim Einfügen in eine leere Seite. Kein Speichern, kein Netz.
 */
import { htmlTreeFromDom } from '../domain/pasteHtml';
import { looksStructured } from '../domain/pasteParse';
import type { PasteHtmlNode } from '../domain/pasteTypes';

/** HTML der Zwischenablage als schlichter Baum; leeres oder unlesbares HTML → null (dann gilt der Klartext). */
export function clipboardTree(html: string | null): PasteHtmlNode | null {
  if (!html || html.trim() === '') return null;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return htmlTreeFromDom(doc.body);
  } catch {
    return null;
  }
}

/** Was in der Zwischenablage steht: HTML (wenn vorhanden) und Klartext. */
export function readClipboard(data: DataTransfer | null | undefined): { html: string | null; text: string } {
  const html = data?.getData('text/html') ?? '';
  return { html: html.trim() === '' ? null : html, text: data?.getData('text/plain') ?? '' };
}

/** Sieht der eingefügte Inhalt nach einem Regel-Eintrag aus? Nur für den Hinweis – eingefügt wird ohnehin. */
export function pasteLooksStructured(clip: { html: string | null; text: string }): boolean {
  if ((clip.html?.length ?? 0) < 600 && clip.text.length < 600) return false;
  try {
    return looksStructured(clipboardTree(clip.html), clip.text);
  } catch {
    return false;
  }
}
