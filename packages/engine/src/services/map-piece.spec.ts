/**
 * A piece of the map, from the frame to the copy: what is taken, which layer
 * of which map gets it, and what one undo takes back. On real maps.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Entity, EventEmitter } from 'excalibur'

// First, so that the commands are there before the scene that needs them.
import '../commands/index.ts'
import { EditorViewModeComponent } from '../components/index.ts'
import { CommandHistory } from '../engine/command-history.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { isPieceStamp, type PieceStamp } from '../resource/tile-stamp.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { LayerData, MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { buildPieceCommand, layPiece, MAX_PIECE_SIDE, pieceAreaBetween, stampOnMap, takePiece } from './map-piece.ts'

/** Tile 7 and up lets the ground show through. */
const sheet = (id: string) =>
  ({
    data: { id, sprites: Array.from({ length: 10 }, (_, sprite) => ({ id: sprite })) },
    sprites: Array.from({ length: 10 }, () => ({ clone: () => ({}) })),
    animations: {},
    hasHoles: (sprite: number) => sprite >= 7,
  }) as unknown as SpriteSetResource

type Tiles = Record<string, number[]>

const layerOf = (
  id: string,
  plane: LayerData['plane'],
  tiles: Tiles = {},
  more: Partial<LayerData> = {},
): LayerData => ({
  id,
  name: id,
  visible: true,
  plane,
  sprites: Object.entries(tiles).flatMap(([at, ids]) => {
    const [x = 0, y = 0] = at.split(',').map(Number)
    return ids.map((spriteId) => ({ x, y, spriteSetId: 'tiles', spriteId }))
  }),
  ...more,
})

async function open(id: string, layers: LayerData[], more: Partial<MapData> = {}) {
  const mapData = {
    id,
    name: id,
    version: '1.0.0',
    columns: 6,
    rows: 6,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [{ id: 'tiles', path: '../tiles.json', type: 'spriteset', firstGid: 1 }],
    objectPlacements: [],
    layers,
    ...more,
  } as MapData
  const mapResource = new MapResource(`maps/${id}.json`, {
    headless: true,
    mapData,
    preloadedSpriteSets: new Map(['tiles', 'more'].map((set) => [set, sheet(set)])),
  })
  await mapResource.load()
  const entities: Entity[] = []
  const scene = Object.create(MapScene.prototype) as MapScene
  Object.assign(scene, {
    mapResource,
    entityLibrary: [],
    world: { entityManager: { entities } },
    add: (entity: Entity) => void entities.push(entity),
  })
  mapResource.addToScene(scene)
  const events = new EventEmitter<EngineEventMap>()
  const history = new CommandHistory(() => scene, events, { currentMapId: () => id, closedMap: () => null })
  /** Every tile of a layer as `x,y: ids`, the way a save would write them. */
  const tiles = (layerId: string): Tiles => {
    mapResource.syncShadowToMapData()
    const found: Tiles = {}
    for (const { x, y, spriteId } of mapData.layers.find((layer) => layer.id === layerId)?.sprites ?? []) {
      const at = `${x},${y}`
      found[at] = [...(found[at] ?? []), spriteId as number]
    }
    return found
  }
  const lay = (stamp: PieceStamp, x: number, y: number) => {
    const command = buildPieceCommand({ scene, stamp, origin: { x, y }, bounds: mapData, events })
    if (command) history.execute(command)
    return command
  }
  /** With its things, as the hand on the map does it. */
  const layAll = (stamp: PieceStamp, x: number, y: number) =>
    layPiece({ scene, stamp, origin: { x, y }, bounds: mapData, events }, (command, partOf) =>
      history.execute(command, undefined, partOf),
    )
  return { mapData, mapResource, scene, events, history, tiles, lay, layAll }
}

/** A house of two by two: grass and a flower, a wall over two layers, a roof. */
const house = () =>
  open(
    'field',
    [
      layerOf('grass', 'ground', { '0,0': [1], '1,0': [1], '0,1': [1, 7], '1,1': [1] }),
      layerOf('paths', 'ground', { '1,1': [8] }),
      layerOf('walls', 'hero', { '0,1': [3] }),
      layerOf('roof', 'overlay', { '0,0': [4], '1,0': [5] }),
      layerOf('hidden', 'hero', { '0,0': [6] }, { visible: false }),
      layerOf('locked', 'hero', { '1,1': [6] }, { locked: true }),
    ],
    {
      objectPlacements: [
        { id: 'sign', layerId: 'walls', tileX: 1, tileY: 1, defId: 'sign' },
        { id: 'ghost', layerId: 'hidden', tileX: 0, tileY: 0, defId: 'sign' },
        { id: 'far', layerId: 'walls', tileX: 4, tileY: 4, defId: 'sign' },
      ],
    },
  )

const FRAME = pieceAreaBetween({ x: 1, y: 1 }, { x: 0, y: 0 })

function taken(map: Awaited<ReturnType<typeof open>>, area = FRAME): PieceStamp {
  const { stamp } = takePiece(map.scene, area)
  if (!isPieceStamp(stamp)) throw new Error('nothing was taken')
  return stamp
}

export default async () => {
  await describe('the frame', async () => {
    await it('is the same drawn from any corner', async () => {
      expect(pieceAreaBetween({ x: 2, y: 5 }, { x: 4, y: 3 })).toStrictEqual({ x: 2, y: 3, columns: 3, rows: 3 })
      expect(pieceAreaBetween({ x: 4, y: 3 }, { x: 2, y: 5 })).toStrictEqual({ x: 2, y: 3, columns: 3, rows: 3 })
    })

    await it('ends at the limit, counted from where it began', async () => {
      const most = MAX_PIECE_SIDE
      expect(pieceAreaBetween({ x: 100, y: 3 }, { x: 0, y: 3 })).toStrictEqual({
        x: 101 - most,
        y: 3,
        columns: most,
        rows: 1,
      })
    })
  })

  await describe('taking a piece', async () => {
    await it('takes every open layer and what stands on them', async () => {
      const map = await house()
      const { stamp, things } = takePiece(map.scene, FRAME)
      expect(stamp?.piece?.layers.map(({ layerId }) => layerId)).toStrictEqual(['grass', 'paths', 'walls', 'roof'])
      // Seen from above, in the ids of the map: roof, roof, wall, stone.
      expect(stamp?.spriteIds).toStrictEqual([5, 6, 4, 9])
      expect(things).toBe(1)
      expect(stamp?.piece?.things).toStrictEqual([
        { layerId: 'walls', plane: 'hero', level: 0, x: 1, y: 1, placement: map.mapData.objectPlacements?.[0] },
      ])
    })

    await it('takes nothing where nothing is', async () => {
      const map = await house()
      expect(takePiece(map.scene, { x: 2, y: 2, columns: 2, rows: 2 })).toStrictEqual({ stamp: null, things: 0 })
    })

    await it('leaves the things while nobody sees them', async () => {
      const map = await house()
      SessionState.set(map.scene, new EditorViewModeComponent(false, false, false))
      expect(takePiece(map.scene, FRAME).things).toBe(0)
    })

    await it('leaves the start, for a map has one', async () => {
      const map = await house()
      Object.assign(map.scene, {
        entityLibrary: [{ id: 'sign', name: 'Start', components: [{ type: 'spawn-point', spawnId: 'player' }] }],
      })
      expect(takePiece(map.scene, FRAME).things).toBe(0)
    })
  })

  await describe('the things of a piece', async () => {
    const standing = ({ mapData }: Awaited<ReturnType<typeof open>>) =>
      (mapData.objectPlacements ?? []).map(({ layerId, tileX, tileY }) => `${layerId} ${tileX},${tileY}`)

    await it('come along as things of their own, in the one step of the tiles', async () => {
      const map = await house()
      const before = standing(map)
      map.layAll(taken(map), 3, 2)
      expect(standing(map)).toStrictEqual([...before, 'walls 4,3'])
      const ids = map.mapData.objectPlacements?.map(({ id }) => id) ?? []
      expect(new Set(ids).size).toBe(4)
      expect(map.tiles('walls')['3,3']).toStrictEqual([3])
      map.history.undo()
      expect(standing(map)).toStrictEqual(before)
      expect(map.tiles('walls')['3,3']).toBe(undefined)
      expect(map.history.canUndo()).toBe(false)
      map.history.redo()
      expect(standing(map)).toStrictEqual([...before, 'walls 4,3'])
      expect(map.mapData.objectPlacements?.at(-1)?.id).toBe(ids[3])
    })

    await it('do not lie twice on one cell, nor beside the map', async () => {
      const map = await house()
      map.layAll(taken(map), 3, 2)
      map.layAll(taken(map), 3, 2)
      map.layAll(taken(map), 5, 5)
      expect(standing(map).length).toBe(4)
    })

    await it('make a piece of their own where no tile is', async () => {
      const map = await house()
      const piece = taken(map, { x: 3, y: 3, columns: 2, rows: 2 })
      map.layAll(piece, 0, 2)
      expect(standing(map).at(-1)).toBe('walls 1,3')
      map.history.undo()
      expect(standing(map).length).toBe(3)
    })

    await it('stay away from a layer that was locked since, which is said', async () => {
      const map = await house()
      const piece = taken(map)
      for (const layer of map.mapData.layers) layer.locked = layer.id === 'walls'
      let closed = false
      map.events.on(EngineEvent.PIECE_LAID, (laid) => {
        closed = laid.closed
      })
      map.layAll(piece, 3, 2)
      expect(standing(map).length).toBe(3)
      expect(closed).toBe(true)
    })

    await it('walk their round around the new place', async () => {
      const map = await house()
      const round = {
        type: 'npc-route',
        behavior: 'route',
        waypoints: [
          { tileX: 1, tileY: 2 },
          { tileX: 5, tileY: 1 },
        ],
      }
      const [person] = map.mapData.objectPlacements ?? []
      const entityLibrary = [{ id: 'sign', name: 'Person', components: [{ type: 'npc-route' }] }]
      // Without its picture: Node has nothing to draw it with.
      Object.assign(map.scene, { entityLibrary, spawnPlacement: () => {} })
      person.overrides = { components: [round] }
      map.layAll(taken(map), 3, 2)
      const copy = map.mapData.objectPlacements?.at(-1)
      // The second stop would be off the map.
      expect(copy?.overrides?.components?.[0]?.waypoints).toStrictEqual([{ tileX: 4, tileY: 4 }])
      expect(person.overrides?.components).toStrictEqual([round])
    })
  })

  await describe('laying a piece', async () => {
    await it('gives every layer its own part, as one step to undo and redo', async () => {
      const map = await house()
      const ids = ['grass', 'paths', 'walls', 'roof', 'hidden', 'locked']
      const before = ids.map(map.tiles)
      map.lay(taken(map), 3, 3)
      const after = ids.map(map.tiles)
      expect(after).toStrictEqual([
        { ...before[0], '3,3': [1], '4,3': [1], '3,4': [1, 7], '4,4': [1] },
        { ...before[1], '4,4': [8] },
        { ...before[2], '3,4': [3] },
        { ...before[3], '3,3': [4], '4,3': [5] },
        before[4],
        before[5],
      ])
      map.history.undo()
      expect(ids.map(map.tiles)).toStrictEqual(before)
      map.history.redo()
      expect(ids.map(map.tiles)).toStrictEqual(after)
    })

    await it('erases nothing where the piece is empty', async () => {
      const map = await house()
      // One further to the right: the wall ends up beside the old one, the roof over it.
      map.lay(taken(map), 0, 1)
      expect(map.tiles('walls')).toStrictEqual({ '0,1': [3], '0,2': [3] })
      expect(map.tiles('roof')).toStrictEqual({ '0,0': [4], '1,0': [5], '0,1': [4], '1,1': [5] })
    })

    await it('lays at the edge what is still on the map', async () => {
      const map = await house()
      map.lay(taken(map), 5, 5)
      expect(map.tiles('grass')['5,5']).toStrictEqual([1])
      expect(map.tiles('roof')['5,5']).toStrictEqual([4])
      expect(Object.keys(map.tiles('grass')).length).toBe(5)
    })

    await it('leaves out a layer that was locked since, and says so', async () => {
      const map = await house()
      const stamp = taken(map)
      const said: unknown[] = []
      map.events.on(EngineEvent.PIECE_LAID, (event) => void said.push(event))
      const roof = map.mapData.layers.find(({ id }) => id === 'roof') as LayerData
      roof.locked = true
      map.lay(stamp, 3, 3)
      expect(map.tiles('roof')['3,3']).toBe(undefined)
      expect(map.tiles('walls')['3,4']).toStrictEqual([3])
      expect(said).toStrictEqual([{ mapId: 'field', closed: true, sheetGone: false }])
    })
  })

  await describe('a piece on another map', async () => {
    await it('goes by the depth of the layers and not by their names', async () => {
      const stamp = taken(await house())
      // The same ids at other depths, as two maps of one game often have.
      const map = await open('cave', [layerOf('roof', 'ground'), layerOf('grass', 'hero'), layerOf('walls', 'overlay')])
      map.lay(stamp, 0, 0)
      expect(map.tiles('roof')).toStrictEqual({ '0,0': [1], '1,0': [1], '0,1': [1, 7], '1,1': [1, 8] })
      expect(map.tiles('grass')).toStrictEqual({ '0,1': [3] })
      expect(map.tiles('walls')).toStrictEqual({ '0,0': [4], '1,0': [5] })
    })

    await it('holds data only, nothing of the scene it was taken from, which is emptied', async () => {
      const stamp = taken(await house())
      expect(JSON.parse(JSON.stringify(stamp))).toStrictEqual(stamp)
    })

    await it('puts a wall on the nearest layer where its own height has none, and makes one for a roof', async () => {
      const stamp = taken(await house())
      const map = await open('cave', [layerOf('floor', 'ground')])
      map.events.on(EngineEvent.LAYER_WANTED, ({ plane, use }) => use(layerOf('above', plane)))
      map.layAll(stamp, 0, 0)
      expect(map.tiles('floor')).toStrictEqual({ '0,0': [1], '1,0': [1], '0,1': [1, 7, 3], '1,1': [1, 8] })
      expect(map.tiles('above')).toStrictEqual({ '0,0': [4], '1,0': [5] })
      map.history.undo()
      expect(map.tiles('floor')).toStrictEqual({})
      expect(map.mapData.layers.length).toBe(1)
      // Nor is the roof still drawn, on a layer that is gone.
      const drawn = [...map.mapResource.tileMaps()].flatMap(({ tiles }) =>
        tiles.filter((tile) => tile.getGraphics().length > 0),
      )
      expect(drawn.length).toBe(0)
    })

    await it('never shows or paints tiles of a sheet the map does not have', async () => {
      const stamp = taken(await house())
      const other = [{ id: 'more', path: '../more.json', type: 'spriteset', firstGid: 1 }] as MapData['spriteSets']
      const map = await open('cave', [layerOf('floor', 'ground')], { spriteSets: other })
      expect(stampOnMap(map.mapResource, stamp).spriteIds).toStrictEqual([0, 0, 0, 0])
      const said: unknown[] = []
      map.events.on(EngineEvent.PIECE_LAID, (event) => void said.push(event))
      expect(map.lay(stamp, 0, 0)).toBe(null)
      expect(map.tiles('floor')).toStrictEqual({})
      expect(said).toStrictEqual([{ mapId: 'cave', closed: false, sheetGone: true }])
    })

    await it('is laid once the host has brought the sheet', async () => {
      const stamp = taken(await house())
      const map = await open('cave', [layerOf('floor', 'ground')], { spriteSets: [] })
      map.events.on(EngineEvent.PIECE_SHEETS_WANTED, ({ spriteSetIds }) => {
        expect(spriteSetIds).toStrictEqual(['tiles'])
        map.mapData.spriteSets = [{ id: 'tiles', path: '../tiles.json', type: 'spriteset', firstGid: 1 }]
      })
      map.lay(stamp, 0, 0)
      expect(map.tiles('floor')['0,0']).toStrictEqual([1, 4])
    })
  })
}
