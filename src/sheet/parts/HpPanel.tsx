/**
 * TP-Fenster (Vorbild): Aktuell, Höchst, Temporär, Heilen/Schaden mit Vorschau der neuen TP, Todesrettungswürfe bei
 * 0 TP, Höchst-TP-Anpassung und Höchst-TP überschreiben.
 */
import { HpEditor } from '../HpControl';
import { Panel } from './Panel';
import type { PanelProps } from './types';

export function HpPanel({ s }: PanelProps<'hp'>) {
  return (
    <Panel title="Trefferpunkte" onClose={s.close}>
      <HpEditor s={s} />
    </Panel>
  );
}
