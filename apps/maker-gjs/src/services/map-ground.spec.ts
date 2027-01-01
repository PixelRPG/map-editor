import { describe, expect, it } from '@gjsify/unit'
import type { MapData, SpriteSetData, SpriteSetResource, TileSprite } from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { groundProblem, groundsOfSheet, layGround, withGround } from './map-ground.ts'
import { noFiles } from './no-files.test-data.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

const [GRASS, TALL_GRASS, EDGE, PATH, TREE] = [1, 2, 3, 4, 5]
const named = (id: number, name: string) => ({ id, name }) as SpriteSetData['sprites'][number]
const MEADOW = {
  id: 'meadow',
  sprites: [
    named(GRASS, 'Grass'),
    named(TALL_GRASS, 'Grass'),
    named(EDGE, 'Edge of a path'),
    named(PATH, 'Path'),
    named(TREE, 'Tree'),
  ],
  floorSpriteId: GRASS,
  terrains: [
    { id: 'path', name: 'Path', overlay: true, tiles: { 0: EDGE, 255: PATH } },
    // One of lines alone, such as a fence, has nothing that could lie everywhere.
    { id: 'fence', name: 'Fence', overlay: true, tiles: { 0: TREE } },
  ],
} as unknown as SpriteSetData
const SHEETS = new Map([['meadow', { data: MEADOW } as SpriteSetResource]])

const tile = (x: number, spriteId: number): TileSprite & { x: number; y: number } => ({
  ...{ x, y: 0, spriteSetId: 'meadow', spriteId },
})
const mapOf = (...sprites: ReturnType<typeof tile>[]): MapData => ({
  ...({ id: 'm', name: 'M', columns: 4, rows: 1, tileWidth: 16, tileHeight: 16 } as MapData),
  layers: [
    { id: 'ground', name: 'Background', visible: true, plane: 'ground', sprites },
    { id: 'things', name: 'Things', visible: true, plane: 'hero', sprites: [tile(0, GRASS)] },
  ],
})
const FULL = mapOf(tile(0, GRASS), tile(1, TALL_GRASS), tile(2, GRASS), tile(2, EDGE), tile(3, GRASS))
const SAND = { spriteSetId: 'beach', spriteId: 9 }
const ids = (map: MapData, layer = 0) => map.layers[layer].sprites?.map(({ spriteId }) => spriteId)

/** A store as the window has it, on the game of `side`. */
function storeOf(side: Side): ProjectStore {
  const store = new ProjectStore(noFiles())
  store.liveEngine = () => side.engine
  store.setProject({ resource: side.resource, editHistories: side.histories } as unknown as LoadedProject)
  store.setCollabSession(side.session)
  return store
}

const settle = () => wait(20)
const ref = (spriteId: number) => ({ spriteSetId: 'terrain', spriteId })
/** Both have the room open: 4 x 1 tiles of 1, and one of 2 on the last. */
async function bothOpen() {
  const rig = await twoGames()
  const room = rig.host.map('room')
  Object.assign(room, { columns: 4, rows: 1, objectPlacements: [] })
  room.layers[0].sprites = [0, 1, 2, 3, 3].map((x, i) => ({ x, y: 0, ...ref(i === 4 ? 2 : 1) }))
  await rig.host.openMap('room')
  await rig.join()
  await rig.guest.openMap('room')
  return { rig, store: storeOf(rig.host) }
}
const laid = (side: Side) => {
  side.collect()
  return side.map('room').layers[0].sprites?.map(({ spriteId }) => spriteId)
}
const both = ({ host, guest }: Rig) => [host, guest].map((side) => [laid(side), side.map('room').floor?.spriteId])

export default async () => {
  await describe('another ground for a map', async () => {
    await it('comes in the place of every picture of the old one, and the rest stays', async () => {
      const now = withGround(FULL, SAND, SHEETS)
      expect(ids(now)).toStrictEqual([9, 9, 9, EDGE, 9])
      expect(ids(now, 1)).toStrictEqual([GRASS])
      expect(now.floor).toStrictEqual({ layerId: 'ground', ...SAND })
      expect([ids(FULL), FULL.floor]).toStrictEqual([[GRASS, TALL_GRASS, GRASS, EDGE, GRASS], undefined])
    })

    await it('says why it cannot: holes, or a layer that is locked or hidden', async () => {
      expect(groundProblem(FULL)).toBe(null)
      expect(groundProblem(mapOf(tile(0, GRASS)))).toStrictEqual({ kind: 'holes' })
      for (const change of [{ locked: true }, { visible: false }]) {
        const shut = { ...FULL, layers: [{ ...FULL.layers[0], ...change }, FULL.layers[1]] }
        expect(groundProblem(shut)).toStrictEqual({ kind: 'shut', layer: 'Background' })
      }
    })

    await it('offers what a sheet has to lie everywhere, each name once, and nothing of figures or furniture', async () => {
      expect(groundsOfSheet(MEADOW)).toStrictEqual([
        { spriteId: GRASS, name: 'Grass' },
        { spriteId: PATH, name: 'Path' },
      ])
      expect(groundsOfSheet({ ...MEADOW, kind: 'character' })).toStrictEqual([])
      expect(groundsOfSheet({ ...MEADOW, floorSpriteId: undefined, terrains: [] })).toStrictEqual([])
    })
  })

  await describe('another ground for the map two people have open', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs the DOM of GJS')
      return
    }

    await it('is there for both, and one undo and one redo take all of it', async () => {
      const { rig, store } = await bothOpen()
      const before = both(rig)
      const step = layGround(store, 'room', ref(3))
      await settle()
      const now = [[3, 3, 3, 3, 2], 3]
      expect(both(rig)).toStrictEqual([now, now])
      expect(step !== null && store.isNewestStep('room', step)).toBe(true)
      rig.host.engine?.undo()
      await settle()
      expect(both(rig)).toStrictEqual(before)
      expect(rig.host.histories.newest('room')).toBe(null)
      rig.host.engine?.redo()
      await settle()
      expect(both(rig)).toStrictEqual([now, now])
      await rig.close()
    })

    await it('is taken back with the map closed as well, for both', async () => {
      const { rig, store } = await bothOpen()
      const before = both(rig)
      const step = layGround(store, 'room', ref(3))
      await settle()
      rig.host.closeMap()
      expect(step && store.undoStep('room', step)).toBe(true)
      await settle()
      expect(both(rig)).toStrictEqual(before)
      await rig.close()
    })

    await it('leaves what the friend painted since where it is', async () => {
      const { rig, store } = await bothOpen()
      layGround(store, 'room', ref(3))
      await settle()
      rig.guest.paint(0, 2, 3)
      await settle()
      rig.host.engine?.undo()
      await settle()
      expect(both(rig).map(([tiles]) => tiles)).toStrictEqual([
        [2, 1, 1, 1, 2],
        [2, 1, 1, 1, 2],
      ])
      await rig.close()
    })

    await it('changes nothing where it is that already, where the map is closed, or while friends play on it', async () => {
      const { rig, store } = await bothOpen()
      const before = both(rig)
      const { engine } = rig.host
      if (!engine) throw new Error('no map is open')
      // The tiles alone could change in such a run, and the floor of the map could not.
      const { mayEdit } = engine
      engine.mayEdit = ({ kind }) => kind !== 'map.floor'
      expect(layGround(store, 'room', ref(3))).toBe(null)
      engine.mayEdit = mayEdit
      expect(layGround(store, 'cave', ref(3))).toBe(null)
      expect(both(rig)).toStrictEqual(before)
      layGround(store, 'room', ref(3))
      expect(layGround(store, 'room', ref(3))).toBe(null)
      await rig.close()
    })
  })
}
