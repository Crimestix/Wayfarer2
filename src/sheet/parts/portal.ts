/**
 * Wohin Fenster und Meldungen des Bogens gezeichnet werden: über alles. Steht der Bogen in einem offenen `<dialog>`
 * (Fenster der Figur am Spieltisch), dann dort hinein – alles andere läge dahinter und nähme keinen Klick an.
 */
export function portalRoot(): HTMLElement {
  const open = document.querySelectorAll<HTMLElement>('dialog[open]');
  return open[open.length - 1] ?? document.body;
}
