# Object System

> Status: tracked in the [implementation phases](#implementation-phases) table — the single source of truth for what's landed vs pending.

The PixelRPG editor models **tiles**, **NPCs**, **items**, **teleports**, **spawn points**, **events**, and **collider zones** under one concept: the *Definition / Placement* split, with Excalibur ECS as the runtime.

This document is the source of truth for the data model + ECS layout. When schema or system responsibilities change, update this file in the same commit.

> **Composition layer lives elsewhere:** the entity-composition refactor replaced the early `ObjectDefinition` / `ObjectKind` prototype with explicit `components[]` on `EntityDefinition` + a component registry (`packages/engine/src/entity/`). A placement resolves to an `EntityDefinition` and `ObjectSpawnSystem` walks its `components[]` through the registry (no `kind`-switch); the project library is `GameProjectData.entityLibrary`. **The source of truth for composition is [`entity-and-appearance-model.md`](entity-and-appearance-model.md).** This doc owns what carries over unchanged: placements + wholesale-replace override semantics (keyed per component `type`), tile properties, layers / z-order, the runtime systems + event bus.

## Why this exists

The classic RPG editor (our reference) separates the world into **tiles** (a finite palette) and **events** (a special grid-aligned object kind that lives on a dedicated event layer). The result is two parallel systems with overlapping responsibilities — tiles can have passability + sound, events have triggers + scripts, but neither can do both, and switching between them is friction for the user.

We unify under one prototype/instance pattern:

- **Definitions** describe a thing once — its sprite, its properties, its triggers.
- **Placements** put a definition at a specific (map, layer, tile) position. They can override the definition's defaults inline.
- **Tiles** are a high-frequency special case: they keep batched `TileMap` rendering, but their per-sprite properties (walkable, footstep sound, surface) live in the sprite-set so all placements share them.
- **Objects** are a low-frequency, dynamic case: each placement becomes one Excalibur entity at runtime, composed from components.

The result: water-tiles play splash sounds project-wide with one edit; "apple-tree" is defined once and placed 50 times; teleports, NPCs, items, and the player are all object placements with different component compositions.

## Data model

### Tile properties live on the sprite

In each sprite-set JSON, every sprite can carry gameplay properties:

```ts
interface SpriteData {
  id: number              // local sprite index
  col: number             // grid col in the sheet
  row: number             // grid row
  name?: string
  properties?: TileProperties   // ← gameplay properties for this tile
}

interface TileProperties {
  /** Default: true. Blocked tiles stop the player and fire an `on-bump` event. */
  walkable?: boolean
  /** Surface classification used by audio + animation systems. */
  surface?: 'grass' | 'water' | 'stone' | 'sand' | 'wood' | 'snow' | string
  /** Override the surface-derived default footstep sound. */
  footstepSound?: string
  /** Encounter table id (random battles). Engine resolves at walk-onto. */
  encounterTable?: string
  /** Free-form bag for project-specific extensions. */
  custom?: Record<string, unknown>
}
```

Rationale: the same sprite-set used in two projects gets the same tile behaviour. Per-project overrides can be added later as a `tilePropertyOverrides` map in the project file if a project needs to deviate; for v1 the sprite-set is authoritative.

### Entity definitions live in the project library

`GameProjectData.entityLibrary?: EntityDefinition[]` is the projectwide pool of reusable definitions. Each `EntityDefinition` is `{ id, name, components[], states?, editorData? }` — an explicit list of typed, serialisable component configs walked through the component registry at spawn time. The full model (registry, field DSL, templates, states) is owned by [`entity-and-appearance-model.md`](entity-and-appearance-model.md); the types live in `packages/engine/src/types/data/EntityDefinition.ts` + `packages/engine/src/entity/`.

### Object placements live in the map

```ts
interface MapData {
  // … existing fields …
  objectPlacements?: ObjectPlacement[]
}

interface ObjectPlacement {
  id: string                              // unique within map (save-state key)
  layerId: string                         // sort + visibility grouping
  tileX: number
  tileY: number

  // EITHER library reference (canonical) …
  defId?: string
  overrides?: { name?: string; components?: ComponentData[] }

  // … OR fully inline (for one-offs). Exactly one of {defId, inline} must be present.
  inline?: EntityDefinition
}
```

#### Override semantics — wholesale replace per component `type`

`overrides` is **not** deep-merged. `name` replaces the display name; each entry in `overrides.components` **replaces the base component of the same `type` in its entirety** (a type absent from the base is appended). See `mergePlacementComponents` in `packages/engine/src/entity/data-access.ts`.

Placement → definition resolution (inline, or `defId` library lookup, with `overrides` merged) has **one** implementation: `resolvePlacementDefinition` in `packages/engine/src/entity/data-access.ts`. Every consumer — the spawn pipeline, the maker's Selected page, the atlas teleport overlay — goes through it; hand-rolled partial resolution (e.g. reading `placement.inline` only) is a bug, since the object brush creates `defId` placements.

If a user wants "same as library but with a different teleport label", they put the **entire** `teleport` component config in `overrides.components` with the new label included. Deterministic behaviour beats convenience for the editor's mutation surface.

### Layer changes

```ts
interface LayerData {
  id: string
  name: string
  visible: boolean
  locked?: boolean
  plane?: LayerPlane          // 'ground' | 'hero' | 'overlay'; absent = ground
  elevation?: number          // storey, integer ≥ 0; absent = 0 — typed, not rendered yet (see § Elevation)
  sprites?: SpriteDataMap[]
  properties?: Properties
  /** REMOVED — `type: 'tile' | 'object'` + `objects[]`. */
  /** REMOVED — `opacity` + `zIndex`: declared for a year, read by nobody. */
  /** REMOVED — the untyped `properties.z` convention and `SpriteDataMap.zIndex`: two more depth keys, replaced by array order. */
}
```

Every layer is now a tile layer with optional empty content. Objects don't live "in" a layer in the data sense — they reference a layer for sorting / visibility via `layerId`. A user wanting a classic "Events" layer creates a normal layer named "Events" with no sprites and parks all event placements there. Pure convention.

**One ordering rule.** `plane` decides which of the three tilemaps a layer paints to; the layer's position in `MapData.layers` decides the order inside a plane — a later layer draws over an earlier one, and `WalkOnTileSystem` asks the later one first. Nothing else orders tiles. Five things used to (`tier`, `LayerData.zIndex`, `properties.z`, `SpriteDataMap.zIndex`, array order) and they disagreed in silence: a live paint appended to a cell's ref list while the reload sorted by an all-zero z, so the canvas showed one order until the next open. `services/layer-order.ts` holds the rule as three pure functions and every reader of "which is on top" — the initial paint, every rebuild, the walk-on lookup — goes through it. `MapFormat.validate` rejects an unknown plane loudly and warns for a leftover `properties.z`.

## Excalibur ECS layout

Each object placement becomes one Excalibur `Entity` composed of components. Tiles stay as `TileMap` cells (batched rendering). Tile gameplay properties get queried lazily by systems via the sprite-set lookup.

### Components (data only — no logic)

| Component | Fields | Source at spawn |
|---|---|---|
| `TileTransformComponent` | tileX, tileY, layerId | Placement (always attached by `spawn-placement.ts`) |
| `PlacementIdComponent` | id | Placement (always attached — the stable selection / save-state key) |
| `SpriteRefComponent` | spriteSetId, spriteId, animationId? | `visual` component config (registry spec) |
| `TriggerComponent` | on, once?, scriptId? | `trigger` component config |
| `CollisionComponent` | shape: 'tile' (single-tile, future-extensible to 'rect'/'circle') | `collision` component config |
| `TeleportComponent` | targetMapId, targetTileX, targetTileY, facing? | `teleport` component config |
| `ItemComponent` | itemId, qty, pickupSound? | `item` component config |
| `DialogueComponent` | lines[], speaker? (its card in the inspector also offers "Ask a question", which adds an `ask` to the `actions` list, and "Say something else when…", which moves the lines into an `if` there: the typed ones become `otherwise`, together with the question that follows them (`other-words.model.ts`); the card of an `if` shows the texts each branch begins with. While the list has that shape, `talkOf` in `talk.model.ts`, the page has "What it says" at the top all the same: the words one hears first, then each other talk below its "When …", newest question first as the game asks. The bin of a talk, and removing its `if` from the list, put `otherwise` in its place (`withoutCase`); what else "Then" did is named before it goes, and a thing with one talk left has plain `lines` again (`asPlainWords`). `TalkGroup` only reads and rewrites the `actions` list; a list of another shape, a door, an enemy and a thing with `lines` of its own show the list as it is). A `speaker` that says exactly the thing's name follows a rename (`renamedThing`) | `dialogue` component config |
| `NpcRouteComponent` | waypoints[], facing?, looksUp? | `npc-route` component config |
| `OutfitComponent` | itemIds by slot (hand / head / body / charm) | `outfit` component config; only a look |
| `SpawnPointComponent` | spawnId, facing? | `spawn-point` component config |
| `CustomDataComponent` | bag: Record<string, unknown> | `custom-data` component config |
| `EventActionsComponent` | actions: ActionData[] | `actions` component config — the ordered event body |

The registry (`BUILT_IN_COMPONENT_SPECS` in `packages/engine/src/entity/registry.ts`) maps each serialisable component `type` (`visual`, `movement`, `collision`, `trigger`, `teleport`, `item`, `dialogue`, `npc-route`, `spawn-point`, `custom-data`, `script`, `actions`) to a spec that validates the data and builds the runtime component.

**Events are objects, not a separate layer.** An "event" (the classic event page) is an `ObjectPlacement` whose definition carries a `trigger` (WHEN it fires) + an `actions` component (the ordered `ActionData[]` body — `show-text` / `teleport` / `give-item` / `set-flag` / `play-sfx` / `wait`); `play-sfx` is heard only while the switchable `audio` game system is on (off = the action stays in data, nothing sounds). This keeps the unified model — no parallel `scenes[].events[]` array. The `actions` list rides a `json` field with a custom `ComponentSpec.validate` (the flat field DSL can't express a discriminated-union list); the `EventActionsComponent` is inert until the runtime `EventActionSystem` starts a run from it on `TRIGGER_FIRED` (sequenced per tick, `wait` really waits — [`action-sequencer.md`](action-sequencer.md)). Editor templates `chest` / `sign` / `door` / `lock` / `trigger` seed the trigger+actions pair; `door` also seeds an empty `teleport`, which is what gives it "Goes to" and its line in World. Collision is its own component, orthogonal to what the entity "is" — an NPC, a chest and a heavy stone all opt into blocking by carrying `collision`; the `trigger { on: 'action-button' }` + `collision` pair is the canonical "interact from an adjacent tile" recipe. Editor **templates** (`apps/maker-gjs/src/services/entity-templates.ts`) seed sensible component sets for new library entries.

**Authored game text is a `LocalizedText`** (`packages/engine/src/types/data/LocalizedText.ts`): a plain string (one language, passes through) or a `Record<locale, string>`. **Which language a plain string is in** is `GameProjectData.plainTextLanguage`; absent = the default one. `applyLanguagesSet` records it once, the first time another language becomes the default, and never changes it again, so a swap rewrites no text, undoing it is one step, and an edit crossing the swap means the same on both sides. Whoever counts or writes a text takes `TextLanguages`, which only `textLanguages(project)` makes (`ownText`, `withLocaleText`, `newText`, `isTextMissing`); `resolveText` needs none of it, since a plain string shows in every language. It is not a key of `languages` because an older version rebuilds that block on every edit of the list and would drop it. `show-text`'s `text` and `speaker` use it, and **every later authored string uses this type from its first commit** — retrofitting it afterwards means migrating every project. `GameProjectData.languages` (`{ default, others }`, absent = `{ default: 'en', others: [] }`) lists the languages; edits ride `__project/languages.set`, which receivers validate (short BCP-47-ish codes, no duplicates, default not in `others`) and ignore when malformed. `resolveText(text, locale, fallback)` picks exact locale → bare language → project default → first entry; `SHOW_TEXT_REQUESTED`, `ASK_REQUESTED` and `ENDING_REACHED` carry all languages, and the system that shows them picks one (`playedText`), so two who play one run together each read their own. The runtime locale is the project default for now (`MapSceneOptions.locale` is the seam for the language picker). The validator warns on a locale used in game text that `languages` does not list. This is the content's language, not the editor's gettext UI.

**The name of a game, a map and a figure** stays a plain string in `name`, with its other languages beside it (`Named`, `types/data/NameText.ts`), because an older app demands a string there and would drop a figure without one. It shows the name in the first language and leaves the others alone. A map (`GameProjectData.maps[]`) and a figure (`EntityDefinition`, a placement's `overrides`) keep them in `names`, the game in the properties `gameTitle.<locale>`. Once another language became the first one, `names` holds the word for both and `name` is the one the editor shows; whoever reads or writes a name goes through `nameText`, `withNameText` and `withTypedName`, never through one field. A figure's name counts as a text of the game only where a player can read it (`isNameShown`: the hero, and whoever may come along). Ids never follow a name, and `figuresCalled` knows a speaker by the name in any language. A speaker who carries the figure's name gets its new languages too (`speakersFollow`), and one chosen after the figure was translated gets all of them at once (`speakerChosen`).

**A new game has one language**, that of the app (`speakOneLanguage`, `starter-words.ts`), so nobody hears of words missing in a language they never chose; the checkup needs no rule of its own. The starter is shipped in all of them, and what it says in the others comes back when somebody adds one (`giveStarterWords`), where the text still stands as the starter wrote it. A copy of the example game keeps all its languages.

**The page of a language** (Game › Languages, `widgets/game/texts-page.ts` over `services/texts-page.model.ts`) lists the texts `textPlaces` finds, missing ones or all, with a field each. Enter goes on to the next text; in the list of missing ones it skips what has words by now and starts again at the top after the last. A name of one's own is the same word in most languages: "Stays as it is" beside a name, or Ctrl+Enter in any field that is still empty, writes the original into it. A field writes on its own when it is left: a text on a map through `ProjectStore.changePlacement` (a command, map open or not, layer locked or not), one of the library through the upsert of what holds it. A row is tied to its text by holder and words, not by path alone, so it stays put while a friend adds a line above it.

Component rule: data only. No methods that mutate state, no references to systems. Components are serialisable.

**Three of these are built but not yet read by any system** — `npc-route` walks nobody, `sprite-ref` is bypassed by the graphic builder (which reads the *definition*), and `custom-data` is the project layer's escape hatch and must stay unread by the engine. Each carries an `orphan-component-ok:` note in its own file stating which; `scripts/check-orphan-components.mjs` fails the build if a fifth appears without one, or if one of the three quietly gains a reader and the note goes stale.

### Systems (logic only — no state)

| System | Responsibility |
|---|---|
| `ObjectSpawnSystem` | On scene activate: walk `map.objectPlacements`, resolve each via library lookup + override merge, construct entities with the right component composition. Runs once per scene visit. |
| `TriggerSystem` | Match the hero's tile changes and action presses against entities with `TriggerComponent`, and start `auto` ones when a run shows the map. Emits `engine.events.emit('trigger-fired', { entityId, by: 'walk-onto' \| 'walk-off' \| 'action-button' \| 'near' \| 'auto' \| 'defeated' })`; a `defeated` one starts on `ENTITY_DEFEATED`, see [lists on a defeat](action-sequencer.md#lists-on-a-defeat). `walk-off` waits for the last hero on the tile, so what is held down stays down for as long as anybody stands on it. `near` goes off when the first hero is within `tiles` of it ([when somebody comes near](runtime-modes.md#when-somebody-comes-near)). `TILE_LET_GO` says it for whoever leaves without a step (`letGoOfTiles` in `services/hero-arrival.ts`). While a list holds the game up, steps [wait](action-sequencer.md#steps-while-a-list-runs). |
| `TeleportSystem` | Listens for `trigger-fired`. If the firing entity has a `TeleportComponent`, emits `teleport-requested` with the target; the engine loads the map and places the player (`ProjectLoader.teleport`). A thing whose own action list is still running is asked for its teleport when that list is over, so a door can open, or say something, before the hero leaves. An empty `targetMapId` is a door nobody has pointed anywhere yet: it does nothing but emit `target-missing`. |
| `ItemPickupSystem` | Listens for `trigger-fired`. If the entity has an `ItemComponent`: emit `item-picked-up` (`item-missing` when the id is empty or not the project's), play pickup sound, remove the entity. `TriggerComponent.once` already guarantees re-pickup is impossible in the same scene visit (the trigger never re-fires) so there is no separate "once per scene" check here. |
| `SolidThingSystem` | While a run is on, marks the ground-plane tile of every entity carrying `CollisionComponent` solid, so the hero stops in front of it, and restores the tile when the run stops. A gate that is open frees its tile whatever is painted there ([`state-overlays.md`](state-overlays.md) § A gate on a painted wall). Nothing in edit mode. A one-tile wall can be skipped on a very long frame, as a one-tile tile wall can. |
| `WalkOnTileSystem` | On player tile-step: look up the tile cell in `TileMap`, resolve the `SpriteData.properties` via the sprite-set, emit `engine.events.emit('walked-onto-tile', { tileX, tileY, properties })`. Other systems (audio, encounter, blocker) listen on this. |
| `PlayerSystem` (spawn handling) | On scene activate, find the entity with `SpawnPointComponent { spawnId: 'player' }` and either move the existing player entity there or instantiate one (`buildHero` in `services/build-hero.ts`, `heroStart` in `services/hero-start.ts`). |

| `PresenceSystem` | While a run is on: brings and takes the things that are [only there at times](#somebody-who-is-not-there), and writes down who is gone for good. |

System rule: no state beyond per-tick scratch buffers. All persistent state lives in components on entities, or in scene-attached resources.

### Somebody who is not there

A thing can be gone for good (a taken pickup, a defeated enemy, somebody who [went away](action-sequencer.md#somebody-goes-away)), and it can be there only while something holds:

```ts
{ type: 'presence', when?: Condition }
```

**Not there means no entity.** So it takes no room, says nothing, is not drawn, hits nobody and does not count in a fight, and no other system has to know. `isThere(placement, definition, record)` (`services/presence.ts`) is the one answer; everybody who builds a placed thing for a run asks it: the start of a map, `ObjectSpawnSystem`, the return of a defeated enemy.

- **It is a component, not a state.** A [state](state-overlays.md) says what a thing is like, and there is always one. Whether it is there at all is a question before that, asked of the thing itself: a `presence` inside a state is not read.
- **Without a `when`, or while a part of it is still to be picked, the thing is there.** So a placement can say "always" where its library entry does not (`{ type: 'presence' }`), and somebody halfway through the dialog loses nobody.
- **It follows the record**, when its revision moves, in the middle of a run too. Two of them wait: who is in the middle of a list goes when it is over, and who would come where the hero stands comes when they have left the tile. Who only touches the tile is beside it (`isHeroInTile`, as for a gate that shuts), so there is no gap to walk through when a solid thing takes the place of another, like a lit lamp that of a dark one. What is only to be seen (nothing but a picture) takes no room and comes at once. It begins once the hero has arrived, because a friend who comes along is built with that arrival and is not missing at home before.
- **What it was in the middle of is not kept.** It comes back whole, at its place. What it remembers in the record (flags of its own, that it went off once in this visit) is still there.
- **A friend who comes along is not taken away** while they do; at the next door it counts again.
- **The editor shows everything**: a thing with a condition is half see-through in a dashed frame, also on a map nobody plays. Its page has one row for all, "Only there when …" (`PresenceGroup`), and it is not among the abilities. The hero and a start have none.
- **The Checkup** counts the condition as somebody who asks (`listsInGame.whens`), leaves an enemy out of "sees the hero at the start" who is not there then, and calls nobody a ring who goes away or whose list ends their own condition. Whether a giver may be gone before they gave is told only where it is sure ([The Checkup](editor-architecture.md#can-the-game-be-finished)).

**An app that does not know it** cannot join a session (`PROJECT_SNAPSHOT_VERSION` is 6 since then). It opens the game: an unknown step stays in the list and is passed over, a library entry with `presence` is set aside and kept, and a map with a thing of its own that has it does not open.

### Layer z-ordering between tiles and objects

Tiles render through Excalibur's batched `TileMap`; object placements render as individual `Actor` entities. Both are ordered across layers by **plane** — the one depth word the editor shows: "Below the hero" (`ground`), "At hero height" (`hero`), "Above the hero" (`overlay`). One `TileMap` entity is built per plane, and every z in the engine comes from one function:

```ts
// packages/engine/src/components/tilemap-plane.component.ts
export function zFor(plane: LayerPlane, elevation = 0): number   // elevation * 1000 + { ground: 0, hero: 100, overlay: 200 }[plane]

tilemap.z = zFor(plane)                                          // resource/tilemap-builder.ts
actor.z = depthZ({ plane, footY, map, elevation })               // services/depth-sort.ts, via applyActorDepth
                                                                 // (spawn-placement.ts, player.system.ts, layer-plane.service.ts)
```

The plane offsets are not exported; `zFor` is the only way any code obtains a tilemap or actor z, so nothing treats 0 / 100 / 200 as an exhaustive enum once storeys exist. A placement lands on the render plane of the layer it references (whoever stands up on a layer below the hero is raised, see depth sorting), and the gaps leave room for actors to interleave (`hero` is where the player sits, alongside decorations). Inside one plane the array order of `MapData.layers` decides which of two layers' sprites shows on top of a shared cell (`services/layer-order.ts`).

The editor shows this as three fixed sections in the Layers page (`packages/gjs/src/widgets/editor/layers-page.ts`, `layer-section.ts`), ordered top-down as the world is, each headed by the depth glyph (`depth-glyph.ts`: a side view of the hero with the plane's element in its colour — green ground slab, orange block beside the legs, blue roof slab); every layer row and every plane chip in the `BrushPage` carry the same glyph at 24 px, and the brush badge's plane ring uses the same `PLANE_COLOR` table, whose hex fallbacks come from the engine's `PLANE_TINT` (`packages/engine/src/utils/plane-colour.ts`) — the table the pencil's hover ghost tints itself with, so "green means below the hero" is one fact with one source on both sides of the canvas boundary. (Nothing renders at the 14 px `chip` size any more — the top-bar layer chip it was named for is gone; it survives as the `size` property's floor and in the geometry probes.) The nine rendered states, as `depth-glyph.probe.spec.ts` reads them back on a workstation:

![Depth glyph states at 40, 24 and 14 px](../screenshots/depth-glyph-states.png) Dragging a row inside a section is a `ReorderLayerCommand`, into another section a `SetLayerPlaneCommand` (`commands/layer-order.command.ts`); a row's "⋯" menu (also long-press / right-click) renames, duplicates and deletes through `RenameLayerCommand` (`commands/layer-lifecycle.command.ts`), `DuplicateLayerCommand` and `RemoveLayerCommand` (`commands/layer-content.command.ts`), the last two capturing the layer's tiles + the placements that referenced it so the revert puts the content back; its "Move up / Move down / Move to plane ▸" items reuse the drag commands rather than adding keyboard-only ones. All five are registered commands, and every application path emits `LAYER_LIST_CHANGED` so the tab follows undo and peers. The words "tier", "z-index" and "elevation" appear in no UI string.

What the planes cannot do, named rather than hidden: a bridge over a river bed, with one hero on the deck and one under it in the same frame, needs the actor's z to depend on where the actor is — an elevation, which is the next step below. Walking behind a rock on the same plane is y-sorting, and the engine has it for **actors** (below).

**Depth sorting on the hero plane.** `depthZ` (`services/depth-sort.ts`) is `zFor('hero') + 1 + footY / mapHeightPx × 98`, where the foot is the bottom edge of the thing's picture, so anything standing further south draws over anything further north and the band stays under the overlay plane. Off the hero plane it is exactly `zFor`. **From below the hero:** a new game has one layer and it lies below the hero, who would be drawn over everybody there, also from behind. So whoever walks, and whatever blocks the way and is higher than a tile, sorts by the foot with everything at hero height (`standsUp` and `placeByFoot` in `services/actor-depth.ts`), **unless a tile at hero height is drawn on a cell their picture touches** (`services/tile-cover.ts`): then they keep the z of their layer, and the counter goes on covering the one behind it. So nothing ever changes sides with a tile, in no older game either, and it does not matter in which layer below the hero somebody is: those share one tilemap, and none of its tiles covers anybody. What one can step on (an item, a rug, an open door) stays under everybody, and so does what is low, which hides nobody. A `depth` other than `sorted` has no effect there, as before. `DepthSortSystem` looks again when such a one moves in either direction, and at all of them after the tiles at hero height changed (`BakedChunksComponent.revision`). **Who talks to the hero is seen:** the hero is two tiles high and most people are one, so whoever is talked to from below would be hidden. While a text or a question is open, `TalkFrontSystem` draws the person who speaks, asks or sells (`isSomebody`: can walk, or was made as a person; never a chest, a sign or a counter, which over the hero's head look broken) just over the hero (`DrawnInFrontComponent` keeps their own z) if what is drawn of the hero covers their face, the upper half of them (`hidesFace`); where the face is seen they stay behind, or they would stand on the hero's head. Nobody moves, and between two texts of a talk the order stays. Standing placements get their z once at spawn (and again on a plane change, `layer-plane.service.ts`); `DepthSortSystem`, contributed by the `core` game system and also running in the editor, visits only actors carrying `MovementComponent` and writes z when y changed. Equal z keeps spawn order. **Per-thing override:** the `visual` component carries `depth: 'sorted' | 'behind' | 'in-front'` (absent = `sorted`, so old maps load unchanged), shown in the inspector as "Where it is drawn" with a picture per choice. `behind` is `zFor('hero') + 0.5`, under every sorted thing and over the plane's tilemap; `in-front` is `zFor('hero') + 1 + DEPTH_BAND + 0.5`, over every sorted thing and under the overlay plane. A pinned thing carries no `DepthSortComponent`, so `DepthSortSystem` never revisits it. The value is part of the placement's component data, so it travels in the existing `object.place` command (undo and peers included); `applyPlacementGraphic`/respawn re-derives z from it. **Tile walls are not sorted:** a tilemap is one z per plane, so a tree painted as tiles never interleaves with the hero. Tile art therefore needs no strip over the hero where a wall blocks up to its top: the hero's picture stands on its feet, so in front of such a wall it reaches up over it, and it can never get behind it. Only art above the blocking part (a canopy, an arch) belongs on a layer of the overlay plane.

**What is fixed to a figure** is drawn with it: a thing in the hand, on the body, on the head, or carried over it. A figure has one `graphics.onPreDraw` and one `onPostDraw`, and whoever writes them erases what was there, so `FigureLayersSystem` is the only one who does. Everybody else says what they want seen (`services/figure-layers.ts`):

- `setFigureLayer(actor, key, layer)` fixes a picture. Back to front: what is behind the figure (`isBehind`), the figure, `body`, `charm`, `head`, `held`, `carried`, `hands`. While something is carried `held` is left out, for both hands are busy. A layer with `ofStep` is asked for its picture while the figure is drawn, so clothes go with the very step.
- `moveFigure(actor, move)` draws the figure and all that is fixed to it elsewhere, as in a swing or for a hero who has fallen. The feet stay, so no rule notices it.
- `restsOnHead(actor, picture)` is where a picture over the head goes so that it lies in the hair, or on the hat. The hands that hold it (`raisedHands`) reach past the hat, with as much more of the arms.
- `topOf(actor)` is the height of the highest thing on a figure, hat and carried thing included. What stands over a head stands on it. It keeps still over all pictures of a step.
- `figurePoints(actor)` (`services/figure-points.ts`) says where the hand, the top of the head and the feet are. They are read off the picture in which the figure stands, because an imported sheet keeps no convention: the hand is at the edge, three quarters down. In a step they go up and down with the head.

All of it is runtime only. Nothing crosses a line or is saved: each device works it out from what it knows anyway. A figure with nothing on it has no `FigureLayersComponent` and costs nothing in a frame.

### Elevation — pinned as data, not built (decision 11)

`LayerData.elevation?: number` (integer ≥ 0, absent = 0) and the `elevation-step` component (`types/data/ElevationStepData.ts`: `{ type: 'elevation-step'; to: number }`) exist as **types and this paragraph only**, so that "the bridge is not foreclosed" is something the format checks rather than a promise:

- A map's storeys are the distinct `elevation` values its layers carry, derived and never stored: there is no `MapData.floors[]` table; adding a storey means adding a layer with `elevation: n`, and deleting a storey's last layer deletes the storey.
- Each storey owns its own ground / hero / overlay triple. A tilemap sits at `zFor(plane, elevation)` and an actor at `depthZ({ plane: 'hero', elevation, … })`, so 0 / 100 / 200 are offsets inside a storey, not the z axis (pinned by `components/tilemap-plane.spec.ts`: `zFor('hero', 1) === 1100`).
- Actors will carry an `ElevationComponent` seeded from their layer and change storey only by walking onto a cell where an `elevation-step` **placement** sits: an ordinary `EntityDefinition` carrying the component, placed on a layer like any other object — never a marker inside `LayerData.sprites`, because sprites are visuals and the last per-sprite ordering field was deleted for exactly that reason. Steps are placed by a stamp (a multi-cell prefab with `{ dx, dy, spriteSetId, spriteId, plane, elevation: 0 | 1, step?: 'up' | 'down' }` cells) authored in Graphics.
- The walk-on lookup takes the layer list as a parameter (`orderLayersForWalkOn`) so the walker's storey enters later as a **filter** on that list, never as a third sort key; `services/layer-order.spec.ts` pins that a list filtered to storey 0 answers the same as the whole list while every layer is storey 0.

What the pin costs today: `MapFormat.validate` accepts `elevation` as an optional integer ≥ 0, the tilemap builder ignores it, and a layer above storey 0 loads with one warning naming it — "Floor n is not rendered yet" — so a file from a later editor opens and says why it looks flat. There is deliberately **no** `ElevationStepComponent` class and no spec: a component without a reader is what `scripts/check-orphan-components.mjs` rejects, so the component and its system arrive together with the runtime (the "planned" row in the phases table).

Refused for good, not deferred: per-layer numeric z (it existed twice and no map used it; position in the section is the number), parallax, layer opacity, a fourth plane (the extension axis is elevation), layer folders, and per-layer collision override.

### Cross-system communication

Systems talk **only via the engine event bus** — `this.events.emit(…)` / `.on(…)` on the bus their scene was given. No direct method calls between systems, no shared mutable globals. This keeps systems independently testable and replaceable.

#### Whom an event concerns

There is **one bus** (`utils/engine-bus.ts`), so all who listen are told in the order they came in. Every map talks on **a view of its own** (`EngineBus.forMap()`, `MapScene.mapEvents`), which its systems are given as `events` and need not know about: what is said there is said on that map, and only what concerns that map is heard there. So two maps of one run can be alive at a time without a text of the forest opening a box in the village. `REACH` (`utils/event-reach.ts`) says of every event whom it concerns, and a new event does not compile before somebody has decided:

| Reach | Heard by | For example |
|---|---|---|
| `map` | the map it was said on | a step, a trigger, a text, a hit, a menu; also what one system writes into the save record, or each map would write it |
| `player` | the map the hero of its `playerId` is on, whoever gives it to them. Where nobody has them it stays on the map it was said on | an item, gold, a heal |
| `run` | every map | a flag, a save that was written, things that change hands between two players, the end of the game, the engine and the project, an edit (which may be of a map that is closed) |

- **From outside** (the maker, the page of a game, the loader, whoever leads a run for others) one listens on `engine.events` and hears what concerns the run and the **map on the screen**, of no other map anything. `event-reach.spec.ts` keeps the list of who listens there to an event of a map, and what for; it is red for one that is not on it. `hearAll` hears every map and is told which it was: `RunLeader` and `OpenMoments` pass on only what is said on the map that is led (`isSaidOn`).
- **The widget of the maker** (`Engine` in `packages/gjs`) says every one of these on to its own `events` (`forwardEngineEvents`), so whoever listens there has nothing to add anywhere.
- **To say something from outside** say it on the map it is for: `engine.mapEvents` is the one on the screen, `scene.mapEvents` any. On `engine.events` itself only an event of the run can be said: another one does not compile, and throws `EventWithoutMapError` where the types do not reach.
- **While a door swaps the maps** both are heard outside, but neither hears the other. The map that is left keeps what it still says about a player to itself (`leave`), and is closed with its scene (`retireScene`): from then on it neither says nor hears anything.

Canonical events (names match the `EngineEvent` enum in `packages/engine/src/types/engine-events.ts`):

| Event | Payload | Emitter | Listeners |
|---|---|---|---|
| `trigger-fired` | `{ entityId, by }` | `TriggerSystem` | `TeleportSystem`, `ItemPickupSystem`, script-runner (future) |
| `walked-onto-tile` | `{ tileX, tileY, properties }` | `WalkOnTileSystem` | audio / encounter / blocker (host-side, not in engine) |
| `teleport-requested` | `{ targetMapId, targetTileX, targetTileY, facing?, playerId?, takesAll? }` | `TeleportSystem`, `teleport` | the engine (`ProjectLoader.teleport`: loads the map + repositions the player; `leadOn` for a map beside the screen) |
| `item-picked-up` | `{ itemId, qty, pickupSound? }` | `ItemPickupSystem`, `give-item` | `InventorySystem`, `AudioSystem` |
| `item-missing` | `{ itemId }` | `ItemPickupSystem`, `give-item` | the maker's toast in a test run |
| `target-missing` | `{}` | `TeleportSystem`, `teleport` action with no map chosen yet | the maker's toast in a test run |
| `words-missing` | `{}` | `EventActionSystem`: the button at somebody with a `dialogue` and no words yet | the maker's toast in a test run |

## How the editor surfaces this

The shipped surface (entity-composition C2–C6 + the tile-like-object UX, PRs #179–#184):

- **Library › Things** — the general master-detail list over the whole `entityLibrary` (world objects AND cast characters, the latter with a "Character" badge), grouped by `editorData.category` (`services/thing-categories.ts`: the uncategorised group is **Objects**, then Heroes, NPCs, then whatever a template or game system stamps — `EntityTemplate.category` is the writer, `groupThingsByCategory` the reader), edited through the generated component inspector (`ObjectsController`, `win.new-object` / `win.open-object`). One chip page of the Library rail row, beside Characters (the friendly lens over the character subset) and Graphics (the sprite sheets).
- **Object brushes in the scene editor's Brush page** — a visual sprite-thumbnail palette (shared `TilePalette` / `createSwatchWidget`) below the tile palette; single-click a card to arm the brush (`win.set-object-brush`), which switches to the `'object'` tool.
- **Object tool** — part of the `EditorTool` union; stamps the armed brush onto the clicked tile as an undoable, collab-synced `PlaceObjectCommand`. Placements render framed with a shared hover ghost (`entity/placement-graphic.ts`): the definition's `visual` sprite/animation, fitted into the cell when it is no larger than a tile and else as large as in the game — for a Cast character that's the sheet-owned `characterAnimations` default (e.g. `idle-down`) — or a type-coloured marker only when no appearance resolves. The brush badge next to the tool chooser previews what the next stroke lays — the armed object under the Object tool, the active tile otherwise (`subjectFor` in `brush-badge.geometry.ts`) — and tapping it runs `win.sheet-page('brush')`, which shows the `BrushPage`: tiles, and under a "Things" heading every placeable object.
- **Selected page "Selected object" group** — selecting a placement (`'select'` tool or `win.select-placement`) shows its name/position + an undoable Remove (`RemoveObjectCommand`).
- **Objects visibility row** in the Layers page (`win.toggle-objects`).
- **Tile properties** — edited in Library › Graphics' tile-property inspector (collision preset pictograms, surface); persists to the sprite-set JSON as `solid` + `colliders[]` + `tileProperties.surface`. The same page's **Wall brush** (`select` · `wall` · `free`) paints `wall`/`free` across a drag in one batched `SheetEdits.setTileCollisions` write, and **"Show walls"** (`win.toggle-walls`) hatches every blocking shape over the sheet, the palette and the map from the pure geometry in `packages/engine/src/services/wall-hatch.ts`.
- **Atlas teleport curves** — built by aggregating placements carrying a `teleport` component across all maps via `resolvePlacementDefinition` — inline AND `defId` placements both surface (`project-loader.ts`; replaced the legacy projectwide `teleports[]`).

## Migration

The one-time migrations ran and their legacy fields are gone: `scripts/migrate-objects-and-teleports.mjs` moved projectwide `teleports[]` + object layers into `objectPlacements[]`, and `scripts/migrate-to-entity-components.mjs` converted `objectLibrary` definitions to `entityLibrary` `components[]`. The legacy `LayerData.type`, `LayerData.objects`, and `GameProjectData.teleports` fields are deleted from the engine types — no deprecation period (pre-release, breaking changes allowed per `AGENTS.md`).

## Implementation phases

Tracked here so anyone picking up the work knows the dependency order. PR numbers fill in as they land.

| # | Scope | Status |
|---|---|---|
| 1 | Schema + types in `@pixelrpg/engine`, format validators accept new fields, spec coverage | **landed** |
| 2 | Migration script + all `games/*` migrated to the new schema + old fields removed | **landed** |
| 3 | Components (pure data) — `TileTransform`, `SpriteRef`, `Trigger`, `Collision`, `Teleport`, `Item`, `Dialogue`, `NpcRoute`, `SpawnPoint`, `CustomData`, `PlacementId` | **landed** |
| 4 | `ObjectSpawnSystem` + player spawn handling in `PlayerSystem` | **landed** |
| 5 | `TriggerSystem` + event-bus contract | **landed** |
| 6 | `TeleportSystem`, `ItemPickupSystem`, `WalkOnTileSystem` | **landed** |
| 7 | Editor UI — Objects authoring view, object tool + brush palette, Props selected-object group, Objects visibility row, atlas-from-placements | **landed** (#170–#174 + #179–#184) |
| 8 | Depth — one ordering rule (plane + array order), the three-section Layers page with the depth glyph, reorder / change-of-plane commands, `elevation` + `elevation-step` pinned as types | **landed** |
| 9 | Elevation runtime — per-storey tilemap triples via `zFor(plane, elevation)`, `ElevationComponent` + `ElevationStepComponent` + their system arriving together, the walk-on storey filter, stamps and the floor switcher | **planned** (see § Elevation; `TODO.md` § Engine / runtime) |

## Where this is implemented

These citations update as the work lands. Anything referenced here must exist in the tree at the cited path.

**Phase 1 (additive schema) — landed:**
- `packages/engine/src/types/data/TileProperties.ts` — gameplay properties on a sprite-set entry
- `packages/engine/src/types/data/EntityDefinition.ts` — `EntityDefinition { components[] }` (replaced the old `ObjectDefinition`); `packages/engine/src/entity/` — component registry, specs, validation, `spawn-placement.ts`, `convert.ts`
- `packages/engine/src/types/data/ObjectPlacement.ts` — map-level instances (`inline?: EntityDefinition` / `defId` + `{name?, components?}` overrides), defId/inline mutual exclusion
- `packages/engine/src/types/data/SpriteDataSet.ts` — `tileProperties?: TileProperties` field
- `packages/engine/src/types/data/GameProjectData.ts` — `entityLibrary?: EntityDefinition[]` + `playerActorId?` fields (the legacy `teleports[]` is deleted)
- `packages/engine/src/types/data/MapData.ts` — `objectPlacements?: ObjectPlacement[]` field
- `packages/engine/src/types/data/LayerData.ts` — every layer is a tile layer (the legacy `type` + `objects[]` fields are deleted)
- `packages/engine/src/format/{GameProjectFormat,MapFormat,SpriteSetFormat}.ts` — validators accept new fields, reject malformed shapes, catch orphaned layer refs + duplicate ids
- `packages/engine/src/types/data/object-system.spec.ts`, `packages/engine/src/format/object-system-validation.spec.ts` — spec coverage

**Phases 2–7 — landed** (paths corrected in the 2026-06-09 docs audit; this block had drifted while the phases table above was already accurate):
- Migration scripts: `scripts/migrate-objects-and-teleports.mjs`, `scripts/migrate-to-entity-components.mjs`
- Components: `packages/engine/src/components/` — `tile-transform`, `sprite-ref`, `trigger`, `collision`, `teleport`, `item`, `dialogue`, `npc-route`, `spawn-point`, `placement-id`, `custom-data` (one file per component; the old single `npc` component was split into `dialogue` + `npc-route` so each maps 1:1 onto a registry spec)
- Systems: `packages/engine/src/systems/` — `object-spawn.system.ts`, `trigger.system.ts`, `teleport.system.ts`, `item-pickup.system.ts`, `walk-on-tile.system.ts`, player spawn handling in `player.system.ts`
- Composition layer: `packages/engine/src/entity/` — registry, specs, validation, `spawn-placement.ts`
- Placement commands: `packages/engine/src/commands/object-placement.command.ts` (`object.place` / `object.remove`)

**Phase 8 (depth) — landed:**
- `packages/engine/src/types/data/LayerData.ts` — `plane`, `elevation` (typed forward declaration), `isLayerPlane`
- `packages/engine/src/types/data/ElevationStepData.ts` — the `elevation-step` data shape, no component class
- `packages/engine/src/components/tilemap-plane.component.ts` — `TileMapPlaneComponent`, `zFor`
- `packages/engine/src/services/layer-order.ts` — `layerOrderIndex`, `sortRefsByLayerOrder`, `orderLayersForWalkOn`
- `packages/engine/src/commands/layer-order.command.ts` + `services/layer-plane.service.ts` — `layer.reorder`, `layer.set-plane`
- `packages/engine/src/format/MapFormat.ts` — plane / elevation validation, `properties.z` warning
- `packages/gjs/src/widgets/editor/depth-glyph.ts` (+ `.geometry.ts`, `.probe.ts`), `layer-section.ts`, `layer-sections.ts`, `layers-page.ts` — the glyph and the three-section page
- Editor UI: `apps/maker-gjs/src/widgets/objects-view.ts` + the scene-editor inspector pages in `scene-editor-view.ts`

## What's NOT on the table

Decisions captured here so future PRs don't re-litigate them:

- **No deep merge** in `overrides`. Reiterated from the override-semantics section above — each overridden component replaces the base component of the same `type` wholesale (`buildVisualGraphic` resolves `animationId` over `spriteId` when building the placement graphic).
- **No deferred placements / lazy spawn.** All objects on a map spawn on scene activate. Streaming-style "spawn when within N tiles of player" can come later; not needed for current scene sizes.
- **No per-instance script overrides** beyond replacing the whole `trigger` / `script` component via `overrides.components`. Scripts attach to definitions, not placements, in v1.

## Related concepts

- [`editor-architecture.md`](editor-architecture.md) — the editor UI for the object system (Library › Things, object tool, inspector pages) lives in the broader GTK-View / ECS-Model+Controller split. Library entries themselves stay on `GameProjectData.entityLibrary` (project data), not on the session-singleton.
- [`runtime-modes.md`](runtime-modes.md) — trigger *effects* only fire while runtime is active because their source events (`player-tile-changed`, `player-action-pressed`) are emitted by `PlayerSystem`, the system that gates on `isWorldAlive`. In pure editor mode the placements render but walk-onto/action triggers can't fire. (`auto` triggers need no such event; `TriggerSystem` reads the marker for them and starts them only during a run.)
- [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md) — stable identifiers (`ObjectPlacement.id`, `EntityDefinition.id`, `LayerData.id`) are what op-log payloads are keyed on. The transport-compatibility constraint applies to all future schema changes: stable keys in array-shaped collections, no circular refs, JSON-serialisable everywhere.

## Open questions

- **Tile property project-overrides**: do we need a `GameProjectData.tilePropertyOverrides` map for projects that want "water without splash sound"? Defer until a real use case shows up.
- **Script system**: the `trigger` component's `scriptId` points at a registered handler. We haven't picked a script representation yet (TypeScript? a small custom DSL? Lua via a sandbox?) — entity-and-appearance-model.md Phase E owns this. Placements with `scriptId` are inert until that lands.
- **Atlas teleport-curve aggregation cost** — the atlas walks every map in the project, every placement, looking for `teleport` components. For a 100-map project with ~50 placements each, that's 5000 iterations per atlas refresh. Acceptable today; revisit with caching if the atlas-refresh becomes user-perceptible (>16 ms).
