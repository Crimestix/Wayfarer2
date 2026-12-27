/**
 * Zeitgrenze für Messungen in Tests. Auf dem Rechner des Spielleiters gilt sie genau; die Bau-Rechner von GitHub
 * (Umgebung `CI`) sind um ein Vielfaches langsamer und schwanken – dort zählt nur, dass nichts aus dem Ruder läuft.
 */
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
export const msLimit = (ms: number): number => (env?.['CI'] ? ms * 8 : ms);
