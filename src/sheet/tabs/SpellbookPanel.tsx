/**
 * Fenster „Zauber wählen“ im Bogen (Reiter Zauber → „Zauber wählen“): dieselbe Zauberwahl wie im Bau
 * (src/sheet/SpellPicker) für alle Zauberklassen bzw. nur `req.classPage`. Jede Zeile klappt mit dem Regeltext auf
 * (s.ruleText); nur ohne Regeltext öffnet „Ansehen“ das Zauberfenster.
 *
 * Vertrag: docs/charakterbau.md („Aufstieg, Klassenkombination, Zauber“, 6; Feinschliff UB4). Besitzer: UI-B.
 */
import { useMemo } from 'react';
import { deriveCharacter } from '../../domain/character';
import { openSpellCount, spellGroups } from '../../domain/spellPick';
import { Panel } from '../parts/Panel';
import type { PanelProps } from '../parts/types';
import { SpellPicker } from '../SpellPicker';

export function SpellbookPanel({ s, req }: PanelProps<'spellbook'>) {
  const rules = s.rules;
  const groups = useMemo(() => (rules ? spellGroups(deriveCharacter(rules, s.entries), rules) : []), [rules, s.entries]);
  const open = openSpellCount(req.classPage ? groups.filter((g) => g.key === req.classPage || g.classPage === req.classPage) : groups);
  const sub = !rules ? 'Ohne Regelwerk' : open > 0 ? (open === 1 ? 'Noch 1 offen' : `Noch ${open} offen`) : groups.length ? 'Alles gewählt' : undefined;
  return (
    <Panel title="Zauber wählen" {...(sub ? { sub } : {})} onClose={s.close}>
      {rules ? (
        <SpellPicker
          groups={groups}
          {...(req.classPage ? { only: req.classPage } : {})}
          onChange={s.commit}
          // Mit Regeltext klappt die Zeile auf; ohne ihn öffnet „Ansehen“ das Zauberfenster (ersetzt dieses Fenster).
          {...(s.ruleText ? { text: (page: string) => s.ruleText!(page) } : { onLink: (page: string) => s.open({ kind: 'spell', page }) })}
          readOnly={s.readOnly}
        />
      ) : (
        <p className="cs-muted">Zauber wählen geht nur mit einem freigegebenen Regelwerk. Eigene Zauber lassen sich im Reiter „Zauber“ von Hand anlegen.</p>
      )}
    </Panel>
  );
}
