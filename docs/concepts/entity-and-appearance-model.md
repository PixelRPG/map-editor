# Entity Composition & Appearance Model

> Status: tracked in the [migration phases](#migration-phases) table — the single source of truth for what's landed vs planned. This is the agreed content model (direction decided 2026-06-09); its composition phases (A–C6) have landed and replaced the old `ObjectKind`-switch + `ObjectProperties` union, so this doc — not [`object-system.md`](object-system.md) — owns composition.

## Why a target model

Two findings forced this document:

1. **Two parallel entity systems.** The Cast view (PRs #145–#158) models characters as `CharacterDefinition`; the object system models NPCs/items/teleports as `ObjectDefinition`. Both model "an NPC", "a player", "a thing with behaviour". Every further Cast feature deepens the split.
2. **`kind` as a composition switch doesn't scale.** The shipped `ObjectSpawnSystem` composes components via a `kind`-switch over a kind-discriminated `properties` union. Every new capability needs a new switch arm *in engine code* — which walls off the planned **built-in code editor** (user-defined behaviour can never enter the switch) and made even our own "place a character as an NPC" question awkward.

The engine we shipped was an exploratory prototype (by design). What carries over and what changes:

| Keep (proven) | Replace (prototype) |
|---|---|
| Definition/Placement split | `ObjectKind` as composition driver |
| wholesale-replace override semantics | `ObjectProperties` discriminated union |
| stable IDs everywhere; data-only components; logic-only systems; event bus | `kind`-switch in `ObjectSpawnSystem` |
| tiles as batched `TileMap` + per-sprite `TileProperties` | `CharacterDefinition` as a separate schema |
| session-singleton, `__project/*` channel, `Command` op-log | `SpriteRef`-only visuals (no animation playback) |

## The model

Prior art, deliberately: **flecs prefabs / data-driven component bags** (explicit component lists on data-driven definitions), **the classic RPG editor database** (templates as the approachable authoring surface), **classic event pages, modernised** (declarative states), on the existing **Excalibur ECS** runtime (strict data/logic split).

```
Layer 0   Sprite Sheet        raw image + grid (conceptual — stays embedded in the asset file)
Layer 1   Assets              ├─ Tileset     sheet + per-tile TileProperties
                              ├─ Appearance  sheet + named animations + body collision box
                              └─ (later: audio, dialogue, scripts)
Layer 2   Entity Definition   named, project-level: an explicit LIST OF COMPONENTS
                              (template = editor preset; states = conditional component overlays)
Layer 3   Placement           definition instance at (map, layer, tile) + per-instance overrides
Runtime   ECS                 definition+placement flatten into an Excalibur entity at spawn
```

### Layer 1 — Appearance

An **Appearance** is today's `SpriteSetData { kind:'character' }` — image + grid + `characterAnimations` + the uniform body collision box — renamed and treated as a first-class library asset next to Tilesets. The Cast "Sprite sheet" editor already produces exactly this; it moves conceptually into the asset library instead of being a peer tab of Character. `CharacterAnimation` is `{ id, frames: AnimationFrame[], loop? }` — each frame carries its own `{ spriteId, duration, mirrored? }`, sharing the frame shape with the tile/object `AnimationData` (the animation editor tunes duration per picture, or all of them by one factor so their ratio stays). No file split for Layer 0 until two appearances genuinely share one image (YAGNI).

**A side can be made from the other one** (`AnimationFrame.mirrored`, optional; landed). "Make left from right" on the page of a figure copies the frames of standing and walking and says of each that it is turned round (`utils/mirrored-side.ts`). No second picture is made: the game flips the sprite, the editor draws it flipped, and a picture that is added to such a side looks the same way.

- **Offered while nobody has drawn that side** (`sidesToMirror`): it is empty, has the one picture an import puts everywhere, has the very pictures of the other side, or was mirrored before and the other side has changed since. One drawing is offered both ways, because only the person knows which way it looks.
- **An older app** opens the game and shows the picture as it was drawn, so the figure looks the other way there. It keeps the field when it writes the sheet.
- **Two people**: both animations go out in one write of the sheet and are merged one by one, like every edit of an animation. Undo puts back only those two.

**How large a picture stands** (`SpriteSetData.worldHeight`, map pixels, optional; landed). One pixel of a sheet is one pixel of the map unless this says otherwise, so a game without the field looks as before. A drawing from a phone has a thousand pixels where a hero has 24, and is one figure all the same. The list of sizes counts in heroes, and a picture that stands at none of them has an entry of its own, "As it was drawn" or "As it is now" (`sizeChoices`): pixel art keeps its pixels until somebody chooses, and the picture beside the hero shows exactly what the game will.

- **Smaller on the way in, and a size on top.** An imported drawing keeps at most 192 px along its longer edge (`DRAWING_EDGE`): sharp at three times the hero on a doubled screen, about 20 kB in the file two people exchange, and 150 kB on the graphics card instead of 6 MB. Only making it smaller to the size it stands at would leave a blurred smear; only keeping the size in the sheet would send megabytes to every peer. Every new pixel is the average of all it stands for, weighted by how opaque they are, so a thin line stays and no light rim appears. Pixel art (no edge over 64 px) keeps its pixels.
- **Only PNG comes into a project** (`readPictureFile`), because a peer takes nothing else. A JPG, a WebP or whatever else the machine reads is written anew on import, turned the way the phone was held. A file nobody can read gets one sentence saying what helps.
- **How it is drawn follows from the size**, there is no second field: smaller than its pixels = blended, else hard pixels (`isShrunk`).
- **The person chooses in heroes** (`DrawingSizeRow`): half, as large, twice, three times, with both side by side; on import, on the page of a figure and of a thing. The file keeps the height only, so another hero later changes nobody else. It is asked for one single picture and for cells over 64 px, not for a sheet with somebody who walks (`isSizedSheet`). It belongs to the sheet: two things with one picture have one size.
- **White paper goes away** (`paper.model.ts`, `PaperRow`). When the four edges of a picture have one colour, the import asks "Take the paper away" and shows both on a meadow: yes for a drawing, no for a sheet of a figure, never asked for tiles. Only paper that hangs together with the edge goes, so the white of an eye stays. A soft edge is a mix of paper and ink and becomes see-through ink, or a light rim would stay. A drawing without paper is cut to what is drawn, so its feet stand on the tile.
- **The game** takes it from the sprites (`shownCellSize`, their `destSize`): the feet stay on the tile, the hero's foot box and the depth follow. An open map follows a change at once (`Engine.spriteSetsChanged(sheet)`), a hero who is already walking in the next run.

**Several drawings are one figure** (landed). A child draws two pictures and wants them to walk. All pictures of a figure are on one sheet, so there is one size, one paper and one set of numbers.

- **On import**: several files chosen at once, "One more picture of this figure…" (two files at once are hard to choose on a phone), or several figures side by side on one page (`figuresIn`: parts with empty columns between them and about as tall as each other; "One drawing" stands beside it). They become one row, feet on one line (`stripOf`). Pages of one size keep their scale, so a figure that ducks stays small; on pages of different sizes the figures are made as tall as each other. The first picture stands, all of them walk (`FigureLayout.FewInRow`).
- **Later, on the page of a walk**: "Take a drawing…" puts more pictures on the sheet (`morePictures`, `SheetEdits.addPictures`). **The sheet grows by cells at its end** (`grownSheet`): numbers and places that are there never change, because animations and things name them. A new picture loses its paper and becomes as tall as the figure on the sheet. The cell gets wider for one that spreads its legs, never for a sheet with boxes that block, and every picture stays in the middle of its cell. The file is laid out anew (`relaidSheet`).
- **Nothing is stored before the page closes**, and then only pictures that are still in the walk. Undo takes back the walk and its pictures in one step; the cell stays, is cleared, and the next picture gets it. In a session each side takes every other number, see [collaboration](collaboration-and-multiplayer.md).
- **A page cut by hand** (`tidySheet`) goes the same way as one drawing: without paper, without the air all cells have, and as small. A cut through the drawings of a large page is not offered (`isCleanCut`).

An entity's visual is a union — single sprite for a chest/sign, full animation set for anything that walks:

```ts
type Visual =
  | { kind: 'sprite'; sprite: SpriteRef }                                     // chest, sign, torch
  | { kind: 'appearance'; appearanceId: string; defaultAnimation?: string }   // actor, animated NPC
```

The object-system open question "animated objects need an `AnimationComponent` + tick system" and this layer are **the same work item**: the animation component's design input is an `AppearanceRef`, not a bare `animationId`.

### Layer 2 — Entity Definition: explicit components

```ts
interface EntityDefinition {
  /** Stable, project-unique. */
  id: string
  /** Editor label. */
  name: string
  /** THE composition: typed, serialisable component data. Order is not semantic. */
  components: ComponentData[]
  /** Conditional component overlays — see "States". Optional. */
  states?: EntityState[]
  /** Editor-only metadata. `template` names the preset that seeded this definition. */
  editorData?: { template?: string; category?: string; icon?: string; castFrom?: { template?: string; category?: string } }
}

/** One serialisable component config. `type` keys into the component registry. */
type ComponentData = { type: string } & Record<string, unknown>
// e.g. { type:'visual', visual: Visual }
//      { type:'movement', tilesPerSec: 3 }
//      { type:'npc-route', waypoints: [...] }
//      { type:'dialogue', lines: [{ en: 'Halt!', de: 'Halt!' }], speaker?: ... }
//      { type:'trigger', on:'action-button', once?, scriptId? }
//      { type:'teleport', targetMapId, targetTileX, targetTileY, facing? }
//      { type:'item', itemId, qty?, pickupSound? }
//      { type:'collision', blocking: true }
//      { type:'spawn-point', spawnId: 'player' }
//      { type:'script', scriptId, params? }            // Phase C
```

Key consequences:

- **No `kind`.** The shipped `ObjectProperties` union was already component data in disguise (`TeleportProperties` ≙ `TeleportComponent` fields, `NpcProperties` ≙ `NpcComponent` fields). Making components explicit deletes both the union *and* the spawn switch. `blocking` stops being a special top-level field — it's the `collision` component's data.
- **Spawn becomes generic.** `ObjectSpawnSystem` walks `components[]`, asks the **component registry** for each `type`, instantiates. No per-capability engine edits.
- **A "character" is just a definition** with `visual` + `movement` (+ optionally `dialogue`/`npc-route`/`trigger`), tagged `editorData.template === 'character'`. The hero/NPC distinction is derived (`playerActorId` vs placed with NPC components).

> **Design note — `CharacterDefinition` as a view model (landed B2).** The *persisted* parallel character schema is gone: `GameProjectData.characters[]` was removed; characters live in `entityLibrary`. But the type `CharacterDefinition` **survives as a flat, non-persisted Cast view model** — the Cast widgets (`CharacterPreview`, `AnimationList`, `CastInspector`, …) and `PlayerSystem` consume it, and `entity/convert.ts` maps it ↔ the entity (`entityToCharacter` / `characterToEntity`). This honours the architecture (one *persisted* model; scripts attach to entities) at far lower risk than rewriting the just-built Cast subsystem against raw `components[]`, and it *is* the concept's progressive-disclosure rule: the friendly surface uses a simple view model, the advanced surface (Phase C's generated inspector) edits `components[]` directly. The literal "delete `CharacterDefinition`" can still happen later if the Cast UI is fully rebased onto the generated inspector — but it buys nothing architecturally.

### The component registry

As shipped (`packages/engine/src/entity/component-spec.ts`):

```ts
interface ComponentSpec {
  type: string                                    // 'visual', 'movement', …
  fields: readonly FieldDescriptor[]              // validation + GENERATED inspector UI
  editor: ComponentEditorMeta                     // label, icon, markerColor, disclosure tier
  build: (data: ComponentData, ctx: SpawnContext) => Component | Component[] | null
  validate?: (data: ComponentData) => string[]    // deep check for `json` fields
  saved?: 'world' | 'player' | false              // live data goes into the save record (save-record.md)
  save?: { read(entity): unknown; apply(entity, data: unknown): void }
}
```

The design sketch said `schema: JSONSchema`; what landed is a **flat field
DSL** — `FieldDescriptor[]`, one entry per editable key, each naming a
`FieldInput` (`text` / `int` / `float` / `bool` / `select` / `json` /
`appearance-ref` / `map-ref` / `facing` / …). It is strictly less
expressive than JSON Schema and deliberately so: every descriptor maps to
exactly one inspector row, so the generated UI needs no schema
interpreter. Every number says in `unit` what it counts (`registry.spec.ts` holds
it): one in `milliseconds` is stored as it is and shown and typed in seconds, as
every time in the editor (`common/seconds.ts`). A `select` choice may name a component the thing must have
(`needs`); one that is set stays without it. With `keepsUnknown` a choice of a
newer version is a warning and is kept, not an error. The one shape it cannot express — a heterogeneous list
behind a `json` field, e.g. the `actions` component's
discriminated-union entries — gets the optional `validate` hook instead.
`build` returns `null` for data-only components that carry no runtime
component (`movement`, read from the definition by `PlayerSystem`).

- Engine ships the built-in specs (visual, movement, collision, trigger, teleport, item, dialogue, npc-route, spawn-point, custom-data, script, actions). Each declares `system:` — the **game system that owns it** — and `BUILT_IN_COMPONENT_SPECS` is derived from the `specs/` barrel rather than hand-listed, with an ownership guard failing CI on an unowned or doubly-owned spec. Which of them a given project may actually use is `effectiveComponentRegistry(project)`; see [`game-systems.md`](game-systems.md).
- **The inspector is generated from `fields`** — no per-kind hand-built inspector pages. `editor.basic` and `FieldDescriptor.basic` are the **Simple view** filter (§ Simple view and Full view below): a field renders in Simple iff `basic`, a component iff `editor.basic`. `entity/disclosure.ts` is the one reader of either flag; the spawn pipeline never consults them, so hiding is inspector-only.
- **An ability brings what it needs.** `needs` and `startsAs` on a spec say what comes along when somebody gives it to a thing, see ["Enemy" is a whole enemy](game-systems.md#the-first-switchable-system-combat-action).
- **The future code editor registers new specs** through the same registry. User components are first-class, not bolted on.
- Registry mirrors the existing `BUILT_IN_COMMANDS` registry discipline: a component type that isn't registered fails validation loudly (no silent-skip); a game somebody builds keeps it all the same ([old games](old-games.md#an-entity-of-a-newer-maker)). A type that IS registered but whose game system the project switched off is *dormant* instead — preserved, inert, reported apart from errors. Merging the two would make a typo silent or a switch destructive.

### Templates (the "database" surface)

A **template** is an editor-side preset: a named starter `components[]` + which fields are "basic". `npc` ("Person") = visual+movement+npc-route+trigger; `item` = visual+item+trigger; `teleport` ("Hidden door") = trigger+teleport; `trigger` ("Surprise") = trigger+actions, the one card for a place where something happens (things made from the former "Event" keep their parts, their name and their icon); `spawn-point` ("Start") = spawn-point. The words people read are plain ones, the ids stay. Beginners pick a template, fill 3 friendly fields, never see a component. Power users open the full component list on the same definition. **Zero engine semantics** — `editorData.template` is a label for the editor; deleting it changes nothing at runtime. New templates are content, not code.

**What the "New thing" chooser offers** (`offeredTemplates`): the built-ins, the templates of every switched-on game system, then, last, `enemy` while `combat-action` is off, `carriable` and `breakable` while `carrying` is off, and `shop` and `inn` while `economy` is off (`OFFERED_WHILE_OFF`). Such a card says what it turns on; picking it switches the system on (`__project/systems.set`) before it creates the thing, and one Undo takes both back (the system stays on while another thing needs it). **Pictures:** a starter pack may name, per template id, the sprite of the thing and of its `open` state (`pictures` in `games/starter-packs.json`). A new thing gets them; a project without the pack's sprite set gets that first, in the same tap (`thing-pictures.ts`), so a peer has the sheet before the thing. Undo takes the sheet out again unless something else is drawn with it. When it cannot be copied the thing is made without a picture and the person is told. Enemies and people made without one are not touched, the Checkup offers them a picture, for a person the figure that suits what they do (`givePictures`). It looks at the library only: the editor places nobody with data of their own, and mending a map means writing a map that may not be open. It is copied onto the definition at creation; nothing reads the catalogue at runtime. The picture of an `item` thing follows the item chosen in it, and a new picture of that item, as long as nobody gave the thing one of its own: it has none, the pack's, or the last item's (`item-picture.ts`). It is copied too, in the same step as the choice. A thing on a map with an item of its own keeps the picture it got then. A pack with `figure: true` holds somebody to meet, not ground: it joins the project from Library › Graphics and stays off the shelves of the map. **The figure of a person or an enemy** is asked for where they get their name. A pack's `pictures` say who wears it (`npc` or `enemy`), `FIGURES` (`figures.ts`) which figure each behaviour suggests, and the suggestion follows the behaviour only until somebody picks a figure. The chosen one is brought even when the project has another that fits. What they do can change later, their picture stays. The figures of people have ids that begin with `people-`: a sheet somebody imported may well be called "merchant". The figures' names are translated on screen by `spriteSetLabel`, for our own unchanged sheets only; the file keeps the English name. **The gate** (`lock`) needs a key, so creating one also creates an item of kind `key` and a thing that gives it, unless the person picks a key the project has (`createThing` in `new-thing.ts`). One Undo takes all of it back, the key only if no other gate uses it. The key is used up by one line of the template, its `take-item`; without that line one key opens every gate that names it.

**What "New character" offers** (`figureKinds`, `services/new-figure.ts`) are cards of the same make (`choice-card.ts`): hero, person, pet. With a hero in the game the others come first, and the look the hero wears is the last of the choices (`looksFor`). A pet is no kind of thing: it is a person without words whose one action is `friend-join` with `helps`, and creating one switches `companion` on. There are no pictures of animals yet but the beetle and the owl.

**A door that leads nowhere asks where it goes** as soon as it stands on a map (`NewDoorQuestion`, `services/new-door-question.ts`). It listens to `PlaceObjectCommand`, so a door that comes with something larger asks as well, and nobody has to call it. Several at once are one question, about the last. A door a peer places asks on the peer's screen only. The question stays until it is answered or put aside, or something else is done on the map; what there is to say meanwhile goes before it. A house or a door that asks leaves the hand empty, or the tap that means the question would put down the next house. Trees and rocks stay in the hand: one wants many of them.

**The door of a copied house** leads where the first one does. That is allowed, two doors can share a room, but it is said, with the button "Make its own room", which does the same as "Make a room inside". Only a house or a cave says so: a copied door that stands alone has no room to offer.

**A picture by name.** A new item, and the thing that gives it, look like what they are called: `pictureForName` (`picture-for-name.model.ts`) looks for the whole name among the words of the project's pictures, then for each word of it ("Letter to Grandma" gets the letter), and only among things one can carry. The dialog shows the picture in a row and follows the name until somebody picks one. A name nothing fits keeps the pack's picture, and the row says so and asks to choose one. The Library shows each thing with its own picture. The list of all pictures opens with the sheet of the picture there is; without one, for a thing with the sheet that has most to carry, at the place where those are close together, for somebody with a figure, else with the sheet the last picture came from (`startSetOf`).

**A switch** (template `switch`) is a thing like a sign whose press sets a flag. The flag is its own, belongs to the whole game (`scope: 'game'`) and comes with the switch, named after it ("Lever is on"), because what it opens may stand on another map. Pressed it looks pressed (state `on`), and "What it does" says whether there is nothing more to press ("Stays on") or whether the next press takes the flag back ("Goes on and off"). There is no field for any of this: a switch is known by its template and its press (`flagOfSwitch`, `services/openers.ts`). Two placements of one switch are one switch; a copy gets a flag of its own (`copyEntity`).

**What opens a gate** is a key or a switch; the question lists the items, the switches of the library and "A new switch" (`openerRow`), and whatever is new is made along with the gate and wants a place on a map. A gate for a switch (`GATE_BY_SWITCH`) asks nothing: its `open` state waits for the flag of the switch, so it opens the moment that is pressed, and shuts when it goes off.

**A door that needs a key or a switch** is a door with the gate's block. The row "Needs a key or a switch" under a door's actions (`canBeLocked`, `lockedLike` in `door-lock.model.ts`) asks what opens it, something the project has or a new one, and puts the door's list into the `if` of the gate's template. The "otherwise" ends with a `stop`, and [a list that stops keeps the door shut](action-sequencer.md). The key is used up, so a door has to stay open: by a state that empties its list, or, for one without (a hidden way), by the lock itself (`staysOpen`). That one asks for the item *or* the flag "Door is open" of this one thing, and takes the item once. A new key also makes the thing that gives it, as for a gate, and it stays when the lock is undone. A door for a switch asks `flag-is` in the same place, takes nothing and remembers nothing.

**A gate that is there gets another key or switch the same way** (`gate-lock.model.ts`): its page says "Needs: Golden key" with "Change". What opens it is read out of what it is made of: a list that asks for one item and sets the flag of the state without `blocking`, or a state that waits for a flag no step of the gate sets. A key in the place of a key changes nothing else; between a key and a switch the list and the state change together. A list can do more than open and a switch runs none, so what else happened with the key is said before it goes. One gate on a map has [no states of its own](state-overlays.md), so there it can get another key, and a switch only in the Library.

A locked door says "Needs: Golden key", or "Needs: Lever is on", with "Change" and "Open for everybody". `lockOf` reads the lock back from the list, there is no field that remembers it: one `if` that asks for one item (or the flag of its own) or for one flag to be on, whose "otherwise" ends with a `stop`. Other words in it still count as this lock. Taking it back leaves what the door did before, and keeps the key and its thing. A list that asks for an item in any other way was changed by hand (`isLockedByHand`): the row says so and offers nothing.

**A copy** (`copyEntity`, "Copy" in the menu of a character or a thing) has everything but the name and one Undo. It stands on no map, the copy of the hero is not the hero, and steps and conditions of the original that were about itself are about the copy.

### States (conditional overlays — the no-code behaviour tier)

The most-loved feature of classic RPG editors is event *pages*: same object, different appearance/behaviour per condition. Modernised, declarative, collab-deterministic:

```ts
interface EntityState {
  id: string                  // 'open', 'night', 'quest-done'
  when?: Condition            // { flag, equals? } shorthand or a typed condition — first matching state wins; no `when` = manual/scripted switch
  components: ComponentData[] // overlays base components, wholesale-replace PER TYPE (same override discipline as placements)
}
```

A door (closed/open), a day/night NPC, a quest-stage marker. State evaluation is `StateSystem` (`packages/engine/src/systems/state.system.ts`) reading the save record `FlagSystem` folds `FLAG_SET` into (`GameSaveStateComponent` on the session singleton). A `scope: 'thing'` flag resolves per placement, so two chests sharing one flag remember separately — see [`save-record.md`](save-record.md).

The condition vocabulary is a small typed union (`flag-is`, `counter`, `has-item`, `has-gold`, `comes-along`, `talked-to`, `task-done`, `answered`, `players`, one level of `all` / `any` / `not`), with `{ flag, equals? }` kept as shorthand for `flag-is` — see [`game-systems.md`](game-systems.md). An expression DSL nobody validates is still refused. Any other `when` is a validation warning and never matches, so a project from a newer editor still opens.

**What a state can change.** Its `actions`, its `visual` and its `collision`, on the same Actor. Any other component type in a state is a validation warning and inert at run time, one decision per type: [`state-overlays.md`](state-overlays.md).

### The behaviour ladder

This is how "simple maker" and "real engine" coexist on one vocabulary:

1. **Template** — pick "NPC", fill name/appearance/speed. (no concepts to learn)
2. **Fields** — tweak the template's basic fields in the generated inspector.
3. **Components** — open the full list; add `dialogue`, flip `collision`. (still no code)
4. **States** — conditional overlays; doors, day/night, quest stages. (still no code)
5. **Scripts** — `{ type:'script', scriptId }`; the built-in code editor, attached to definitions, driven by the ECS event bus (`trigger-fired`, `walked-onto-tile`, `item-picked-up`, …). (full engine power)

Each rung is the same substance (components on one entity model) — no cliff where the user must migrate to "the other system".

### Simple view and Full view

The editor has two view tiers, named after what is on screen, not after the person: **Simple view** and **Full view**. Simple is a filter over the same widgets, not a second widget tree, and `entity/disclosure.ts` is the filter. The rules:

1. A field renders in Simple iff `FieldDescriptor.basic`.
2. A component renders in Simple iff `ComponentEditorMeta.basic`. `disclosure.spec.ts` keeps the two flags consistent on every built-in spec: a basic field never sits in a non-basic component (a row nobody could reach), and a basic component with fields always has a basic field (never an empty group).
3. A `json` field never renders raw in Simple. A basic `json` field must have a bespoke editor (`actions.actions` → `EventActionListEditor`); the widget package asserts that mapping is total.
4. Simple never implies "this is all there is". What it hides is **counted**: one per hidden component, one per hidden field whose value is set and differs from its default (`hiddenSettingsCount`), and the count is shown as one "Show N more settings" row per object, absent when N is 0. A project that contains a hidden component anywhere (`projectHasSimpleViewHiddenContent`) shows one banner in the Library, whose button leads to Full view. A `states[]` overlay does not count: neither view has an editor for states, so Full view would show nothing new. `new-thing.spec.ts` creates every ready-made thing, and `disclosure.spec.ts` reads the shipped games: none raises the banner. On the map nothing changes: a component-only entity already draws as a marker in its component's colour.

The built-in split, pinned by `disclosure.spec.ts`: Simple shows `visual`, `movement`, `npc-route`, `presence`, `collision`, `trigger`, `teleport`, `item`, `dialogue`, `spawn-point`, `actions`, `hostile`, `hurtbox`, `invulnerable`, `stats`, `weapon`, `shop`, `inn`, `carriable`; Full view adds `custom-data`, `script`. Per field, Full view adds `npc-route.waypoints` + `npc-route.facing`, `visual.animationId`, `trigger.once` + `scriptId`, `teleport.facing` + `label`, `item.pickupSound`, `spawn-point.facing`, `hostile.attackEveryMs`, the `stats` progression fields and the `weapon` timing fields. Every built-in and game-system template seeds only Simple-view components with N = 0, so a child never sees the count row until something is actually there — the spec asserts it, because a Simple view too thin to build a real game is the failure mode this design exists against.

Three invariants, each a test:

1. **Simple never drops data.** Filtering is render-only: `ComponentInspector` overlays the edited row, and only that one, onto the last payload it was given (`overlayEditedField`, `component-inspector.model.spec.ts`), and `EntityComponentsEditor` replaces by index, so a hidden field survives every edit of a visible one. The order on screen is a view too: `displayOrder` shows `dialogue`, then `actions`, before the rest, and the stored order stays.
2. **Simple never hides a rendered effect.** The spawn pipeline takes no view tier (`spawn-placement.spec.ts` › "Simple view never hides a rendered effect"): a `script`, a `custom-data`, a hidden `once` all reach the runtime.
3. **N is exact.** `disclosure.spec.ts` builds a definition with *k* hidden components and *m* set, off-default hidden fields and asserts `k + m`.

The tier itself is a fact about the person at the keyboard, not about the project: the maker keeps it in GSettings (`ui-tier`, default `simple`, sibling of `theme`; `apps/maker-gjs/src/services/ui-tier.service.ts`), mirrors it as the stateful `app.full-view` action, and never puts it on the wire — a collaborator's tier is their own. Default is Simple with no first-run question: a child cannot judge that question and the expert pays one menu click. **Graduation is one switch reachable from where the wall is hit**, three entry points on one key: the "Show N more settings" `Adw.ButtonRow` at the foot of a filtered components editor (activates `win.show-full-view`, which flips the key and raises a toast whose Undo is the way back), a check item in the primary menu, and a switch in Preferences. Not a per-panel reveal: thirty remembered expander states is a condition nobody can explain, and an unremembered one was the Characters page's "All components" expander, where the child re-found the same wall every session — that expander is now the same filtered editor inline, with `visual` + `movement` excluded because the friendly inspector above edits them. The tier flows one way, `UiTierService` → the window's `full-view` property → every view's own, so a Blueprint leaf can write `visible: bind template.full-view;` (the Game page's Version row and Tile-settings group do, and so does the Characters detail's Looks group, whose "Edit animations" row is the Full-view-only door into the appearance asset — the inspector takes the tier as its own `full-view` property, bound from the detail pane's); the Library pushes it into its Characters and Things pages and shows the honesty `Adw.Banner` while the project holds hidden content and the view is Simple. The Library's **Graphics chip is Full view only** (`FULL_VIEW_ONLY_CHIPS` in `apps/maker-gjs/src/services/library-chip.ts`): raw asset management is the one Library page a child does not get. Painting with one's own pictures does not need it: every sheet of the game, and an import, is behind the "+" of the Brush page in both views. So `LibraryView` takes the toggle out of its header in Simple view and moves to Characters if Graphics was showing (`Adw.Toggle` has no `visible` to bind). A deep link that needs Graphics from Simple view — `win.library-chip`, `win.open-appearance`, `win.new-spriteset`, the bridge's `set_view library graphics` — is a wall hit like any other: the window reveals Full view first, with the same toast and Undo, and lands after; it never drops the link. The containment rule for "two apps to maintain": no widget class is instantiated in only one tier — Simple is the same widgets with a filter.

### Layer 3 — Placements (unchanged)

`ObjectPlacement` keeps its shipped shape and semantics: `defId` or `inline`, per-instance `overrides` with **wholesale replace** — now keyed per component `type` (`overrides.components` replaces a component's data in its entirety, never deep-merged). Tiles stay batched `TileMap` cells with sprite-level `TileProperties`; z-ordering between tile layers and object actors stays as designed in object-system.md.

### Player resolution

- Project-level **`playerActorId`** names the default player definition (replaces `CharacterDefinition.isPlayer`; the one-of-N invariant becomes structural).
- `PlayerSystem` (spawn handling) instantiates it at the `spawn-point { spawnId:'player' }` placement and attaches `PlayerComponent` (who plays them, `playerId`) + `PlayerActorComponent` (runtime state: facing, speed, role-indexed animations).
- **`moreHeroes`** (optional) names the definitions for the second player and those after them, in that order; whom it names nobody for looks like `playerActorId`. A figure has the hearts and the weapon of its own definition, as the first one has. Each player has a place of their own: `''` is one nobody is named for, and the id of a deleted definition stays (`applyEntityRemove`), so nobody after it becomes somebody else and it is them again when the definition comes back. The question before the delete names who then looks like the hero (`playersWhoAre`). Before the hero goes it says that the game has none then, also when the hero stands on no map. An app from before it keeps the list and plays with one hero. In the maker they are the rows "Player 2" to "Player 4" under the hero on the Start page, as many as can play. One place travels as `__project/more-heroes.set { player, entityId, before }`, so two people can fill two places at once; an app that does not know it cannot join a session (`PROJECT_SNAPSHOT_VERSION` 10). The Checkup says which of them cannot hit while fighting is on (`othersWhoCannotFight`).
- Simple-maker case stays one toggle in the Cast detail ("is the default player?" → writes `playerActorId`).

### Standing in the ground

`GroundEffectComponent.sunkPx` is how deep the hero stands in the ground. `PlayerSystem` then shows the walk and idle pictures without their lowest part, so no author has to draw swimming (`services/sunk-animation.ts`).

- **Never the sheet's own sprites.** They belong to everyone who wears the sheet, so each frame is cloned before it is cut. The cut pictures are made once per role and depth and kept on `PlayerActorComponent.sunkPictures`; a new hero (door, new run, changed in the editor) starts without any.
- **Nothing jumps.** The upper edge stays where it was, the step goes on at the same frame, and foot, collider, hurtbox, depth order and camera do not know about it.
- **At most three tenths of the picture**, so a hero of 16 px loses 4 px of the 8 and keeps the whole face, and one of 48 px on small tiles only wades.
- The cut starts at the lower edge of the picture, which is where the hero stands everywhere else too. A sheet with empty rows below the feet sinks less.
- Hero only, and only on this machine: people and enemies stay whole, and no other player's hero is drawn in a run yet.

## Editor surfaces

All three live behind ONE rail row, **Library**, as chip pages of `LibraryView` (`apps/maker-gjs/src/widgets/library-view.blp`): Characters, Things, Graphics. They were three rail rows of the same master-detail shape over the same data (the entity library + the sprite sets) — Things already listed the cast with a badge and Graphics sent every appearance edit to Characters — so they are one place with a chip filter now. A deep link is `win.mode('library')` plus `win.library-chip`; the class names below are the code words (`CastView` / `ObjectsView` / `TilesView`), the chip labels are the UI words (see the "UI words" table in [`README.md`](README.md)).

- **Library › Graphics** (`TilesView`) — the sprite-sheet asset page (landed C5 as "Sheets"). Two stacked card galleries: **Tilesets** (→ the tile-property inspector) and **Appearances** (raw assets: import / delete / glance; a card's edit jumps to the Characters matrix via `win.edit-appearance`, and `win.open-appearance` / `win.open-tileset` are the reverse links). Appearance import lives here too.
- **Library › Things** (`ObjectsView`) — the **general** lens (landed C6): a master-detail list over EVERY `entityLibrary` entry (world objects AND `character`-template cast members, the latter flagged with a "Character" badge), edited raw through the generated component inspector. Also the placement source: the scene editor's Brush page shows a **visual brush palette** under its "Things" heading (sprite-thumbnail cards of every entity except the player actor, so cast NPCs are placeable; the player spawns at its spawn-point) — single-click a card to arm the brush, then stamp on the canvas. (`win.sheet-page` switches the scene inspector page for tooling.)
- **Library › Characters** (`CastView`) — the **specialised** friendly lens over the character subset of the same library: **Basics** (name, player toggle, speed) and **Looks** (the Appearance **picker** and an **"Edit animations ›"** deep-link to the Graphics glance, Full view only like the page it opens); the tier-filtered components editor inline; the `ActionDirectionMatrix` that authors the appearance's animations. One primary action, **"Place on map"**. Characters + Things edits cross-refresh via the shared `ProjectStore`'s `entity-library-changed` event since they overlap.
- **The picture of a thing is picked by looking** (`packages/gjs/src/widgets/editor/picture-row.ts`, landed). Where a component spec has an appearance field and a `spriteId`, the generated inspector builds ONE "Picture" row for the two, in the library and for a placed thing alike. It opens the sets of the project and draws the chosen one whole (`TileSheet` in `pickOne` mode). A pick writes set and number as one edit, and drops an `animationId` that does not start with the picked sprite, because the game draws an animation over the number (`picture-picker.model.ts`). The number is named in Full view only.
- **The animation of a picture is chosen, not typed** (`animation-picker-row.ts`, landed). A field with `input: 'animation-ref'` lists what the set the same component names can do, each entry moving and called as on the Characters page (`animationTitle`). An id the set does not have stays, as the last entry, and the row says so. Pictures without an animation are not asked about.
- **A picture of one's own is offered wherever a look is chosen** (`ComponentRefOptions.importPicture`, `picture-options.ts`). "Picture from a file…" stands on top of the picker, under the appearance of a figure, in the window for a new figure, and under the looks in the window for a new thing. It asks for the file at once, then shows the import. Only the sheet comes into the project: nobody new is made of it. For a new thing the import waits until "Create" (`NewThingAnswers.ownPicture`), so a cancelled window leaves nothing behind, and its Undo takes the sheet out again. Beside it stands "Draw it yourself" for things and items (`ComponentRefOptions.drawPicture`), which makes a new one at once, see [the drawing page](drawing-page.md).
- **Cast membership is a toggle, not a separate type** — there's ONE NPC concept. The Things detail carries a **"Character"** switch (shown only for entities with a real appearance) that flips `editorData.template` ↔ `'character'`: promote a world object into the friendly Characters roster, or demote it back. Promoting keeps the template and category it had in `editorData.castFrom`; demoting puts them back, so a sign is a sign again and leaves the NPCs group. Resolves the "is it a Characters-NPC or a Things-NPC?" confusion — it's the same entity; the toggle decides which lens treats it as a friendly character. A person made with "New thing" is switched on from the start (`createThing`), for people are looked for among the Characters; one without a picture is not, as that page could not show them. Nobody who is in a game already is moved. (`win.toggle-object-cast <id>` is the driveable form.)

## Migration phases

| # | Scope | Status |
|---|---|---|
| A | **UI/naming, no schema break** — "Sprite sheets" → "Appearances" (labels only, incl. Data view + import dialog); deep-link row (+ "Used by N characters") from the character detail to the appearance editor, since § 4.4's Looks group labelled "Edit animations ›". Relocating the animation-editor page into the Library view rides Phase B/C's view work. | **landed** |
| B0 | **Component registry + field DSL (engine)** — `entity/component-spec.ts` (`ComponentSpec` + `FieldDescriptor`), 11 built-in specs, `BUILT_IN_COMPONENT_SPECS`, `validateEntityDefinition`. | **landed** |
| B1 | **Composition refactor — objects (engine)** — `EntityDefinition.components[]`; `ObjectSpawnSystem` kind-switch → registry walk (`entity/spawn-placement.ts`); `ObjectProperties` union + `blocking` dissolve into component data; `objectLibrary` → `entityLibrary`; `ObjectDefinition` + `ObjectKind` deleted; `scripts/migrate-to-entity-components.mjs` migrated all `games/*`; format validators reject unregistered component types. | **landed** |
| B2 | **Composition refactor — characters (engine + maker)** — `GameProjectData.characters[]` migrated → `entityLibrary` (`character`-template entities with `visual` + `movement`); `isPlayer` → `playerActorId`; collab ops `character.*` → `entity.upsert`/`entity.remove`/`player.set`; player resolution via `playerActorId` + `entityToCharacter`. **`CharacterDefinition` survives as a non-persisted Cast view model** (mapped ↔ entity via `entity/convert.ts`), not deleted — see design note below. | **landed** |
| C1 | **Generated component inspectors** — `ComponentInspector` + `EntityComponentsEditor` (rows from the field DSL); story. | **landed** |
| C2 | **Objects library view + templates** — `Objects` editor mode + master-detail view (`objects-view`), `ObjectsController` (CRUD on the `entityLibrary`, `entity.upsert`/`entity.remove` collab), `entity-templates.ts` (NPC / item / teleport / event / spawn-point / blank), `win.new-object` / `win.open-object` actions, MCP `set_view objects`. | **landed** |
| C3a | **Placement commands (engine)** — `PlaceObjectCommand` / `RemoveObjectCommand` (registered, undoable, collab-reconstructible) + `MapScene.spawnPlacement` / `despawnPlacement` (live spawn/despawn via the registry). | **landed** |
| C3b | **Object placement tool** — the `object` editor tool (`PixelRpgToolGroup`) + `ActiveObjectComponent` brush + `TileEditorSystem` click→`PlaceObjectCommand`; Objects-inspector brush picker → `win.set-object-brush`; `Engine.placeObjectAt` + DBus `PlaceObject` + MCP `place_object` (driveable). | **landed** |
| C4 | **Cast view "all components" disclosure** — the cast detail gains a collapsed `EntityComponentsEditor` disclosure editing the character's raw `components[]`; the friendly inspector (name / appearance / speed) now **merges** onto the existing entity (`mergeCharacterIntoEntity`) so it never drops disclosure-added components. (New-character already seeds the `character` component set via `characterToEntity`.) | **landed** |
| C5 | **Sheets-view unification (maker)** — the Tiles view becomes the unified **Sheets** view; appearances + the animation editor relocate from Cast into it (one editor for both sprite-sheet kinds — Tilesets + Appearances). Cast slims to a Characters-only lens (appearance picker + the "Edit animations ›" deep-link via `win.open-appearance`). Appearance data still owned by `CastController` (pushed via its `appearances-changed` event; animation mutations route back through its public methods, which persist + broadcast via the shared `ProjectStore`); appearance import + `win.new-animation` + Data "open appearance" all route to the Sheets view; `win.open-sheet` removed. | **landed** |
| C6 | **Objects = general lens (maker)** — Objects lists EVERY entity (drop the `!isCharacterEntity` filter), characters flagged with a "Cast" badge + person icon; the scene-editor object brush lists every entity except the player actor (Cast NPCs become placeable). Cast stays the specialised character-only lens; the two lenses cross-refresh via the `ProjectStore`'s `entity-library-changed` event since they now overlap on the shared library. The friendly Cast picker still restricts to character sheets; the general Objects inspector exposes the raw `appearance-ref` (any sprite-set + index — a tileset tile works as an item's look). | **landed** |
| D | **States** — `EntityState` + `StateSystem` + flags vocabulary. Landed: the flag store (`GameSaveStateComponent` + `FlagSystem`, giving the never-heard `FLAG_SET` its first reader), `EntityStatesComponent` attached by the spawn pipeline, `StateSystem` resolving the first matching state per tick under `RuntimeModeComponent`, and the one-shape `StateCondition` vocabulary with warn-don't-fail validation. Overlays of `visual` and `collision` and the "When …" editor followed ([`state-overlays.md`](state-overlays.md)); other component types stay inert. | **landed** |
| E | **Code editor** — script representation (likely TS — the whole stack is TS and gjsify can bundle/run it; sandboxing TBD), `script` component spec, editor surface. The `scriptId` seam already exists on `trigger`. | **planned** |

Phases B+C land together or B slightly ahead; do **not** build the object-tool UX on the kind model first (it would be built twice).

## Transport / collab

Unchanged in principle, restated for the new shapes: entity definitions, appearances, templates and states are **project-level** data → `__project/*` ops (idempotent upserts that carry the whole record and what it was before the edit, so two people's edits of one record both stay — like `__project/spriteset.update`, PR #156). Placements are scene state → `Command` op-log (undo + peers). State *switches* at runtime are gameplay events → op-log once multiplayer game-ops land. All five transport constraints in `AGENTS.md` apply to every new shape here (stable ids, operation-oriented mutation, JSON-serialisable, no circular refs, awareness for ephemeral presence).

## Open questions

1. ~~**Condition vocabulary for states**~~ — **decided**: a small typed union (flag-is, counter, has-item, has-gold, comes-along, talked-to, task-done, answered, players, all/any/not on one level) with `{ flag, equals? }` as shorthand. Not an expression DSL — a second language nobody validates. A time-of-day condition arrives with the system that has a clock to read.
2. ~~**Multiple appearances per entity** (paperdoll/equipment)~~ — **decided**: `Visual` stays single. What somebody wears belongs to the play and not to who they are, so it is worked out from their gear and fixed to the figure at run time ([`game-systems.md`](game-systems.md), "Clothes and charms are seen where somebody drew them").
3. **Script sandboxing** — TS in-process vs sandboxed; decide at Phase E (object-system.md carries the same question).
4. **Definition variants** (`extends`, Unity-prefab-variant style: "guard" extends "villager") — deliberately **not** in v1; single-level prototype→instance (definition→placement) must prove insufficient first.

## Cross-references

- [`object-system.md`](object-system.md) — describes what this sits on; placements/overrides/tiles/z-order/systems/bus carry over verbatim (its historical composition sections were pruned once Phase B landed).
- [`editor-architecture.md`](editor-architecture.md) — ECS-as-model; generated inspectors and definition editing are views over the same world.
- [`runtime-modes.md`](runtime-modes.md) — trigger/state/script effects only run in runtime mode (today indirectly, via the `isWorldAlive`-gated `PlayerSystem` events — see that doc's gating note).
- [`game-systems.md`](game-systems.md) — who OWNS each component spec, which of them a project may use, and the flag store + state runtime this doc's Phase D describes.
- [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md) — op channels + transport constraints for every shape above.
