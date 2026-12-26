/**
 * Regression tests for the tile-editor system's collab-broadcast
 * contract.
 *
 * The system's `dispatchCommand` routes every paint / erase through
 * the shared `executeCommandOnScene` helper (apply + undo-stack push
 * + `EngineEvent.COMMAND_EXECUTED` emit) so the collab layer's
 * `SessionController` can relay the operation to peers.
 *
 * 2026-06-01 hand-test: an earlier INLINE copy of that body in this
 * system dropped the COMMAND_EXECUTED emit — a host that hosted a
 * session + painted tiles sent zero `op` frames on the WebRTC data
 * channel (only awareness frames); the joiner saw the initial
 * snapshot but no live edits. These tests pin the emit contract.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Entity, EventEmitter, type Scene, TileMap, Vector } from 'excalibur'

import type { Command, ObjectPlacementPayload } from '../commands/index.ts'
import { ActiveLayerComponent } from '../components/active-layer.component.ts'
import { ActiveObjectComponent } from '../components/active-object.component.ts'
import { ActiveToolComponent } from '../components/active-tool.component.ts'
import { EditorModeComponent } from '../components/editor-mode.component.ts'
import { MapEditorComponent } from '../components/map-editor.component.ts'
import { PendingArrivalPickComponent } from '../components/pending-arrival-pick.component.ts'
import { PendingPlacementMoveComponent } from '../components/pending-placement-move.component.ts'
import { PendingStopsComponent } from '../components/pending-stops.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SelectedPlacementsComponent } from '../components/selection.component.ts'
import { TileMapPlaneComponent } from '../components/tilemap-plane.component.ts'
import { EditOperations } from '../engine/edit-operations.ts'
import type { EditorSession } from '../engine/editor-session.ts'
import type { LayerOperations } from '../engine/layer-operations.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { tileAtWorld, type TileHit, tileHitAt } from '../services/tile-hit.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { TileToolHands } from './tile-tools.ts'
import { TileEditorSystem } from './tile-editor.system.ts'

/**
 * Minimal duck-typed scene sufficient for `SessionState`. We only
 * need an iterable `entities` collection plus a synchronous `add`
 * that pushes onto it — SessionState reads the singleton entity by
 * iterating + filtering by name. A full `new Scene()` from
 * Excalibur would require an engine context the test doesn't need.
 */
function makeFakeScene(): Scene {
  const entities: Entity[] = []
  return {
    entities,
    add(entity: Entity) {
      entities.push(entity)
    },
  } as unknown as Scene
}

function makeFakePaintCommand(): Command {
  return {
    kind: 'tile.paint',
    label: 'paint',
    payload: { tileMapId: 't', layerId: 'l', col: 1, row: 2, tile: 5 } as unknown,
    // No-op apply/revert — dispatchCommand only needs the call to
    // not throw; the actual paint side-effect is exercised by
    // `commands/paint-tile.command.spec.ts`, not by this
    // regression test.
    apply: () => {},
    revert: () => {},
  } as unknown as Command
}

export default async () => {
  await describe('TileEditorSystem.dispatchCommand — collab broadcast', async () => {
    await it('emits COMMAND_EXECUTED so SessionController can relay the paint to peers', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const broadcast: Command[] = []
      events.on(EngineEvent.COMMAND_EXECUTED, ({ command }) => broadcast.push(command))

      const system = new TileEditorSystem(events)
      // Inject scene directly — initialize() needs a real engine
      // + pointer wiring we don't care about for this contract test.
      ;(system as unknown as { scene: Scene }).scene = makeFakeScene()

      const cmd = makeFakePaintCommand()
      ;(system as unknown as { dispatchCommand(c: Command): void }).dispatchCommand(cmd)

      expect(broadcast.length).toBe(1)
      expect(broadcast[0]).toBe(cmd)
    })

    await it('does not emit when the system has no active scene (defensive no-op)', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const broadcast: Command[] = []
      events.on(EngineEvent.COMMAND_EXECUTED, ({ command }) => broadcast.push(command))

      const system = new TileEditorSystem(events)
      // No scene assigned → dispatchCommand returns early.
      ;(system as unknown as { dispatchCommand(c: Command): void }).dispatchCommand(makeFakePaintCommand())

      expect(broadcast.length).toBe(0)
    })

    await it('emits exactly once per dispatch (not once per undo-stack branch)', async () => {
      // The two branches of dispatchCommand ("first command" vs
      // "stack already exists") run after the apply but before the
      // emit. Verify both branches end with exactly one emit.
      const events = new EventEmitter<EngineEventMap>()
      const broadcast: Command[] = []
      events.on(EngineEvent.COMMAND_EXECUTED, ({ command }) => broadcast.push(command))

      const system = new TileEditorSystem(events)
      ;(system as unknown as { scene: Scene }).scene = makeFakeScene()

      ;(system as unknown as { dispatchCommand(c: Command): void }).dispatchCommand(makeFakePaintCommand())
      ;(system as unknown as { dispatchCommand(c: Command): void }).dispatchCommand(makeFakePaintCommand())

      expect(broadcast.length).toBe(2)
    })
  })

  await describe('TileEditorSystem.isEditingLive — the mode gate', async () => {
    /**
     * Every pointer path checks this before it resolves a tile, so a
     * Test run cannot paint. It used to paint: the markers are mutually
     * exclusive (`applyRuntimeMode`), yet nothing in this system looked
     * at them, and a click meant to focus the keyboard-driven hero
     * dropped a tile — undoable and broadcast to peers.
     */
    const gateOf = (system: TileEditorSystem) => (system as unknown as { isEditingLive(): boolean }).isEditingLive()

    function systemOn(scene: Scene | null): TileEditorSystem {
      const system = new TileEditorSystem(new EventEmitter<EngineEventMap>())
      ;(system as unknown as { scene: Scene | null }).scene = scene
      return system
    }

    await it('opens the tools in the editor', async () => {
      const scene = makeFakeScene()
      SessionState.set(scene, new EditorModeComponent())
      expect(gateOf(systemOn(scene))).toBe(true)
    })

    await it('shuts them during a Test run', async () => {
      const scene = makeFakeScene()
      SessionState.set(scene, new RuntimeModeComponent())
      expect(gateOf(systemOn(scene))).toBe(false)
    })

    await it('keeps them open in a Live Run, where both markers are present', async () => {
      // The edit-while-playing promise: paint while the hero walks. No entry
      // point offers it yet, so this pins the gate's behaviour for the
      // one that will rather than leaving it to be rediscovered.
      const scene = makeFakeScene()
      SessionState.set(scene, new EditorModeComponent())
      SessionState.set(scene, new RuntimeModeComponent())
      expect(gateOf(systemOn(scene))).toBe(true)
    })

    await it('shuts them when there is no scene at all', async () => {
      expect(gateOf(systemOn(null))).toBe(false)
    })
  })

  await describe('tileAtWorld — bounds authority', async () => {
    /** A map whose tilemap is 8×8 tiles, whatever its data says. */
    const sceneWith = (mapData?: { columns: number; rows: number }) => {
      const tileMap = new TileMap({ tileWidth: 16, tileHeight: 16, columns: 8, rows: 8 })
      const mapResource = { mapData, getTileMapForPlane: () => tileMap }
      return { mapResource, entities: [] } as unknown as MapScene
    }

    /**
     * The two never differ in practice: `buildPlaneTileMaps` copies `columns`/`rows`,
     * pinned by `resource/bounds-derivation.spec.ts`. It is the only way to see
     * WHICH source the pointer path trusts.
     */
    await it('bounds-checks the pointer path against the PERSISTED map extent', async () => {
      const scene = sceneWith({ columns: 4, rows: 4 })
      expect(tileAtWorld(scene, new Vector(24, 24))).toStrictEqual({ x: 1, y: 1 })
      expect(tileAtWorld(scene, new Vector(88, 24))).toBe(null)
    })

    await it('falls back to the tilemap when the scene carries no map data', async () => {
      const scene = sceneWith()
      expect(tileAtWorld(scene, new Vector(88, 24))).toStrictEqual({ x: 5, y: 1 })
      expect(tileAtWorld(scene, new Vector(200, 24))).toBe(null)
    })
  })

  await describe('object stamp — pointer path vs programmatic path', async () => {
    /**
     * The two object-stamp paths are the pair the round-2 audit flagged:
     * `TileTools.tap` (a click) and
     * `EditOperations.placeObject` (D-Bus/MCP). They build the same
     * command from the same tile, and they used to bounds-check against
     * different sources — agreeing only by coincidence. This drives BOTH
     * against one scene and compares the placements they produce, so a
     * divergence in either half fails here.
     */
    const LAYER = 'ground-layer'

    function makeScene(): MapScene {
      const tileMap = new TileMap({ tileWidth: 16, tileHeight: 16, columns: 4, rows: 4 })
      tileMap.addComponent(new TileMapPlaneComponent('ground'))
      tileMap.addComponent(new MapEditorComponent())
      const mapResource = {
        mapData: {
          id: 'm1',
          columns: 4,
          rows: 4,
          layers: [{ id: LAYER, name: 'Ground', visible: true, plane: 'ground' }],
          objectPlacements: [],
        },
        getFirstLayerId: () => LAYER,
        getTileMapForPlane: () => tileMap,
        // biome-ignore lint/suspicious/noExplicitAny: stub mirrors only what both paths read
      } as any as MapResource
      // `Scene.entities` is a prototype getter over
      // `world.entityManager.entities`, so `SessionState`'s singleton
      // lookup works as long as `add` pushes into that same array.
      const entities: Entity[] = [tileMap]
      const scene = Object.create(MapScene.prototype) as MapScene
      Object.assign(scene, {
        mapResource,
        entityLibrary: [{ id: 'npc', name: 'NPC', components: [] }],
        add(entity: Entity) {
          entities.push(entity)
        },
        world: { entityManager: { entities } },
      })
      // Arm the object brush the pointer stamp reads.
      SessionState.set(scene, new ActiveObjectComponent('npc'))
      return scene
    }

    function stampViaPointer(
      scene: MapScene,
      tileX: number,
      tileY: number,
      selected?: (picked: { placementId: string | null; quiet: boolean }) => void,
    ): ObjectPlacementPayload['placement'] | null {
      const events = new EventEmitter<EngineEventMap>()
      events.on(EngineEvent.PLACEMENT_SELECTED, ({ placementId, quiet }) => selected?.({ placementId, quiet }))
      const dispatched: Command[] = []
      SessionState.set(scene, new ActiveToolComponent('object'))
      const system = new TileEditorSystem(events) as unknown as {
        scene: Scene
        tools: { hands: TileToolHands }
        applyClick(hit: TileHit | null): void
      }
      system.scene = scene
      system.tools.hands.execute = (_scene, command) => void dispatched.push(command)
      system.applyClick(tileHitAt(scene, { x: tileX, y: tileY }))
      const payload = dispatched[0]?.payload as ObjectPlacementPayload | undefined
      return payload?.placement ?? null
    }

    function stampProgrammatically(
      scene: MapScene,
      tileX: number,
      tileY: number,
    ): ObjectPlacementPayload['placement'] | null {
      const dispatched: Command[] = []
      const ops = new EditOperations({
        activeScene: () => scene,
        session: { activeLayer: LAYER, activeTile: null } as unknown as EditorSession,
        layers: { isLocked: () => false } as unknown as LayerOperations,
        assistant: { isPaused: () => false, isActive: () => false, flashTile: () => {} },
        events: new EventEmitter<EngineEventMap>(),
        execute: (command) => {
          dispatched.push(command)
        },
      })
      ops.placeObject({ defId: 'npc', layerId: null, tileX, tileY })
      const payload = dispatched[0]?.payload as ObjectPlacementPayload | undefined
      return payload?.placement ?? null
    }

    await it('both paths move the start of a map instead of placing a second one', async () => {
      const withStart = () => {
        const scene = makeScene()
        const start = { id: 'npc', name: 'Start', components: [{ type: 'spawn-point' }] }
        Object.assign(scene, { entityLibrary: [start] })
        const first = { id: 'first', layerId: LAYER, tileX: 0, tileY: 0, defId: 'npc' }
        Object.assign(scene.mapResource.mapData as object, { objectPlacements: [first] })
        return scene
      }
      const moved = { id: 'first', layerId: LAYER, tileX: 2, tileY: 3, defId: 'npc' }
      expect(stampViaPointer(withStart(), 2, 3)).toStrictEqual(moved)
      expect(stampProgrammatically(withStart(), 2, 3)).toStrictEqual(moved)
    })

    await it('both paths stamp the same layer, tile and definition', async () => {
      const pointer = stampViaPointer(makeScene(), 2, 3)
      const programmatic = stampProgrammatically(makeScene(), 2, 3)

      // Both must actually have produced a placement — a null-vs-null
      // comparison would pass while proving nothing.
      expect(pointer).not.toBe(null)
      expect(programmatic).not.toBe(null)
      expect(pointer?.layerId).toBe(programmatic?.layerId)
      expect(pointer?.tileX).toBe(programmatic?.tileX)
      expect(pointer?.tileY).toBe(programmatic?.tileY)
      expect(pointer?.defId).toBe(programmatic?.defId)
    })

    await it('a placed thing is the selected one, without bringing its page forward', async () => {
      const scene = makeScene()
      const told: unknown[] = []
      const place = (x: number) => stampViaPointer(scene, x, 3, (picked) => told.push(picked))?.id
      const [first, second] = [place(1), place(2)]
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual([second])
      expect(told).toStrictEqual([
        { placementId: first, quiet: true },
        { placementId: second, quiet: true },
      ])
      // The brush stays in the hand: the next tap places one more.
      expect(SessionState.get(scene, ActiveObjectComponent)?.defId).toBe('npc')
    })

    await it('neither path accepts a tile outside the persisted 4×4 extent', async () => {
      // Pointer path: the click never resolves to tile coords at all.
      expect(tileAtWorld(makeScene(), new Vector(72, 8))).toBe(null)
      // Programmatic path: refused by the shared bounds predicate.
      expect(stampProgrammatically(makeScene(), 4, 0)).toBe(null)
    })
  })

  await describe('select tap — one-shot placement move', async () => {
    /**
     * The Selected page's "Move" arms a move by writing
     * `PendingPlacementMoveComponent`; the next select-tap is its
     * target. Two things must hold, and neither is observable from the
     * host side:
     *
     *  1. that tap must NOT also re-select whatever it landed on —
     *     otherwise moving an object onto an occupied tile silently
     *     swaps which object the inspector is editing;
     *  2. it must be ONE shot even when the host refuses the move, so
     *     disarming happens before the request, not after a successful
     *     move.
     */
    const LAYER = 'ground-layer'
    const MOVED = 'placement-moved'
    const OTHER = 'placement-other'

    function makeSelectScene(): MapScene {
      const entities: Entity[] = []
      const scene = Object.create(MapScene.prototype) as MapScene
      Object.assign(scene, {
        mapResource: {
          mapData: {
            id: 'm1',
            columns: 4,
            rows: 4,
            layers: [{ id: LAYER, name: 'Ground', visible: true, plane: 'ground' }],
            objectPlacements: [
              { id: MOVED, layerId: LAYER, tileX: 1, tileY: 1, defId: 'npc' },
              { id: OTHER, layerId: LAYER, tileX: 2, tileY: 2, defId: 'npc' },
            ],
          },
          // biome-ignore lint/suspicious/noExplicitAny: stub mirrors only what the select path reads
        } as any as MapResource,
        add(entity: Entity) {
          entities.push(entity)
        },
        world: { entityManager: { entities } },
      })
      return scene
    }

    /**
     * Through `applyClick`, where the tool is chosen — the only level at
     * which "a question goes before every tool" is observable.
     */
    function tapCanvas(scene: MapScene, events: EventEmitter<EngineEventMap>, tileX: number, tileY: number): void {
      const system = new TileEditorSystem(events)
      ;(system as unknown as { scene: Scene }).scene = scene as unknown as Scene
      ;(system as unknown as { applyClick(hit: unknown): void }).applyClick({
        coords: { x: tileX, y: tileY },
        tileMap: { id: 7 },
      })
    }

    await it('an armed tap requests the move and leaves the selection alone', async () => {
      const scene = makeSelectScene()
      SessionState.set(scene, new SelectedPlacementsComponent([MOVED]))
      SessionState.set(scene, new PendingPlacementMoveComponent(MOVED))
      const events = new EventEmitter<EngineEventMap>()
      const requested: { placementId: string; coords: { x: number; y: number } }[] = []
      const selected: unknown[] = []
      events.on(EngineEvent.PLACEMENT_MOVE_REQUESTED, (payload) => requested.push(payload))
      events.on(EngineEvent.PLACEMENT_SELECTED, (payload) => selected.push(payload))

      // Target tile is occupied by a DIFFERENT placement — the worst
      // case for a tap that falls through to the selection write.
      tapCanvas(scene, events, 2, 2)

      expect(requested).toHaveLength(1)
      expect(requested[0]?.placementId).toBe(MOVED)
      expect(requested[0]?.coords).toStrictEqual({ x: 2, y: 2 })
      expect(selected).toHaveLength(0)
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual([MOVED])
    })

    await it('arming is consumed by that one tap, even if the move is refused', async () => {
      const scene = makeSelectScene()
      SessionState.set(scene, new PendingPlacementMoveComponent(MOVED))
      const events = new EventEmitter<EngineEventMap>()
      const requested: unknown[] = []
      const selected: unknown[] = []
      events.on(EngineEvent.PLACEMENT_MOVE_REQUESTED, (payload) => requested.push(payload))
      events.on(EngineEvent.PLACEMENT_SELECTED, (payload) => selected.push(payload))

      // Nobody answers PLACEMENT_MOVE_REQUESTED here, which stands in
      // for a host whose guard chain refused the move.
      tapCanvas(scene, events, 3, 3)
      expect(SessionState.get(scene, PendingPlacementMoveComponent)).toBe(null)

      // The second tap must be an ordinary select again.
      tapCanvas(scene, events, 2, 2)
      expect(requested).toHaveLength(1)
      expect(selected).toHaveLength(1)
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual([OTHER])
    })

    await it('an unarmed tap selects as before', async () => {
      const scene = makeSelectScene()
      const events = new EventEmitter<EngineEventMap>()
      const requested: unknown[] = []
      events.on(EngineEvent.PLACEMENT_MOVE_REQUESTED, (payload) => requested.push(payload))

      tapCanvas(scene, events, 1, 1)

      expect(requested).toHaveLength(0)
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual([MOVED])
    })

    await it('a click with the pencil on a thing takes the thing and leaves the ground below it', async () => {
      const scene = makeSelectScene()
      SessionState.set(scene, new EditorModeComponent())
      SessionState.set(scene, new ActiveToolComponent('pencil'))
      const events = new EventEmitter<EngineEventMap>()
      const selected: unknown[] = []
      const painted: unknown[] = []
      events.on(EngineEvent.PLACEMENT_SELECTED, ({ placementId, quiet }) => selected.push([placementId, quiet]))
      const system = new TileEditorSystem(events)
      Object.assign(system, { scene, tools: { tap: (tool: string) => painted.push(tool) } })
      const tap = (x: number, y: number): void =>
        (system as unknown as { applyClick(hit: unknown): void }).applyClick({
          coords: { x, y },
          tileMap: { id: 7 },
          editor: new MapEditorComponent(),
        })

      tap(1, 1)
      expect(painted).toStrictEqual([])
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual([MOVED])

      // The next tile is about the ground again.
      tap(3, 3)
      expect(painted).toStrictEqual(['pencil'])
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual([])
      expect(selected).toStrictEqual([
        [MOVED, false],
        [null, true],
      ])
    })

    await it('the pencil paints below what nobody sees in the game, and a hold takes it', async () => {
      const scene = makeSelectScene()
      const seen = { type: 'visual', spriteSetId: 'tiles', spriteId: 3 }
      const things = scene.mapResource?.mapData?.objectPlacements ?? []
      things[0] = { ...things[0], defId: 'hidden-door' }
      Object.assign(scene, {
        entityLibrary: [
          { id: 'hidden-door', name: 'Hidden door', components: [{ type: 'trigger', on: 'walk-onto' }] },
          { id: 'npc', name: 'Tom', components: [seen] },
        ],
      })
      SessionState.set(scene, new EditorModeComponent())
      SessionState.set(scene, new ActiveToolComponent('pencil'))
      const events = new EventEmitter<EngineEventMap>()
      const painted: unknown[] = []
      const menus: unknown[] = []
      events.on(EngineEvent.PLACEMENT_CONTEXT_REQUESTED, ({ placementId }) => menus.push(placementId))
      const system = new TileEditorSystem(events)
      const tools = {
        tap: (_tool: string, { hit }: { hit: { coords: unknown } }) => painted.push(hit.coords),
        pick: () => painted.push('picked'),
      }
      Object.assign(system, { scene, tools })
      const hands = system as unknown as {
        applyClick(hit: unknown): void
        applyLongPress(hit: unknown, at: unknown): boolean
      }
      const at = (x: number, y: number) => ({ coords: { x, y }, tileMap: { id: 7 }, editor: new MapEditorComponent() })

      hands.applyClick(at(1, 1))
      expect(painted).toStrictEqual([{ x: 1, y: 1 }])
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds ?? []).toStrictEqual([])
      expect(hands.applyLongPress(at(1, 1), { x: 0, y: 0 })).toBe(false)
      expect(menus).toStrictEqual([MOVED])

      // Whoever is seen is meant, and holding still takes the tile below them.
      hands.applyClick(at(2, 2))
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual([OTHER])
      hands.applyLongPress(at(2, 2), { x: 0, y: 0 })
      expect(painted).toStrictEqual([{ x: 1, y: 1 }, 'picked'])

      SessionState.set(scene, new ActiveToolComponent('select'))
      hands.applyClick(at(1, 1))
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual([MOVED])
    })

    /**
     * Pick mode (§6.2 "Goes to", step 2): the host opened the target map
     * and armed `PendingArrivalPickComponent`, and the banner promises
     * "all tools replaced by one tap". Three things must hold:
     *
     *  1. the tap reaches NO tool — armed with Pencil it must not paint,
     *     which is the whole difference from the one-shot move (that one
     *     only ever displaces the select tool);
     *  2. it reports the question it answers: who asked is usually not on
     *     this map and therefore unreachable from the active scene;
     *  3. it is ONE tap even if the host writes nothing.
     */
    await it('a tap in pick mode answers the question instead of the tool', async () => {
      const scene = makeSelectScene()
      SessionState.set(scene, new ActiveToolComponent('pencil'))
      SessionState.set(scene, new ActiveLayerComponent(LAYER))
      SessionState.set(scene, new PendingArrivalPickComponent('ask-1'))
      const events = new EventEmitter<EngineEventMap>()
      const picks: EngineEventMap[EngineEvent.ARRIVAL_PICK_REQUESTED][] = []
      const executed: unknown[] = []
      const clicked: unknown[] = []
      events.on(EngineEvent.ARRIVAL_PICK_REQUESTED, (payload) => picks.push(payload))
      events.on(EngineEvent.COMMAND_EXECUTED, (payload) => executed.push(payload))
      events.on(EngineEvent.TILE_CLICKED, (payload) => clicked.push(payload))

      tapCanvas(scene, events, 2, 3)

      expect(picks).toHaveLength(1)
      expect(picks[0]?.askId).toBe('ask-1')
      expect(picks[0]?.targetMapId).toBe('m1')
      expect(picks[0]?.coords).toStrictEqual({ x: 2, y: 3 })
      // The armed Pencil tool never ran, and the tap is not even reported
      // as an ordinary tile click.
      expect(executed).toHaveLength(0)
      expect(clicked).toHaveLength(0)
      expect(SessionState.get(scene, PendingArrivalPickComponent)).toBe(null)
    })

    await it('pick mode is consumed by that one tap', async () => {
      const scene = makeSelectScene()
      SessionState.set(scene, new ActiveToolComponent('select'))
      SessionState.set(scene, new PendingArrivalPickComponent('ask-1'))
      const events = new EventEmitter<EngineEventMap>()
      const picks: unknown[] = []
      const selected: unknown[] = []
      events.on(EngineEvent.ARRIVAL_PICK_REQUESTED, (payload) => picks.push(payload))
      events.on(EngineEvent.PLACEMENT_SELECTED, (payload) => selected.push(payload))

      // Nobody answers the request here — stands in for a host that
      // refused the target.
      tapCanvas(scene, events, 0, 0)
      expect(selected).toHaveLength(0)

      // The second tap is an ordinary select again.
      tapCanvas(scene, events, 1, 1)
      expect(picks).toHaveLength(1)
      expect(selected).toHaveLength(1)
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual([MOVED])
    })

    /** A round has more than one stop, so this one stays armed, and no tool gets a tap or a drag meanwhile. */
    await it('while a round is drawn every tap asks for a stop, and a drag moves the map', async () => {
      const scene = makeSelectScene()
      SessionState.set(scene, new ActiveToolComponent('pencil'))
      SessionState.set(scene, new ActiveLayerComponent(LAYER))
      const events = new EventEmitter<EngineEventMap>()
      const system = new TileEditorSystem(events) as unknown as {
        scene: Scene
        currentDragIntent(source: string, at: object): string
      }
      system.scene = scene as unknown as Scene
      SessionState.set(scene, new EditorModeComponent())
      expect(system.currentDragIntent('mouse', { x: 0, y: 0 })).toBe('stroke')
      SessionState.set(scene, new PendingStopsComponent(MOVED))
      const asked: string[] = []
      const clicked: unknown[] = []
      events.on(EngineEvent.ROUND_STOP_REQUESTED, ({ placementId, coords }) =>
        asked.push(`${placementId} ${coords.x},${coords.y}`),
      )
      events.on(EngineEvent.TILE_CLICKED, (payload) => clicked.push(payload))

      tapCanvas(scene, events, 2, 3)
      tapCanvas(scene, events, 0, 0)

      expect(asked).toStrictEqual([`${MOVED} 2,3`, `${MOVED} 0,0`])
      expect(clicked).toHaveLength(0)
      expect(system.currentDragIntent('mouse', { x: 0, y: 0 })).toBe('pan')
    })
  })
}
