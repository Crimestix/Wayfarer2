# SRD 5.2.1 snapshot and import – shared contract (format 1)

Binding for everyone who produces the snapshot (converter), imports it (importer) or implements the engine pieces
it relies on (Rechnung, Stufen, Page.origin). Types: `src/domain/srdFormat.ts`, `src/domain/levels.ts`,
`src/domain/stats.ts` (`StatField.expr/sign`, type `formula`), `src/domain/types.ts` (`Page.origin`),
`src/domain/blocks.ts` (`BlockData` kind `levels`). Data that is part of the contract:
`content/srd-5.2.1/de/structure.json` (attribution, labels, groups, special pages, Feldlisten, Vorlagen).

Principle: the import writes nothing the GM could not write himself. Every entry becomes a normal page (text, Werte
block bound to a Feldliste, Stufen block). Weltwerk code stays rules-independent: the importer is a generic
"snapshot → pages" mapper and must not branch on 5E knowledge (ability names, column keys …) beyond what this file and
`structure.json` say.

## 1. Files

```
content/srd-5.2.1/
  ATTRIBUTION.md        English + German statement, change note, 5e-bits MIT notice (repo attribution)
  FORMAT.md             this contract
  de/structure.json     SrdStructure (hand-authored, part of the contract)
  de/rules.json         SrdFile<'rules'>
  de/conditions.json    SrdFile<'conditions'>
  de/classes.json       SrdFile<'classes'>   (with features, subclasses, spell lists)
  de/species.json  de/backgrounds.json  de/feats.json  de/spells.json
  de/creatures.json  de/magicItems.json  de/equipment.json
```

- Every file: `{ "format": 1, "source": "srd-5.2.1", "lang": "de", "category": "<cat>", "entries": [...] }`.
  UTF-8, no BOM, LF, `JSON.stringify(x, null, 1)`; entries sorted by `parent`, then `order`, then `id`
  (deterministic diffs).
- Not committed: PDFs, pdftotext output, intermediate files. The converter lives in `scripts/srd/` (Node built-ins
  only, no npm dependency); pdftotext is a developer-machine tool (`pdftotext -enc UTF-8 -layout|-raw`, it outputs
  correct typographic quotes with `-enc UTF-8`; without it the output is Latin-1).
- Loading at runtime: only inside the import dialog, lazily, e.g.
  `import.meta.glob('../../content/srd-5.2.1/de/*.json', { import: 'default' })` (no `resolveJsonModule` in
  tsconfig; tests use `{ eager: true }`, see `srdFormat.test.ts`). App start must not load the snapshot.
- Validation: `validateSrdFile(raw, category)`, `validateSrdStructure(raw)`, and
  `checkSrdLinks(values, known)` where `known` = every `ownSrdIds(entry)` of all files + every id in
  `structure.json`. The converter must produce zero problems; a test over the real snapshot is required.

## 2. Ids

- Entry id: `srd-5.2.1:<category>:<slug>`; `slug = srdSlug(English name)` (NFD, strip accents, lowercase, drop `'’`,
  `+` → `plus`, non-`[a-z0-9]` runs → `-`). Categories: `rules conditions classes species backgrounds feats spells
  creatures magicItems equipment`.
- Parts of a class: feature `srd-5.2.1:classes:<class>/<feature>`, subclass `…:<class>/<subclass>`, subclass feature
  `…:<class>/<subclass>/<feature>`, spell list `…:<class>/spell-list`.
- Other spaces: `group` (structure pages), `page` (license, field sets), `template`, `fieldset`.
- Collisions: an id must be unique across the whole snapshot. If two entries of one category share an English name,
  the converter appends a disambiguating slug segment to the later one(s) **in the slug** (e.g. rules
  `…:rules:equipment-weapons-properties`) and keeps it stable forever. Ids never change once published; a renamed
  English name keeps its old id.
- Page id: `srdPageId(id)` = `srd521-<space>-<path with "/" → "--">` (e.g. `srd521-creatures-aboleth`,
  `srd521-classes-barbarian--rage`). Inline block ids on a page: `<pageId>-stats`, `<pageId>-levels`.
- Feldliste block: on page `srdPageId('srd-5.2.1:page:field-sets')`, block id `srd521-fs-<fieldset slug>`; a bound
  block's `def` is `{ page: <that page id>, key: 'srd521-fs-<slug>' }`.
- Field id: `srdFieldId(key)` = `srd521-f-<key>`; column id: `srdColumnId(key)` = `srd521-c-<key>`. The **same key
  means the same thing in every Feldliste / class** (e.g. `str`, `pb`, `hp`), so rebinding keeps values and a later
  player sheet can read them.

## 3. Text: the neutral document (`SrdBlock[]`) and its TipTap mapping

Inline (`SrdInline`): plain string | `{type:'b',text}` | `{type:'i',text}` | `{type:'ref',id,text}`.
Blocks (`SrdBlock`): `p`, `h` (level 2–4), `ul`/`ol` (items = block lists), `table` (head may be null; cells are inline
lists), `note`, `refs` (label + `SrdRefItem[]`).

Importer mapping (exact):

| Srd | TipTap JSON |
|---|---|
| `"text"` | `{type:'text', text}` (empty strings dropped; adjacent strings merged) |
| `{type:'b'}` / `{type:'i'}` | text with `marks:[{type:'bold'}]` / `[{type:'italic'}]` |
| `{type:'ref', id, text}` | `{type:'pageLink', attrs:{id: srdPageId(id), label: text}}` |
| `p` | `{type:'paragraph', content}` (no `content` when empty) |
| `h` | `{type:'heading', attrs:{level}, content}` |
| `ul` / `ol` | `bulletList` / `orderedList` > `listItem` > mapped blocks (an empty item gets one empty paragraph) |
| `table` | optional `title` → bold paragraph before it; `table` > `tableRow` > `tableHeader` (head row) / `tableCell`, each cell `{attrs:{colspan:1,rowspan:1,colwidth:null}, content:[paragraph]}` |
| `note` | `{type:'callout', attrs:{kind:'note'}, content}` |
| `refs` | paragraph: bold `"<label>: "`, then per item a pageLink (label = `item.text` ?? German name of the target), `" (<note>)"` if note, separated by `", "` |

The `refs` paragraph form ("Verweiszeile") is a fixed, machine-readable convention: a paragraph whose first inline is
bold text ending in `:` followed only by pageLinks, `, ` separators and parenthesized notes.

Text items (`SrdTextItem`: creature traits/actions, species traits) render as: paragraph
`[bold "<name> (<usage>):", " ", …inlines of body[0] if it is a p]`, then the remaining body blocks. Without usage:
`"<name>:"`.

Converter rules for text: German from the German PDF; repair hyphenation and split words ("Schut zherr" →
"Schutzherr", "Tentakel angriffe" → "Tentakelangriffe"); typographic quotes „…“; dice as printed with `W` ("2W6+5");
no page headers/footers ("Systemreferenzdokument 5.2.1", page numbers); headings inside a body start at level 2.
Inline `ref`s are encouraged where unambiguous (condition names, spell names in italics, "siehe „Talente“"); a
wrong ref is worse than none.

## 4. Entries (fields per category)

See `srdFormat.ts` for the exact types. Common: `id, category, name (de), nameEn, aliases?, parent, order, body,
pdfPage?`. Strings are "as printed" (German); a missing value is `""` (strings) / `null` (numbers, refs) — never
`"—"`. Numbers are plain numbers (signs belong to the display: `initiative.mod: 7`, not `"+7"`).

- **rules** `kind: chapter|glossary|property|mastery`, `tag?`. Chapters ("So wird gespielt", "Charaktererschaffung",
  "Zauber", "Regelglossar", "Werkzeuge für Spielleiter", "Monster" (how to read a stat block), "Magische Gegenstände"
  (rules part), "Ausrüstung" (rules part) …) have `parent = group:root-rules`, `order` 10–19. Glossary entries have
  `parent = <glossary chapter id>` and are own pages (so `@Vorteil` works). Weapon properties and masteries are
  `kind: property|mastery` under the equipment-rules chapter. Glossary entries tagged as conditions go to
  `conditions.json` only (no duplicate).
- **conditions** body only; `parent = group:conditions`.
- **classes**: `hitDie/hitDieSize, primaryAbilityText/primaryAbilities, saves/savesText, skills, skillChoose,
  weapons, armor, tools, equipment, spellcasting/spellcastingText, multiclass, table, features, subclasses,
  spellList`. `table.columns` use the column keys of §6; the `features` column holds feature ids (class features
  including "Barbarian Subclass" / "Subclass Feature" markers, which are features too). Subclass `table` has rows only
  where it has content (e.g. 3/6/10/14; Paladin oath spells as a `spells` refs column). Spell list `byLevel` = the
  class spell list as printed.
- **species** `creatureType, size, speed, traits` (traits stay text items on the page, no subpages).
- **backgrounds** `abilities/abilitiesText, feat (SrdRefItem with note, e.g. "Kleriker"), skills, tool, equipment`.
- **feats** `featCategory (origin|general|fighting-style|epic-boon), categoryText, prerequisite, repeatable`;
  `parent = group:feats-<category>`.
- **spells** `level (0 = Zaubertrick), school, schoolName, castingTime, ritual, range, components{v,s,m,material?},
  componentsText, duration, concentration, classes (class ids)`. "Verwenden von Zauberplätzen höheren Grades" /
  "Verbesserung des Zaubertricks" stays in `body` as a paragraph with a bold label. `parent = group:spells-<level>`.
- **creatures** `size, sizes[], type, typeKey, alignment, ac, initiative{mod,score}, hp{avg,dice}, speed,
  abilities{str…cha:{score,mod,save}}, skills, vulnerabilities, resistances, immunities, gear, senses, languages, cr,
  crValue, xp, xpLair?, pb, traits, actions, bonusActions, reactions, legendary{intro,items}|null`.
  `parent = group:creatures-<typeKey>` (swarms by their creature type). 336 stat blocks in 5.2.1 (incl. the
  Animals appendix).
- **magicItems** `categoryText, categoryKey, rarityText, rarity, attunement, attunementNote?, attunementText ("Nein" |
  "Ja" | "Ja (von einem Magier)"), weight?, price?, effect, base?`. One page per base item; "+1/+2/+3" variants stay
  one entry. `parent = group:magic-items-<categoryKey>`.
- **equipment** `kind, categoryText, price/priceCp, weight/weightKg, weapon?{martial, ranged, damage, propertiesText,
  properties (rules ids), masteryText, mastery (rules id)}, armor?{kind, ac, strength, stealthDisadvantage, don, doff},
  effect`. `parent`: weapon → `group:equipment-weapons`, armor → `…-armor`, tool → `…-tools`, mount/vehicle →
  `…-mounts`, everything else → `…-gear`.
- **effect ("Wirkung")**: `"<target> <+|-><number>"` joined by `"; "`, e.g. `"RK +1; Rettungswürfe +1"`; `""` if it does
  not fit. Not evaluated today; it exists so a later player sheet can parse equipped items.

## 5. What the importer creates (one transaction, one `ws.put(pages)`)

Pure planner `planSrdImport(snapshot, structure, existingPages, imported, now) → { pages, report }`, tested on an
invented mini snapshot (never real campaign data), then applied. Started only by the GM ("Mehr" menu → "Regelwerk
übernehmen … (SRD 5.2.1, 5E-kompatibel)"), dialog shows counts + the German statement, then "Übernehmen".

Pages (all normal pages; `area` from the structure page / category: rules, bestiary, spells, items):

1. **Structure pages** (`structure.groups` + `structure.pages`): title `name`, icon, body. The four roots are named
   "SRD 5.2.1" and carry the short attribution line with a link to "Lizenz und Herkunft". "Lizenz und Herkunft"
   carries the verbatim German statement, the disclaimer line and the change note. "Feldlisten (5E)" carries the
   body, then one Werte block per `structure.fieldSets` entry: `{id:'srd521-fs-<slug>', kind:'stats',
   stats:{title:name, define:true, def:null, fields, values:{}}}`.
2. **Entries**: `id = srdPageId(entry.id)`, `parentId = srdPageId(entry.parent)`, `order = entry.order`,
   `title = name`, `aliases = cleanAliases([nameEn, ...aliases], name)`, `icon` = icon of the entry's template
   (else of its group), `kindIds` = page ids of the templates whose `for` matches (most specific only: a weapon gets
   "Waffe", not also "Gegenstand"), `origin = {source:'srd-5.2.1', id: entry.id, hash}`.
   Content, top to bottom:
   - Werte block (if a Feldliste targets the entry): `{type:'wwBlock', attrs:{data:{id:'<pageId>-stats',
     kind:'stats', stats:{title:'', def:<Feldliste ref>, fields:<copy of the Feldliste's StatFields>, values}}}}`;
     `values` from `src` (§7).
   - Stufen block for classes and subclasses with a table: `{id:'<pageId>-levels', kind:'levels',
     levels:{title, first, last, columns, rows}}` (§6).
   - Verweiszeilen: spells `Klassen:`; backgrounds `Talent:`; weapons `Eigenschaften:` and `Meisterschaft:`.
   - `body`.
   - creatures: sections `h2` "Merkmale", "Aktionen", "Bonusaktionen", "Reaktionen", "Legendäre Aktionen"
     (intro, then items) – empty sections omitted. species: `h2` "Merkmale" + traits. classes: `h2`
     "Klassenkombination" + multiclass (if any).
3. **Class parts** as subpages of the class page: features (order = `feature.order`), then subclasses
   (order 1000 + index), then the spell list (order 2000). Subclass features are subpages of the subclass.
   Feature page: Werte (Merkmal (5E): "Stufe" = levels joined "4, 8, 12, 16, 19") + body. Spell list page: per
   `byLevel` a `refs` line labelled "Zaubertricks" / "1. Grad" … (as Verweiszeile).
4. **Vorlagen** (`structure.templates`, the one exception to "keine mitgelieferten Vorlagen", only via this import):
   `isTemplate: true`, `area: null`, `parentId` = parent template page or null, title, icon; content = a Werte
   block **bound** to the Feldliste (not `define`, no values), an empty Stufen block with the given columns, then the
   skeleton body. Origin set like entries.

Werte block placement: inline `wwBlock` at the top of the page text (as `fieldSetDoc` does), never in the sidebar.

## 6. Stufen block (`Levels`, `src/domain/levels.ts`)

`{ title, first, last, columns: LevelColumn[], rows: LevelRow[], gone? }`; `LevelColumn {id, name, type:
number|text|refs, sign?}`; `LevelRow {level, cells: Record<columnId, number | string | LevelLink[]>}`; `LevelLink
{id: pageId, label, note?}`. Only rows with content are stored, ascending, unique; empty cells absent; "—" never stored.
Import: column `id = srdColumnId(key)`, `name` as printed; refs cells `(SrdId | {id, note})[]` → `[{id: srdPageId(x),
label: German name of x, note?}]`. `note` is the qualifier printed after the name, without brackets
("Tatendrang (einmalig)" → note "einmalig"); it is shown after the link.

Column keys (shared meaning across all classes): `pb` Übungsbonus (number, sign) · `features` Klassenmerkmale (refs)
· `cantrips` Zaubertricks · `prepared` Vorbereitete Zauber · `slot-1` … `slot-9` Zauberplätze n. Grad (name
"Zauberplätze <n>. Grad") · `pact-slots` / `slot-level` (Hexenmeister) · `invocations` · `spells` (refs; subclass
spells). Every other column: `key = srdSlug(English header)` (`rages`, `rage-damage`, `weapon-mastery`,
`martial-arts`, `focus-points`, `sneak-attack`, `sorcery-points` …). Dice columns ("1W6") are `text`.

Engine owner (Stufen builder): editing/rendering, revive on load and clipboard (`reviveBlockData` KINDS),
`copiedBlock`/`freshInlineBlocks` for templates, `blockName` ("Stufen"), `/Stufen` in the slash menu. Columns reuse
the Werte field editor look.

## 7. Werte values from `src`

For each Feldliste field with `src` (dot path into the entry): number → number; non-empty string → string;
`""`/null/missing → no value; boolean → `"Ja"`/`"Nein"`; array of numbers/strings → joined `", "`; pool field with
number n → `{cur:n, max:n}`. Formula fields never get a value. Values are keyed by `srdFieldId(key)`.

## 8. Rechnung (`StatField.type = 'formula'`, `expr`, `sign`)

Grammar and semantics are in the doc comment of `StatField.expr` (stats.ts): numbers (`,` or `.` decimal),
`+ - * /`, parentheses, unary minus, `abrunden aufrunden min max`; field names of the same block as bare words
(letters incl. umlauts, digits, `_`, not starting with a digit) or `[in brackets]`, matched via `normalize`;
function names win over field names. Field value: number; pool → max; formula → its result; text that parses as a
number → that number. Empty/unparsable value, unknown name, cycle, division by zero → no result plus a German hint
("Rechnung: unbekanntes Feld „STA“", "Rechnung: Kreis"). Never blocks; the result is never stored. `sign` shows
"+2"/"−1"/"+0" for number and formula fields. Implemented as pure `src/domain/formula.ts` (hand-written parser, no
`eval`, no dependency) with tests. Persistence is already in place: `reviveStats` keeps `type:'formula'`, `expr`,
`sign`; `editField` deletes them when set to undefined.

## 9. Origin, hash, re-import (never lose data)

- `Page.origin?: { source:'srd-5.2.1', id, hash }` (types.ts). Persisted (`revivePage` keeps a complete origin).
  Copies (`tree.duplicate`) and pages from templates (`pageFromTemplate` → `newPage`) never carry it.
- `hash` = FNV-1a 32-bit, 8 lowercase hex chars, over `canonical({title, aliases, content, tabs, blocks})`;
  `canonical` = JSON with object keys sorted recursively, keys with `null`/`undefined` values dropped, empty
  `attrs`/`marks` dropped. The importer must emit TipTap-normalized JSON so that opening a page without editing
  does not change the hash: a test must load a generated page into the real editor schema and compare canonical
  forms.
- Imported ids are remembered in the campaign (setting `srd-5.2.1.imported`: `SrdId[]`).
- Re-import per planned page: (a) page exists, not in trash, `hash(page) === page.origin.hash` → refresh content,
  title, aliases, blocks; keep `parentId`, `order`, `hidden`, `placements`, `kindIds` (∪ planned), `banner`;
  (b) hash differs → untouched, reported "N Seiten hast du verändert – nicht angefasst"; (c) in trash → untouched;
  (d) id in the imported list but page gone → not recreated unless the GM ticks "fehlende wieder anlegen";
  (e) never imported → created. Nothing is ever deleted or moved.

## 10. Feldlisten and Vorlagen (data: `structure.json`)

Labels (`labels`, all required): the headings and ref-line labels the import puts around parts of an entry –
`traits`, `actions`, `bonusActions`, `reactions`, `legendary` (creature sections), `speciesTraits`, `multiclass`,
`spellClasses` (ref line of a spell), `backgroundFeat`, `cantrips`, `spellLevel` (with "{n}" for the level). Weltwerk
itself holds no visible rules text.

Feldlisten (`fieldSets`, names end in "(5E)"): Wesen, Zauber, Gegenstand, Waffe, Rüstung, Klasse, Merkmal, Spezies,
Hintergrund, Talent, Spielerfigur. Highlights:
- Wesen: Größe, Typ, Gesinnung, RK, Initiative (sign), TP (pool, life), Trefferpunktewürfel, Bewegungsrate,
  per ability `Stä` (1–30) / `Stä-Mod` (Rechnung `abrunden((Stä - 10) / 2)`, sign) / `Stä-RW` (number, sign;
  printed in 5.2.1), Fertigkeiten, Anfälligkeiten, Resistenzen, Immunitäten, Ausrüstung, Sinne, Sprachen, HG (text,
  "1/4"), EP, ÜB (sign).
- Spielerfigur (no entries yet; for the later player sheet in "Gruppe"): Stufe (1–20), ÜB =
  `aufrunden(Stufe / 4) + 1`, abilities (default 10) with Mod, `Stä-RW geübt` (0/1) and `Stä-RW =
  [Stä-Mod] + ÜB * [Stä-RW geübt]`, 18 skills with `<Fertigkeit> geübt` (0/1/2 = expertise) and
  `<Fertigkeit> = [<Attr>-Mod] + ÜB * [<Fertigkeit> geübt]`, Passive Wahrnehmung = `10 + Wahrnehmung`, RK, TP,
  Initiative = `[Ges-Mod]`.
- Yes/no values (Konzentration, Ritual, Einstimmung, Wiederholbar, Nachteil auf Heimlichkeit) are text "Ja"/"Nein"
  (no check field type now).

Vorlagen (`templates`): Klasse (Werte + Stufen 1–20: Übungsbonus, Klassenmerkmale), Unterklasse (Stufen 3–20:
Merkmale), Merkmal, Wesen (headings Merkmale/Aktionen/Bonusaktionen/Reaktionen/Legendäre Aktionen), Zauber,
Gegenstand with sub-kinds Waffe and Rüstung, Spezies, Hintergrund, Talent. No "Spielerfigur" template yet.

## 11. Legal

Only SRD 5.2.1 content. App: "Lizenz und Herkunft" page (German statement verbatim + disclaimer line + change note)
and the short line on each root. Repo: `ATTRIBUTION.md`. No images (`image` fields of datasets are ignored), no
logos, no Wizards trademarks in names or UI ("D&D" is not used; "5E"/"5E-kompatibel" is allowed). No paid-book
content, no Open5e third-party content. Not legal advice.
