/**
 * Am Tisch: zwei Reiter unten – „Bogen“ (die eigene Figur) und „Gezeigt“ (was der Spielleiter zeigt). Zeigt der
 * Spielleiter etwas Neues, wechselt die App dorthin – außer man schreibt gerade, dann leuchtet nur der Reiter.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildView } from '../../src/domain/build';
import { characterDerived, usesBuild } from '../../src/domain/campaignRules';
import { viewOf, type CharEntries } from '../../src/domain/charDoc';
import type { Invite } from '../../src/domain/playerSession';
import { charName } from '../../src/domain/playerTable';
import { homeHintPending, readStored, setHomeHint, writeStored, type PlayerInvite } from '../session';
import { useRules } from '../rulesCache';
import { useTable } from '../useTable';
import { Build } from './Build';
import { HomeHint, PasteInvite } from './Join';
import { CreateChar, Sheet } from './Sheet';
import { Shown } from './Shown';

type Tab = 'sheet' | 'shown';
type Mode = 'build' | 'sheet';

const editing = (): boolean => {
  const a = document.activeElement;
  return a instanceof HTMLElement && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
};

export function Table({ invite, onInvite, onRefused }: { invite: PlayerInvite; onInvite: (i: Invite) => void; onRefused?: () => boolean }) {
  const { state, pending, change, create, dismissNotice, showNotice } = useTable(invite);
  const [fallingBack, setFallingBack] = useState(false);
  const [tab, setTab] = useState<Tab>('sheet');
  const [unseen, setUnseen] = useState(false);
  const [hint, setHint] = useState(homeHintPending);
  const selectKey = `weltwerk.spieler.figur.${invite.table}`;
  const [selected, setSelected] = useState<string | null>(() => readStored<string>(selectKey));
  const scroll = useRef<Record<Tab, number>>({ sheet: 0, shown: 0 });
  const seenCount = useRef(0);
  const rules = useRules(invite, state.rules);
  // Je Figur: Bauassistent oder Bogen (nur auf diesem Gerät, nur für diese Sitzung).
  const [modes, setModes] = useState<Record<string, Mode>>({});
  // „Ohne Regelwerk weiter“: diese Figuren öffnen den Bogen statt des Assistenten (gemerkt auf dem Gerät).
  const skipKey = `weltwerk.spieler.ohneRegeln.${invite.table}`;
  const [skipped, setSkipped] = useState<string[]>(() => readStored<string[]>(skipKey) ?? []);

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

  const mineAll = state.chars.filter((c) => c.owner === invite.player);
  const current = mineAll.find((c) => c.id === selected) ?? mineAll[0] ?? null;
  const derived = useMemo(
    () => (rules.lookup && state.fieldSet && current ? characterDerived(rules.lookup, state.fieldSet.fields, current.e) : null),
    [rules.lookup, state.fieldSet, current],
  );

  if (state.status === 'refused') return fallingBack ? null : <PasteInvite text={state.refusal} onInvite={onInvite} />;

  const mine = mineAll;
  const char = current;
  /**
   * Was eine Figur beim Öffnen zeigt: fertig gebaut („Zum Bogen“ gedrückt), „ohne Regelwerk weiter“ oder ein Bogen von
   * Hand (eigene Werte, keine Wahlen) → Bogen; sonst der Bauassistent.
   */
  const modeOf = (id: string, e: CharEntries): Mode => {
    const chosen = modes[id];
    if (chosen) return chosen;
    if (buildView(e).built || skipped.includes(id)) return 'sheet';
    if (!usesBuild(e) && Object.keys(viewOf(e).values).length > 0) return 'sheet';
    return 'build';
  };
  const setMode = (id: string, m: Mode) => setModes((all) => ({ ...all, [id]: m }));
  const pick = (id: string) => {
    setSelected(id);
    writeStored(selectKey, id);
  };

  const status =
    state.status === 'online'
      ? pending
        ? 'Am Tisch · speichert …'
        : 'Am Tisch'
      : state.status === 'offline'
        ? pending
          ? 'Ohne Verbindung – deine Änderungen bleiben auf dem Gerät'
          : 'Ohne Verbindung – versuche es wieder …'
        : 'Verbinde …';

  let sheet;
  if (!state.ready) sheet = null;
  else if (char && modeOf(char.id, char.e) === 'build')
    sheet = (
      <Build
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
        invite={invite}
        char={char}
        fieldSet={state.fieldSet}
        derived={derived}
        rules={rules}
        onChange={(c) => change(char.id, c)}
        onNotice={showNotice}
        onBuild={() => {
          setMode(char.id, 'build');
          window.scrollTo(0, 0);
        }}
      />
    );
  else if (state.serverChars === null) sheet = <p className="quiet pane-note">{state.status === 'offline' ? 'Ohne Verbindung. Sobald der Tisch erreichbar ist, geht es weiter.' : 'Verbinde mit dem Tisch …'}</p>;
  else if (state.serverChars.length > 0) sheet = <p className="quiet pane-note">Deine Figur wird geladen …</p>;
  else sheet = <CreateChar invite={invite} onCreate={(name, image) => pick(create(name, image))} />;

  return (
    <div className="table">
      <header className="bar">
        <span className={`dot ${state.status}`} title={state.status === 'online' ? 'Verbunden' : 'Nicht verbunden'} />
        <span className="bar-status">{status}</span>
        {mine.length > 1 && (
          <select className="char-pick" value={char?.id ?? ''} onChange={(e) => pick(e.target.value)} aria-label="Figur">
            {mine.map((c) => (
              <option key={c.id} value={c.id}>
                {charName(c.e) || 'Ohne Namen'}
              </option>
            ))}
          </select>
        )}
        {state.player && <span className="bar-name">{state.player.name}</span>}
      </header>
      {state.notice && (
        <div className="notice" role="status">
          <span>{state.notice}</span>
          <button type="button" className="text-btn" onClick={dismissNotice}>
            Schließen
          </button>
        </div>
      )}
      {hint && (
        <HomeHint
          onDone={() => {
            setHomeHint(false);
            setHint(false);
          }}
        />
      )}
      <main className="panes">
        <div className="pane" hidden={tab !== 'sheet'}>
          {sheet}
        </div>
        <div className="pane pane-shown" hidden={tab !== 'shown'}>
          <Shown invite={invite} shown={state.shown} past={state.past} />
        </div>
      </main>
      <nav className="tabs" aria-label="Bereiche">
        <button type="button" className={tab === 'sheet' ? 'on' : ''} aria-current={tab === 'sheet'} onClick={() => go('sheet')}>
          Bogen
        </button>
        <button type="button" className={tab === 'shown' ? 'on' : ''} aria-current={tab === 'shown'} onClick={() => go('shown')}>
          Gezeigt
          {unseen && <span className="tab-dot" aria-label="Neu" />}
        </button>
      </nav>
    </div>
  );
}
