/**
 * Der Tisch eines Spielers in der App: Verbindung, „Gezeigt“, Bogen und Figuren. Jede Änderung bekommt sofort einen
 * Stempel und landet auf dem Gerät (IndexedDB, Ausgang); hinaus geht sie gebündelt (höchstens alle 1,5 s, beim
 * Verlassen eines Textfeldes gleich) und wenn die App in den Hintergrund geht. Erst die Bestätigung des Dienstes leert
 * den Ausgang; bleibt sie aus (der Dienst bremst zu schnelle Geräte still), geht er von selbst noch einmal hinaus.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { P, stampClock, type CharEntries, type StampClock } from '../src/domain/charDoc';
import { appendText, byOwnFirst, displacedTexts, joinConflicts, joinedTexts, stillMissing, textLabel, unseenTexts, withoutContinued, type TextConflict } from '../src/domain/charTexts';
import type { CharMessage, CharMeta, CharacterFieldSet, PlayerRef, RefusedMessage, RulesRelease, ServerMessage, ShownItem } from '../src/domain/playerProtocol';
import { backChanges, overtaken, rebaseCounts, withMark, withRebased } from '../src/domain/charCounts';
import { GROUP_DOC, groupRoom, type Given, type Transfer } from '../src/domain/group';
import { charName } from '../src/domain/playerTable';
import { resendDelay } from '../src/domain/playerSession';
import { stampChanges, type CharChanges } from '../src/domain/sheet';
import {
  awaitsAck,
  completeUnknown,
  emptyLocalGroup,
  groupAtHello,
  isGroupDoc,
  latestStamp,
  loadChars,
  loadTable,
  mergeSaved,
  onOtherTab,
  oversizePaths,
  probeOf,
  pushesOf,
  retryStuck,
  saveChars,
  saveTable,
  stuckPaths,
  withAck,
  withGiven,
  withLocal,
  withRefused,
  withServer,
  type LocalChar,
  type SaveStep,
  type TableCache,
} from './charStore';
import { deviceId, randomToken, TableLink, type LinkStatus, type PlayerInvite } from './session';

/** Bündeln: so lange nach der ersten offenen Änderung geht der Ausgang hinaus (und nie öfter). */
const BATCH_MS = 1500;

/**
 * Geht die Gruppe? 'loading' = der Tisch hat sich noch nie dazu gemeldet, 'ok' = ja (auch ohne Netz, wenn er sie zuletzt
 * kannte), 'old-service' = der Dienst kennt sie noch nicht (nichts anbieten, es geht nichts hinaus).
 */
export type GroupReady = 'loading' | 'ok' | 'old-service';

export interface TableState {
  status: LinkStatus;
  refusal: string;
  /** Lokaler Stand ist geladen (vorher nichts anbieten). */
  ready: boolean;
  shown: ShownItem | null;
  past: ShownItem[];
  /** Zählt jedes neue Zeigen des Spielleiters (für den Hinweis am Reiter). */
  shownCount: number;
  player: PlayerRef | null;
  fieldSet: CharacterFieldSet | null;
  /** Nur Figuren, nie die Gruppe. */
  chars: LocalChar[];
  /** Die Gruppe (leerer Stand, solange nichts da ist). */
  group: LocalChar;
  groupReady: GroupReady;
  /** Spieler am Tisch laut Dienst (Vorgabe für „Gleich aufteilen“); null = unbekannt. */
  groupPlayers: number | null;
  /** Text der Gruppe (Pfad), der zuletzt mit dem eines anderen zusammenkam – für den Hinweis im offenen Fenster. */
  joined: string | null;
  /** Figuren laut letztem hello; null = noch keines (dann nichts anlegen, sonst entstünde ein Doppel). */
  serverChars: CharMeta[] | null;
  notice: string | null;
  /** Verdrängte eigene Texte, der älteste zuerst (siehe resolveConflict). */
  conflicts: TextConflict[];
  /** Freigegebenes Regelwerk laut Dienst: undefined = noch keine Antwort, null = keines (rulesCache merkt das Letzte). */
  rules: RulesRelease | null | undefined;
}

const MOVED_NOTICE = 'Diese Figur führt jetzt ein anderer Spieler.';

const REFUSED_NOTICE: Record<RefusedMessage['reason'], string> = {
  size: 'Eine Änderung war zu groß für den Tisch. Sie bleibt auf diesem Gerät.',
  owner: MOVED_NOTICE,
  limit: 'Du hast an diesem Tisch schon die höchste Zahl an Figuren. Die neue bleibt auf diesem Gerät.',
  missing: '',
  level: 'Diese Änderung darf nur der Spielleiter machen. Sie bleibt auf diesem Gerät.',
};

const GROUP_FULL_NOTICE = 'Der Platz der Gruppe am Tisch ist voll. Kürzt oder entfernt lange Notizen und alte Quests, dann geht es weiter. Es wurde nichts verschoben.';
const GROUP_SIZE_NOTICE = 'Eine Änderung an der Gruppe war zu groß für den Tisch. Sie bleibt auf diesem Gerät, die anderen sehen sie nicht.';

/** Zu große Änderung: das Feld nennen, wenn es ein Text ist. */
function sizeNotice(c: LocalChar, paths: readonly string[]): string {
  const rest = isGroupDoc(c) ? GROUP_SIZE_NOTICE : REFUSED_NOTICE.size;
  const labels = paths.flatMap((p) => textLabel(p, c.e) ?? []);
  const [only] = labels;
  return only && labels.length === 1 ? `„${only}“ ist zu lang für den Tisch und bleibt nur auf diesem Gerät.` : rest;
}

const textAt = (c: LocalChar | undefined, path: string): string => {
  const v = c?.e[path]?.v;
  return typeof v === 'string' ? v : '';
};

/** Schreibt jemand in einem Textfeld (nicht Kästchen, Regler, Knopf)? */
const isTextField = (el: EventTarget | null): boolean =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit', 'file'].includes(el.type));

export function useTable(invite: PlayerInvite) {
  const [state, setState] = useState<TableState>({
    status: 'connecting',
    refusal: '',
    ready: false,
    shown: null,
    past: [],
    shownCount: 0,
    player: null,
    fieldSet: null,
    chars: [],
    group: emptyLocalGroup(),
    groupReady: 'loading',
    groupPlayers: null,
    joined: null,
    serverChars: null,
    notice: null,
    conflicts: [],
    rules: undefined,
  });
  /** Alle Dokumente dieses Geräts am Tisch: die Figuren und die Gruppe (GROUP_DOC). */
  const chars = useRef(new Map<string, LocalChar>());
  /** Kennt der Dienst die Gruppe? undefined = noch nie gehört. */
  const groupKnown = useRef<boolean | undefined>(undefined);
  const link = useRef<TableLink | null>(null);
  const clock = useRef<StampClock>(stampClock(deviceId(), 0));
  const cache = useRef<TableCache>({ fieldSet: null, name: '', offset: 0, past: [], conflicts: [] });
  const timer = useRef(0);
  /** Zuletzt hinausgeschickt (ms) und der Zeitgeber fürs Wiederholen, solange die Bestätigung fehlt. */
  const sentAt = useRef(0);
  const resend = useRef({ timer: 0, tries: 0 });
  const { table, player } = invite;

  /** Die Dokumente für die Oberfläche: Figuren und Gruppe getrennt. */
  const docs = useCallback((): Pick<TableState, 'chars' | 'group' | 'groupReady'> => {
    const all = [...chars.current.values()];
    const known = groupKnown.current;
    return { chars: all.filter((c) => !isGroupDoc(c)), group: all.find(isGroupDoc) ?? emptyLocalGroup(), groupReady: known === undefined ? 'loading' : known ? 'ok' : 'old-service' };
  }, []);

  const publish = useCallback(() => {
    setState((s) => ({ ...s, ...docs() }));
  }, [docs]);

  /** Neue Stände übernehmen und sichern – mehrere zugleich ganz oder gar nicht. */
  const put = useCallback(
    (...next: LocalChar[]) => {
      const steps: SaveStep[] = next.map((after) => ({ before: chars.current.get(after.id) ?? null, after }));
      for (const c of next) chars.current.set(c.id, c);
      saveChars(table, player, steps);
    },
    [table, player],
  );

  /** Darf dieses Dokument hinaus? Eigene Figuren – und die Gruppe, wenn der Dienst sie kennt. */
  const mine = useCallback((c: LocalChar): boolean => (isGroupDoc(c) ? groupKnown.current === true : c.owner === player), [player]);

  /**
   * Alles Offene hinausschicken (ohne Verbindung wartet es aufs Wiederverbinden). Fremd gewordene Figuren nie; nicht
   * angenommene (held) nur mit `retryHeld` – beim Verbinden und wenn ein Platz frei wurde, nicht laufend.
   */
  const flush = useCallback((retryHeld = false) => {
    window.clearTimeout(timer.current);
    window.clearTimeout(resend.current.timer);
    timer.current = 0;
    const l = link.current;
    if (!l?.online) return;
    let sent = false;
    for (const c of chars.current.values()) {
      if (!mine(c) || (c.held && !retryHeld)) continue;
      const over = oversizePaths(c);
      if (over.length) {
        put(withRefused(c, { t: 'refused', char: c.id, paths: over, reason: 'size' }));
        setState((s) => ({ ...s, ...docs(), notice: sizeNotice(c, over) }));
      }
      for (const p of pushesOf(chars.current.get(c.id) ?? c)) sent = l.send(p) || sent;
    }
    if (!sent) return;
    sentAt.current = Date.now();
    resend.current.timer = window.setTimeout(() => flush(), resendDelay(resend.current.tries++));
  }, [docs, mine, put]);

  /** Gebündelt: der laufende Zeitgeber bleibt, sonst verschöbe schnelles Tippen das Senden immer weiter. */
  const later = useCallback(() => {
    if (!timer.current) timer.current = window.setTimeout(() => flush(), BATCH_MS);
  }, [flush]);

  /** Nichts mehr offen → nicht wiederholen. */
  const settled = useCallback(() => {
    resend.current.tries = 0;
    if (![...chars.current.values()].some((c) => mine(c) && awaitsAck(c))) window.clearTimeout(resend.current.timer);
  }, [mine]);

  const newClock = useCallback((offset: number) => {
    const c = stampClock(deviceId(), offset);
    const seen = latestStamp([...chars.current.values()]);
    if (seen) c.observe(seen);
    // Der letzte eigene Stempel der alten Uhr bleibt die Untergrenze (streng steigend über den Wechsel hinweg).
    c.observe(clock.current());
    clock.current = c;
  }, []);

  const remember = useCallback(
    (patch: Partial<typeof cache.current>) => {
      cache.current = { ...cache.current, ...patch };
      saveTable(table, player, cache.current);
    },
    [table, player],
  );

  /** Neues Gezeigtes? Verglichen mit dem zuletzt auf diesem Gerät Angekommenen; beim allerersten Mal nicht. */
  const takeShown = useCallback(
    (shown: ShownItem | null, past: ShownItem[], live: boolean): number => {
      const last = cache.current.shown;
      const fresh = shown !== null && shown.id !== last?.id && (live || last !== undefined);
      if (fresh) navigator.vibrate?.(40);
      remember({ shown, past });
      return fresh ? 1 : 0;
    },
    [remember],
  );

  /** Die Figur führt jemand anders: nicht mehr als eigene führen (Table blendet sie über owner aus). */
  const moved = useCallback((id: string) => {
    setState((s) => ({ ...s, ...docs(), serverChars: s.serverChars?.filter((c) => c.id !== id) ?? null, notice: MOVED_NOTICE }));
    // Vielleicht ist damit Platz für eine Figur, die der Tisch noch nicht annahm.
    flush(true);
  }, [docs, flush]);

  /**
   * Dieselbe Figur auf einem zweiten Gerät: offene Mengen und Münzen als Unterschied auf den fremden Stand rechnen; was dort
   * schon weg war, geht auch wieder aus der Gruppe. false = nichts zu rechnen (und nichts gesichert).
   */
  const rebase = useCallback(
    (old: LocalChar, m: CharMessage, next: LocalChar): boolean => {
      const r = rebaseCounts(old, m, next, deviceId());
      if (!r) return false;
      const stamp = clock.current();
      const group = chars.current.get(GROUP_DOC) ?? emptyLocalGroup();
      const back = backChanges(group.e, r, next.id, charName(next.e) || cache.current.name || 'Jemand');
      put(withRebased(next, r, stampChanges(withMark(r.changes, deviceId()), stamp)), ...(Object.keys(back).length ? [withLocal(group, stampChanges(back, stamp))] : []));
      if (r.text) setState((s) => ({ ...s, notice: r.text }));
      later();
      return true;
    },
    [later, put],
  );

  const onMessage = useCallback(
    (m: ServerMessage) => {
      switch (m.t) {
        case 'hello': {
          resend.current.tries = 0;
          if (typeof m.serverTime === 'number') {
            const offset = m.serverTime - Date.now();
            newClock(offset);
            remember({ offset });
          }
          if (m.player) remember({ name: m.player.name });
          // Ein älterer Dienst sagt nichts zur Gruppe: dann geht auch nichts von ihr hinaus.
          groupKnown.current = m.group !== undefined;
          remember({ group: groupKnown.current });
          if (m.group) {
            const own = chars.current.get(GROUP_DOC);
            const next = own ? groupAtHello(own, m.group.rev) : null;
            if (next && next !== own) put(next);
          }
          if (m.fieldSet !== undefined) remember({ fieldSet: m.fieldSet });
          let back = false;
          if (m.chars) {
            const listed = new Set(m.chars.map((c) => c.id));
            // Zurückbekommen: gehört wieder uns.
            for (const meta of m.chars) {
              const c = chars.current.get(meta.id);
              if (!c || c.owner === meta.owner) continue;
              put({ ...c, owner: meta.owner });
              if (meta.owner === player) back = true;
            }
            // Nicht gelistet: weg oder inzwischen bei einem anderen Spieler? Der Dienst sagt es auf eine leere Änderung –
            // bei 'missing' geht die Kopie auf dem Gerät ganz wieder hinaus, bei 'owner' verschwindet sie hier.
            for (const c of chars.current.values()) if (c.known && c.owner === player && !listed.has(c.id)) link.current?.send(probeOf(c));
          }
          for (const c of chars.current.values()) {
            const again = retryStuck(completeUnknown(c));
            if (again !== c) put(again);
            const over = again.owner === player ? overtaken(again) : null;
            if (over) rebase(again, over, again);
          }
          const freshShown = takeShown(m.shown, m.history, false);
          const known: Record<string, number> = {};
          for (const c of chars.current.values()) if (c.known && !isGroupDoc(c)) known[c.id] = c.rev;
          link.current?.send(m.group ? { t: 'sync', known, group: chars.current.get(GROUP_DOC)?.rev ?? 0 } : { t: 'sync', known });
          flush(true);
          setState((s) => ({
            ...s,
            notice: back && s.notice === MOVED_NOTICE ? null : s.notice,
            shown: m.shown,
            past: m.history,
            shownCount: s.shownCount + freshShown,
            player: m.player ?? s.player,
            fieldSet: m.fieldSet !== undefined ? m.fieldSet : s.fieldSet,
            serverChars: m.chars ?? s.serverChars ?? (m.player ? [] : null),
            groupPlayers: m.group?.players ?? s.groupPlayers,
            ...docs(),
            // Ein Dienst ohne Regelwerk (ältere Fassung) schickt nichts: dann gilt „nicht freigegeben“.
            rules: m.rules ?? null,
          }));
          return;
        }
        case 'seats':
          setState((s) => ({ ...s, groupPlayers: m.players }));
          return;
        case 'shown': {
          const fresh = takeShown(m.shown, m.history, true);
          setState((s) => ({ ...s, shown: m.shown, past: m.history, shownCount: s.shownCount + fresh }));
          return;
        }
        case 'char': {
          const seen = latestStamp([{ id: m.char, owner: m.owner, rev: m.rev, e: m.e, outbox: {}, known: true }]);
          if (seen) clock.current.observe(seen);
          const old = chars.current.get(m.char) ?? null;
          let lostTexts = old ? displacedTexts(old, m) : [];
          const next = withServer(old, m);
          // Dieselbe Figur auf einem zweiten Gerät: offene Mengen und Münzen als Unterschied auf den neuen Stand rechnen.
          if (old && old.owner === player && m.owner === player && rebase(old, m, next)) {
            // Schon gesichert.
          } else if (isGroupDoc(next) && lostTexts.length) {
            // An der Gruppe schreiben alle: Beide Texte bleiben, der andere steht darunter.
            const joined = joinedTexts(lostTexts, (path) => textAt(next, path));
            const paths = Object.keys(joined.changes);
            put(paths.length ? withLocal(next, stampChanges(joined.changes, clock.current())) : next);
            lostTexts = joined.rest;
            if (paths[0] !== undefined) {
              setState((s) => ({ ...s, joined: paths[0] ?? null }));
              later();
            }
          } else put(next);
          settled();
          if (lostTexts.length) {
            remember({ conflicts: joinConflicts(cache.current.conflicts, lostTexts) });
            // „Zu lang …, bleibt auf diesem Gerät“ stimmt nicht mehr, wenn gerade dieser Text ersetzt wurde.
            const wasStuck = old !== null && lostTexts.some((t) => !t.other && stuckPaths(old).includes(t.path));
            setState((s) => ({ ...s, conflicts: cache.current.conflicts, notice: wasStuck && s.notice?.includes('zu lang') ? null : s.notice }));
          }
          if (old?.owner === player && m.owner !== player) moved(m.char);
          else {
            // Zurückbekommen: was seither offen blieb, geht jetzt hinaus.
            if (old && old.owner !== player && m.owner === player) {
              later();
              setState((s) => (s.notice === MOVED_NOTICE ? { ...s, notice: null } : s));
            }
            publish();
          }
          return;
        }
        case 'ack': {
          const c = chars.current.get(m.char);
          if (!c) return;
          put(withAck(c, m));
          settled();
          publish();
          return;
        }
        case 'refused': {
          const c = chars.current.get(m.char);
          if (!c) return;
          put(withRefused(c, m));
          settled();
          if (m.reason === 'missing') later();
          if (m.reason === 'owner' && !isGroupDoc(c)) {
            if (c.owner === player) moved(c.id);
            return;
          }
          // Beim Verbinden wieder abgelehnt: die Kopfzeile sagt es dauerhaft, die Meldung nicht jedes Mal.
          const known = m.reason === 'limit' && c.held;
          const text = known ? '' : m.reason === 'size' ? sizeNotice(c, m.paths) : REFUSED_NOTICE[m.reason];
          setState((s) => ({ ...s, ...docs(), notice: text || s.notice }));
          return;
        }
        case 'rules':
          setState((s) => ({ ...s, rules: m.rules }));
          return;
        case 'fieldSet':
          remember({ fieldSet: m.fieldSet });
          setState((s) => ({ ...s, fieldSet: m.fieldSet }));
          return;
        default:
          return;
      }
    },
    [docs, flush, later, moved, newClock, player, publish, put, rebase, remember, settled, takeShown],
  );

  // Erst den Stand vom Gerät laden, dann verbinden (sonst überschriebe das Laden, was schon kam).
  useEffect(() => {
    let stopped = false;
    let unhear = () => {};
    void Promise.all([loadChars(table, player), loadTable(table, player)]).then(([list, t]) => {
      if (stopped) return;
      chars.current = new Map(list.map((c) => [c.id, c]));
      if (t) cache.current = t;
      groupKnown.current = t?.group;
      newClock(cache.current.offset);
      setState((s) => ({
        ...s,
        ready: true,
        ...docs(),
        fieldSet: t?.fieldSet ?? null,
        shown: t?.shown ?? null,
        past: t?.past ?? [],
        conflicts: t?.conflicts ?? [],
        player: t?.name ? { id: player, name: t.name } : s.player,
      }));
      // Änderungen aus einem anderen Reiter dieses Geräts (gespeichert hat sie schon jener).
      unhear = onOtherTab(table, player, (before, after) => {
        const next = mergeSaved(chars.current.get(after.id) ?? null, before, after);
        chars.current.set(next.id, next);
        const seen = latestStamp([after]);
        if (seen) clock.current.observe(seen);
        settled();
        publish();
      });
      const l = new TableLink(invite, {
        status: (status, refusal) => setState((s) => ({ ...s, status, refusal: refusal ?? s.refusal })),
        message: onMessage,
      });
      link.current = l;
      l.start();
    });
    return () => {
      stopped = true;
      unhear();
      window.clearTimeout(timer.current);
      window.clearTimeout(resend.current.timer);
      timer.current = 0;
      link.current?.stop();
      link.current = null;
    };
  }, [invite, table, player, docs, newClock, onMessage, publish, settled]);

  // Beim Verlassen eines Textfeldes gleich (aber nicht öfter als gebündelt); geht die App in den Hintergrund, erst das Feld schließen (speichert), dann senden.
  useEffect(() => {
    const out = (e: FocusEvent) => {
      if (!isTextField(e.target)) return;
      window.setTimeout(() => {
        // Ein laufender Zeitgeber heißt: es gibt Neues. Ohne ihn ist nichts zu senden.
        if (timer.current && Date.now() - sentAt.current >= BATCH_MS) flush();
      }, 0);
    };
    const hide = () => {
      if (document.visibilityState !== 'hidden') return;
      const a = document.activeElement;
      if (a instanceof HTMLElement && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) a.blur();
      flush();
    };
    const leave = () => {
      const a = document.activeElement;
      if (a instanceof HTMLElement) a.blur();
      flush();
    };
    document.addEventListener('focusout', out);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('focusout', out);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', leave);
    };
  }, [flush]);

  /** Text von anderer Stelle, den das gerade laufende Speichern eines Feldes ungesehen ersetzt (siehe replacing). */
  const unseen = useRef<string | null>(null);

  /** Änderungen an einem oder mehreren Dokumenten: ein gemeinsamer Stempel, zusammen gesichert, gebündelt gesendet. */
  const apply = useCallback(
    (parts: readonly { doc: LocalChar; changes: CharChanges; given?: Record<string, Given> }[]) => {
      const real = parts.filter((p) => Object.keys(p.changes).length > 0).map((p) => ({ ...p }));
      if (real.length === 0) return;
      let conflicts = cache.current.conflicts;
      let replacedAny = false;
      for (const part of real) {
        const { doc, changes } = part;
        let replaced = unseen.current === null ? [] : unseenTexts(doc, changes, unseen.current);
        if (isGroupDoc(doc) && replaced.length) {
          const joined = joinedTexts(replaced, (path) => (typeof changes[path] === 'string' ? changes[path] : ''));
          const [path] = Object.keys(joined.changes);
          part.changes = { ...changes, ...joined.changes };
          replaced = joined.rest;
          if (path !== undefined) setState((s) => ({ ...s, joined: path }));
        }
        conflicts = joinConflicts(withoutContinued(conflicts, doc.id, changes), replaced);
        replacedAny ||= replaced.length > 0;
      }
      if (replacedAny || conflicts.length !== cache.current.conflicts.length) {
        remember({ conflicts });
        setState((s) => ({ ...s, conflicts }));
      }
      const stamp = clock.current();
      put(...real.map(({ doc, changes, given }) => withGiven(withLocal(doc, stampChanges(isGroupDoc(doc) ? changes : withMark(changes, deviceId()), stamp)), given)));
      resend.current.tries = 0;
      publish();
      later();
    },
    [later, publish, put, remember],
  );

  const groupDoc = useCallback((): LocalChar => chars.current.get(GROUP_DOC) ?? emptyLocalGroup(), []);

  /** Änderung am Bogen: stempeln, auf dem Gerät sichern, gebündelt senden. */
  const change = useCallback(
    (charId: string, changes: CharChanges) => {
      const doc = charId === GROUP_DOC ? groupDoc() : chars.current.get(charId);
      if (doc) apply([{ doc, changes }]);
    },
    [apply, groupDoc],
  );

  /** Änderung an der Gruppe. Als Funktion rechnet sie auf dem neuesten Stand (schnelles Tippen, zwei Knöpfe zugleich). */
  const changeGroup = useCallback(
    (changes: CharChanges | ((group: CharEntries) => CharChanges)) => {
      const doc = groupDoc();
      apply([{ doc, changes: typeof changes === 'function' ? changes(doc.e) : changes }]);
    },
    [apply, groupDoc],
  );

  /**
   * Zug zwischen Bogen und Gruppe: ein Stempel, zusammen gesichert. Als Funktion auf dem neuesten Stand beider gerechnet
   * (null = nichts zu tun). false = nichts geschehen.
   */
  const transfer = useCallback(
    (charId: string, what: Transfer | ((char: LocalChar, group: LocalChar) => Transfer | null)): boolean => {
      const char = chars.current.get(charId);
      if (!char || isGroupDoc(char) || char.owner !== player) return false;
      const group = groupDoc();
      const t = typeof what === 'function' ? what(char, group) : what;
      if (!t || (Object.keys(t.char).length === 0 && Object.keys(t.group).length === 0)) return false;
      // Fast voll: Der Dienst nähme womöglich nur den Bogen an. „Rückgängig“ (nur Grabsteine) geht immer.
      if (Object.values(t.group).some((v) => v !== null) && groupRoom(group.e).state === 'full') {
        setState((s) => ({ ...s, notice: GROUP_FULL_NOTICE }));
        return false;
      }
      apply([
        { doc: char, changes: t.char, ...(t.given ? { given: t.given } : {}) },
        { doc: group, changes: t.group },
      ]);
      return true;
    },
    [apply, groupDoc, player],
  );

  /** Ein Feld speichert über einen Text hinweg, der beim Tippen ankam: `commit` läuft, der ersetzte Text wird angeboten. */
  const replacing = useCallback((text: string, commit: () => void) => {
    unseen.current = text;
    try {
      commit();
    } finally {
      unseen.current = null;
    }
  }, []);

  /** Neue Figur anlegen (Name, Bild optional); geht sofort hinaus. Gibt die Kennung zurück. */
  const create = useCallback(
    (name: string, image: string | null): string => {
      const id = randomToken(16);
      const changes: CharChanges = { name };
      if (image) changes[P.image] = image;
      const entries: CharEntries = stampChanges(changes, clock.current());
      put(withLocal({ id, owner: player, rev: 0, e: {}, outbox: {}, known: false }, entries));
      publish();
      flush();
      return id;
    },
    [flush, player, publish, put],
  );

  /** Über einen verdrängten Text entscheiden: unten an den jetzigen anhängen oder verwerfen. */
  const resolveConflict = useCallback(
    (which: TextConflict, append: boolean) => {
      // Ein Tipp auf den Knopf nimmt nicht überall die Schreibmarke weg: erst das offene Feld speichern.
      const a = document.activeElement;
      if (a instanceof HTMLElement && isTextField(a)) a.blur();
      const rest = cache.current.conflicts.filter((c) => c !== which);
      if (append) change(which.char, { [which.path]: appendText(textAt(chars.current.get(which.char), which.path), which.mine) });
      remember({ conflicts: rest });
      setState((s) => ({ ...s, conflicts: rest }));
    },
    [change, remember],
  );

  const dismissJoined = useCallback(() => setState((s) => (s.joined === null ? s : { ...s, joined: null })), []);
  const dismissNotice = useCallback(() => setState((s) => ({ ...s, notice: null })), []);
  const showNotice = useCallback((notice: string) => setState((s) => ({ ...s, notice })), []);

  const ownChars = state.chars.filter((c) => c.owner === player);
  const own = [...ownChars, state.group];
  // Kennt der Dienst die Gruppe nicht, wartet sie auf nichts.
  const pending = ownChars.some(awaitsAck) || (state.groupReady === 'ok' && awaitsAck(state.group));
  /** Was nur auf diesem Gerät liegt: Figuren ohne Platz am Tisch und Texte, die ihm zu lang sind (Namen der Felder). */
  const stuck = [...new Set(own.flatMap((c) => (c.held ? [`Figur „${charName(c.e) || 'Ohne Namen'}“`] : stuckPaths(c).map((p) => textLabel(p, c.e) ?? (isGroupDoc(c) ? 'Eine Änderung der Gruppe' : 'Eine Änderung')))))];
  /** Der älteste verdrängte Text einer eigenen Figur oder der Gruppe, der im jetzigen noch fehlt – ein verlorener eigener zuerst. */
  const conflict =
    byOwnFirst(state.conflicts).flatMap((which) => {
      const c = own.find((x) => x.id === which.char);
      const now = textAt(c, which.path);
      if (!c || !stillMissing(which, now)) return [];
      return [{ conflict: which, label: textLabel(which.path, c.e) ?? 'Ein Text', onResolve: (append: boolean) => resolveConflict(which, append) }];
    })[0] ?? null;
  return { state, group: state.group, groupReady: state.groupReady, pending, stuck, conflict, change, changeGroup, transfer, replacing, create, flush, dismissNotice, dismissJoined, showNotice };
}
