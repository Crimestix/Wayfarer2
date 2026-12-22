/**
 * Würfelbare Werte eines Merkmals (Untote versengen „3W8 Gleißend“, Schneidende Worte „W8“) als Knöpfe. Würfelt der
 * Spieler dabei eine Nutzung weg (`spend`), wird sie mit verbraucht – die Meldung bietet „Rückgängig“.
 */
import type { FeatureValue } from '../../domain/sheetPlay';
import type { SheetCtx } from './types';

export function ValueRoll({ s, title, v, text }: { s: SheetCtx; title: string; v: FeatureValue; text?: string }) {
  if (!v.roll) return null;
  const { expr, type } = v.roll;
  return (
    <button type="button" className="cs-btn cs-act-heal" title={v.damage?.save || (v.spend ? `Verbraucht 1 × ${v.spend.label}` : undefined)} onClick={() => s.roll([title, type].filter(Boolean).join(' – '), expr, undefined, { ...(v.spend && !s.readOnly ? { spend: v.spend } : {}), ...(v.damage?.save ? { note: v.damage.save } : {}) })}>
      {text ?? [v.label !== title && !v.damage ? v.label : '', expr, type].filter(Boolean).join(' ')}
    </button>
  );
}
