import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter } from 'excalibur'
import { CommandHistory } from '../engine/command-history.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { type MapBounds, MAX_MAP_SIDE } from '../services/map-bounds.ts'
import { findSpriteInfoForTileId, firstGidOfAdded } from '../services/sprite-info.resolver.ts'
import { editNameOf } from '../services/tile-history.ts'
import { applyToClosedMap, decodeOperation } from '../sync/apply-operation.ts'
import { mapDigest } from '../sync/map-digest.ts'
import type { MapData, SpriteDataMap } from '../types/data/index.ts'
import type { EngineEventMap } from '../types/index.ts'
import { EditHistories } from '../utils/edit-histories.ts'
import { DuplicateLayerCommand } from './layer-content.command.ts'
import { PlaceObjectCommand } from './object-placement.command.ts'
import { PaintCellsCommand } from './paint-tile.command.ts'
import { ResizeMapCommand, type ResizeMapPayload } from './resize-map.command.ts'
import type { Command, CommandDirection } from './types.ts'
import { PaintZoneCommand } from './zone.command.ts'

const GRASS = 1
const tile = (x: number, y: number, spriteId: number): SpriteDataMap => ({ x, y, spriteSetId: 'terrain', spriteId })

/** 4 x 3 of grass, a roof tile, two things and a zone in the right half. */
function room(): MapData {
  const cells = Array.from({ length: 12 }, (_, i) => tile(i % 4, Math.floor(i / 4), GRASS))
  return {
    id: 'room',
    name: 'Room',
    version: '1.0.0',
    columns: 4,
    rows: 3,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    floor: { layerId: 'ground', spriteSetId: 'terrain', spriteId: GRASS },
    layers: [
      { id: 'ground', name: 'Ground', visible: true, sprites: cells },
      { id: 'roof', name: 'Roof', visible: true, plane: 'overlay', sprites: [tile(3, 1, 9)] },
    ],
    objectPlacements: [
      { id: 'left', layerId: 'ground', tileX: 0, tileY: 0, defId: 'sign' },
      { id: 'right', layerId: 'ground', tileX: 3, tileY: 2, defId: 'sign' },
    ],
    zones: [
      {
        id: 'half',
        name: 'Half',
        cells: [
          [0, 2, 3],
          [1, 2, 3],
        ],
      },
    ],
  }
}

/** The room in a scene, with undo. */
async function open(data = room()) {
  const map = new MapResource('maps/room.json', { mapData: data, headless: true })
  await map.load()
  const events = new EventEmitter<EngineEventMap>()
  const scene = new MapScene(map, events)
  const history = new CommandHistory(() => scene, events, { currentMapId: () => 'room', closedMap: () => null })
  history.keepIn(new EditHistories())
  const resize = (bounds: MapBounds) => history.execute(ResizeMapCommand.of(map, bounds))
  const digest = () => {
    map.syncShadowToMapData()
    return mapDigest(data)
  }
  const at = (layer: number, x: number, y: number) => {
    map.syncShadowToMapData()
    return data.layers[layer].sprites?.filter((s) => s.x === x && s.y === y).map(({ spriteId }) => spriteId)
  }
  const paint = (x: number, y: number, spriteId: number) =>
    new PaintCellsCommand({
      layerId: 'ground',
      cells: [
        { tileX: x, tileY: y, sprites: [{ spriteSetId: 'terrain', spriteId }], previousSprites: [tile(x, y, GRASS)] },
      ],
    })
  return { data, map, scene, history, resize, digest, at, paint }
}

const where = (data: MapData) => data.objectPlacements?.map(({ id, tileX, tileY }) => [id, tileX, tileY])

export default async () => {
  await describe('a map that gets another size', async () => {
    await it('grows above and to the left with ground, and nothing on it gets another place', async () => {
      const { data, resize, at, map } = await open()
      resize({ columns: 6, rows: 4, origin: { x: -2, y: -1 } })
      expect([data.columns, data.rows, data.origin]).toStrictEqual([6, 4, { x: -2, y: -1 }])
      expect(data.layers[0].sprites).toHaveLength(24)
      expect(at(0, -2, -1)).toStrictEqual([GRASS])
      expect(at(1, 3, 1)).toStrictEqual([9])
      expect(at(1, -2, -1)).toStrictEqual([])
      expect(where(data)).toStrictEqual([
        ['left', 0, 0],
        ['right', 3, 2],
      ])
      expect(data.zones?.[0].cells[0]).toStrictEqual([0, 2, 3])
      expect(map.getTileMapForLayer('ground')?.getTile(-2, -1)?.x).toBe(-2)
    })

    await it('lays the ground it brings where there is some, on every peer, and undo takes it back', async () => {
      const { data, history, resize, digest, at } = await open()
      const before = digest()
      const sea = { spriteSetId: 'terrain', spriteId: 7 }
      const payload: ResizeMapPayload = {
        before: { columns: 4, rows: 3 },
        after: { columns: 5, rows: 3 },
        fill: { layerId: 'ground', sprite: { spriteSetId: 'terrain', spriteId: GRASS } },
        ground: { layerId: 'ground', stacks: [[sea]], runs: [[0, 1, 4, 4]] },
      }
      history.execute(new ResizeMapCommand(JSON.parse(JSON.stringify(payload))))
      expect([0, 1, 2].map((y) => at(0, 4, y))).toStrictEqual([[GRASS], [7], [GRASS]])
      const wide = digest()
      history.undo()
      expect(digest()).toBe(before)
      history.redo()
      expect(digest()).toBe(wide)
      const wrong = { ...payload, after: { columns: 6, rows: 3 }, before: payload.after }
      history.execute(new ResizeMapCommand({ ...wrong, ground: { ...payload.ground!, layerId: 'roof' } }))
      expect(data.columns).toBe(5)
      resize({ columns: 4, rows: 3 })
      expect(data.columns).toBe(4)
    })

    await it('undo takes it back exactly, and so it does with a cut', async () => {
      const { data, history, resize, digest } = await open()
      const before = digest()
      resize({ columns: 9, rows: 3, origin: { x: -5, y: 0 } })
      const wide = digest()
      resize({ columns: 2, rows: 2 })
      expect(where(data)).toStrictEqual([['left', 0, 0]])
      expect(data.zones?.[0].cells).toStrictEqual([])
      expect(data.layers[1].sprites).toStrictEqual([])
      const small = digest()
      history.undo()
      expect(digest()).toBe(wide)
      history.undo()
      expect(digest()).toBe(before)
      expect(data.origin).toBe(undefined)
      history.redo()
      history.redo()
      expect(digest()).toBe(small)
    })

    await it('keeps what was painted, and an older stroke can still be undone after the way there and back', async () => {
      const { history, resize, digest, at, paint } = await open()
      const before = digest()
      history.execute(paint(3, 0, 5))
      resize({ columns: 2, rows: 3 })
      history.undo()
      expect(at(0, 3, 0)).toStrictEqual([5])
      history.undo()
      expect(digest()).toBe(before)
    })

    await it('takes a stroke back on a cell that a cut gave back after new ground there was undone', async () => {
      const { history, resize, digest, at, paint } = await open()
      const before = digest()
      resize({ columns: 3, rows: 3 })
      resize({ columns: 4, rows: 3 })
      history.undo()
      history.undo()
      history.execute(paint(3, 0, 5))
      history.undo()
      expect(at(0, 3, 0)).toStrictEqual([GRASS])
      expect(digest()).toBe(before)
    })

    await it('gives new cells ground, not what was cut off there before', async () => {
      const { data, history, scene, resize, at, paint } = await open()
      const theirs = paint(3, 0, 5)
      history.applyRemote({ command: theirs, direction: 'apply' })
      resize({ columns: 2, rows: 3 })
      resize({ columns: 4, rows: 3 })
      expect(at(0, 3, 0)).toStrictEqual([GRASS])
      expect(where(data)).toHaveLength(1)
      // The friend's own undo has nothing to take away any more.
      theirs.revert(scene)
      expect(at(0, 3, 0)).toStrictEqual([GRASS])
      history.undo()
      history.undo()
      expect(at(0, 3, 0)).toStrictEqual([GRASS])
    })

    await it('does not take away with an undo what a friend made on the new ground', async () => {
      const { data, history, resize, paint } = await open()
      resize({ columns: 6, rows: 3 })
      history.applyRemote({ command: paint(5, 0, 7), direction: 'apply' })
      expect(history.step('revert')?.changed).toBe(false)
      expect(data.columns).toBe(6)
    })

    await it('lets two people move two sides, and each takes back their own', async () => {
      const { data, map, history, resize } = await open()
      const theirs = ResizeMapCommand.of(map, { columns: 4, rows: 5 })
      resize({ columns: 6, rows: 3 })
      history.applyRemote({ command: theirs, direction: 'apply' })
      expect([data.columns, data.rows]).toStrictEqual([6, 5])
      expect(data.layers[0].sprites).toHaveLength(30)
      history.undo()
      expect([data.columns, data.rows]).toStrictEqual([4, 5])
    })

    await it('leaves no hole when rows come back that a friend made longer', async () => {
      const { data, map, history, resize } = await open()
      resize({ columns: 4, rows: 2 })
      history.applyRemote({ command: ResizeMapCommand.of(map, { columns: 6, rows: 2 }), direction: 'apply' })
      history.undo()
      expect([data.columns, data.rows]).toStrictEqual([6, 3])
      map.syncShadowToMapData()
      expect(data.layers[0].sprites).toHaveLength(18)
    })

    await it('puts what arrives for a cell that is gone on the nearest one, or leaves it out', async () => {
      const { data, scene, resize, paint } = await open()
      const layer = { ...data.layers[1], id: 'copy' }
      resize({ columns: 2, rows: 3 })
      new PlaceObjectCommand({
        placement: { id: 'late', layerId: 'ground', tileX: 3, tileY: 1, defId: 'sign' },
      }).apply(scene)
      expect(where(data)?.at(-1)).toStrictEqual(['late', 1, 1])
      paint(3, 1, 5).make(scene)
      new DuplicateLayerCommand({ layer, index: 2, placements: [] }).apply(scene)
      new PaintZoneCommand({ zoneId: 'half', cells: [[2, 1, 3]], previous: [] }).apply(scene)
      expect(data.zones?.[0].cells).toStrictEqual([[2, 1, 1]])
      scene.mapResource.syncShadowToMapData()
      expect(data.layers.flatMap(({ sprites = [] }) => sprites.filter(({ x }) => x > 1))).toStrictEqual([])
    })

    await it('does the same to a map nobody has open', async () => {
      const shown = await open()
      const closed = room()
      const map = new MapResource('maps/room.json', { mapData: closed, headless: true })
      await map.load()
      const command = ResizeMapCommand.of(map, { columns: 3, rows: 4, origin: { x: 1, y: -2 } })
      const before = mapDigest(closed)
      applyToClosedMap(map, { command, direction: 'apply' })
      shown.history.execute(command)
      expect(mapDigest(closed)).toBe(shown.digest())
      applyToClosedMap(map, { command, direction: 'revert' })
      expect(mapDigest(closed)).toBe(before)
    })

    await it('keeps the tiles of a sheet that a friend has not loaded yet, there and back', async () => {
      // Tiles of 32 on a map of 16: what is cut is the cell a tile lies on, whatever its size.
      const cliff = { id: 4, col: 0, row: 0, solid: true }
      const big = {
        data: { id: 'big', spriteWidth: 32, spriteHeight: 32, sprites: [cliff] },
        sprites: {},
        animations: {},
      }
      const firstGid = firstGidOfAdded('big', [], () => 0)
      const side = async (sheets: Map<string, SpriteSetResource>) => {
        const data = room()
        const map = new MapResource('maps/room.json', { mapData: data, headless: true, preloadedSpriteSets: sheets })
        await map.load()
        data.spriteSets = [{ id: 'big', path: '../spritesets/big.json', type: 'spriteset', firstGid }]
        map.takeSpriteSets()
        return { data, map, digest: () => mapDigest(data) }
      }
      const arrived = new Map<string, SpriteSetResource>()
      const mine = await side(new Map([['big', big as unknown as SpriteSetResource]]))
      const theirs = await side(arrived)
      const both = (command: Command, direction: CommandDirection) => {
        applyToClosedMap(mine.map, { command, direction })
        const sent = { kind: command.kind, payload: command.payload, direction, edit: editNameOf(command) }
        const heard = decodeOperation(JSON.parse(JSON.stringify(sent)))
        if (heard) applyToClosedMap(theirs.map, heard)
        expect(theirs.digest()).toBe(mine.digest())
      }
      const sprite = findSpriteInfoForTileId(theirs.map, firstGid + 4)
      expect(sprite).toStrictEqual({ spriteSetId: 'big', spriteId: 4 })
      if (!sprite) return
      const cells = [{ tileX: 3, tileY: 1, sprites: [sprite], previousSprites: [tile(3, 1, GRASS)] }]
      both(new PaintCellsCommand({ layerId: 'ground', cells }), 'apply')
      const painted = theirs.digest()

      const cut = ResizeMapCommand.of(mine.map, { columns: 2, rows: 3 })
      both(cut, 'apply')
      expect([mine, theirs].map(({ map }) => map.tilesOf('big'))).toStrictEqual([[], []])
      both(cut, 'revert')
      expect(theirs.digest()).toBe(painted)

      // The sheet is here: the tile that came back is a wall as it is on the other side.
      arrived.set('big', big as unknown as SpriteSetResource)
      expect(theirs.map.takeSpriteSets()).toBe(true)
      for (const { map } of [mine, theirs]) {
        map.ensureTileMaps()
        expect(map.getTileMapForPlane('ground')?.getTile(3, 1)?.isSolid).toBe(true)
      }
    })

    await it('takes the commonest ground of a map that names none, and nothing where the ground has holes', async () => {
      const plain = room()
      delete plain.floor
      const full = await open(plain)
      full.resize({ columns: 5, rows: 3 })
      expect(full.at(0, 4, 0)).toStrictEqual([GRASS])
      const holed = room()
      delete holed.floor
      holed.layers[0].sprites?.pop()
      const sparse = await open(holed)
      sparse.resize({ columns: 5, rows: 3 })
      expect(sparse.at(0, 4, 0)).toStrictEqual([])
    })

    await it('refuses a size no map can have', async () => {
      const { data, resize } = await open()
      resize({ columns: MAX_MAP_SIDE + 1, rows: 3 })
      resize({ columns: 0, rows: 3 })
      expect([data.columns, data.rows]).toStrictEqual([4, 3])
    })

    await it('leaves out what lay on a layer that is gone by now', async () => {
      const { data, history, resize } = await open()
      data.objectPlacements?.push({ id: 'bird', layerId: 'roof', tileX: 3, tileY: 0, defId: 'sign' })
      resize({ columns: 2, rows: 3 })
      data.layers.pop()
      history.undo()
      expect(where(data)?.map(([id]) => id)).toStrictEqual(['left', 'right'])
    })

    await it('does nothing with a message that is wrong', async () => {
      const wrong: ((payload: ResizeMapPayload) => unknown)[] = [
        ({ after }) => Object.assign(after, { origin: { x: 2 ** 53, y: 0 } }),
        ({ gone }) => gone?.tiles[0].runs.push([0, 9, 0, 1e9]),
        ({ gone }) => gone?.tiles[0].runs.push([99, 9, 0, 1]),
        ({ gone }) => {
          const packed = gone?.tiles[0]
          const pile = Array(9000).fill(packed?.stacks[0][0])
          return packed?.runs.push([packed.stacks.push(pile) - 1, 9, 0, 511])
        },
        ({ gone }) => gone?.tiles.push(gone.tiles[0]),
        ({ gone }) => gone?.things.push(gone.things[0]),
        ({ gone }) => gone?.things.push({ id: 'x' } as never),
        ({ gone }) => gone?.zones.push({ zoneId: 'half', cells: [[0, 5, 1]] }),
        ({ fill }) => Object.assign(fill ?? {}, { sprite: null }),
      ]
      const isIgnored = async (spoil: (payload: ResizeMapPayload) => unknown) => {
        const { data, map, scene, history } = await open()
        const cut = ResizeMapCommand.of(map, { columns: 2, rows: 3 })
        history.execute(cut)
        const payload = JSON.parse(JSON.stringify(cut.payload)) as ResizeMapPayload
        spoil(payload)
        const before = mapDigest(data)
        new ResizeMapCommand(payload).revert(scene)
        return mapDigest(data) === before
      }
      expect(await isIgnored(() => {})).toBe(false)
      for (const spoil of wrong) expect(await isIgnored(spoil)).toBe(true)
    })
  })
}
