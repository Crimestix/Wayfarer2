/**
 * Seitenfenster eines Merkmals: Herkunft und Stufe, getroffene Wahlen, Hinweise, Nutzungen mit Kästchen und Rast,
 * darunter der Regeltext der Seite.
 */
import { healButtonLabel } from '../../domain/sheetPlay';
import { longListPicks } from '../../domain/ruleSearch';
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
  // Eine Wahl aus einer langen Liste (Anrufungen, Metamagie …): zuerst nur das Gewählte, der ganze Text zum Aufklappen.
  const mine = s.ruleText && f ? longListPicks(s.rules?.page(req.page), f.picks) : [];
  const heal = s.play.combat.actions.find((a) => a.page === req.page && a.heal);
  return (
    <Panel title={title} sub={f ? featureOrigin(f) : undefined} onClose={s.close}>
      {f && (
        <div className="cs-ft-panel">
          <FeatureDetails s={s} f={f} editMax />
        </div>
      )}
      {heal && (
        <p>
          <button type="button" className="cs-btn" onClick={() => s.open({ kind: 'heal', page: req.page, title: heal.title })}>
            {heal.consume ? 'Trinken …' : healButtonLabel(heal.heal!)}
          </button>
        </p>
      )}
      {mine.map((label) => (
        <section key={label}>
          <h3 className="cs-h">{label}</h3>
          {s.ruleText?.(req.page, label)}
        </section>
      ))}
      {mine.length > 0 && text ? (
        <details className="cs-ft-all">
          <summary>Ganzer Regeltext</summary>
          {text}
        </details>
      ) : text ?? (summary ? <p className="cs-ft-summary">{summary}</p> : <p className="cs-muted">Kein Regeltext vorhanden.</p>)}
    </Panel>
  );
}
