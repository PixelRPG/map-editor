/**
 * A round is drawn on the map with taps, in a played project: the real scene,
 * its tap handling, the command history and the overlay.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, type Entity, EventEmitter } from 'excalibur'
import { BUILT_IN_COMMANDS, type Command } from '../commands/index.ts'
import { EraseTileCommand } from '../commands/paint-tile.command.ts'
import { ActiveToolComponent, NpcRouteComponent, PlacementIdComponent } from '../components/index.ts'
import { roundStops } from '../entity/round.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import { TileEditorSystem } from '../systems/tile-editor.system.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EditOperations } from './edit-operations.ts'
import type { EditorSession } from './editor-session.ts'
import type { LayerOperations } from './layer-operations.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const PERSON = { type: 'npc-route', behavior: 'route' }
const ENEMY = { type: 'hostile', behaviour: 'patrol', aggroTiles: 0, contactDamage: 0, respawn: true }
const stop = (tileX: number, tileY: number) => ({ tileX, tileY })

interface Setup {
  walks?: Record<string, unknown>
  walls?: readonly (readonly [number, number])[]
  locked?: boolean
}

/** A field of 12 × 12 with `ann` on (2, 2), selected, and her round being drawn. */
async function draw({ walks = PERSON, walls = [], locked = false }: Setup = {}) {
  const game = await open((maps) => {
    Object.assign(maps.room, { columns: 12, rows: 12 })
    maps.room.layers[0].sprites = walls.map(([x, y]) => ({ x, y, spriteSetId: 'tiles', spriteId: 0 }))
  })
  const { engine, scene } = game
  const inner = engine as unknown as {
    session: EditorSession
    history: { execute(command: Command, origin?: string): void }
  }
  /** Gives the map its tiles, which came after it was built, and makes the walls of them. */
  const solidify = () => {
    const { mapResource } = scene()
    const tiles = { data: { id: 'tiles', sprites: [{ id: 0, solid: true }] }, sprites: {}, animations: {} }
    mapResource.getAllSpriteSetResources().set('tiles', tiles as never)
    mapResource.refreshTileSolidsForSpriteSet('tiles')
  }
  Object.assign(engine, {
    edits: new EditOperations({
      activeScene: scene,
      session: inner.session,
      layers: { isLocked: () => locked } as unknown as LayerOperations,
      assistant: { isPaused: () => false, isActive: () => false, flashTile: () => {} },
      events: new EventEmitter<EngineEventMap>(),
      execute: (command, origin) => inner.history.execute(command, origin),
    }),
  })
  applyEntityUpsert(game.data, {
    id: 'ann',
    name: 'Ann',
    components: [{ type: 'movement', tilesPerSec: 4 }, walks],
  } as unknown as EntityDefinition)
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: true } })
  game.maps.room.objectPlacements = [{ ...place('ann', 2), tileY: 2 }]
  await engine.loadMap('room')
  solidify()
  engine.setSelectedPlacements(['ann'])
  engine.armRoundStops('ann')
  // What the host does.
  const answers: boolean[] = []
  engine.events.on(EngineEvent.ROUND_STOP_REQUESTED, ({ placementId, coords }) =>
    answers.push(engine.tapRoundStop(placementId, coords.x, coords.y)),
  )
  const placement = (id = 'ann') => game.maps.room.objectPlacements?.find((p) => p.id === id)
  const stops = (id = 'ann') => {
    const at = placement(id)
    const def = at && resolvePlacementDefinition(at, scene().entityLibrary)
    return def ? roundStops(def.components).map(({ tileX, tileY }) => `${tileX},${tileY}`) : null
  }
  return {
    ...game,
    answers,
    placement,
    stops,
    ann: () =>
      game.entities().find((e: Entity) => e.get(PlacementIdComponent)?.id === 'ann' && e.isActive) as Actor | undefined,
    tap(...tiles: [number, number][]) {
      const system = scene().world.systemManager.get(TileEditorSystem) as unknown as { applyClick(hit: unknown): void }
      for (const [x, y] of tiles) system.applyClick({ coords: { x, y }, tileMap: { id: 1 } })
    },
    /** The drawn pieces of one kind, by the stop they belong to. */
    drawn: (kind: 'dot' | 'leg' | 'miss') => {
      scene()
        .world.systemManager.systems.find((s) => s.constructor.name === 'RouteOverlaySystem')
        ?.onUpdate(16)
      const names = game.entities().filter((e) => e.isActive && e.name.startsWith(`route-${kind}:ann:`))
      return [...new Set(names.map((e) => e.name.split(':')[2]))].sort().join()
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('drawing a round', async () => {
    await it('sets a stop with each tap, whatever tool is armed, and shows it at once', async () => {
      const game = await draw()
      SessionState.set(game.scene(), new ActiveToolComponent('pencil'))
      const steps: string[] = []
      for (const tile of [
        [5, 2],
        [5, 5],
        [2, 5],
      ] as [number, number][]) {
        game.tap(tile)
        steps.push(`${game.drawn('dot')} ${game.drawn('leg')}`)
      }
      expect(game.stops()).toStrictEqual(['5,2', '5,5', '2,5'])
      expect(steps).toStrictEqual(['0 ', '0,1 0', '0,1,2 0,1,2'])
      expect(game.engine.getSelectedPlacements()).toStrictEqual(['ann'])
    })

    await it('takes a stop away with a tap on it, and moves it with one more', async () => {
      const game = await draw()
      game.tap([5, 2], [5, 5], [2, 5], [5, 5])
      expect(game.stops()).toStrictEqual(['5,2', '2,5'])
      game.tap([7, 7])
      expect(game.stops()).toStrictEqual(['5,2', '7,7', '2,5'])
    })

    await it('writes the stops of an enemy too, and draws them', async () => {
      const game = await draw({ walks: ENEMY })
      game.tap([5, 2], [5, 5])
      expect(game.stops()).toStrictEqual(['5,2', '5,5'])
      expect(game.drawn('dot')).toBe('0,1')
      expect(game.placement()?.overrides?.components?.map((c) => c.type)).toStrictEqual(['npc-route'])
    })

    await it('ends with the drawing: the next tap is the tool’s again', async () => {
      const game = await draw()
      game.tap([5, 2])
      game.engine.armRoundStops(null)
      game.tap([6, 6])
      expect(game.stops()).toStrictEqual(['5,2'])
      expect(game.engine.getSelectedPlacements()).toStrictEqual([])
    })

    await it('takes off a waiting move', async () => {
      const game = await draw()
      game.engine.armRoundStops(null)
      game.engine.armPlacementMove('ann')
      game.engine.armRoundStops('ann')
      expect(game.engine.getPendingPlacementMove()).toBe(null)
    })
  })

  await describe('the stops belong to the one on the map', async () => {
    await it('leaves the kind alone, and takes over the stops it carries with the first tap', async () => {
      const game = await draw({ walks: { ...PERSON, facing: 'left', waypoints: [stop(4, 2)] } })
      expect(game.stops()).toStrictEqual(['4,2'])
      game.tap([5, 5])
      expect(game.stops()).toStrictEqual(['4,2', '5,5'])
      const kind = game.data.entityLibrary?.find(({ id }) => id === 'ann')
      expect(roundStops(kind?.components ?? [])).toStrictEqual([stop(4, 2)])
      expect(game.placement()?.overrides?.components?.[0].facing).toBe('left')
      game.tap([5, 5])
      expect(game.placement()?.overrides).toBeUndefined()
    })

    await it('stays without stops when the last one of its kind is taken away', async () => {
      const game = await draw({ walks: { ...PERSON, waypoints: [stop(4, 2)] } })
      game.tap([4, 2])
      expect(game.stops()).toStrictEqual([])
      expect(game.placement()?.overrides?.components?.[0].waypoints).toStrictEqual([])
    })

    await it('walks the same round as a copy, and as somebody who was moved', async () => {
      const game = await draw()
      game.tap([5, 2], [5, 5])
      const copy = game.engine.duplicatePlacement('ann') ?? ''
      expect(game.stops(copy)).toStrictEqual(['5,2', '5,5'])
      game.engine.movePlacement('ann', 9, 9)
      expect(game.stops()).toStrictEqual(['5,2', '5,5'])
    })

    await it('drops stops that are off the map, with the next tap', async () => {
      const game = await draw({ walks: { ...PERSON, waypoints: [stop(4, 2), stop(40, 2)] } })
      expect(game.drawn('miss')).toBe('1')
      game.tap([5, 5])
      expect(game.stops()).toStrictEqual(['4,2', '5,5'])
    })
  })

  await describe('drawing a round with others', async () => {
    await it('is one undo step per tap, and stays the drawing', async () => {
      const game = await draw()
      game.tap([5, 2], [5, 5])
      game.engine.undo()
      expect(game.stops()).toStrictEqual(['5,2'])
      expect(game.drawn('dot')).toBe('0')
      game.tap([7, 7])
      expect(game.stops()).toStrictEqual(['5,2', '7,7'])
      game.engine.undo()
      game.engine.undo()
      expect(game.stops()).toStrictEqual([])
      game.engine.redo()
      expect(game.stops()).toStrictEqual(['5,2'])
    })

    await it('reaches a peer tap by tap', async () => {
      const [here, there] = [await draw(), await draw()]
      // As it goes over the wire: kind and payload, nothing else.
      here.engine.events.on(EngineEvent.COMMAND_EXECUTED, ({ command }) => {
        const { kind, payload } = JSON.parse(JSON.stringify(command))
        there.engine.applyRemote({ command: BUILT_IN_COMMANDS[kind](payload), direction: 'apply' })
      })
      here.tap([5, 2])
      expect(there.stops()).toStrictEqual(['5,2'])
      expect(there.drawn('dot')).toBe('0')
      here.tap([5, 5], [5, 2])
      expect(there.stops()).toStrictEqual(['5,5'])
    })

    await it('does nothing for somebody who was taken off the map meanwhile, nor on a locked layer', async () => {
      const game = await draw()
      game.tap([5, 2])
      game.engine.removeObject('ann')
      game.tap([5, 5])
      expect([game.stops(), game.ann()]).toStrictEqual([null, undefined])
      const locked = await draw({ locked: true })
      locked.tap([5, 2])
      expect(locked.stops()).toStrictEqual([])
      expect([...game.answers, ...locked.answers]).toStrictEqual([true, false, false])
    })
  })

  await describe('a stop nobody gets to', async () => {
    await it('is set all the same and gets a cross: in a wall, and behind one', async () => {
      const wall = [0, 1, 2, 3, 4].map((y) => [6, y] as const)
      const game = await draw({ walls: wall })
      game.tap([4, 2], [6, 2], [8, 2])
      expect(game.stops()).toStrictEqual(['4,2', '6,2', '8,2'])
      expect(game.engine.missedStopCount('ann')).toBe(2)
      expect([game.drawn('dot'), game.drawn('miss')]).toStrictEqual(['0', '1,2'])
    })

    await it('is what a run does: a person stops where the drawing says', async () => {
      const game = await draw({ walls: [[6, 2]] })
      game.tap([4, 2], [8, 2])
      expect(game.engine.missedStopCount('ann')).toBe(1)
      game.engine.armRoundStops(null)
      game.maps.room.objectPlacements?.push({ ...place('spawn', 3), tileY: 8 })
      applyEntityUpsert(game.data, {
        id: 'spawn',
        name: 'spawn',
        components: [{ type: 'spawn-point', spawnId: 'player' }],
      } as unknown as EntityDefinition)
      await game.engine.loadMap('cave')
      await game.engine.loadMap('room')
      game.engine.setRuntimeMode(true)
      const tiles = new Set<string>()
      for (let i = 0; i < 900; i++) {
        game.frame()
        const at = game.ann()?.pos
        if (at) tiles.add(`${Math.floor(at.x / 16)},${Math.floor(at.y / 16)}`)
      }
      expect(tiles.has('5,2')).toBe(true)
      expect([...tiles].some((tile) => Number(tile.split(',')[0]) > 5)).toBe(false)
      expect(game.ann()?.has(NpcRouteComponent)).toBe(true)
    })

    await it('loses its cross when the wall goes', async () => {
      const game = await draw({ walls: [[5, 2]] })
      game.tap([5, 2])
      expect(game.drawn('miss')).toBe('0')
      for (const tiles of game.scene().mapResource.tileMaps()) {
        const tile = tiles.getTile(5, 2)
        if (tile) tile.isSolid = false
      }
      const [{ id: layerId }] = game.scene().mapResource.mapData.layers
      const command = new EraseTileCommand({ layerId, tileX: 5, tileY: 2, previousSprites: [] })
      game.engine.events.emit(EngineEvent.REMOTE_COMMAND_APPLIED, { command, direction: 'apply' })
      expect([game.drawn('dot'), game.drawn('miss')]).toStrictEqual(['0', ''])
    })
  })
}
