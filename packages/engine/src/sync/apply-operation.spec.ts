import { describe, expect, it } from '@gjsify/unit'
import {
  EraseTileCommand,
  PaintCellsCommand,
  RemoveLayerCommand,
  PlaceObjectCommand,
  ResizeMapCommand,
  SetLayerPlaneCommand,
  AddLayerCommand,
  DuplicateLayerCommand,
} from '../commands/index.ts'
import { liftOf } from '../commands/lift.ts'
import type { Command, CommandDirection } from '../commands/types.ts'
import { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { EventEmitter } from 'excalibur'
import { layerLikeness } from '../services/friends-work.ts'
import { tileHistoryOf } from '../services/tile-history.ts'
import type { MapData } from '../types/data/index.ts'
import { applyToClosedMap, decodeOperation, type OwnEdit } from './apply-operation.ts'
import { mapDigest } from './map-digest.ts'

const ref = (spriteId: number) => ({ spriteSetId: 'terrain', spriteId })
const mapData = (): MapData =>
  ({
    id: 'room',
    name: 'Room',
    version: '1.0.0',
    columns: 4,
    rows: 4,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    layers: [
      { id: 'ground', name: 'Ground', visible: true, sprites: [{ x: 0, y: 0, ...ref(1) }] },
      { id: 'roof', name: 'Roof', visible: true, plane: 'overlay' },
    ],
  }) as MapData

async function closedMap() {
  const data = mapData()
  const map = new MapResource('maps/room.json', { mapData: data, headless: true })
  await map.load()
  const run = (command: Command, direction: 'apply' | 'revert' = 'apply', own: OwnEdit[] = []) => {
    const decoded = decodeOperation(
      JSON.parse(JSON.stringify({ kind: command.kind, payload: command.payload, direction })),
    )
    if (!decoded) throw new Error('unknown command')
    applyToClosedMap(map, decoded, own)
  }
  return { data, map, run }
}

const paint = (layerId: string, tileX: number, spriteId: number) =>
  new PaintCellsCommand({
    layerId,
    cells: [{ tileX, tileY: 0, sprites: [ref(spriteId)], previousSprites: [] }],
  })

export default async () => {
  await describe('an op for a map nobody has open', async () => {
    await it('ends in the data of the map, and undoing it takes it out again', async () => {
      const { data, run } = await closedMap()
      const before = mapDigest(data)
      run(paint('roof', 2, 7))
      expect(data.layers[1].sprites?.map(({ x, spriteId }) => [x, spriteId])).toStrictEqual([[2, 7]])
      expect(data.layers[0].sprites).toHaveLength(1)
      run(paint('roof', 2, 7), 'revert')
      expect(mapDigest(data)).toBe(before)
    })

    await it('may come twice', async () => {
      const { data, run } = await closedMap()
      run(paint('ground', 2, 7))
      const once = mapDigest(data)
      run(paint('ground', 2, 7))
      expect(mapDigest(data)).toBe(once)
    })

    await it('places a thing without knowing how it looks', async () => {
      const { data, run } = await closedMap()
      run(new PlaceObjectCommand({ placement: { id: 't', layerId: 'ground', tileX: 1, tileY: 1, defId: 'nowhere' } }))
      expect(data.objectPlacements?.map(({ id }) => id)).toStrictEqual(['t'])
    })

    await it('changes layers, with their tiles', async () => {
      const { data, run } = await closedMap()
      run(new AddLayerCommand({ layer: { id: 'new', name: 'New', visible: true }, index: 1 }))
      run(paint('new', 3, 4))
      run(
        new SetLayerPlaneCommand({
          layerId: 'new',
          plane: 'hero',
          index: 1,
          previousPlane: undefined,
          previousIndex: 1,
        }),
      )
      const layer = data.layers.find(({ id }) => id === 'new')
      expect(layer?.plane).toBe('hero')
      expect(layer?.sprites?.map(({ x }) => x)).toStrictEqual([3])
    })

    await it('takes the things on a layer along when its coming is undone', async () => {
      const { data, run } = await closedMap()
      const layer = { id: 'new', name: 'New', visible: true }
      run(new AddLayerCommand({ layer }))
      run(new PlaceObjectCommand({ placement: { id: 't', layerId: 'new', tileX: 1, tileY: 1 } }))
      run(new AddLayerCommand({ layer }), 'revert')
      expect([data.layers.map(({ id }) => id), data.objectPlacements]).toStrictEqual([['ground', 'roof'], []])
    })

    await it('ends the same as on a map that is open', async () => {
      const roof = mapData().layers[1]
      const commands: Command[] = [
        paint('ground', 0, 5),
        paint('roof', 0, 6),
        paint('ground', 3, 2),
        // Outside of the map.
        paint('ground', 4, 2),
        new EraseTileCommand({ layerId: 'ground', tileX: 3, tileY: 0, previousSprites: [ref(2)] }),
        new SetLayerPlaneCommand({
          layerId: 'roof',
          plane: 'hero',
          index: 0,
          previousPlane: 'overlay',
          previousIndex: 1,
        }),
        new RemoveLayerCommand({ layer: { ...roof, sprites: [{ x: 0, y: 0, ...ref(6) }] }, index: 0, placements: [] }),
      ]
      const closed = await closedMap()
      const open = await closedMap()
      const scene = new MapScene(open.map, new EventEmitter())
      for (const command of commands) {
        closed.run(command)
        command.apply(scene)
        open.map.syncShadowToMapData()
        expect(mapDigest(closed.data)).toBe(mapDigest(open.data))
      }
      expect(closed.data.layers.map(({ id }) => id)).toStrictEqual(['ground'])
    })

    // Every edit of a closed map has a scene of its own: what lifts ours off must do it in the one of that moment.
    await it('has each tile once when a layer that came back with an edit of ours is lifted off again', async () => {
      const { data, map, run } = await closedMap()
      const thing = { id: 't', layerId: 'copy', tileX: 1, tileY: 1 }
      const copy = {
        layer: { id: 'copy', name: 'Copy', visible: true, sprites: [{ x: 0, y: 0, ...ref(1) }] },
        index: 1,
        placements: [thing],
      }
      run(new DuplicateLayerCommand(copy))
      const move = new PlaceObjectCommand({ placement: { ...thing, tileX: 3 }, replaced: thing })
      applyToClosedMap(map, { command: move, direction: 'apply' })
      const own: OwnEdit[] = [{ command: move, direction: 'apply', lift: liftOf(move) }]
      const copyNow = () => {
        const layer = data.layers.find(({ id }) => id === 'copy')
        return [layer?.sprites?.map(({ x, spriteId }) => [x, spriteId]), data.objectPlacements?.map((it) => it.tileX)]
      }
      // The friend takes the copy back and had not heard of our move, which brings it back.
      run(new DuplicateLayerCommand({ ...copy, ifLike: layerLikeness(copy) }), 'revert', own)
      expect(copyNow()).toStrictEqual([[[0, 1]], [3]])
      run(paint('ground', 2, 7), 'apply', own)
      expect(copyNow()).toStrictEqual([[[0, 1]], [3]])
    })

    await it('puts a stroke of ours on top again as it was: made, taken back or done again', async () => {
      const layer = { id: 'new', name: 'New', visible: true }
      const undoOfNew = new AddLayerCommand({ layer, ifLike: layerLikeness({ layer, placements: [], index: 2 }) })
      const shown: unknown[] = []
      for (const steps of [['apply'], ['apply', 'revert'], ['apply', 'revert', 'redo']] as const) {
        const { data, map, run } = await closedMap()
        run(new AddLayerCommand({ layer }))
        const stroke = paint('ground', 2, 7)
        for (const direction of steps) applyToClosedMap(map, { command: stroke, direction })
        const own = steps.map((direction): OwnEdit => ({ command: stroke, direction, lift: null }))
        // The friend asks what is on the layer, so all of ours is set aside for a moment.
        run(undoOfNew, 'revert', own)
        const known = tileHistoryOf(data).shown({ layerId: 'ground', tileX: 2, tileY: 0 })
        const seen = data.layers[0].sprites?.filter(({ x }) => x === 2)
        shown.push([data.layers.length, ...[known, seen].map((tiles) => tiles?.map(({ spriteId }) => spriteId))])
      }
      expect(shown).toStrictEqual([
        [2, [7], [7]],
        [2, [], []],
        [2, [7], [7]],
      ])
    })

    await it('leaves nothing behind that a later look at the map would bring back', async () => {
      const { data, map, run } = await closedMap()
      run(paint('ground', 2, 7))
      expect([...map.tileMaps()]).toHaveLength(0)
      data.layers[0].sprites = []
      expect(map.syncShadowToMapData()).toBe(false)
      expect(data.layers[0].sprites).toHaveLength(0)
    })
  })

  await describe('a size that is undone and done again while a stroke of ours is on its way', async () => {
    const size = (after: Pick<MapData, 'columns' | 'rows'>, spriteId: number) =>
      new ResizeMapCommand({
        before: { columns: 4, rows: 4 },
        after,
        fill: { layerId: 'ground', sprite: ref(spriteId) },
      })
    /** We draw before the step `drawnAt`, and the host gets it before the step `heardAt`. Answers with what lies on the cell on both sides, with the stroke and once it is undone. */
    const cellAfter = async (
      steps: readonly (readonly [Command, CommandDirection])[],
      [tileX, tileY]: readonly [number, number],
      { drawnAt, heardAt }: { readonly drawnAt: number; readonly heardAt: number },
    ) => {
      const [host, guest] = [await closedMap(), await closedMap()]
      const command = new PaintCellsCommand({
        layerId: 'ground',
        cells: [{ tileX, tileY, sprites: [ref(9)], previousSprites: [] }],
      })
      const hear = () => applyToClosedMap(host.map, { command, direction: 'apply', isFriends: true })
      for (const [at, [step, direction]] of steps.entries()) {
        if (at === drawnAt) applyToClosedMap(guest.map, { command, direction: 'apply' })
        if (at === heardAt) hear()
        const own: OwnEdit[] = at >= drawnAt && at < heardAt ? [{ command, direction: 'apply', lift: null }] : []
        applyToClosedMap(guest.map, { command: step, direction, isFriends: true }, own)
        applyToClosedMap(host.map, { command: step, direction })
      }
      if (heardAt === steps.length) hear()
      const cell = () =>
        [host, guest].map(
          ({ data }) => data.layers[0].sprites?.find(({ x, y }) => x === tileX && y === tileY)?.spriteId,
        )
      const withStroke = cell()
      for (const { map } of [host, guest]) applyToClosedMap(map, { command, direction: 'revert' })
      return { withStroke, without: cell() }
    }

    await it('lies on top of ground that a friend gave the cell in between, for both', async () => {
      const [wider, longer] = [size({ columns: 5, rows: 4 }, 1), size({ columns: 4, rows: 5 }, 2)]
      const steps = [
        [wider, 'apply'],
        [longer, 'apply'],
        [wider, 'revert'],
        [wider, 'redo'],
      ] as const
      // The corner is on the map since `longer`, and comes back with `wider`.
      for (const drawnAt of [2, 3]) {
        const { withStroke, without } = await cellAfter(steps, [4, 4], { drawnAt, heardAt: 4 })
        expect([withStroke, without]).toStrictEqual([
          [9, 9],
          [1, 1],
        ])
      }
    })

    await it('lies on top as well of a stroke, where a friend had moved that edge already the first time', async () => {
      const [first, second] = [size({ columns: 5, rows: 4 }, 1), size({ columns: 5, rows: 5 }, 2)]
      const steps = [
        [first, 'apply'],
        [second, 'apply'],
        [second, 'revert'],
        [second, 'redo'],
      ] as const
      // The stroke crosses the undo, and the size is done again on top of it.
      const { withStroke, without } = await cellAfter(steps, [4, 0], { drawnAt: 2, heardAt: 3 })
      expect([withStroke, without]).toStrictEqual([
        [2, 2],
        [2, 2],
      ])
    })
  })
}
