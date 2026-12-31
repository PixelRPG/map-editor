# State Overlays — rebuilding a live thing when a flag flips

> Status: tracked in the [phase tracker](#phase-tracker) — the single source of truth for what's landed vs planned.

A state can already change what a thing *does*: `StateSystem` swaps the `actions` list, so a door
teleports once you have the key. It cannot change what a thing *looks like* or whether it *blocks*,
so the door never looks open and the chest you just emptied still looks shut. This document decides
how an overlay of `visual` and `collision` applies to an entity that is already in the world.

It is the first piece of engine work in this design that **rebuilds a spawned thing**. Everything
else either builds at spawn or mutates one field. That is why it gets its own document: the question
is not "how do I swap a sprite", it is "which parts of a live entity may a flag replace, and which
parts are facts about the run that must survive".

## What an overlay may change

| Type | Overlay | Why |
|---|---|---|
| `actions` | **yes** (landed) | The action list is data `EventActionSystem` reads per run; no companion state. |
| `visual` | **yes** (this round) | A picture is derived from data every frame anyway. |
| `collision` | **yes** (this round) | Solidity exists only during a run, so there is nothing to preserve. |
| `dialogue`, `teleport`, `item`, `trigger`, `npc-route`, … | no, still warns | Each needs its own answer about its companions; the mechanism below is generic, the allow-list is not. |
| `stats` | **never** | It carries live progress. Rebuilding it would heal a wounded enemy because a flag elsewhere flipped. |
| `spawn-point` | **never** | The hero's spawn is read once, before any flag has been written; a conditional spawn point is a rule that cannot be evaluated when it is needed. |
| `states` itself | **never** | A state that changes the state list is a second resolution pass with no fixed point. |

The allow-list is one `OVERLAYABLE_COMPONENT_TYPES` set in the engine, read by both the rebuild and
`validateStateOverlay`, so the author-facing warning ("only Behaviour can change with a flag yet")
shrinks in the same commit as the capability and can never claim the wrong set.

**An overlay never changes identity or place.** `ObjectPlacement.id`, the tile, the layer and the
map are what the overlay is keyed *by*; a state that moved a thing would make its own condition's
`thing` scope ambiguous.

## The merge rule

Exactly the rule placements already use: **wholesale replace per component `type`, never a deep
merge**, computed by the same function — `mergePlacementComponents` (`entity/data-access.ts`).

```
effective = mergePlacementComponents(base.components, activeState.components)
```

So a state's `{ type: 'visual', spriteSetId: 'chest', spriteId: 12 }` replaces the base `visual`
entirely: an omitted `depth` falls back to the field's *default*, not to the base's value. One
discipline for placement overrides and state overlays, one implementation, so they cannot drift.
Rejected: per-field deep merge — it makes "clear this field" unexpressible and turns every overlay
into a diff the author has to hold in their head.

A state cannot *remove* a component: the override model has no tombstone, and adding one for states
only would be a second mechanism for one case. "The door stops blocking" is therefore a **field
value**, not an absence: `collision` gains `blocking: boolean` (default `true`), and
`collisionSpec.build` returns `null` when it is false — the same `null` the data-only specs already
return. The runtime contract stays *presence of `CollisionComponent` means it blocks*, which is what
V1's reader was written against, so V1 needs no change.

Rejected: `EntityState.removes?: string[]` — a tombstone list that placements would immediately want
too, i.e. a schema decision made for the smaller of its two callers.

## In the editor

The page of a thing has a card for each state (`StateCard`): when it is on, and below that "Picture", what the thing
looks like then. It is the same row and the same chooser as for the thing itself (`StatePictureRow` around
`pictureRow`).

- **"As usual" is the default.** A state without a `visual` shows the picture of the thing. Nothing is written for it, and
  choosing the usual picture writes nothing either. "Look as usual" takes the `visual` out again, and leaves the
  `actions` and the `collision` of the state alone.
- **A new one keeps what is not the picture.** An overlay replaces the whole `visual`, so the first own picture of a
  state begins as a copy of the usual one, with its `depth`.
- **In the Library** the edit is an upsert of the thing. It has no undo stack, so a message brings the picture back
  (`offerRemovedPart`).
- **On a map** the states of a thing from the Library are only shown, for a placement has none of its own. A thing that is
  only on this map keeps them in `ObjectPlacement.inline`, and there they can be changed (`setPlacementOverrides`), with
  the arrow as the way back.

## The rebuild

One function, `entity/state-overlay.ts`, shared by the spawn path and `StateSystem`:

```ts
applyOverlay(actor, nextComponents, prevComponents, ctx): void
```

It walks only the types whose data **differs** between the previous and next effective composition.
For each one it removes the components that type's spec built, calls `spec.build` again, and adds the
result. Then, if `visual` was among them, it rebuilds the graphic (`applyPlacementGraphic`) and
re-applies depth (below).

**The entity keeps its identity.** Same `Actor`, same Excalibur `Entity.id`, same position, same
place in the scene. Rejected: despawn + respawn through `MapScene.spawnPlacement` — it is three lines
shorter and wrong, because it drops every companion below, invalidates any reference a system is
holding (`ActionRunComponent`'s frame stack points at the triggering entity), and makes a
mid-conversation chest flicker.

**What survives, and why that is structural rather than a list to maintain.** The rebuild only ever
touches components that a `ComponentSpec.build` produced for a type the overlay names. Everything a
*system* attached at runtime is not spec-built, is not named by any `ComponentData`, and therefore
survives by construction:

- `TriggerFiredComponent` — a spent `once:` trigger stays spent. Having fired is a fact about the
  playthrough, not about the state; a chest that re-arms itself because its picture changed is the
  bug this rule prevents.
- `PlacementIdComponent`, `TileTransformComponent` — identity and place, see above.
- `EntityStatesComponent` — the resolver's own bookkeeping; rebuilding it would lose
  `activeStateId` and re-resolve forever.
- `DepthSortComponent` — recomputed in place, never replaced (see below).
- `StatsRuntimeComponent`, `InvulnerableComponent`, combat timers, `ActionRunComponent` — live
  progress.

`EventActionsComponent` is the one exception that proves the rule: it *is* spec-built (`actions`),
so it is replaced, which is exactly what the landed behaviour does today.

**Reverting rebuilds from the definition, not from a snapshot.** When no state matches,
`prevComponents → base.components`. `EntityStatesComponent` therefore carries the resolved
definition's `baseComponents: readonly ComponentData[]`, and its narrower `baseActions` field is
**removed in the same commit** (the workspace's anti-parallel-state rule: two representations of
"what this thing is without a state" is one too many).

## Depth and the foot

K5's rule is that a sorted thing's z follows the bottom edge of its **picture**. A `visual` overlay
can change the picture's height — a closed chest is one tile, an open door is two — so the rebuild
re-runs `applyActorDepth(actor, plane, map, elevation, footOffset)` with the foot derived
from the graphic now in use rather than from the actor's tile-sized box. `DepthSortComponent.footOffset`
becomes writable for this; it is the only field the rebuild mutates on a survivor.

Two cases fall out of calling that one function rather than writing z by hand:

- A state that changes `depth` from `sorted` to `in-front` (or back) gets `DepthSortComponent` added
  or removed by `applyActorDepth`, which already owns that decision.
- On a layer below the hero a tall thing hides them only while it blocks the way, so a `collision` overlay
  re-runs it too: an open gate is walked over.
- A standing thing's z is written once by the rebuild; a moving thing's is re-written by
  `DepthSortSystem` on its next tick anyway.

## Where in the frame the rebuild happens

`StateSystem` claims `SystemPriority.Highest` and is registered in `core`'s runtime list **before**
`CollisionRegionSystem`, so within one frame the order is: resolve states → rebuild → region mask →
motion → collision → … → `DepthSortSystem` (`Lowest`).

That puts a collider change *before* the collision system of the same frame reads it, which is the
whole reason for the position: a door that became solid after collision ran would leave the hero
standing inside it for a frame, and a door that stopped being solid after it ran would block a step
the player already took.

The cost is **one frame of latency**: a `set-flag` action runs in `EventActionSystem` mid-frame, so
`StateSystem` sees it at the top of the next frame and the new picture appears 16 ms later. Accepted,
deliberately. Rejected: `Lowest` priority for same-frame visuals — it buys an invisible 16 ms and
pays with a frame of wrong collision.

## V1's colliders, and the grid fold

V1 builds a collider per solid placement at run start and drops it at stop. With that shape, a
`collision` overlay is simply the rebuild above: remove the collider component, or add it.

V1 may instead fold one-tile solids into the tile map's solid grid if the 2,000-collider bench fails.
A fold and a toggling state do not mix freely, because a tile can be solid for two reasons at once —
its own sprite and a thing standing on it — and clearing the thing's contribution with
`tile.solid = false` would open a hole in a wall the tileset put there.

**The rule: fold only placements whose definition declares no state that overlays `collision`.** That
is a static property of the definition, known at run start, and it keeps the fold a one-way
optimisation of static geometry. A door that opens keeps its own collider and pays for it; there is
one of it, not two thousand.

Rejected: a reference-counted per-tile mask of thing-contributed solidity, mirroring
`tileCollisionOf`'s union. It works and it is the fallback if a project ever has thousands of
*state-bearing* solids, but it puts a second mutable solidity source next to the tilemap's own for a
case nobody has.

## A gate on a painted wall

A person paints a row of trees and puts a gate on one of them. That tree is still painted there when the
gate opens. So a thing that blocks and that one of its states opens (`opensTheWay`, `entity/opens-the-way.ts`:
gates and locked doors, nobody who walks) is a way through:

- **Open, its tile is free**, on every plane, whatever is painted on it. `SolidThingSystem` tells the map
  (`MapResource.setGate`), and `refsToTouch` then finds nothing to touch in that cell, so a later paint or a
  swimmer's water cannot close it. Shut, gone or after the run the tile is again what is painted. Something else
  that stands in the open gate still blocks. Everybody else gives the tile back as it was: a person who steps off
  a wall, a crate that is taken away.
- **What is in the way there is not drawn** during a run, open or shut (`services/gate-picture.ts`), so only the
  gate changes when it opens. That is a blocking tile one sees the ground around, a tree or a rock. A tile without a
  hole stays: it is the wall of a house around its door, and nobody can say what would be there instead.
- **Above and below.** The crown of a tree that stands in the gate goes with its trunk, one column wide: of a
  broader tree the other half stays, and is still a wall. The tip of the tree below goes where it reaches over the
  gate, or it would hide the gate and whoever stands in it; that tree stays.
- **The editor draws everything**, so nobody wonders where a painted tree went.

The Checkup names a gate or door nobody gets to or through (`walledIn` in the maker): walls on all four sides, a
hidden door that lies on a wall, a gate with a wall behind it (a hint only). It looks at the tiles right beside it;
whether the hero gets that far is not asked.

## Map change, and what gets saved

**Nothing extra gets saved.** A state is derived from flags, every time, everywhere. There is no
"current state" field in the save record, on the placement or in the map file — the only persisted
thing is the flag value `FlagSystem` already writes (`save-record.md`).

A map change rebuilds the scene from data, so the question is only *when* the overlay is applied on
the new scene. Applying it on the first update would show one frame of the closed chest. So the
**spawn path resolves the state itself**: `buildPlacementEntity` resolves the active state against
the scene's save record and builds the already-overlaid composition, with no rebuild at all. A thing
is never spawned looking wrong.

That requires two things the current build does not do, both in V2's scope:

1. **The record exists before the spawn pass.** `MapScene` seeds `GameSaveStateComponent` from
   `MapSceneOptions.saveRecord ?? initialSaveRecord(flags)` at construction, i.e. before any system
   initialises. `FlagSystem`'s lazy creation stays as the fallback for a scene built without one.
2. **The record crosses a map switch — always, not on request.** It is per-scene today, so a flag
   set before a teleport is lost and a door opened on one map is shut when you come back. The
   playthrough's record therefore belongs to the *run*, not to the scene: `loadMap` carries it onto
   the new scene unconditionally, the way a save file would. Without that, "survives a map change"
   is not a spec that could be written at all, which is how the gap surfaced.

Rejected: a `keepSaveRecord` opt-in on `MapLoadOptions`, symmetrical with `keepRuntimeMode`. The
symmetry is false — a mode is a property of the editor session, a record is the playthrough itself,
and every caller that would have to remember the flag is a caller whose game forgets what the
player did. An opt-out of memory is not a feature anyone asked for.

**The record is reset where a playthrough begins, not where a map changes.** That is one internal
path, `Engine.newGame()` / `Engine.restart()`, which `win.restart` and `win.play-from-start` call; `Engine.loadSave()` seeds
the same slot with a loaded record instead of an empty one. Nothing else replaces it.

Neither adds a field to `GameSaveRecord`: a run's record is still runtime state that no file holds
until M8.

## Peers

Nothing new on the wire. The host owns `world`, and the save record crosses when it changes
(`collaboration-and-multiplayer.md`); every peer then resolves its own entities with the
pure `evaluateCondition` against the same values and the same project-level `states[]`, so the
rebuild is **derived, not replicated**. Two peers cannot disagree unless their flag values disagree,
which is the host's problem and already has an answer.

The rebuild is therefore not a `Command` and not a project op — the same call `combat-action` made
for drops and respawns: playing a game is not editing it, so none of this reaches the undo stack.

## The version skip

`StateSystem` resolves every entity every tick on purpose: it covers things spawned after a flag was
set, needs no ordering agreement with `FlagSystem`, and cannot miss an event. That stays. What it
must not do is *work* every tick — today it builds one resolved flag view per state-bearing entity
per frame, which is an allocation proportional to the map.

So: a **revision counter**, bumped on every accepted write but a step.

- `RunRecord.revision: number` (read through `GameSaveStateComponent`) — a runtime field beside `record`, not part of it, so
  nothing new is serialised. How many play (`playing`) lies beside the record as well and moves it, too.
- `EntityStatesComponent.seenRevision: number`, starting at `-1`.
- The tick loop skips any entity whose `seenRevision` equals the store's `revision`, and the skip
  replaces `resolvedOnce` (a fresh entity has never seen any revision, so its first tick resolves
  even when it resolves to base — which is what `resolvedOnce` existed for).

A steady frame then reads one number, compares one number per state-bearing entity, and allocates
nothing. A flag change costs one resolve per state-bearing entity and one rebuild per entity whose
resolved state actually changed — normally one.

**Nobody bumps the counter by hand.** A counter that every future writer must remember to raise is a
counter that will one day not be raised, and the failure is silent: a condition simply stops
updating. So the component exposes **one mutation path** and the field is private to it —
`store.commit(record => …)` (equivalently a `markChanged()` that each writer's one write site goes
through), which applies the change, compares, and raises `revision` only when something actually
differs. `FlagSystem` becomes a caller rather than a bumper; it keeps its early-out for an
unchanged value, which now costs nothing at the one place that decides it. M5's bag and gold have a
single writer too (`InventorySystem`, the reader of `INVENTORY_CHANGED`), and it uses the same
helper — which is what makes `has-item` conditions live the day the bag ships, with no second place
to remember.

**One write does not count: a step.** `store.placePlayer(playerId, place)` puts the tile and the facing of a
hero into the record and leaves `revision` alone, because no condition reads them and they change several
times a second. Another map, or a player who is new, counts like any other change. A minute of walking through
the forest of "Runaway Harvest" raised the revision 245 times before and does not raise it now. Whoever
wants to know where a hero stands hears `PLAYER_TILE_CHANGED`; a condition on the place would have to
hear it as well.

This is checkable rather than merely intended: a spec reflects over the record, mutates each
sub-bag, and fails if `revision` did not move (spec 11 below). A writer that reaches around the
helper fails the suite instead of producing a stale door.

Rejected: an event-driven `StateSystem` subscribed to `FLAG_SET`. It needs an ordering agreement with
`FlagSystem`, misses entities spawned later, and has no answer for a condition over something that is
not an event.

## The specs

`systems/state.system.spec.ts` plus `entity/state-overlay.spec.ts`:

1. **Applies** — a chest whose `open` state overlays `visual` carries the open sprite's
   `SpriteRefComponent` and a rebuilt graphic in the frame after the flag flips.
2. **Reverts** — the flag back to `false` restores the base sprite and the base collider exactly,
   with no residue from the overlay.
3. **Survives a map change** — teleport away and back with no option asked for: the chest is
   *already* open when it is built, asserted before the first update runs.
4. **Companions survive** — a `once:` trigger that fired keeps `TriggerFiredComponent` across a state
   change, and the entity keeps its `Entity.id` and its `EntityStatesComponent` instance.
5. **A door stops blocking** — `collision` with `blocking: false` in the `open` state removes
   `CollisionComponent`; the base state has it back. Both directions in one run.
6. **Depth stays right** — a taller open sprite keeps its foot at the bottom of the picture, and a
   state switching `depth` to `in-front` drops `DepthSortComponent`.
7. **The version skip** — N ticks with no flag change perform zero resolutions; a thing spawned after
   a flag was set still resolves on its first tick.
8. **One flag, two chests** — a thing-scoped flag rebuilds only the placement that was touched
   (extends the landed two-chest spec to the picture).
9. **The editor shows the base** — gated on `isWorldAlive`; stopping the run builds every
   thing anew in its base state (`MapScene.rebuildThings`).
10. **Validation** — a `visual` / `collision` overlay no longer warns; an overlay of a type still
    outside the allow-list still does.
11. **Every write bumps the revision** — the guard for the counter: walk the record's sub-bags
    (`world.flags`, `world.things`, `world.removedThings`, and each `players[id]` the day a player
    field feeds a condition; the tile and the facing do not), mutate each through the store's one helper, and fail if `revision` did
    not move. A new sub-bag that no writer routes through the helper fails here rather than in a
    door that silently stops opening.
12. **A restart forgets** — `Engine.newGame()` puts the chest back to closed on the next
    build; a map change in between does not.

## Nobody is caught

A gate that a switch opens also shuts, and somebody may stand in it. What would **begin** to block
the way (`blocking` false → true) stays as it is until its tile is free: `StateSystem` leaves
`seenRevision` unset, so the thing is asked again in every frame, and only then. The whole state
waits, picture and actions too, so what is seen is what is so.

- On the tile (`services/stands-on-tile.ts`): a hero with one foot, everybody else who walks (a
  friend, an enemy, a walker) by their tile. One who only touches the gate does not count, nor
  does a thing.
- A hero who **arrives** in something shut that has a state without `blocking` finds that state:
  saved while the gate waited, sent there by a door, or beginning there. A saved place in a gate
  is therefore a place (`isInGate` in `services/hero-start.ts`), one in a wall is not.
- Nothing about it is saved. The switch says "off" and the gate follows as soon as it can.

## Phase tracker

| # | Scope | Status |
|---|---|---|
| 1 | `actions` overlay — `StateSystem` swaps the live action list | **landed** |
| 2 | `visual` + `collision` overlays — the shared rebuild, companions preserved, depth recomputed | **landed** (V2) |
| 3 | `collision.blocking` field; the fold rule is moot while V1 holds tiles per entity (refcounted), so nothing folds | **landed** (V2) |
| 4 | One mutation path on the store (`revision` private to it), `seenRevision` on the entity, `resolvedOnce` removed | **landed** (V2) |
| 5 | Record seeded at scene construction and carried across every map switch within a run | **landed** (V2) |
| 6 | `chest` / `door` templates seeding `closed` / `open` states on a thing-scoped flag | **landed** (V3) |
| 7 | Overlays of further component types (`dialogue`, `teleport`, `trigger`, …) | planned, one decision per type |

## Where it is implemented

- **The merge** — `entity/data-access.ts` (`mergePlacementComponents`, unchanged and now shared).
- **The rebuild** — `entity/state-overlay.ts` (new), `entity/spawn-placement.ts` (spawn-time
  resolution), `services/actor-depth.ts` (the foot).
- **The resolver** — `systems/state.system.ts`, `components/entity-states.component.ts`
  (`baseComponents`, `seenRevision`).
- **The counter** — `components/game-save-state.component.ts` (the one mutation path, `revision`
  private to it), `systems/flag.system.ts` as its first caller.
- **The carry** — `scenes/map.scene.ts` (`MapSceneOptions.saveRecord`),
  `engine/project-loader.ts` (`loadMap` carries the record), `engine.ts` (`newGame` as the
  one reset).
- **The allow-list** — `entity/specs/collision.ts` (`blocking`), `entity/validate.ts`.
- **The templates** — `apps/maker-gjs/src/services/entity-templates.ts` (`chest`, `door`, and `lock`, the gate, whose `open` state also stops it blocking: `states` + the thing-scoped flag they name), `objects-controller.ts` (adds the template's flags to the project when a fresh entity is seeded).

## Related concepts

- [`object-system.md`](object-system.md#somebody-who-is-not-there) — whether a thing is there at all, which no state decides.
- [`game-systems.md`](game-systems.md) — the flag store, the conditional-state runtime and the reach
  table this round fills in.
- [`entity-and-appearance-model.md`](entity-and-appearance-model.md) — `EntityState`, the component
  registry and the override discipline the merge rule reuses.
- [`save-record.md`](save-record.md) — where a flag value lives and how `scope: 'thing'` resolves per
  placement.
- [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md) — who owns `world`, and why
  the overlay is derived rather than replicated.
- [`runtime-modes.md`](runtime-modes.md) — the `isWorldAlive` gate, and collision existing
  only during a run.

## Open questions

- **A state that wants a different collider *shape***. `collision` is presence-plus-`blocking`
  today; a half-tile shape per state would want the `ColliderShape` vocabulary the tileset already
  has. Nothing here forecloses it, nothing asks for it.
- **Animated transitions.** A chest that *opens* rather than snapping to the open frame needs a
  one-shot animation between two states, which is a third thing beside "base" and "overlay".
  Deferred until the appearance layer has animation playback at all.
