# The Save Record — world, players, things

> Status: tracked in the [phase tracker](#phase-tracker) — the single source of truth for what's landed vs planned.

A playthrough remembers three different kinds of thing, and before this design it remembered them
in one flat bag. `GameSaveStateComponent.flags` was `Record<flagId, FlagValue>`: "the door is
unlocked" and "this chest is open" lived side by side, keyed only by the flag's id. That works
until the second chest.

Two chests both set the flag "Chest is open". In one bag they are the same memory: opening the
first opens the second. The author's repair is to declare one flag per chest — `chest-open-1`,
`chest-open-2`, … — which is a global name for a local fact, and it does not scale past the first
dungeon. `FlagData.scope` has carried `'thing'` since flags became project data precisely so this
could be fixed without a file-format change; until now the runtime treated `'thing'` exactly like
`'game'`.

The second thing the flat bag cannot hold is a **second player**. Collaboration and multiplayer
(see [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md)) put more than one hero
in one world. "The gate is open" is one fact for everyone; "where I am standing" is one fact per
person. A single `Record<string, FlagValue>` has no place to say which.

This document decides the shape that separates them.

## The record

```ts
interface GameSaveRecord {
  schemaVersion: number
  world: WorldRecord
  players: Record<string, PlayerRecord>
}

interface WorldRecord {
  /** Game-scoped flag values, by flag id. One memory for everyone. */
  flags: Record<string, FlagValue>
  /** Thing-scoped flag values: placement id → flag id → value. */
  things: Record<string, Record<string, FlagValue>>
  /** Placement ids the world no longer shows (a chest taken, a rock smashed). */
  removedThings: string[]
  defeatedOnce?: string[]   // enemies whose list on a defeat is done for good; absent = none
  doneOnce?: string[]       // actions marked "only the first time" that ran: '<placement id>/<action id>', and '<placement id>' for a whole list on entering the map; absent = none
  wentOff?: Record<string, string[]> // map id → placement ids that cannot go off again on this visit to it, see "Loading"
  mapMusic?: Record<string, MapMusic | null> // map id → the music an action gave it; null = none is to play; absent = its own
  mapMood?: Record<string, MapMood>          // map id → the mood an action gave it; absent = its own
  /** Placement id → component type → data, for components declared `saved: 'world'`. */
  components: Record<string, Record<string, unknown>>
}

interface PlayerRecord {
  /** The map this player is on; `null` before the first spawn. */
  mapId: string | null
  tileX: number | null
  tileY: number | null
  facing: string | null
  /** item id → how many; an id with none left is absent. */
  bag: Record<string, number>
  /** Never negative. */
  gold: number
  /** Slot → item id, see "Equipped". */
  equipped: Record<string, string>
  /** Component type → data of this player's hero, for components declared `saved: 'player'`. */
  components: Record<string, unknown>
  /** Who comes along with this player; absent = nobody. `helps`: in a fight, absent = no. */
  friend?: { mapId: string; placementId: string; entityId: string; helps?: boolean }
  /** Who comes along beside `friend`, in the order they came. */
  moreFriends?: { mapId: string; placementId: string; entityId: string; helps?: boolean }[]
  /** Definition ids of everybody this player has talked to, each once; absent = nobody yet. */
  talkedTo?: string[]
  /** Ids of the tasks this player has done, each once; absent = none yet. */
  doneTasks?: string[]
  /** The last answer to each question, by `questionKey`; absent = none yet. */
  answers?: Record<string, string>
  /** What who plays on has got from this player since they stopped, see "The bag"; absent = nothing. */
  leftThings?: { bag: Record<string, number>; gold: number; equipped: Record<string, string> }
}
```

Three deliberate properties:

- **`world` is one thing, `players` is many.** Every fact that belongs to the game rather than to a
  person is in `world`, keyed by nothing but itself. Every fact that belongs to a person is under
  that person's id. There is no third place, and nothing is duplicated between them.
- **Thing-scoped values are keyed by `ObjectPlacement.id`,** the stable per-placement id the
  `PlacementIdComponent` carries. Two chests built from the same library definition are two keys in
  `world.things`, so one flag id — "Chest is open" — is enough for the whole game. This is the
  workspace's stable-identifier rule (`AGENTS.md` § Transport-ready primitives) applied to save
  state: Excalibur's runtime `Entity.id` is never a save or wire key.
- **A thing's values are in `world`, not in a player's record.** Whether a chest is open is a fact
  about the world; two players walking into the same room must see the same chest. The alternative
  (per-player thing state, so each player opens their own copy) is a game-design choice some games
  want, and it would be a per-flag property rather than a different record — out of scope here, and
  nothing in this shape forecloses it.

### `schemaVersion`

`schemaVersion` is on the record because the record is what a save file contains, and a save written
by one build is read by another. It is `2` today: `1` was the split into `world` and `players`, `2`
added the two `components` containers. It is the only version: the file around the record has none of
its own, because two numbers could disagree.

A reader that finds a higher number keeps the number, reads what it understands and carries the rest
along: every key it does not know, in the record, in `world`, in a player and in a component's data,
is still there when the record is captured and written again. That works because of one rule: **a known
key never changes its shape. A new shape gets a new key.**

## Component data

Most of a running thing is built again from the project and the flags, so nothing of it is saved. What
is neither, a component says itself, in its `ComponentSpec`:

```ts
saved?: 'world' | 'player' | false                 // absent = false
save?: { read(entity): unknown; apply(entity, data: unknown): void }
```

`saved` names the half of the record. `save` gets the data out as plain JSON (`undefined` = this entity
has none) and back. The two are declared together or not at all; `entity/registry.spec.ts` checks it.
`stats` is the only component that declares it: `'player'`, with `{ hp, outOf, level, exp }`. `outOf` is how
many hearts there were: whoever had all of them is whole with any later number, and so is whoever has no `hp`
written. The maximum of today and the
next threshold are not saved. They follow from the hero the project describes today, the level and the
equipped gear, so a file cannot name a maximum of its own. A placed thing with a stat block starts anew
with its map, as before.

Two functions in `services/save-snapshot.ts` use it, for a map change and for a file:

- **`captureSnapshot(scene, registry)`** returns a copy of the run's record with the live
  component data of every hero and thing written over it. It walks the entities once and changes nothing. While the game runs the
  live component is the truth; the record's copy is what it was at the last capture, so nothing reads it
  in between. `Engine.getRuntimeSnapshot()` captures too and therefore shows the current values.
- **`restoreSnapshot(scene, record, registry)`** gives the data back to the entities of a map
  that was just built. It applies component data only. The rest of the record goes into the scene when it
  is constructed (`MapSceneOptions.saveRecord`), because things already spawn in the state it describes.

Both take a player id as a last argument, for that hero alone. `restoreHero` gives one hero theirs, who
comes in the middle of a run. A player in the record without a hero is left as they are.

`carriable` is the exception: `services/moved-things.ts` writes it at once and reads it before the thing is built, because a thing that moved only after
that would stand for a moment where the map has it, on the tile of a saved hero.

**A type this build does not know** (a newer build's, or one whose game system is off) is kept in the
record and not applied.

**Data from a file is not trusted.** `apply` gets `unknown` and checks it. Hit points outside 1 to the
hero's maximum, a level below the hero's own or 100 and more above it, experience past the next threshold,
a fraction, `NaN` or a text: each keeps the hero's starting value, and one warning names all that were left
out. It never throws.

### One memory for all maps

`ProjectLoader` has one `RunRecord`, and every scene it builds points to it with its `GameSaveStateComponent`. So two scenes that live
at the same time have the same flags, bags and number of players, and who reads by the `revision` sees what the other map wrote
without an event. `SessionState.notifyMutation` tells one scene only: whoever shows something of the record looks at the revision.

- **A new game, a save and a door put another record into it** (`RunRecord.begin`), and never another object in its place.
- **A scene that is left keeps what it knows to itself** (`leaveRun`), from the moment on in which the next one is built. It plays some frames
  more, and what it writes then belongs to nobody.
- **The component is another one in every scene and for every run**: by that `runIn` tells a run from the next.

Spec: `utils/run-record.spec.ts`.

### A door, a restart, a defeat

| Moment | The hero's hit points, level and experience |
|---|---|
| A map change during a run | go along: `ProjectLoader.loadMap` captures the old scene and restores into the new one after its hero stands there and before its first frame |
| Restart, and every start of a run | begin anew from the project; Restart (`Engine.restart`) also empties the record |
| A loaded save | are those of the save: like a door, with the file in the place of the scene that is left |
| A map opened in the editor | begin anew: that is no door, the next run starts there |
| A defeat | the run is over: the player goes on from a save or begins anew ([the end of a game](runtime-modes.md#the-end-of-a-game)). With `heroGetsUp` the hero stands up on the spot with full hit points, level and experience stay, and a door after that carries the full hit points |
| Somebody [sits out](runtime-modes.md#a-hero-for-everybody) while others play on | the record has them as if they were back: half their hit points, rounded up, beside whoever leads on. So a door and a loaded save bring them back, and the run they were saved from goes on without them. A save made by itself has all hearts, theirs too |

`StatsSystem` starts the live blocks over when a run starts, and a scene built in the middle of a run is not
a start.

## Who writes what

| Field | Writer | Through |
|---|---|---|
| `world.flags` | `FlagSystem` | `FLAG_SET` without a `thing` |
| `world.things[placementId][flagId]` | `FlagSystem` | `FLAG_SET` carrying `thing` |
| `world.removedThings` | `PresenceSystem` | `THING_REMOVED` (emitted by `ItemPickupSystem` for the placement it consumed, or the broken thing that was in, by `EventActionSystem` for whoever [goes away](action-sequencer.md#somebody-goes-away), and by `DefeatSystem` for an enemy that does not come back; `TriggerSystem` emits it for one with a [list on its defeat](action-sequencer.md#lists-on-a-defeat), when that list begins) |
| `world.defeatedOnce` | `TriggerSystem` | a list on a defeat with `once` begins |
| `world.doneOnce` | `EventActionSystem`, `TriggerSystem` | an `auto` list with `once` begins (`<placement id>`), or an action with `once` runs for a thing on the map (`<placement id>/<action id>`, with the routine's id between them inside a routine) |
| `world.wentOff` | `TriggerSystem`, each for its own map | an `auto` list begins, a `once` trigger fires; the list of a map is emptied when a visit to it begins |
| `world.mapMusic` | `HeldMusicSystem` | a `change-music` step runs; `'map'` takes the entry out |
| `world.mapMood` | `HeldMoodSystem` | a `change-mood` step runs; `'map'` takes the entry out |
| `players[id].mapId/tileX/tileY/facing` | `PlayerSystem`, `SeatedHeroesSystem` (`rememberStanding`) | when the hero arrives on a map, enters a tile or turns (`placePlayer`); a step does not raise the `revision` ([why](state-overlays.md#the-version-skip)) |
| `players[id].bag` | `InventorySystem` | `ITEM_PICKED_UP` (pickup, `give-item`, the panel's `setBagItem`), `ITEM_TAKEN` (`take-item`, `setBagItem`) |
| `players[id].gold` | `InventorySystem` | `GOLD_CHANGE_REQUESTED` (`change-gold`, the panel's `setGold`; `economy`'s shop and inn emit the same event, they never write the record) |
| `players[id].leftThings`, and with it `bag` and `gold` of two players at once | `LeftThingsSystem` | somebody has belongings and no seat, or has a seat again ([whoever stops](runtime-modes.md#whoever-stops-leaves-their-things)) |
| `players[id].equipped` | `EquipmentSystem` | `EQUIP_REQUESTED` / `UNEQUIP_REQUESTED` (`equip`, `unequip`, the panel's `setEquipped`), `INVENTORY_CHANGED` (first gear into an empty slot equips; the last copy leaving empties it) |
| `players[id].friend`, `.moreFriends` | `CompanionSystem`, for whoever asked the friend; for the local player when they stop | `FRIEND_JOIN_REQUESTED` / `FRIEND_LEAVE_REQUESTED` ([a friend](game-systems.md#a-friend-who-comes-along)). An older build keeps the fields and shows the person at home. One that knows a single friend goes on with `friend` and keeps the others in the file; if it says goodbye, `friend` is gone and the others do not count any more (`friendsOf`) |
| `players[id].talkedTo` | `FlagSystem` | `TALK_FINISHED` ([conditions about people](game-systems.md#conditions-about-people)). It needs no newer record version: an older save has no such key and an older build keeps it |
| `players[id].doneTasks` | `TaskSystem`, for the local player only; what stands in anybody's half is done for all | the first time a task the player knows about is done ([tasks](game-systems.md#tasks)). Like `talkedTo` it needs no newer record version. In an older save a task counts as done if it is so when the save is loaded |
| `players[id].answers` | `FlagSystem` | `QUESTION_ANSWERED` ([an answer](game-systems.md#a-condition-about-an-answer)). Like `talkedTo` it needs no newer record version |
| `players[id].components` | `captureSnapshot`, for every hero; `SeatedHeroesSystem` when a hero goes | read from the hero by the spec's `save.read` |
| `world.components` | `captureSnapshot` | read from the placed things; no component declares `'world'` yet |
| `world.components[placementId].carriable` | `CarrySystem`, `MoveRouteSystem`, `NpcMovementSystem` (`rememberTile`) | a thing is lifted, put down, breaks or gives way, and while its hero walks: `{ tileX, tileY, homeX, homeY }`, where it is or would be put, and where the map had it ([carrying](game-systems.md#carrying-things)). Gone once it is home. It needs no newer record version: an older save has no such key and an older build keeps it |

**The host owns `world`.** In a session with peers, the host is the only peer that writes
`world.flags`, `world.things`, `world.removedThings`, `world.defeatedOnce`, `world.doneOnce`, `world.wentOff`, `world.mapMusic`, `world.mapMood` and `world.components`; other peers receive the result. The same goes for every player's half, `players[id]`: whoever plays along sends what
they press, and the device that leads writes what comes of it. All heroes of today are led by
this device, so a capture reads and a restore writes each of them; a player without a hero on the map keeps their entry unchanged.

Nothing is sent yet ([phase 6](collaboration-and-multiplayer.md#phase-plan)). The record will cross whole whenever it counts
as changed; a step does not count, so walking sends none of it.

## Equipped

`equipped` is a record `slot → item id` per player; an absent key is an empty slot. A slot never holds a copy: it names an id that must be in the same player's `bag`, so there is no second quantity to drift. `migrateSaveRecord` gives an older record `equipped: {}`. A slot key this build does not know (a newer build's `feet`) is kept untouched through load and save, so an old build cannot erase a new build's gear. `StatsSystem` ignores an entry whose item is gone from the bag or no longer fits the slot.

## The bag

A bag is a **record** (`item id → count`), not an array: order is no game fact, and granting the
same item twice folds into one entry. `InventorySystem` (contributed by `inventory`) is the single
writer of `bag` and `gold`, but for things that go [from one player to another](runtime-modes.md#whoever-stops-leaves-their-things). It is event-driven: it folds `ITEM_PICKED_UP` and `ITEM_TAKEN` and
`GOLD_CHANGE_REQUESTED` into the acting player's record through `commit`, so the revision rises on
a write and only then. A grant clamps at the item's `stack` (default 99), a take at what the bag
holds, gold at zero; an id the project does not declare is refused and logged once. It then emits
`INVENTORY_CHANGED { playerId, itemId, qty, total }` (`qty` is what actually moved) or
`GOLD_CHANGED`, and nothing when nothing moved.

Where things go from one player to another, `LeftThingsSystem` writes both bags in one `commit`, so
no condition ever sees them in neither or in both. It emits the same events for both players, with
`handed`, and `leftThings` says what is owed. That key needs no newer record version: a build that
does not know it keeps it. Whoever plays on there has the things, and the next build that knows it
gives back what is left.

`PlayerComponent.playerId` on a hero says whose bag is theirs and holds no quantities — the counts
live once, in the record. **Whose bag:** a run (`ActionRunComponent.playerId`) starts with the
player whose trigger fired and defaults to the local player; the pickup and the actions carry that
id on their event. The record is read through `migrateSaveRecord`, which fills `bag` and `gold`
for a record written before they existed and drops entries that are not whole counts above zero.
`equipped.hand` also fills a runtime-only `EquippedHandComponent` (reach, swing time, knockback from the item's `swing`) on the player's hero; `EquipmentSystem` writes it on `EQUIPMENT_CHANGED` and once on the first frame that finds a new hero, so a loaded record is ready before the first swing. Nothing of it is saved.

## How `scope: thing` resolves

The flag's **definition** says which memory a reference means; the **placement** says which copy.

1. `set-flag` runs inside an action list, and an action list is attached to the entity whose trigger
   fired (`ActionRunComponent`, see [`action-sequencer.md`](action-sequencer.md)). `EventActionSystem`
   reads that entity's `PlacementIdComponent` and puts it on the event: `FLAG_SET` and
   `COUNTER_CHANGED` carry an optional `thing`.
2. `FlagSystem` looks the flag up in the project's flag list. `scope: 'game'` → `world.flags`.
   `scope: 'thing'` **with** a `thing` id → `world.things[thing]`. `scope: 'thing'` with no `thing`
   id (a run on an entity that is not a placement) falls back to `world.flags`, which is what the
   build did for every thing-scoped flag until now: a write with no owner is better in the world
   than dropped.
3. `StateSystem` resolves per entity. For each entity it builds the **view** that entity sees —
   `world.flags` with that placement's `world.things` entry layered on top, and each thing-scoped
   flag the placement has never written falling back to the flag's `initial` — and hands the view to
   `evaluateCondition`.

`evaluateCondition` stays pure and stays ignorant: it takes `ConditionState` and reads
`state.flags`. It does not know about placements, scopes or the ECS, which is what keeps it usable
from the editor (the condition summary, "Used in") with no engine running.

The cost of the layering is one small record per entity per tick, and it is paid only by entities
that have states. The alternative — handing `evaluateCondition` a resolver callback — was rejected:
it makes a pure total function depend on something that can throw.

## Migration

`migrateSaveRecord` is a chain of pure steps, one per version (`MIGRATIONS` in `format/save-record.ts`).
A record runs through the steps from its own version up to `SAVE_RECORD_VERSION`; a new version adds one
step and touches no older one, and a save of the version before goes to the [old games](old-games.md).

| Step | What it does |
|---|---|
| 0 → 1 | the flat `{ flags }` with no `schemaVersion` goes into `world.flags`; a value `world` already has wins |
| 1 → 2 | `world` and every player gain an empty `components` |

No step drops or renames a value, so the chain is lossless, and a record of the current version comes back
equal. A record of a newer version runs through no step and keeps its number. After the steps every known
key is read with a check, and a value that makes no sense is left out (see the table below). The function
never throws, whatever it gets.

One behaviour change is not a migration and is named instead: a project whose flag is declared
`scope: 'thing'` used to get one global value and now gets one value per placement. That is the bug
this round fixes. A project that relied on the old behaviour — one flag, one value, several things
— declares the flag `scope: 'game'`, which is what it always meant.

## The save file

`format/save-file.ts` is the format only: text in, `SaveFile` out, and back.

```ts
interface SaveFile {
  projectId: string            // GameProjectData.id: whose save this is; a new game and a copy get their own (`new-project-id.ts`)
  projectName: string
  savedAt: string | null       // ISO 8601, UTC
  mapName: string
  playTimeMs: number
  playerId: string | null      // the key in record.players of the person who saved
  record: GameSaveRecord
}
```

Everything beside `record` is there so that a card can show the save without loading the game. `playerId` is
the exception: a player id belongs to an installation, so on another machine it is what says which entry of
`players` goes on.

`parseSaveFile(text, projectId)` never throws and trusts nothing. It gives a `SaveFile`, or one reason:

| `SaveDamage` | The file |
|---|---|
| `empty` | has nothing in it |
| `unreadable` | is not JSON, as after a write that was cut off |
| `not-a-save` | is JSON without a project id, a record or a version (a whole number from 1) |
| `other-game` | is a save of another project |
| `incomplete` | has no `world` or no `players`, or one of their parts is not the container it must be |

**Damaged or left out?** A file is damaged when a whole part of the playthrough is gone: loading it would
start the player without their bag or their flags, and the next save would write over what is left. One bad
value is left out and the rest loads:

| Value | Becomes |
|---|---|
| a flag value that is no boolean, number or text; a bag count that is no whole number above 0; an id that is no text | the entry is absent |
| a tile that is no whole number from 0; a map or a facing that is no text | `null` |
| gold that is no whole number from 0 | `0` |
| a play time below 0 or too large; a date that is not ISO 8601 in UTC | `0`; `null` |
| a name that is no text | the empty text |
| a `__proto__` key, at any depth | absent |

A container that is **absent** counts as empty: it may be from before the container existed. The numbers in a
component's data are the component's own to check, in its `save.apply`.

**When a save may be taken.** `saveRefusal(scene, who)` (`services/save-refusal.ts`) says `null` or why not:
`guest` (the file holds the world, and the host owns that), `defeated` (the game is over, or the hero has 0
hit points and does not only [sit out](runtime-modes.md#a-hero-for-everybody)), `busy` (a blocking action list runs), `elsewhere` and `away` ([a scene on another map](#saving-from-several-maps)). Whoever takes a save asks it first. `captureSnapshot` does not ask: a door taken by
an action list captures in the middle of that list.

## The save store

`SaveStore` (`services/save-store.ts`) is the saves of one project on one host: `list`, `read`, `write`,
`remove` over the fixed slots `1`, `2`, `3` and `auto`. The host brings it with `Engine.setSaveStore`;
`engine.saveStore` is `null` on a host that cannot save, which is what a host is that never says anything.

- **`list` gives cards, not saves**: the header, or the damage, per slot. For a damaged slot it also says
  whether the older copy loads, with its header. It reads one file at a time and keeps none. A file that is broken, foreign, unreadable or no file at all is one damaged card.
- **No method rejects.** `write` answers `written`, `failed`, `holds-newer` or `holds-damaged`. Anything but
  `written` left the slot as it was.
- **A newer build's save and a damaged file are not written over by themselves.** The answer says which of
  the two the slot holds; a caller that means it hands that answer back as `replace`. Permission for one is
  no permission for the other, so a slot that changed in between is still safe. This holds for a loaded newer
  save too: whoever goes on with it says so when saving it again.
- **The save before is kept** as an older copy. A damaged file never takes its place.
- **Three ways out of a damaged slot.** `restoreOlder` puts the older copy back; the damaged file stays until
  the copy is in its place, and only a slot that does not load is touched. `write` with `replace` starts anew
  there and leaves the older copy where it is. `remove` empties the slot, the older copy included.
- What is written was read back first, in memory: a file this project could not load is not stored.

| | GJS (`FileSaveStore`, the maker) | Browser (`indexedDbSaveStore`, the engine) |
|---|---|---|
| Where | `<user data>/pixelrpg/saves/<project>/<slot>.json`, the older copy with `.bak` | database `pixelrpg-saves`, key `[projectId, slot]`, the older copy `[projectId, slot, 'older']` |
| Whole or not at all | written aside, flushed, renamed; first the older copy, then the save | one transaction |
| Two writes at once | in turn within the process; a file aside of its own per write between processes | transactions of all tabs run in turn |

Between two GJS processes the check for a newer save and the rename are two steps, so the later of two
simultaneous writes wins. Each is whole.

**The project folder.** An id of small letters, digits and `-` (up to 64) is its folder's name. Any other id
becomes what is readable of it, `_` and a SHA-256 of the whole id. So no id is a path, and no two share a
folder, not even on a disk that takes `A` and `a` for the same.

**Flushing.** GIO flushes a file to the disk only when it replaces one, not when it creates one. The file aside
is therefore created empty and then replaced.

## Saving

`SaveSystem` (`systems/save.system.ts`, contributed by `game-ui`) takes the saves. It hears events and has
nothing to do per frame.

| Event | Meaning |
|---|---|
| `SAVE_REQUESTED { slotId, replace? }` | somebody wants a save; `replace` is the store's earlier answer the player agreed to |
| `SAVE_POINT_REACHED` | a `save-game` action ran |
| `SAVE_WRITTEN { slotId, savedAt, byStep? }` | it is stored; `savedAt` is the time in the header, `byStep` says that a `save-game` action asked |
| `SAVE_FAILED { slotId, reason, byStep? }` | the slot is as it was; `reason` is `no-run` (nobody plays), a refusal, `no-store` (this host has none), or what the store answered |
| `SAVE_SLOTS_READ` | the slots were read anew; `RuntimeSnapshot.saves` has them |

**Taken when the tick is over.** Every system is done with it then, and two requests for one slot in a tick
write once. The snapshot is taken at once, the bytes go out behind it.

**The player saves in the pause menu**, on a page of cards: [`runtime-modes.md`](runtime-modes.md) § Pause. It
never asks for `auto`, and passes `replace` only after the player was asked about that very save.

**The name of the map** in the header is the project's (`SaveHost.mapName`), since a rename changes the project
and not the file of the map. A map without a name leaves it empty; its id is never shown.
The file keeps one plain string; a card asks the project again for the map the hero stood on (`namedSlots`), so
it speaks the language of the run, and falls back to the string when that map is gone.

**The game saves by itself** into `auto`, never into a slot the player picks:

- **After a door to another map.** Not for a door inside one map, and not for the first map of a run.
- **At a rest point**, the action `save-game`. A list that runs cannot be saved, so the step only says that a
  save is due. It is taken when the whole list is over, with everything the list still did.

  **The player is told how it went** (`SaveNewsSystem`): one [line of news](runtime-modes.md) at the top, "Your game is
  saved", or why it is not. It waits until no text is up and goes through a door. A story that ended saves nothing and
  says nothing.
- **In a calm moment** (`MomentSaveSystem`), so that a small game without doors is not lost: after something got, a
  task done, a friend who joined or an enemy beaten, at most every five seconds (`AUTOSAVE_GAP_MS`), and at once when
  the player leaves (`Engine.saveOnLeaving`; the browser's page calls it when it is hidden and when it goes, also in a
  pause) if there is anything new, also only a step or a turn. A walk alone is no other reason to save. `isCalmMoment` says when: no scene, text, question, list or door under way, the hero on open ground where a
  load can put them, and nobody who fights within sight. What is due waits for it; a player who leaves before it has
  the save before.

**A page that is closed has no time to wait.** Chrome ended the game before IndexedDB was through in 9 of 24 closed
tabs. So what is saved while the page is hidden or goes (`pageLeaving`) is also put into `localStorage`, which answers at once, and goes into
its slot on the next visit, if nothing later is there (`services/parting-save-store.ts`).

**These saves have all hearts** (`rested`: the file has no `hp`, and `restoredStats` gives such a hero the
maximum of today, with the hearts of their levels and gear). "Back to the last save" leads there after a
defeat, and a save with the one heart that was left would lead into the same defeat again. So closing the
page heals. That is meant: nobody is harmed by it, and the game is for children. A door and `save-game` keep
the hearts as they are.

**What a killed browser loses:** everything since the last of these saves. Nothing is said to a page that is killed,
so up to five seconds after something got, and what was only walked or switched since.

A save after a door or at a rest point waits until no blocking list runs, and until every `auto` list of the map has begun (`VisitBegunComponent`,
set by `TriggerSystem`). A map without such a list is saved at once, before the hero takes a step. A door takes it along: when the list ends in a door, or one is
entered before the list is over, the save is taken on the other side, once. When the other side cannot be
loaded, it is taken here. Stop and Restart drop it, and so does the [end of the story](runtime-modes.md#the-end-of-a-story).

**Why it waits for the `auto` lists.** One of them may end the game, and a save taken before it would lead "Continue"
into the same end again, for ever. So nothing is written there, and the save before the door stays, whether the list has
`once` or not. The price: who quits in the middle of an opening scene goes on before the door. A save the player made is
never held back like this.

**A door and a calm moment save in silence**, also when it fails: nobody asked, and a line at every door would be noise.
The page of the saves answers on the card.

A save by itself leaves a damaged save alone, and one of a newer build that is not its own; `SAVE_FAILED` says
so. Nobody is there to be asked, and it may be another playthrough. **Its own** are the slots this run was
loaded from or has saved into (`SaveSessionComponent.saves.slots`): the player chose that save when they went on
with it. That counts only while the record itself is a newer build's. A run that is not cannot have written such a
save, so somebody else did. After [the end of a game](runtime-modes.md#the-end-of-a-game) only its own are offered.

**With peers only the host saves.** `Engine.setGuest` is set by the maker's `CollabSession` for a joiner, until
the session ends.

**A test run in the maker saves into memory** (`MemorySaveStore`), so saving and loading can be tried. The saves
are there from the first Play to the end of the run, over every Stop and Restart, and nothing reaches the folder where the player's real saves of the
same project may be. `TestRun` (`apps/maker-gjs/src/services/test-run.ts`) hands the store over; its spec also
pins that nothing in the maker uses the `FileSaveStore`. The save page says that they go: the store has
`isForTestRun`, and the page a line above the cards. One exception: while others play along, the last save is on the
disk as well, in a place of its own, in case the app crashes
([When the leader's app goes away](collaboration-and-multiplayer.md#when-the-leaders-app-goes-away)).

### Saving from several maps

[Several maps](runtime-modes.md#time) can be played at a time. The map that is asked takes the save, and `captureSnapshot` goes over the heroes and things of all of them. What the run has once, its play time, its saves and whether something is new, is on the session of the map on the screen (`saveSessionOfRun`); the save is named after that map too, for a load goes on where the first player is.

- **A save in a calm moment** needs it calm on every map: no scene, text or list under way, and no enemy near anybody.
- **`save-game` and the save after a door** wait until no scene, text or list is under way on any map: it would be in the save half done. They come when it is over.
- **A save somebody asks for** is refused while a scene is under way where somebody plays: `elsewhere`. The words say that somebody is in the middle of a talk.
- **A map that is held**, because everybody on it is away for a moment, does not count, whatever enemy stands beside them. Is a scene or a text open there, a save by itself waits until they are back or the waiting ends.

**A save by hand brings a scene on a held map to its end first** (`endScene` in `services/end-scene.ts`). The rest runs at once, as with [a skip](action-sequencer.md#skip): flags, things, tasks and friends are as after a watched scene, and whoever comes back finds it over. No time passes on that map.

- **A question** is answered with its way out (`cancelOptionId`). One without, anywhere in the rest of the list, belongs to whoever is away: the save is refused as `away`, before anything of the scene is passed over. The words name the player and say what helps: they come back, or "Stop waiting". A question in a branch that may not be taken counts as well.
- **An open bag** is closed, and nothing of it is used or put on.
- **A list that ends the story** is refused the same way: an ending is not saved.
- **A door in the list** is taken in the record. They stand behind it after a load, and come back there or beside the first player.
- **Only for a save that can be written.** The slot is looked into before, so a damaged save or one of a newer build leaves the scene as it is. A disk that fails in the moment of writing cannot be known before; the scene is over then, and the game goes on with all it changed.

**When the waiting ends**, the scene comes to its end in the same way before the map does. There a question without a way out gets its first answer, for nobody comes back who could give another, and an ending ends the story for all. Then the things go to the first player.

Spec: `engine/save-with-a-scene-elsewhere.spec.ts`.

**The Game memory panel shows them** under "Saves": the four slots, "Save now" and "Load". "Save now" says where it
will go before it is pressed: into the first free slot, or over the oldest save when none is free. It never picks
`auto`, a damaged save or one of a newer build (`memorySaveSlots` in `game-memory.model.ts`). A guest has no such
section.

**Play time** is on the session (`SaveSessionComponent.playTimeMs`). `MapScene.update` counts it, where a pause
is decided, so a pause does not count. A door hands it on, a new run begins at 0, a
loaded save goes on from its header.

## Loading

`Engine.loadSave(file, slotId?)` begins a run from a save: in the place of one that is on, paused or not, or from
the editor. It never rejects. It answers `null` or a `SaveLoadFailure`, and announces the same as
`SAVE_LOADED { mapId, place, slotId? }` or `SAVE_LOAD_FAILED { reason, slotId? }`. `Engine.loadSlot(slotId)` reads the
slot first and goes on from what is in it.

It is built like a door: a new scene gets the record before its things spawn, and the hearts and the level after
the hero stands there and before the first frame (`restoreSnapshot`). A start of a run in place would begin the
hero anew.

**Not half a load.** Everything that can go wrong comes before anything is changed:

| `SaveLoadFailure` | |
|---|---|
| `no-project`, `other-game` | no project is open, or the save is of another one |
| `guest` | somebody else's game is played here, and its world is the host's |
| `failed` | the map cannot be loaded |
| `stopped` | the host stopped the run before it could begin |
| `no-save` | `Engine.loadSlot(slotId)` found no save that can be read in the slot |

**What the project has lost** is no failure. `place` says where the hero stands:

| `SavePlace` | |
|---|---|
| `saved` | where they were. If somebody who walks about lives there, they are at home again after a load, and the hero stands on the nearest free tile, at most three steps on foot (`makeRoomWhereSaved`) |
| `spawn-point` | on the spawn point of that map: the tile is a wall by now, taken by a thing that blocks or by somebody who stands still, or not on the map. Nobody knows on which side of those the hero was, so they are not put beside it. The same goes for a home with no room near. In a gate they stay, and it is [open](state-overlays.md#nobody-is-caught) |
| `start-map` | on the map the game begins with: the saved one is gone |

**What the project got since** begins as in a new game: a flag the save does not know has its `initial`, a counter
and a flag of a thing as well, so a condition about it means the same in an old save (`savedRunOf`). Whoever looks on or
plays along gets the record of the leader, who has filled it in.

An item, a flag or a gear the project no longer has stays in the record without effect, like everything this build
does not know. So do unknown keys in the header (`SaveSessionComponent.saves.header`); the next save has them again.

**The visit goes on.** Arriving by a load is no door: no autosave, and an `auto` list that has already begun on
this visit does not begin again, nor does a `once` trigger that fired. `world.wentOff[mapId]` names them. Every start
of a run empties the list of its map, and so does every door to a map nobody plays on (`TriggerSystem`); the loader marks the one exception with `VisitGoesOnComponent`.
A visit is one of its map and not of a player, for the players may be on [several maps](runtime-modes.md#time). An older
build kept the list with the first player; it is read as the one of the map they were on, and needs no newer record
version. An older build that opens a newer save tells the lists of that map once more.
A save taken by itself after a door comes when the lists of that map are over, so loading that one does not play them again.

**Whoever was on another map comes back to it.** `SavedRun.apart` has the map and the tile of each. The map on the
screen is shown first; then `ProjectLoader.openWhereTheyWere` builds the others
[beside it](runtime-modes.md#time), each once for everybody who was there. Their visits go on too, so no story is told
again.

- **Who:** everybody who sits at another device when the save is loaded, and after a crash everybody
  [who is waited for](collaboration-and-multiplayer.md#when-the-leaders-app-goes-away), from the moment on in which they get their
  seat. Until they are back their map is held, with their heroes on it.
- **Until it is open** they have no hero anywhere (`isOnTheirWay`), so nobody sees them appear beside the first player and
  vanish again.
- **Beside the first player** come those who sit at this screen, for it shows one map; those whose map is gone or cannot
  be built; and those who come in without a seat that was kept.
- **A save of an older build** knows the visit of one map only. The stories of the others are told once more.

Spec: `engine/back-on-their-own-map.spec.ts`.

**On another installation** the person who saved goes on: the entry `playerId` of the header takes the place of the
local player's, and the two change places if both are there.

**One at a time.** Map changes, loads and new games run one after the other (`ProjectLoader.inTurn`). A door asked
for by a run that was left meanwhile leads nowhere.

## A new game

`Engine.newGame(mapId?)` is the one reset: the record, the play time and the tile a door led to. The things of the
map are built again, as they are at both ends of every run
([Stop](runtime-modes.md#stop-shows-the-map-as-it-was-made)). The hero stands on the spawn point of `mapId`, by default the map
the game begins with. On the open map the scene stays, and with it the undo stack, the selection and the zoom.

`Engine.restart()` is the same, begun where the run that is on began (`RunBeginning` in `ProjectLoader`): on that map,
whatever door or save it went through since, on its spawn point, or on a map without one on its
[start tile](runtime-modes.md#ghost-spawn-replaces-the-real-spawn). Outside a run it begins on the open map. `win.restart`, `win.play-from-start` and "Start from the beginning" call it. The maker
follows it back to that map as it follows a door. A run needs the map editor's engine, so from
the other pages `win.play-from-start` first opens the start map (and says so instead where there is no start map
or no hero; `PlayFromStart`, maker). The run [ends on the map it is on then](runtime-modes.md#stop-keeps-the-place). F5 (`win.play`) does the same on the Game page, which has that button, and nothing on a
page without it.

## The runtime snapshot

`Engine.getRuntimeSnapshot()` feeds the D-Bus `GetStatus` `runtime` field a playtest driver reads.
It keeps `flags` as the flat game-scoped bag it always was, so every existing driver and spec reads
unchanged, and gains the rest of the record:

```ts
interface RuntimeSnapshot {
  flags: Record<string, unknown>            // === save.world.flags
  thingFlags: Record<string, Record<string, unknown>>
  removedThings: string[]
  players: Record<string, PlayerRecord>
  hero: string | null                           // whose hero the next line is about: the player at this device, or whom they watch
  turn: string | null                           // who reads on and answers now
  playerTile: { x: number; y: number } | null   // that hero
  saves: { slots: SaveSlotInfo[]; failed: … } | null  // as last read; null where this player cannot save
  // … dialogue, ask, input, facing as before
}
```

`playerTile` stays: it is read off the live actor, it is what every playtest asserts on, and it is
the hero `whoseEyes` names: on a device that leads the local player, on a guest's their own. `players` is the record, with every player who ever played this run.

## Writing a value during a run

The maker's **Game memory** panel shows the snapshot above live and lets the person change a value.
The write is `Engine.setFlag(flag, value, thing?)` (`services/flag-write.ts`, `writeFlag`): it emits
`EngineEvent.FLAG_SET`, exactly what a `set-flag` action emits, so `FlagSystem` stays the one writer
of the record and `StateSystem` re-resolves every placement on its next frame. It refuses (returns
`false`) outside a run, for a flag the project never declared, and for a value of the wrong type for
the flag's kind; a thing-scoped flag needs the placement id as `thing`.

The bag, the purse and the gear work the same way (`services/inventory-write.ts`):
`Engine.setBagItem(playerId, itemId, qty)` emits `ITEM_PICKED_UP` / `ITEM_TAKEN` for the difference,
`Engine.setGold(playerId, amount)` emits `GOLD_CHANGE_REQUESTED`, and `Engine.setEquipped(playerId, slot, itemId | null)`
emits `EQUIP_REQUESTED` / `UNEQUIP_REQUESTED`. `InventorySystem` and `EquipmentSystem` stay the only writers of
`players[id]`. Each refuses (returns `false`) outside a run, for an unknown player, for an undeclared item, for a
negative or fractional value, and, for gear, for an item the bag does not hold or a slot it does not fit. The
snapshot carries `bags`, `gold` and `equipped` per player id; the panel shows them as a Wearing and a Bag group per player.
A People group above them says who comes along and whom the player has talked to, an Answers group what they last answered; both are only to look at.

It is deliberately not a `Command`: a run's flag values are local, un-persisted runtime state, not
part of the shared document, so they are neither undoable nor sent to collaborators.

The panel updates on `FLAG_SET`, `INVENTORY_CHANGED`, `GOLD_CHANGED`, `EQUIPMENT_CHANGED`, `TALK_FINISHED`, the two friend requests and `SAVE_SLOTS_READ`, never per frame: `LiveStateService`
(`apps/maker-gjs/src/services/live-state.service.ts`) re-reads the snapshot once per burst of flag
events and every panel that shows live state reads that one snapshot.

## What M5 and M8 add

- **M5 — the rest of the bag.** The `has-item` condition now reads the bag: `StateSystem` hands a
  state what all bags hold together, rebuilt only when `revision`
  moves.
- **M8 — saving at rest.** The record is what gets written. "At rest" is already defined by the
  action sequencer: no blocking run is active, so `frames` and `pending` never reach the file and
  the step vocabulary stays out of the save format. `schemaVersion` is what makes a file a file
  rather than a dump, and `world`/`players` is what makes "continue on another machine" and "a
  second player joins a saved world" the same read.

The file format and the store are landed (see [The save file](#the-save-file) and
[The save store](#the-save-store)), a run can save itself ([Saving](#saving)) and go on from a save
([Loading](#loading)). The pause menu has the cards, and the title page goes on from the newest save.

## Phase tracker

| # | Scope | Status |
|---|---|---|
| 1 | `GameSaveRecord` on the session singleton — `world.flags` + `world.things` + `players`, `schemaVersion`, lossless migration from the flat bag | **landed** |
| 2 | `scope: 'thing'` resolves per placement id — `FLAG_SET`/`COUNTER_CHANGED` carry `thing`, `StateSystem` layers the view | **landed** |
| 3 | `scope` selectable in the editor's new-flag dialog | **landed** |
| 4 | Player id from the host (`player-id`, GSettings), `players[id]` written by `PlayerSystem`; up to four players at one device | **landed** |
| 5 | `world.removedThings` written — a taken pickup stays taken, an enemy beaten for good stays away; a run does not build the id again, the editor does | **landed** (M5; a chest follows with its opening action) |
| 6a | `PlayerRecord.bag` / `gold`, `InventorySystem` as their writer, `take-item` / `change-gold` | **landed** (M5) |
| 6b | `has-item` reading the bag (union view) | **landed** (M5) |
| 6c | component data in the record (`ComponentSpec.saved`), live hit points, level and experience first; they survive a map change | **landed** |
| 7a | The save file format: header, migration chain, reading a damaged file and one a newer build wrote | **landed** |
| 7b | The save store on both hosts, and the check whether a save may be taken now | **landed** |
| 7c | Saving in a run: on request, at a rest point, after a door; play time | **landed** |
| 7d | Going on from a save, a new game, saves in memory for a test run | **landed** |
| 7e | The cards in the pause menu, the older copy of a damaged save on its card | **landed** |
| 7f | The title page: Continue, New game ([runtime-modes.md](runtime-modes.md#the-title-page)) | **landed** |
| 7g | The end of a game leads to a save | **landed** |
| 8 | The record crosses to the devices that look on, whenever it counts as changed | planned (collab phase 6) |

## The player id

A player's record is keyed by an id that must be **stable across runs** — the whole point of
`players[id]` is that the same person comes back to the same position — and must **not** be a peer
id: `generatePeerId()` in `session-service.ts` is fresh per session, so keying on it would file
every run under a new player.

The id is therefore a fact about the device, supplied by the **host** and not invented by the
engine, exactly as the play locale is: `Engine.setLocalPlayerId` → `ProjectLoaderHost.localPlayerId()`
→ `MapSceneOptions.localPlayerId` → `GameSystemRuntimeContext.localPlayerId`. The engine's default
is the literal `'local'` (`LOCAL_PLAYER_ID`), so a host that supplies nothing — the browser host, a
headless spec — still gets a valid record with one player in it.
`buildHero` puts it on the hero (`PlayerComponent.playerId`), and `services/heroes.ts` finds a
player's hero by it.

The GJS maker supplies it from a new GSettings key, `player-id`, defaulting to the empty string and
filled with a generated UUID the first time it is read (`playerIdentity()` in
`apps/maker-gjs/src/services/player-identity.ts`). Empty-default-then-write is the pattern
`collab-name` and `collab-colour` already use and for the same reason: a value written at install
time freezes a fact about a machine into the settings of a user who never chose it.

It is deliberately **not** the collaboration display name. The name is what others see and is
changed freely; the player id is what the save is keyed on and must never change. Two keys because
they have two lifetimes.

**The others at the same device** are `player-2` to `player-4`, made by `newPlayerId` in
`utils/players.ts` and nowhere else. Who sits down gets the lowest that is free, and keeps it when
somebody before them leaves, or they would swap bags in the middle of a run. The ids are the same on
every device, because a save that moves to another one renames only the player who saved: the second
player finds their bag there. Who has no seat when a save is loaded stays in the record and is written
into the next save. A run of one player holds one entry, as before.

## Where this is implemented

- **The record** — `packages/engine/src/format/save-record.ts`: `GameSaveRecord`, `WorldRecord`,
  `PlayerRecord`, `SAVE_RECORD_VERSION`, `LOCAL_PLAYER_ID`, `emptySaveRecord`, `migrateSaveRecord`.
- **The running game's copy** — `packages/engine/src/utils/run-record.ts`: `RunRecord`, one for all maps of a run;
  `packages/engine/src/components/game-save-state.component.ts`: `GameSaveStateComponent`, by which a scene points to
  it, `initialFlagValues`, `resolvedFlagView`.
- **The file** — `packages/engine/src/format/save-file.ts`: `SaveFile`, `SaveDamage`, `parseSaveFile`,
  `serializeSaveFile`.
- **The store** — `services/save-store.ts` (the interface and what both hosts decide alike), `services/indexed-db-save-store.ts` (with `parting-save-store.ts` for a page that goes),
  `apps/maker-gjs/src/services/file-save-store.ts` + `save-file-ops.ts`; `services/save-refusal.ts`.
- **On screen** — `services/save-menu.ts`, `systems/save-menu.system.ts` (the cards); `services/save-offer.ts`,
  `services/save-offer-menu.ts` (going on from the newest save), `systems/title.system.ts`, `systems/game-over.system.ts` (where).
- **Component data** — `entity/component-spec.ts` (`saved`, `save`), `services/save-snapshot.ts`
  (`captureSnapshot`, `restoreSnapshot`), `entity/specs/stats.ts` + `services/stats-block.ts` (the check);
  carried over a map change by `engine/project-loader.ts`.
- **The writers** — `systems/flag.system.ts` (world + thing flag values, routed by the flag's
  scope), `systems/player.system.ts` (the local player's map, tile and facing).
- **The bag** — `systems/inventory.system.ts` (the writer), `systems/left-things.system.ts` + `services/left-things.ts` (from one to another), `PlayerComponent.playerId`, `ActionRunComponent.playerId`, specs in `systems/inventory.system.spec.ts`.
- **Where carried things are** — `services/moved-things.ts` (`rememberTile`, `tileInRun`), read by `entity/spawn-placement.ts`.
- **The reader** — `systems/state.system.ts` builds one resolved view per entity and hands it to the
  pure `evaluateCondition` (`types/data/Condition.ts`).
- **The owning placement** — `systems/event-action.system.ts` reads `PlacementIdComponent` off the
  entity the run is attached to and puts it on `FLAG_SET` / `COUNTER_CHANGED`
  (`types/engine-events.ts`).
- **The player id** — `engine.ts` (`setLocalPlayerId`), `engine/project-loader.ts`,
  `scenes/map.scene.ts`, `game-systems/game-system-spec.ts`,
  `apps/maker-gjs/src/services/player-identity.ts`, `apps/maker-gjs/data/org.pixelrpg.maker.gschema.xml`.
- **The snapshot** — `engine.ts` `RuntimeSnapshot` + `getRuntimeSnapshot`, surfaced on D-Bus
  `GetStatus` by `apps/maker-gjs/src/services/window-control.ts`.
- **The write** — `services/flag-write.ts` (`writeFlag`), `engine.ts` `setFlag`; the panel is
  `packages/gjs/src/widgets/editor/game-memory-page.ts` over the pure `game-memory.model.ts`.
- **Bag, purse and gear writes** — `services/inventory-write.ts`, `engine.ts` `setBagItem` / `setGold` / `setEquipped`;
  the rows are `memoryPlayers` in `game-memory.model.ts`.
- **The saves in the panel** — `memorySaveSlots` in `game-memory.model.ts`, words in `packages/gjs/src/widgets/editor/save-slot-words.ts`.
- **The cards** — `services/save-menu.ts`, `systems/save-menu.system.ts`, `components/save-cards.component.ts`, words in `services/menu-words.ts`.
- **Saving** — `systems/save.system.ts`, `systems/save-news.system.ts` with `components/save-news.component.ts` (the line; `engine/save-news-in-a-run.spec.ts`), `components/save-session.component.ts`, `engine/project-loader.ts` (what a door hands on).
- **Loading and a new game** — `services/save-load.ts`, `engine/project-loader.ts` (`loadSave`, `newGame`), `engine.ts` (`loadSlot`), `scenes/map.scene.ts` (`forgetRun`), `services/memory-save-store.ts`.
- **Specs** — `engine/saving-a-run.spec.ts` (a played project over a store double), `engine/loading-a-run.spec.ts` (the same with saves in memory), `services/memory-save-store.spec.ts`, `services/parting-save-store.spec.ts`, `format/save-file.spec.ts` (round trip, older, newer and damaged files), `apps/maker-gjs/src/services/file-save-store.gjs.spec.ts` (a real directory, cut off after every step), `services/indexed-db-save-store.spec.ts` (`npm run test:browser` in `packages/engine`, a headless Chrome), `services/save-snapshot.spec.ts`, `engine/project-run.spec.ts` (hearts through a door, a defeat, a restart), `services/flag-write.spec.ts`, `services/inventory-write.spec.ts`, `components/game-save-state.component.spec.ts` (shape, migration, resolved view),
  `systems/state.system.spec.ts` (two placements, two players, the snapshot).

## Related concepts

- [`game-systems.md`](game-systems.md) — the flag store and conditional states the base layer ships;
  `FlagData.scope` is declared there as project data.
- [`action-sequencer.md`](action-sequencer.md) — the run the `set-flag` step lives in, and the "at
  rest" definition M8 saves against.
- [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md) — who leads a run, and
  what crosses beside the record.
- [`object-system.md`](object-system.md) — `ObjectPlacement.id`, the key `world.things` is built on.

## Open questions

- **Per-player thing state.** Some games want each player to open their own copy of a chest. That is
  a third scope rather than a different record (`scope: 'thing-per-player'` →
  `players[id].things[placementId]`). Nothing here forecloses it; nothing asks for it yet.
- **Pruning.** `world.things` grows one entry per placement that was ever written, and
  `removedThings` one per thing taken. Both are bounded by the number of placements in the project,
  so a save is small; a project with tens of thousands of placements would want the defaults
  stripped on write. Defer until saves are written and can be measured.
- **A thing that is deleted from the project** leaves an orphan entry in `world.things` keyed by a
  placement id no map holds. Harmless (nothing reads it) and lossless (an undo that puts the
  placement back finds its memory intact), which is why it is not pruned on load. Revisit when
  saves are loaded.
