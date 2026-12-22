/**
 * „Gruppe“: gemeinsames Inventar, Quests und Notizen (gemeinsame Teile aus src/group). Geht auch ohne Figur – dann steht
 * der Name des Spielers in den Buchungen und „Nehmen“ fehlt.
 */
import { useMemo } from 'react';
import type { CharEntries } from '../../src/domain/charDoc';
import type { Purse } from '../../src/domain/coins';
import { giveCoins, giveItem, groupView, type Booker, type Transfer, type TransferChar } from '../../src/domain/group';
import { withRuleHpFollow } from '../../src/domain/levelUp';
import { charName } from '../../src/domain/playerTable';
import type { CharacterFieldSet } from '../../src/domain/playerProtocol';
import type { CharChanges } from '../../src/domain/sheet';
import { GroupPanel } from '../../src/group/GroupPanel';
import { moveWithUndo } from '../../src/group/moves';
import type { GroupChar, GroupTextNote } from '../../src/group/types';
import type { SheetGroup } from '../../src/sheet/CharacterSheet';
import type { LocalChar } from '../charStore';
import type { RulesView } from '../rulesCache';
import { deviceId, randomToken } from '../session';
import type { GroupReady } from '../useTable';
import { PageText } from './RuleText';

type RunTransfer = (charId: string, make: (char: LocalChar, group: LocalChar) => Transfer | null) => boolean;

const newId = (): string => randomToken(16);

/** Züge zwischen dieser Figur und der Gruppe; am Bogen folgt die Höchstzahl der TP wie bei jeder anderen Änderung. */
export function groupMoves(char: LocalChar, who: string, run: RunTransfer, rules: RulesView, fieldSet: CharacterFieldSet | null): { char: GroupChar; sheet: SheetGroup } {
  const { lookup } = rules;
  const follow = (e: CharEntries, c: CharChanges): CharChanges => (lookup && fieldSet ? withRuleHpFollow(lookup, fieldSet.fields, e, c) : c);
  const transfer = (make: (c: TransferChar, g: CharEntries) => Transfer | null) => moveWithUndo((m) => run(char.id, m), make, follow);
  const booker = (): Booker => ({ who, id: newId, device: deviceId(), now: Date.now() });
  return {
    char: { name: who, e: char.e, transfer },
    sheet: {
      giveItem: (id, qty) => transfer((c, g) => giveItem(c, g, id, qty, booker())),
      giveCoins: (purse: Purse) => transfer((c) => giveCoins(c, purse, booker())),
    },
  };
}

/** Wessen Name in den Buchungen steht. */
export const bookingName = (char: LocalChar | null, player: string | undefined): string => (char ? charName(char.e) : '') || player || 'Jemand';

export function Group({ table, group, ready, offline, who, char, rules, active, parts, textNote, onChange }: { table: string; group: LocalChar; ready: GroupReady; offline: boolean; who: string; char: GroupChar | null; rules: RulesView; active: boolean; parts: number | null; textNote: GroupTextNote | null; onChange: (make: (group: CharEntries) => CharChanges) => void }) {
  const view = useMemo(() => groupView(group.e, rules.lookup), [group.e, rules.lookup]);
  if (ready === 'loading') return <p className="quiet pane-note">{offline ? 'Ohne Verbindung. Sobald der Tisch erreichbar ist, geht es weiter.' : 'Verbinde mit dem Tisch …'}</p>;
  if (ready === 'old-service') return <p className="quiet pane-note">Der Tisch kennt die Gruppe noch nicht. Sie erscheint hier, sobald er auf dem neuesten Stand ist.</p>;
  return (
    <section className="group-pane">
      <GroupPanel
        view={view}
        entries={group.e}
        who={who}
        newId={newId}
        device={deviceId()}
        commit={onChange}
        rules={rules.lookup}
        char={char}
        active={active}
        textNote={textNote}
        {...(parts !== null ? { parts } : {})}
        remember={`weltwerk.spieler.gruppe.${table}`}
        ruleText={(page) => (rules.lookup?.page(page) ? <PageText rules={rules} page={page} section={null} clamp={false} /> : null)}
      />
    </section>
  );
}
