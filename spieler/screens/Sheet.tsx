/**
 * „Bogen“: ohne Figur „Charakter anlegen“ (Name, Bild optional), danach der Bauassistent (screens/Build) bzw. der
 * gemeinsame Charakterbogen aus src/sheet mit der Feldliste „Spielerfigur“ des Spielleiters und der Ableitung aus dem
 * freigegebenen Regelwerk.
 */
import { useState } from 'react';
import { imageChanges, type CharChanges } from '../../src/domain/sheet';
import type { SheetDerived } from '../../src/domain/character';
import type { LevelUpButton } from '../../src/domain/levelUpButton';
import type { CharacterFieldSet } from '../../src/domain/playerProtocol';
import { inviteImageUrl } from '../../src/domain/playerSession';
import { CharacterSheet, type SheetGroup } from '../../src/sheet/CharacterSheet';
import type { LocalChar } from '../charStore';
import type { RulesView } from '../rulesCache';
import { pickImageFile, randomToken, uploadImage, type PlayerInvite } from '../session';
import { PageText } from './RuleText';

const MISSING_HINT = 'Der Spielleiter hat den Bogen noch nicht bereitgestellt. Name, Notizen und Inventar gehen schon – die Werte erscheinen, sobald er da ist.';

/** Bild wählen und hochladen; meldet die Prüfsumme oder eine Meldung. */
export async function chooseImage(invite: PlayerInvite): Promise<{ hash: string } | { error: string } | null> {
  const file = await pickImageFile();
  if (!file) return null;
  return uploadImage(invite, file);
}

export function CreateChar({ invite, onCreate, onCancel }: { invite: PlayerInvite; onCreate: (name: string, image: string | null) => void; /** Zurück zur bisherigen Figur (weitere Figur anlegen). */ onCancel?: () => void }) {
  const [name, setName] = useState('');
  const [image, setImage] = useState<{ hash: string; file: File } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="center create">
      <form
        className="name-form"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n || busy) return;
          if (!image) {
            onCreate(n, null);
            return;
          }
          // Das Bild direkt vor dem Anlegen noch einmal hochladen: ein früh gewähltes, noch an keiner Figur hängendes
          // Bild räumt der Dienst nach einer Weile weg – so hängt die neue Figur nie an einem fehlenden Bild.
          setBusy(true);
          setError('');
          void uploadImage(invite, image.file).then((r) => {
            setBusy(false);
            if ('hash' in r) onCreate(n, r.hash);
            else setError(`${r.error} Ohne Bild anlegen geht auch – dann „Bild entfernen“.`);
          });
        }}
      >
        <h1>Charakter anlegen</h1>
        <label htmlFor="char-name">Wie heißt deine Figur?</label>
        <input id="char-name" autoComplete="off" maxLength={80} placeholder="Name der Figur" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="create-image">
          {image ? <img src={inviteImageUrl(invite, image.hash)} alt="" /> : <span className="create-image-empty" />}
          <button
            type="button"
            className="text-btn"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError('');
              void pickImageFile().then(async (file) => {
                if (!file) {
                  setBusy(false);
                  return;
                }
                const r = await uploadImage(invite, file);
                setBusy(false);
                if ('hash' in r) setImage({ hash: r.hash, file });
                else setError(r.error);
              });
            }}
          >
            {busy ? 'Lädt hoch …' : image ? 'Anderes Bild' : 'Bild wählen (freiwillig)'}
          </button>
          {image && !busy && (
            <button type="button" className="text-btn" onClick={() => setImage(null)}>
              Bild entfernen
            </button>
          )}
        </div>
        {error && <p className="lead warn">{error}</p>}
        <button type="submit" className="main-btn" disabled={!name.trim() || busy}>
          Anlegen
        </button>
        {onCancel && (
          <button type="button" className="text-btn" onClick={onCancel}>
            Abbrechen
          </button>
        )}
      </form>
    </section>
  );
}

export function Sheet({
  invite,
  char,
  fieldSet,
  onChange,
  onNotice,
  derived,
  rules,
  onBuild,
  onLevelUp,
  levelUp,
  group,
  visible,
}: {
  invite: PlayerInvite;
  char: LocalChar;
  fieldSet: CharacterFieldSet | null;
  onChange: (changes: CharChanges) => void;
  onNotice: (text: string) => void;
  /** Ableitung aus dem Regelwerk (null = Bogen von Hand). */
  derived: SheetDerived | null;
  /** Freigegebenes Regelwerk (Waffen, Zauber, Gegenstände; Regeltexte in den Seitenfenstern). */
  rules: RulesView;
  /** Bauassistent öffnen. */
  onBuild: () => void;
  /** Knopf für den Aufstieg (domain/levelUpButton); fehlt = kein Knopf. */
  onLevelUp?: () => void;
  levelUp?: LevelUpButton | null;
  /** „In die Gruppe legen“; fehlt = keine Knöpfe. */
  group?: SheetGroup;
  /** Ist der Bereich „Bogen“ offen? */
  visible: boolean;
}) {
  return (
    <section className="sheet-pane">
      <CharacterSheet
        fieldSet={fieldSet}
        entries={char.e}
        onChange={onChange}
        imageUrl={(hash) => inviteImageUrl(invite, hash)}
        onPickImage={() => {
          void chooseImage(invite).then((r) => {
            if (!r) return;
            if ('hash' in r) onChange(imageChanges(r.hash));
            else onNotice(r.error);
          });
        }}
        newId={() => randomToken(14)}
        missingHint={MISSING_HINT}
        derived={derived}
        rules={rules.lookup}
        ruleText={(page, section) => (rules.lookup?.page(page) ? <PageText rules={rules} page={page} section={section ?? null} clamp={false} /> : null)}
        onBuild={onBuild}
        visible={visible}
        {...(group ? { group } : {})}
        {...(onLevelUp && levelUp ? { onLevelUp, levelUpTo: levelUp.to, levelUpLabel: levelUp } : {})}
      />
    </section>
  );
}
