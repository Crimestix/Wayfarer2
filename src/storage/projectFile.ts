/** Ganzes Projekt als eine Datei (.weltwerk): Datenbank und alle Bilder. Packen und Entpacken macht die Rust-Seite. */

export const PROJECT_EXTENSION = 'weltwerk';
/** „Als Text exportieren“: eine lesbare Textdatei. */
export const TEXT_EXTENSION = 'md';

/** Hinweis für die Browser-Vorschau, wo es keine Dateien gibt. */
export const ONLY_IN_APP = 'Das geht nur in der installierten App, nicht in der Browser-Vorschau.';

/** Vorschlag für den Dateinamen: „<Projektname> <JJJJ-MM-TT>.weltwerk“ (oder mit anderer Endung), ohne Zeichen, die Windows oder macOS stören. */
export function exportFileName(projectName: string, date: Date, extension: string = PROJECT_EXTENSION): string {
  const safe = projectName
    .replace(/[<>:"/\\|?*]/g, '')
    .split('')
    .filter((c) => c.charCodeAt(0) >= 32)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${safe || 'Projekt'} ${day}.${extension}`;
}

/** Letzter Teil eines Pfads (Windows oder macOS). */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}
