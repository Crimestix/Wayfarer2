/**
 * Am Tisch: vier Bereiche unten – „Bogen“ (die eigene Figur), „Gruppe“ (gemeinsames Inventar, Quests, Notizen), „Regeln“
 * (nachschlagen) und „Gezeigt“ (was der Spielleiter zeigt). Zeigt der Spielleiter etwas Neues, wechselt die App dorthin – außer man schreibt gerade, dann leuchtet nur der Reiter.
 */
import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildView } from '../../src/domain/build';
import { characterDerived, usesBuild } from '../../src/domain/campaignRules';
import { viewOf, type CharEntries } from '../../src/domain/charDoc';
import type { Invite } from '../../src/domain/playerSession';
import { archiveChanges, newFigureBlock, shownFigure, splitFigures } from '../../src/domain/figures';
import { resumeLevelUpRange, type LevelRange } from '../../src/domain/levelJump';
import { levelUpButton } from '../../src/domain/levelUpButton';
import { charName } from '../../src/domain/playerTable';
import { foreignMark } from '../../src/group/format';
import type { GroupTextNote } from '../../src/group/types';
import { isGroupDoc } from '../../src/domain/charOutbox';
import { deviceId, dismissHomeHint, homeHintPending, readStored, writeStored, type PlayerInvite } from '../session';
import { useRules } from '../rulesCache';
import { useTable } from '../useTable';
import { enableBackClose, useBackClose } from '../../src/sheet/backClose';
import { UnseenText } from '../../src/sheet/SheetInput';
import { Build } from './Build';
import { Figures } from './Figures';
import { bookingName, Group, groupMoves } from './Group';
import { LevelUp } from './LevelUp';
import { HomeHint, PasteInvite } from './Join';
import { Rules } from './Rules';
import { CreateChar, Sheet } from './Sheet';
import { Shown } from './Shown';
import { TextConflict } from './TextConflict';

type Tab = 'sheet' | 'group' | 'rules' | 'shown';
type Mode = 'build' | 'sheet' | 'levelup';

// Zurück-Taste und -Geste schließen Fenster, Bau und Aufstieg statt der ganzen App.
enableBackClose();

const editing = (): boolean => {
  const a = document.activeElement;
  return a instanceof HTMLElement && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
};

export function Table({ invite, onInvite, onRefused }: { invite: PlayerInvite; onInvite: (i: Invite) => void; onRefused?: () => boolean }) {
  const { state, group, groupReady, pending, stuck, conflict, change, changeGroup, transfer, replacing, create, dismissNotice, dismissJoined, showNotice } = useTable(invite);
  const [fallingBack, setFallingBack] = useState(false);
  const [tab, setTab] = useState<Tab>('sheet');
  const [unseen, setUnseen] = useState(false);
  const [hint, setHint] = useState(homeHintPending);
  const selectKey = `weltwerk.spieler.figur.${invite.table}`;
  const [selected, setSelected] = useState<string | null>(() => readStored<string>(selectKey));
  const scroll = useRef<Record<Tab, number>>({ sheet: 0, group: 0, rules: 0, shown: 0 });
  const [figures, setFigures] = useState(false);
  const [creating, setCreating] = useState(false);
  const seenCount = useRef(0);
  const rules = useRules(invite, state.rules);
  // Je Figur: Bauassistent oder Bogen (nur auf diesem Gerät, nur für diese Sitzung).
  const [modes, setModes] = useState<Record<string, Mode>>({});
  // „Ohne Regelwerk weiter“: diese Figuren öffnen den Bogen statt des Assistenten (gemerkt auf dem Gerät).
  const skipKey = `weltwerk.spieler.ohneRegeln.${invite.table}`;
  const [skipped, setSkipped] = useState<string[]>(() => readStored<string[]>(skipKey) ?? []);
  // Aufstieg: Rahmen je Figur, beim Öffnen festgehalten (base = Stufen, die schon standen; danach ändert er sich).
  const [leveling, setLeveling] = useState<Record<string, LevelRange>>({});
  // Ausgangsstufe eines angefangenen Sprungs je Figur, auf dem Gerät gemerkt, sobald die erste Stufe geschrieben ist –
  // bis „Fertig“ oder „Abbrechen“. So geht der Aufstieg auch nach Neuladen oder „Zurück“ dort weiter, wo er war.
  const jumpKey = `weltwerk.spieler.aufstieg.${invite.table}`;
  const jumpStart = (id: string): number | null => readStored<Record<string, number>>(jumpKey)?.[id] ?? null;
  const setJumpStart = (id: string, base: number | null) => {
    const all = { ...(readStored<Record<string, number>>(jumpKey) ?? {}) };
    if (base === null) {
      if (!(id in all)) return;
      delete all[id];
    } else all[id] = base;
    writeStored(jumpKey, Object.keys(all).length ? all : null);
  };

  const go = (next: Tab) => {
    if (next === tab) return;
    scroll.current[tab] = window.scrollY;
    setTab(next);
    if (next === 'shown') setUnseen(false);
  };

  useEffect(() => {
    window.scrollTo(0, scroll.current[tab]);
  }, [tab]);

  useEffect(() => {
    if (state.shownCount <= seenCount.current) return;
    seenCount.current = state.shownCount;
    if (editing()) setUnseen(true);
    else go('shown');
    // Auslösen soll allein ein neues Zeigen.
  }, [state.shownCount]);

  // Gilt der Schlüssel nicht (mehr), erst den anderen bekannten desselben Spielers versuchen (Symbol mit altem Link).
  useEffect(() => {
    if (state.status === 'refused' && !fallingBack && onRefused?.()) setFallingBack(true);
    // Auslösen soll allein die Ablehnung.
  }, [state.status]);

  // Eine neue Freigabe, während die App offen ist: ruhig Bescheid geben.
  useEffect(() => {
    if (rules.updated) showNotice('Der Spielleiter hat das Regelwerk aktualisiert.');
    // Auslösen soll allein eine neue Freigabe.
  }, [rules.updated, rules.release?.index]);

  // Punkt an „Gruppe“: andere haben etwas geändert, während man woanders war (gemerkt über das Schließen hinweg).
  const groupKey = `weltwerk.spieler.gruppe.gesehen.${invite.table}`;
  const [groupSeen, setGroupSeen] = useState(() => readStored<string>(groupKey) ?? '');
  const groupMark = useMemo(() => foreignMark(group.e, deviceId()), [group.e]);
  useEffect(() => {
    if (!state.ready || tab !== 'group') return;
    setGroupSeen(groupMark);
    writeStored(groupKey, groupMark);
  }, [state.ready, tab, groupMark, groupKey]);
  const groupNews = tab !== 'group' && groupMark !== '' && groupMark !== groupSeen;

  // Zurück-Taste in „Gruppe“, „Regeln“ und „Gezeigt“: erst zum Bogen, statt dort unsichtbar Bau oder Aufstieg zu schließen.
  useBackClose(() => go('sheet'), tab !== 'sheet');

  const mineAll = state.chars.filter((c) => c.owner === invite.player);
  const { active, away } = splitFigures(mineAll);
  const current = shownFigure(mineAll, selected);

  // Nie eine gewählt: die zuerst gezeigte merken, damit sie es bleibt, wenn weitere ankommen oder die App neu lädt.
  const firstId = state.ready && selected === null ? (current?.id ?? null) : null;
  useEffect(() => {
    if (firstId === null) return;
    setSelected(firstId);
    writeStored(selectKey, firstId);
  }, [firstId, selectKey]);

  const derived = useMemo(
    () => (rules.lookup && state.fieldSet && current ? characterDerived(rules.lookup, state.fieldSet.fields, current.e) : null),
    [rules.lookup, state.fieldSet, current],
  );

  if (state.status === 'refused') return fallingBack ? null : <PasteInvite text={state.refusal} onInvite={onInvite} />;

  const char = current;
  /**
   * Was eine Figur beim Öffnen zeigt: fertig gebaut („Zum Bogen“ gedrückt), „ohne Regelwerk weiter“ oder ein Bogen von
   * Hand (eigene Werte, keine Wahlen) → Bogen; sonst der Bauassistent.
   */
  const modeOf = (id: string, e: CharEntries): Mode => {
    const chosen = modes[id];
    if (chosen === 'levelup' && leveling[id] === undefined) return 'sheet';
    if (chosen) return chosen;
    if (buildView(e).built || skipped.includes(id)) return 'sheet';
    if (!usesBuild(e) && Object.keys(viewOf(e).values).length > 0) return 'sheet';
    return 'build';
  };
  const setMode = (id: string, m: Mode) => {
    setModes((all) => ({ ...all, [id]: m }));
    window.scrollTo(0, 0);
  };
  const openLevelUp = (id: string, e: CharEntries) => {
    const range = resumeLevelUpRange(e, jumpStart(id));
    if (range === null) return;
    setLeveling((all) => ({ ...all, [id]: range }));
    setMode(id, 'levelup');
  };
  /** `done` = fertig oder abgebrochen; sonst (Zurück-Taste) bleibt der Aufstieg zum Fortsetzen gemerkt. */
  const closeLevelUp = (id: string, done: boolean) => {
    if (done) setJumpStart(id, null);
    setLeveling((all) => {
      const next = { ...all };
      delete next[id];
      return next;
    });
    setMode(id, 'sheet');
  };
  const pick = (id: string) => {
    setSelected(id);
    writeStored(selectKey, id);
    setCreating(false);
    setFigures(false);
    window.scrollTo(0, 0);
  };

  const status =
    state.status === 'online'
      ? pending
        ? 'Am Tisch · speichert …'
        : stuck.length
          ? `Am Tisch · nur auf diesem Gerät: ${stuck.join(', ')}`
          : 'Am Tisch'
      : state.status === 'offline'
        ? pending
          ? 'Ohne Verbindung – deine Änderungen bleiben auf dem Gerät'
          : 'Ohne Verbindung – versuche es wieder …'
        : 'Verbinde …';

  const who = bookingName(char, state.player?.name);
  const moves = char ? groupMoves(char, who, transfer, rules, state.fieldSet) : null;

  // Zwei schrieben zugleich an einem Text der Gruppe: Der Hinweis steht im offenen Fenster, nicht dahinter.
  const textNote: GroupTextNote | null =
    conflict && isGroupDoc({ id: conflict.conflict.char })
      ? { path: conflict.conflict.path, node: <TextConflict {...conflict} /> }
      : state.joined !== null
        ? { path: state.joined, onSeen: dismissJoined }
        : null;

  // Der Knopf nennt, was ansteht; die Zielstufe stellt der Spieler im Assistenten frei bis 20 ein.
  const levelUp = char ? levelUpButton(char.e, jumpStart(char.id)) : null;
  let sheet;
  if (!state.ready) sheet = null;
  else if (creating) sheet = <NewFigure invite={invite} onCreate={(name, image) => pick(create(name, image))} onCancel={() => setCreating(false)} />;
  else if (char && modeOf(char.id, char.e) === 'levelup')
    sheet = <LevelUp key={`${char.id}:${leveling[char.id]?.base}`} char={char} rules={rules} range={leveling[char.id]!} fieldSet={state.fieldSet} onChange={(c) => change(char.id, c)} onStart={() => setJumpStart(char.id, leveling[char.id]!.base)} onLeave={() => closeLevelUp(char.id, false)} onClose={() => closeLevelUp(char.id, true)} />;
  else if (char && modeOf(char.id, char.e) === 'build')
    sheet = (
      <Build
        key={char.id}
        invite={invite}
        char={char}
        fieldSet={state.fieldSet}
        rules={rules}
        onChange={(c) => change(char.id, c)}
        onNotice={showNotice}
        onClose={() => setMode(char.id, 'sheet')}
        onSkip={() => {
          const next = [...new Set([...skipped, char.id])];
          setSkipped(next);
          writeStored(skipKey, next);
          setMode(char.id, 'sheet');
        }}
      />
    );
  else if (char)
    sheet = (
      <Sheet
        key={char.id}
        invite={invite}
        char={char}
        fieldSet={state.fieldSet}
        derived={derived}
        rules={rules}
        visible={tab === 'sheet'}
        onChange={(c) => change(char.id, c)}
        onNotice={showNotice}
        onBuild={() => setMode(char.id, 'build')}
        {...(moves && groupReady === 'ok' ? { group: moves.sheet } : {})}
        {...(levelUp ? { onLevelUp: () => openLevelUp(char.id, char.e), levelUp } : {})}
      />
    );
  else if (state.serverChars === null) sheet = <p className="quiet pane-note">{state.status === 'offline' ? 'Ohne Verbindung. Sobald der Tisch erreichbar ist, geht es weiter.' : 'Verbinde mit dem Tisch …'}</p>;
  else if (state.serverChars.length > 0 && away.length === 0) sheet = <p className="quiet pane-note">Deine Figur wird geladen …</p>;
  else if (newFigureBlock(mineAll.length))
    sheet = (
      <section className="center">
        <p className="quiet">{newFigureBlock(mineAll.length)}</p>
        <button type="button" className="main-btn" onClick={() => setFigures(true)}>
          Weggelegte Figuren
        </button>
      </section>
    );
  else sheet = <CreateChar invite={invite} onCreate={(name, image) => pick(create(name, image))} />;

  return (
    <div className={char && !creating && tab === 'sheet' && modeOf(char.id, char.e) === 'sheet' ? 'table on-sheet' : 'table'}>
      <header className="bar">
        <span className={`dot ${state.status}`} title={state.status === 'online' ? 'Verbunden' : 'Nicht verbunden'} />
        <span className="bar-status">{status}</span>
        {state.player && <span className="bar-name">{state.player.name}</span>}
        {mineAll.length > 0 && (
          <button type="button" className="char-pick" aria-haspopup="dialog" onClick={() => setFigures(true)}>
            <span>{char && active.length > 1 ? charName(char.e) || 'Ohne Namen' : 'Figuren'}</span>
            <ChevronDown size={14} aria-hidden />
          </button>
        )}
      </header>
      {state.notice && (
        <div className="notice" role="status">
          <span>{state.notice}</span>
          <button type="button" className="text-btn" onClick={dismissNotice}>
            Schließen
          </button>
        </div>
      )}
      {conflict && <TextConflict key={`${conflict.conflict.char}/${conflict.conflict.path}/${conflict.conflict.mine.length}`} {...conflict} />}
      {hint && (
        <HomeHint
          onDone={() => {
            dismissHomeHint();
            setHint(false);
          }}
        />
      )}
      <main className="panes">
        <div className="pane" hidden={tab !== 'sheet'}>
          <UnseenText.Provider value={replacing}>{sheet}</UnseenText.Provider>
        </div>
        <div className="pane" hidden={tab !== 'group'}>
          <UnseenText.Provider value={replacing}>
            {state.ready && <Group table={invite.table} group={group} ready={groupReady} offline={state.status !== 'online'} who={who} char={moves?.char ?? null} rules={rules} active={tab === 'group'} parts={state.groupPlayers} textNote={textNote} onChange={changeGroup} />}
          </UnseenText.Provider>
        </div>
        <div className="pane" hidden={tab !== 'rules'}>
          <Rules rules={rules} />
        </div>
        <div className="pane pane-shown" hidden={tab !== 'shown'}>
          <Shown invite={invite} shown={state.shown} past={state.past} offline={state.status !== 'online'} />
        </div>
      </main>
      <nav className="tabs" aria-label="Bereiche">
        <button type="button" className={tab === 'sheet' ? 'on' : ''} aria-current={tab === 'sheet'} onClick={() => go('sheet')}>
          Bogen
        </button>
        <button type="button" className={tab === 'group' ? 'on' : ''} aria-current={tab === 'group'} onClick={() => go('group')}>
          Gruppe
          {groupNews && <span className="tab-dot" role="img" aria-label="Neues" />}
        </button>
        <button type="button" className={tab === 'rules' ? 'on' : ''} aria-current={tab === 'rules'} onClick={() => go('rules')}>
          Regeln
        </button>
        <button type="button" className={tab === 'shown' ? 'on' : ''} aria-current={tab === 'shown'} onClick={() => go('shown')}>
          Gezeigt
          {unseen && <span className="tab-dot" aria-label="Neu" />}
        </button>
      </nav>
      {figures && (
        <Figures
          chars={mineAll}
          current={char?.id ?? null}
          onPick={(id) => {
            go('sheet');
            pick(id);
          }}
          onNew={() => {
            go('sheet');
            setFigures(false);
            setCreating(true);
          }}
          onArchive={(id, on) => change(id, archiveChanges(on))}
          onClose={() => setFigures(false)}
        />
      )}
    </div>
  );
}

/** Eine weitere Figur anlegen; „Zurück“ bricht ab. */
function NewFigure(props: { invite: PlayerInvite; onCreate: (name: string, image: string | null) => void; onCancel: () => void }) {
  useBackClose(props.onCancel);
  return <CreateChar {...props} />;
}
