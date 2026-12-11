/**
 * Tastenbeschriftungen für Windows und Mac. Im Programm stehen sie in Windows-Schreibweise
 * („Strg+Umschalt+S“); am Mac zeigt `keyLabel` die dort üblichen Zeichen (⇧⌘S).
 * Abgefragt wird am Mac ohnehin Cmd wie Strg – nur die Beschriftung ändert sich.
 */

export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent);

/** Übersetzt Tastenangaben in einem Text in Mac-Zeichen. Ohne Mac bleibt der Text, wie er ist. */
export function keyLabel(text: string, mac: boolean = IS_MAC): string {
  if (!mac) return text;
  return text
    .replace(/Strg\+Alt\+/g, '⌃⌥')
    .replace(/Strg\+Umschalt\+/g, '⇧⌘')
    .replace(/Strg[+ ]/g, '⌘')
    .replace(/Umschalt\+/g, '⇧')
    .replace(/Alt\+/g, '⌥');
}
