import { MOON_PHASES, moonFraction, moonPhaseIndex, type MoonDef } from '../domain/calendar';

/** Umriss des beleuchteten Teils. fraction: 0 = Neumond, 0,5 = Vollmond. */
function litPath(fraction: number, r: number): string {
  const f = ((fraction % 1) + 1) % 1;
  const waxing = f < 0.5;
  const k = Math.cos(2 * Math.PI * f);
  const rx = Math.max(Math.abs(k) * r, 0.001);
  const limb = waxing ? 1 : 0;
  const terminator = k > 0 ? (waxing ? 0 : 1) : waxing ? 1 : 0;
  return `M 0 ${-r} A ${r} ${r} 0 0 ${limb} 0 ${r} A ${rx} ${r} 0 0 ${terminator} 0 ${-r} Z`;
}

/**
 * Ein Mond in seiner Phase zum Zeitpunkt `time`. `phase` (0–7) zeichnet statt dessen genau diesen Abschnitt;
 * `tone` färbt ihn ruhig statt in der Farbe des Mondes.
 */
export function MoonGlyph({ moon, time, size = 22, phase, tone }: { moon: MoonDef; time: number; size?: number; phase?: number; tone?: string }) {
  const index = phase ?? moonPhaseIndex(moon, time);
  const label = `${moon.name}: ${MOON_PHASES[index] ?? ''}`;
  const color = tone ?? moon.color;
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" role="img" aria-label={label}>
      <title>{label}</title>
      <circle r="10" fill="var(--bg)" stroke={color} strokeOpacity="0.45" strokeWidth="1" />
      <path d={litPath(phase !== undefined ? phase / 8 : moonFraction(moon, time), 10)} fill={color} />
    </svg>
  );
}
