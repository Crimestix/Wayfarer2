/**
 * Seitenfenster eines Merkmals: Herkunft und Stufe, getroffene Wahlen, Hinweise, Nutzungen mit Kästchen und Rast,
 * darunter der Regeltext der Seite.
 */
import { Panel } from '../parts/Panel';
import type { PanelProps } from '../parts/types';
import { FeatureDetails, featureOrigin, featureText } from './Features';

export function FeaturePanel({ s, req }: PanelProps<'feature'>) {
  const cards = s.play.features.filter((x) => x.page === req.page);
  const f = cards.find((x) => x.block === req.block) ?? cards[0];
  const title = f?.title ?? s.rules?.page(req.page)?.title ?? 'Merkmal';
  const ft = f ? featureText(s, f) : null;
  const summary = ft?.summary ?? '';
  // Merkmal ohne eigene Seite: zuerst nur sein Abschnitt, sonst die ganze Seite.
  const text = (f && ft && !ft.own ? s.ruleText?.(req.page, f.title) : null) ?? s.ruleText?.(req.page);
  return (
    <Panel title={title} sub={f ? featureOrigin(f) : undefined} onClose={s.close}>
      {f && (
        <div className="cs-ft-panel">
          <FeatureDetails s={s} f={f} editMax />
        </div>
      )}
      {text ?? (summary ? <p className="cs-ft-summary">{summary}</p> : <p className="cs-muted">Kein Regeltext vorhanden.</p>)}
    </Panel>
  );
}
