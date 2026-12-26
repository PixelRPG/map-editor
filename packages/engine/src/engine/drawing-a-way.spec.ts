/**
 * The way of a walk is drawn on the map with taps, in a played project: the
 * real scene, its tap handling and the overlay.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type TileMap, Vector } from 'excalibur'
import type { WayDraft } from '../components/index.ts'
import { drawnSteps, type WayTap } from '../services/way-drawing.ts'
import { applyEntityUpsert, applyFlagUpsert } from '../sync/project-operations.ts'
import { TileEditorSystem } from '../systems/tile-editor.system.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

type Walk = WayDraft['preview']['walks'][number]
const walk = (dir: 'up' | 'down' | 'left' | 'right', tiles: number): MoveStep => ({ kind: 'walk', dir, tiles })
const route = (patch: Partial<Walk> = {}): Walk =>
  ({ id: 'w', type: 'move-route', target: 'this', steps: [], ...patch }) as Walk

/** A field of 40 × 12 with `ann` on (2, 2), and the last of `walks` being drawn for her. */
async function draw(
  walks: Walk[] = [route()],
  walls: readonly (readonly [number, number])[] = [],
  origin?: { x: number; y: number },
  flags?: Record<string, boolean>,
) {
  const ownerId = 'ann'
  const game = await open((maps) => {
    Object.assign(maps.room, { columns: 40, rows: 12, ...(origin && { origin }) })
    maps.room.layers[0].sprites = walls.map(([x, y]) => ({ x, y, spriteSetId: 'tiles', spriteId: 0 }))
  })
  const { engine, scene } = game
  applyEntityUpsert(game.data, {
    id: 'ann',
    name: 'Ann',
    components: [{ type: 'movement', tilesPerSec: 1 }],
  } as unknown as EntityDefinition)
  for (const [id, scope] of [
    ['gate-open', 'game'],
    ['own', 'thing'],
  ] as const) {
    applyFlagUpsert(game.data, { id, name: id, kind: 'yes-no', initial: false, scope })
    applyEntityUpsert(game.data, {
      id: `gate-${scope}`,
      name: 'Gate',
      components: [{ type: 'collision' }],
      states: [{ id: 'open', when: { flag: id }, components: [{ type: 'collision', blocking: false }] }],
    } as unknown as EntityDefinition)
  }
  game.maps.room.objectPlacements = [
    { ...place('ann', 2), tileY: 2 },
    { ...place('g1', 20, 'gate-game'), tileY: 2 },
    { ...place('g2', 22, 'gate-thing'), tileY: 2 },
  ]
  await engine.loadMap('room')
  const { mapResource } = scene()
  const tiles = { data: { id: 'tiles', sprites: [{ id: 0, solid: true }] }, sprites: {}, animations: {} }
  mapResource.getAllSpriteSetResources().set('tiles', tiles as never)
  mapResource.refreshTileSolidsForSpriteSet('tiles')
  // The card the drawing starts from is open.
  engine.setSelectedPlacements([ownerId])
  engine.previewWalk({ ownerId, walks, flags })
  engine.armWay({ askId: 'q', preview: { ownerId, walks, flags }, start: null, before: [] })
  // What the host does.
  const did: (WayTap | null)[] = []
  engine.events.on(EngineEvent.WAY_TILE_REQUESTED, ({ coords }) => did.push(engine.tapWay(coords.x, coords.y)))
  return {
    engine,
    did,
    steps: () => drawnSteps(engine.getPendingWay() as WayDraft),
    tap(...taps: [number, number][]) {
      const system = scene().world.systemManager.get(TileEditorSystem) as unknown as { applyClick(hit: unknown): void }
      for (const [x, y] of taps) system.applyClick({ coords: { x, y }, tileMap: { id: 1 } })
    },
    /** Tap where tile `(x, y)` lies in the scene, as a pointer does; `false` when that is beside the map. */
    tapAt(x: number, y: number): boolean {
      const system = scene().world.systemManager.get(TileEditorSystem) as unknown as {
        applyClick(hit: unknown): void
        findTileMapForPlane(plane: string): TileMap | null
        toTileCoords(tileMap: TileMap, at: Vector): { x: number; y: number } | null
      }
      const tileMap = system.findTileMapForPlane('ground')
      if (!tileMap) throw new Error('the map has no ground')
      const { tileWidth, tileHeight } = tileMap
      const coords = system.toTileCoords(tileMap, new Vector((x + 0.5) * tileWidth, (y + 0.5) * tileHeight))
      if (coords) system.applyClick({ coords, tileMap })
      return coords !== null
    },
    /** How many drawn pieces of one kind the map shows. */
    drawn: (kind: 'dot' | 'leg' | 'end') =>
      game.entities().filter((e) => e.isActive && e.name.startsWith(`route-${kind}:`)).length,
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('drawing the way of a walk', async () => {
    await it('goes on to each tapped tile, and shows it at once', async () => {
      const { tap, steps, drawn } = await draw()
      expect([drawn('dot'), drawn('leg')]).toStrictEqual([1, 0])
      tap([5, 2])
      expect(steps()).toStrictEqual([walk('right', 3)])
      expect([drawn('dot'), drawn('leg'), drawn('end')]).toStrictEqual([1, 1, 1])
      tap([7, 2], [7, 5])
      expect(steps()).toStrictEqual([walk('right', 5), walk('down', 3)])
      expect(drawn('leg')).toBe(2)
    })

    await it('goes to tiles left of and above (0, 0) on a map that grew there, and not beside it', async () => {
      const { tapAt, tap, steps, did, drawn } = await draw([route()], [], { x: -4, y: -3 })
      expect(tapAt(-4, 2)).toBe(true)
      expect(tapAt(-4, -3)).toBe(true)
      expect(steps()).toStrictEqual([walk('left', 6), walk('up', 5)])
      expect(drawn('leg')).toBe(2)
      // The columns moved along with the edge: the last one is 35.
      expect([tapAt(-5, 0), tapAt(0, -4), tapAt(36, 0)]).toStrictEqual([false, false, false])
      tap([-5, -3])
      expect(did).toStrictEqual(['added', 'added', 'no-way'])
    })

    await it('takes a place left of and above (0, 0) as the answer to "Where on the map"', async () => {
      const { engine, tapAt } = await draw([route()], [], { x: -4, y: -3 })
      engine.armWay(null)
      const picked: unknown[] = []
      engine.events.on(EngineEvent.ARRIVAL_PICK_REQUESTED, ({ askId, coords }) => picked.push([askId, coords]))
      engine.armArrivalPick({ askId: 'look' })
      expect(tapAt(-5, -3)).toBe(false)
      expect(tapAt(-4, -3)).toBe(true)
      expect(picked).toStrictEqual([['look', { x: -4, y: -3 }]])
    })

    await it('goes round a wall', async () => {
      const { tap, steps } = await draw(
        [route()],
        [
          [4, 1],
          [4, 2],
          [4, 3],
        ],
      )
      tap([6, 2])
      expect(steps().reduce((sum, step) => sum + (step.kind === 'walk' ? step.tiles : 0), 0)).toBe(8)
    })

    await it('says when there is no way, or when the walk would be over before it is there', async () => {
      const { tap, steps, did } = await draw([route()], [[4, 2]])
      tap([4, 2], [39, 2])
      expect(did).toStrictEqual(['no-way', 'too-far'])
      expect(steps()).toStrictEqual([])
    })

    await it('sets off where the walks before it end', async () => {
      const { tap, steps } = await draw([route({ id: 'first', steps: [walk('down', 4)] }), route()])
      tap([5, 6])
      expect(steps()).toStrictEqual([walk('right', 3)])
    })

    await it('goes through a gate its list has opened, not through one that asks for something of its own', async () => {
      const near = [route({ id: 'first', steps: [walk('right', 17)], throughWalls: true }), route()]
      const shut = await draw(near)
      shut.tap([20, 2])
      expect(shut.did).toStrictEqual(['no-way'])
      const open = await draw(near, [], undefined, { 'gate-open': true, own: true })
      open.tap([20, 2], [22, 2])
      expect(open.did).toStrictEqual(['added', 'no-way'])
      expect(open.steps()).toStrictEqual([walk('right', 1)])
    })

    await it('takes the start from the first tap when nobody is known to walk', async () => {
      const { engine, tap, steps, did, drawn } = await draw([route({ target: 'player' })])
      expect([engine.hasWayStart(), drawn('dot')]).toStrictEqual([false, 0])
      tap([10, 5], [10, 3])
      expect(did).toStrictEqual(['started', 'added'])
      expect(steps()).toStrictEqual([walk('up', 2)])
      engine.undoWay()
      engine.undoWay()
      expect([engine.hasWayStart(), engine.canUndoWay()]).toStrictEqual([false, false])
    })

    await it('takes back tap after tap, then the way that was there before', async () => {
      const wait: MoveStep = { kind: 'pause', ms: 600 }
      const { engine, tap, steps } = await draw([route({ steps: [walk('down', 2), walk('right', 1), wait] })])
      tap([6, 4], [6, 6])
      engine.undoWay()
      engine.undoWay()
      expect(steps()).toStrictEqual([walk('down', 2), walk('right', 1), wait])
      engine.undoWay()
      expect(steps()).toStrictEqual([walk('down', 2)])
      engine.undoWay()
      expect([steps().length, engine.undoWay()]).toStrictEqual([0, false])
    })

    await it('gives the taps back, and takes the drawing off the map', async () => {
      const { engine, tap, did, drawn } = await draw()
      tap([5, 2])
      engine.armWay(null)
      tap([7, 2])
      expect([did.length, drawn('leg')]).toStrictEqual([1, 0])
    })
  })
}
