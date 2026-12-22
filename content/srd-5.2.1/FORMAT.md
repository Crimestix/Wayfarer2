# SRD 5.2.1 snapshot and import – shared contract (format 2)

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

- Every file: `{ "format": 2, "source": "srd-5.2.1", "lang": "de", "category": "<cat>", "entries": [...] }` (also
  `structure.json`). Format 2 = format 1 plus rule blocks (`rules`, § 12); the app loads only the current format.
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
`"<name>:"`. Inside a Wertekasten (creature sections, §5) the name run is an **entry**: marks `bold` + `italic`
(`ENTRY_MARKS` of `src/domain/statblock.ts`), ended by the layout's `entryEnd` (`":"`). Species traits stay bold only. Lists inside an
entry (`ul`) become plain paragraphs below it (`flattenLists`), so every block of the Wertekasten is an entry or its
continuation. Condition words (`CONDITION_WORDS`, any ending: „bezaubert“, „gepackte“) and spells after „Zauber“
(also chains with „oder“, „und“, „,“) in creature texts are `ref`s (`linkStatblockText` in
`scripts/srd/wesen-lib.mjs`; `scripts/srd/wesen-verweise.mjs` adds them to an existing `creatures.json`,
idempotent). A link shows the page title, except when written lowercase and inflected in the sentence (`linkLabel`).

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
- **creatures** `header, size, sizes[], type, typeKey, alignment, ac, initiative{mod,score}, hp{avg,dice}, speed,
  abilities{str…cha:{score,mod,save}}, skills, vulnerabilities, resistances, immunities, gear, senses, languages, cr,
  crValue, xp, xpLair?, pb, traits, actions, bonusActions, reactions, legendary{intro,items}|null`.
  `parent = group:creatures-<typeKey>` (swarms by their creature type). 330 stat blocks in 5.2.1 (incl. the
  Animals appendix). `header` = the line printed under the name, verbatim („Große Aberration, rechtschaffen böse“,
  „Kleiner oder mittelgroßer Humanoide (Magier), neutral“); it starts with the inflected first size, names every
  size and contains `alignment` (`creatureHeaderProblem`). Legendary Resistance is a trait with `usage`
  („3-mal täglich, im Hort 4-mal täglich“); `legendary.intro` keeps its bold-only „Anwendungen legendärer Aktionen:“.
  SRD 5.2.1 has no mythic actions, lair actions or regional effects; the layout offers them for the GM's own text.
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
     `values` from `src` (§7). The layout is never copied into bound blocks; they read it through the Feldliste.
   - **Wertekasten**: if the Feldliste's `layout.sections` has at least one kind with `src` (today: creatures), the
     Werte block goes into a frame `{type:'wwStatblock', content:[<Werte block>, ...sections]}` (no attrs). Per kind
     in layout order with `src`: `v = entry[src]`; an array of `SrdTextItem` gives the items, `{intro, items}` gives
     the intro blocks and then the items; nothing → section omitted; else `heading level 3 (kind.title)` followed by
     the nodes, items as entries (§3). Everything else (Stufen, Verweiszeilen, body) follows after the frame.
   - Stufen block for classes and subclasses with a table: `{id:'<pageId>-levels', kind:'levels',
     levels:{title, first, last, columns, rows}}` (§6).
   - Verweiszeilen: spells `Klassen:`; backgrounds `Talent:`; weapons `Eigenschaften:` and `Meisterschaft:`.
   - `body`.
   - species: `h2` "Merkmale" + traits. classes: `h2` "Klassenkombination" + multiclass (if any). (Creature
     sections are inside the Wertekasten, see above; 0.1.12 put them as `h2` below the Werte block.)
3. **Class parts** as subpages of the class page: features (order = `feature.order`), then subclasses
   (order 1000 + index), then the spell list (order 2000). Subclass features are subpages of the subclass.
   Feature page: Werte (Merkmal (5E): "Stufe" = levels joined "4, 8, 12, 16, 19") + body. Spell list page: per
   `byLevel` a `refs` line labelled "Zaubertricks" / "1. Grad" … (as Verweiszeile).
4. **Vorlagen** (`structure.templates`, the one exception to "keine mitgelieferten Vorlagen", only via this import):
   `isTemplate: true`, `area: null`, `parentId` = parent template page or null, title, icon; content = a Werte
   block **bound** to the Feldliste (not `define`, no values), an empty Stufen block with the given columns, then the
   skeleton body. With `sections` (kind keys of the Feldliste's layout) the Werte block is a Wertekasten holding
   `sectionNodes(kind)` per key (h3 title, intro, one empty paragraph): „Wesen“ = Merkmale + Aktionen. Origin set
   like entries.

The „Feldlisten (5E)“ define block of a Feldliste with `layout` carries `stats.layout = srdStatLayout(spec)`: every
`{f: key}` and grid field key becomes `srdFieldId(key)`, `src` is dropped; deterministic, passes `reviveLayout`
unchanged.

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
- Report: `statblocks` = updated pages that get their first `wwStatblock` („<n> Wesen bekommen den neuen
  Wertekasten.“). `layoutOffer` = names of Feldlisten on an **edited** page whose define block (same block id, any
  depth, also in tabs) lacks the `layout` the plan has. Only with the option `addLayout` (unticked checkbox in the
  dialog) such a page is written with just those blocks replaced by `mergeFieldSetLayout(current, planned)` (layout
  added, missing referenced fields appended; names, order, values unchanged); every other node stays identical and
  `origin.hash` is not restamped, so the page stays „verändert“. It counts as `updated`.
- Upgrade from 0.1.12 (never automatic on open): one „Regelwerk übernehmen“ refreshes the untouched Feldliste
  (layout + `header`, `initiative-score`, `xp-lair`), so every bound creature block draws the book head; untouched
  creature pages and the „Wesen“ template get the Wertekasten; edited pages keep their form and get the adopt hint
  („… darunter in den Wertekasten holen“) in the editor.

## 10. Feldlisten and Vorlagen (data: `structure.json`)

Labels (`labels`, all required): the headings and ref-line labels the import puts around parts of an entry –
`speciesTraits`, `multiclass`,
`spellClasses` (ref line of a spell), `backgroundFeat`, `cantrips`, `spellLevel` (with "{n}" for the level). Weltwerk
itself holds no visible rules text.

Feldlisten (`fieldSets`, names end in "(5E)"): Wesen, Zauber, Gegenstand, Waffe, Rüstung, Klasse, Merkmal, Spezies,
Hintergrund, Talent, Spielerfigur. Highlights:
- Wesen: Kopfzeile (`header`), Größe, Typ, Gesinnung, RK, Initiative (sign), Initiativewert (`initiative-score`,
  number – two creatures print a score ≠ 10 + mod), TP (pool, life), Trefferpunktewürfel, Bewegungsrate,
  per ability `Stä` (1–30) / `Stä-Mod` (Rechnung `abrunden((Stä - 10) / 2)`, sign) / `Stä-RW` (number, sign;
  printed in 5.2.1), Fertigkeiten, Anfälligkeiten, Resistenzen, Immunitäten, Ausrüstung, Sinne, Sprachen, HG (text,
  "1/4"), EP, EP im Hort (`xp-lair`), ÜB (sign).
- Derived values (`SrdFieldSpec.auto?`, numbers only, never empty → `StatField.auto`): a Rechnung used while the
  value is empty; typing a number overrides it, emptying it brings the Rechnung back. Wesen: `Stä-RW` … `Cha-RW` =
  `[Stä-Mod]` …, Initiative = `[Ges-Mod]`, Initiativewert = `10 + Initiative`, ÜB = `max(2, aufrunden(HG / 4) + 1)`
  (HG "1/8" counts as a fraction). The import stores no value that equals its Rechnung (`dropDerived`), so only the
  book's exceptions are kept. EP is not derived from HG (the table is not a formula).
- `withLayout?: true` on a field: on an **edited** Feldliste the field is appended only together with the layout
  (`mergeFieldSetLayout(current, planned, added)`); a field the GM removed otherwise is never re-added. Today:
  `header`, `initiative-score`, `xp-lair`.
- A layout line with `always: true` is drawn even when empty (Sprachen: „—“ like the book).

Layout (`SrdFieldSetSpec.layout?: SrdLayoutSpec`, Wesen only): the Wertekasten as in the book, all ids are field
keys.
- `parts`: subtitle `first: [header] | [size, ", ", type, ", ", alignment]`; lines RK / Initiative (joined,
  `+7 (17)`) / TP (`150 (20W10+40)`) / Bewegungsrate; grid `heads ["Mod","RW"]`, `split 3`, rows Stä Ges Kon / Int
  Wei Cha (score, mod, save); lines Fertigkeiten, Anfälligkeiten, Resistenzen, Immunitäten, Ausrüstung, Sinne,
  Sprachen, HG `10 (EP 5.900 oder 7.200 im Hort; ÜB +4)`.
- `sections` (`SrdSectionKindSpec` = `StatSectionKind` + `src?`), book order: Merkmale (`traits`, initial), Aktionen
  (`actions`, initial), Bonusaktionen, Reaktionen, Legendäre Aktionen (intro „Anwendungen legendärer Aktionen:“),
  Mythische Aktionen (intro „Auslöser:“), Hortaktionen, Regionale Effekte. `src` only on the first five
  (`SRD_SECTION_SOURCES`). Presets: Legendäre Resistenz (3-mal täglich), Mythisches Merkmal, Zauberwirken,
  Mehrfachangriff, Nah-/Fernkampfangriff, Rettungswurf-Effekt, Bonusaktion, Reaktion (Auslöser/Antwort), Legendäre
  Aktion, Effekt. Mythic, lair and regional texts are not in SRD 5.2.1; their notes and intros are our own words.
- `entryEnd: ":"`.
- Validation: every key is a field of the set; kind keys unique, titles non-empty; `src` ∈ `SRD_SECTION_SOURCES`;
  `entryEnd` non-empty; a template's `sections` exist in the layout of its `fieldSet`.
- Spielerfigur (no entries yet; for the later player sheet in "Gruppe"): Stufe (1–20), ÜB =
  `aufrunden(Stufe / 4) + 1`, abilities (default 10) with Mod, `Stä-RW geübt` (0/1) and `Stä-RW =
  [Stä-Mod] + ÜB * [Stä-RW geübt]`, 18 skills with `<Fertigkeit> geübt` (0/1/2 = expertise) and
  `<Fertigkeit> = [<Attr>-Mod] + ÜB * [<Fertigkeit> geübt]`, Passive Wahrnehmung = `10 + Wahrnehmung`, RK, TP,
  Initiative = `[Ges-Mod]`; since 0.1.18 also EP (`xp`, number ≥ 0), Sprachen (`languages`, text) and Übungen
  (`proficiencies`, text: armour, weapons, tools). The shared player sheet (`src/sheet`, `src/domain/sheet.ts`) finds
  fields by these keys (`srdFieldId`), else by name. Running state is no field: temporary HP, death saves,
  inspiration and coins are character entries `st/tempHp`, `st/deathOk`, `st/deathFail`, `st/inspiration`,
  `st/cp|sp|ep|gp|pp` (charDoc paths), so they never clutter the Werte block.
- Yes/no values (Konzentration, Ritual, Einstimmung, Wiederholbar, Nachteil auf Heimlichkeit) are text "Ja"/"Nein"
  (no check field type now).

Vorlagen (`templates`): Klasse (Werte + Stufen 1–20: Übungsbonus, Klassenmerkmale), Unterklasse (Stufen 3–20:
Merkmale), Merkmal, Wesen (Wertekasten with `sections: ["traits", "actions"]`, empty body), Zauber,
Gegenstand with sub-kinds Waffe and Rüstung, Spezies, Hintergrund, Talent. No "Spielerfigur" template yet.

## 11. Legal

Only SRD 5.2.1 content. App: "Lizenz und Herkunft" page (German statement verbatim + disclaimer line + change note)
and the short line on each root. Repo: `ATTRIBUTION.md`. No images (`image` fields of datasets are ignored), no
logos, no Wizards trademarks in names or UI ("D&D" is not used; "5E"/"5E-kompatibel" is allowed). No paid-book
content, no Open5e third-party content. Not legal advice.

## 12. Rule blocks for the character builder (format 2)

Producer: `scripts/srd/regelbausteine.mjs` (Node built-ins only, no PDF). It reads the finished snapshot, writes
`rules` into classes, subclasses, features, species, backgrounds and feats, sets `format: 2` in every file and `rule` on
the templates of `structure.json`. Run it after the other converters (they write format 2 without `rules`); a second
run changes nothing (`--check` exits 1 if it would). Hand-read facts live in `scripts/srd/regelbausteine-daten.mjs`
(structure only, short notes in our own words, no book text). Its report on stderr lists everything it could not map.

- `rules?: SrdRuleOut[]`, `SrdRuleOut = { slug?, rule: RuleBlock }` (types: `src/domain/ruleBlocks.ts`, contract:
  docs/charakterbau.md, "Vertrag Charakterbau"). Page references are **SRD ids** (`srd-5.2.1:feats:alert`), level-table
  columns are **column keys** (`count: { column: 'cantrips' }`). The importer maps every string that is an SRD id to
  `srdPageId` and every `column` to `srdColumnId` (`srdRuleForPage`), nothing else – it stays generic.
- One head block per page (class/subclass/species/background/feat), every class and subclass feature has a `feature`
  block with the feature's `levels`. Species: head block plus one `feature` per trait with `slug = srdNameSlug(trait.name)`.
- Read from fields (safe mappings only): hit die, saves, skill choice (`skillChoose`, every skill name of the text →
  key; "… deiner Wahl" = all), armour/weapons ("Kriegswaffen mit der Eigenschaft X" → exactly those weapon pages), tools,
  starting equipment "(A) … und 15 GM oder (B) 75 GM" (items matched to equipment pages by German name, else name only;
  gold as a number), spellcasting ability, subclass level (= level of the `<class>-subclass` feature), cantrips/prepared
  choices from the columns `cantrips`/`prepared` (grade up to the highest slot), weapon mastery (column `weapon-mastery`
  or the count printed), option lists from headings (invocations, metamagic) or tables (lineages, land spells),
  darkvision, size, speed, creature type, background abilities/feat (note "Kleriker" → `param` = class id)/skills/tool/
  equipment, feat category/prerequisite (`minLevel` from "min. N. Stufe")/repeatable. What does not map becomes an
  effect `note` (printed text) and a report line.
- Multiclassing (2024-12-16): every class head has `multiclass = { requires, requiresAny, minimum: 13, effects, choices }`
  – requirement from `primaryAbilities` ("oder" in `primaryAbilityText` = one suffices), proficiencies and choices
  (`mc-skills`, `mc-tools`) from the hand table `MULTICLASS`. Wizard: extra table column `spellbook` (6 at level 1, +2
  per level, own data) and choice `spellbook` on Spellcasting. Rogue weapon mastery: `properties: ['Finesse', 'Leicht']`.
  Soldier: gaming set as a tool choice (`gaming-set-*` keys). "Regelbausteine nachtragen" adds only `multiclass` to an
  existing class block that lacks it (`RuleBackfillItem.patched`).
- Import: block `{ kind: 'rule', id: srdRuleBlockId(pageId[, slug]), rule }` directly after the Werte block (classes:
  before the Stufen block); a species trait's block directly after the trait's paragraph. Templates with `rule`: an empty
  block of that variant (`emptyRule`) after the Werte block.
- Spell pages in a `refs` column of a subclass level table (domain, oath, patron spells) are always prepared from that
  level (character derivation), they need no block.
- Existing campaigns: "Regelbausteine nachtragen" in the import dialog (`planRuleBackfill`): only pages with an SRD
  `origin`, not in the trash, lacking the block (a head/feature block only if the page has no block of that variant at
  all); text otherwise unchanged; untouched pages get a new `origin.hash`; a second run plans nothing.
- Wild Shape: the options of `forms`/`forms-2` are generated from `creatures.json` (beasts up to CR 1) by
  `scripts/srd/tiergestalten.mjs`, which also writes `src/domain/beastData.ts` (`--check` compares). Option id = slug of the beast.
- Spells (2024-12-22): a spell with a fixed effect on the sheet carries `rules` too (`feature` blocks with effect `while`,
  hand table `SPELL_RULES`; contract: docs/charakterbau.md, "Läuft gerade"). `levels` is `[1]`; `level` inside `while`
  counts the slot grade. Import and backfill treat them like any other rule block.
- Fight effects (2024-12-22): `d20Reroll`, `offhandMod`, `usesRefill`, `spellDie`, `zeroHp`; fields `optionAction.save`,
  `optionAction.takes`, `extraDamage.damageChoice`; attack group `heavy`; rest gain `exhaustion`. Contract:
  docs/charakterbau.md, "Kampf". After changing a shipped block run `fruehere-staende.mjs` so campaigns get it.
- Validation: `validateSrdRules(snapshot)` (src/domain/srdRules.ts): every block survives `reviveRuleBlock` unchanged,
  one head per page, choice ids unique per page, slugs name a trait, columns exist, skill/tool/language keys known;
  `checkSrdLinks` also covers ids inside `rules`. Test: `src/domain/srdRules.test.ts` over the real snapshot.
