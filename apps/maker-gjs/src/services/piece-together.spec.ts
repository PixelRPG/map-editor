/** A copied piece of the map while two people draw on it: it arrives whole, and undo takes back only one's own. */

import { describe, expect, it } from '@gjsify/unit'
import {
  type BuildingPlan,
  buildingStamp,
  EngineEvent,
  executeCommandOnScene,
  layBuilding,
  isPieceStamp,
  layPiece,
  type MapScene,
  type PieceStamp,
  PlaceObjectCommand,
  type SpriteSetReference,
  takePiece,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { type Rig, type Side, stroke, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(30)
const SIZE = 64

/** Both on a big map with a lawn and a wall over it, `piece` tiles square. */
async function together(piece: number): Promise<Rig> {
  const rig = await twoGames()
  const map = rig.host.map('room')
  map.columns = SIZE
  map.rows = SIZE
  const tiles = (spriteId: number) =>
    Array.from({ length: piece * piece }, (_, index) => ({
      x: index % piece,
      y: Math.floor(index / piece),
      spriteSetId: 'terrain',
      spriteId,
    }))
  map.layers[0].sprites = tiles(1)
  map.layers.push({ id: 'walls', name: 'Walls', visible: true, plane: 'hero', sprites: tiles(2) })
  await rig.host.openMap('room')
  await rig.join()
  await rig.guest.openMap('room')
  return rig
}

/** Take the square at the top left and lay it at `x`, `y`, as the hand on the map does. */
function copy(side: Side, size: number, x: number, y: number): void {
  const { stamp } = takePiece(sceneOf(side), { x: 0, y: 0, columns: size, rows: size })
  if (!isPieceStamp(stamp)) throw new Error('nothing was taken')
  lay(side, stamp, x, y)
}

function lay(side: Side, stamp: PieceStamp, x: number, y: number): void {
  const [scene, events] = [sceneOf(side), side.engine?.events]
  if (!events) throw new Error('no map')
  const bring = () => {
    const sheet: SpriteSetReference = { id: 'terrain', path: '', type: 'spriteset', firstGid: 1 }
    scene.mapResource?.mapData?.spriteSets?.push(sheet)
  }
  events.once(EngineEvent.PIECE_SHEETS_WANTED, bring)
  const laid = layPiece({ scene, stamp, origin: { x, y }, events }, (command, partOf) =>
    executeCommandOnScene(scene, events, command, undefined, partOf),
  )
  if (!laid) throw new Error('nothing was laid')
}

const sceneOf = ({ engine }: Side) => engine?.excalibur?.currentScene as MapScene

const BARN: BuildingPlan = {
  id: 'barn',
  tiles: [Array.from({ length: 2 }, () => [2, 2, 2])],
  wider: [1],
  taller: [0],
  door: { x: 1, y: 1 },
}

/** Build a barn from `x`, `y` on, as big as somebody pulls it. */
function build(side: Side, [x, y, columns, rows]: readonly [number, number, number, number]): void {
  const [scene, events] = [sceneOf(side), side.engine?.events]
  const bounds = scene.mapResource?.mapData
  if (!events || !bounds) throw new Error('no map')
  const stamp = buildingStamp({ plan: BARN, spriteSetId: 'terrain' }, { columns, rows })
  const step = layBuilding({ scene, stamp, origin: { x, y }, bounds, events }, (command, partOf) =>
    executeCommandOnScene(scene, events, command, undefined, partOf),
  )
  if (!step) throw new Error('nothing was built')
}

/** How many tiles each layer has in the row `y`. */
function filled(side: Side, y: number): number[] {
  side.row('room')
  return side.map('room').layers.map(({ sprites = [] }) => sprites.filter((tile) => tile.y === y).length)
}

export default async () => {
  await describe('a copied piece while two people draw', async () => {
    if (!DOM_AVAILABLE) return

    await it('arrives whole, however big it is, and goes again as a whole', async () => {
      const rig = await together(32)
      copy(rig.host, 32, 32, 32)
      await settle()
      expect(rig.guest.digest('room')).toBe(rig.host.digest('room'))
      expect([filled(rig.guest, 32), filled(rig.guest, 63)]).toStrictEqual([
        [32, 32],
        [32, 32],
      ])
      rig.host.engine?.undo()
      await settle()
      expect(filled(rig.guest, 32)).toStrictEqual([0, 0])
      expect(rig.guest.digest('room')).toBe(rig.host.digest('room'))
      await rig.close()
    })

    await it('has its things with it on both sides, and an undo takes them off again', async () => {
      const rig = await together(3)
      rig.host.engine?.executeCommand(
        new PlaceObjectCommand({ placement: { id: 'chest-1', layerId: 'walls', tileX: 1, tileY: 1, defId: 'chest' } }),
      )
      await settle()
      const before = rig.host.digest('room')
      copy(rig.host, 3, 5, 0)
      await settle()
      const chests = rig.guest.map('room').objectPlacements?.filter(({ layerId }) => layerId === 'walls')
      expect(chests?.map(({ tileX, tileY }) => [tileX, tileY])).toStrictEqual([
        [1, 1],
        [6, 1],
      ])
      expect(rig.guest.digest('room')).toBe(rig.host.digest('room'))
      rig.host.engine?.undo()
      await settle()
      expect(rig.host.digest('room')).toBe(before)
      expect(rig.guest.digest('room')).toBe(before)
      await rig.close()
    })

    await it('leaves a thing of it that the friend named since, and says so', async () => {
      for (const isCrossing of [false, true]) {
        const rig = await together(3)
        rig.host.engine?.executeCommand(
          new PlaceObjectCommand({
            placement: { id: 'chest-1', layerId: 'walls', tileX: 1, tileY: 1, defId: 'chest' },
          }),
        )
        await settle()
        copy(rig.host, 3, 5, 0)
        await settle()
        const copied = rig.guest.map('room').objectPlacements?.find(({ tileX }) => tileX === 6)
        if (!copied) throw new Error('no copy')
        const later: string[] = []
        rig.host.engine?.events.on(EngineEvent.FRIENDS_WORK_KEPT, ({ work }) => later.push(work))
        rig.guest.change('room', copied.id, (one) => ({ ...one, overrides: { name: 'Gold' } }))
        if (!isCrossing) await settle()
        const step = rig.host.engine?.stepByHand('undo')
        await settle()
        expect([step?.kept ?? [], later].flat()).toStrictEqual(['thing-changed'])
        for (const side of [rig.host, rig.guest]) {
          const names = side.map('room').objectPlacements?.map(({ tileX, overrides }) => [tileX, overrides?.name])
          expect(names?.filter(([, name]) => name)).toStrictEqual([[6, 'Gold']])
          expect(filled(side, 0)).toStrictEqual([3, 3])
        }
        expect(rig.guest.digest('room')).toBe(rig.host.digest('room'))
        await rig.close()
      }
    })

    await it('brings a tree with the layer its crown needs, and an undo takes both off again', async () => {
      const rig = await together(1)
      const before = rig.host.digest('room')
      const layer = { id: 'roof', name: 'Above', visible: true, sprites: [] }
      rig.host.engine?.events.once(EngineEvent.LAYER_WANTED, ({ plane, use }) => use({ ...layer, plane }))
      const cell = (spriteId: number) => [{ spriteSetId: 'terrain', spriteId }]
      // What `tallPiece` makes of a tree on a map without a layer above the hero.
      const stamp: PieceStamp = {
        columns: 1,
        rows: 2,
        spriteIds: [1, 5],
        piece: {
          mapId: 'room',
          layers: [
            { layerId: 'ground', plane: 'ground', level: 0, cells: [[], cell(5)] },
            { layerId: '', plane: 'overlay', level: 0, cells: [cell(1), []] },
          ],
        },
      }
      lay(rig.host, stamp, 4, 2)
      await settle()
      const found = (side: Side) => {
        side.row('room')
        return side
          .map('room')
          .layers.flatMap(({ id, sprites = [] }) => sprites.filter(({ x }) => x === 4).map(({ y }) => `${id} ${y}`))
      }
      for (const side of [rig.host, rig.guest]) expect(found(side)).toStrictEqual(['ground 3', 'roof 2'])
      expect(rig.guest.digest('room')).toBe(rig.host.digest('room'))
      rig.host.engine?.undo()
      await settle()
      for (const side of [rig.host, rig.guest]) expect(side.digest('room')).toBe(before)
      await rig.close()
    })

    await it('leaves what the friend painted on it since', async () => {
      const rig = await together(3)
      copy(rig.host, 3, 5, 0)
      await settle()
      rig.guest.engine?.executeCommand(stroke(6, 4, 1))
      await settle()
      rig.host.engine?.undo()
      await settle()
      for (const side of [rig.host, rig.guest]) {
        expect(side.row('room')).toStrictEqual({ 0: 1, 1: 1, 2: 1, 6: 4 })
        expect(filled(side, 0)).toStrictEqual([4, 3])
      }
      rig.host.engine?.redo()
      await settle()
      for (const side of [rig.host, rig.guest]) {
        expect(filled(side, 0)).toStrictEqual([6, 6])
        expect(side.map('room').layers[0].sprites?.find(({ x, y }) => x === 6 && y === 0)?.spriteId).toBe(4)
      }
      await rig.close()
    })

    await it('is one map with one start when both build over it in the same moment', async () => {
      const rig = await together(3)
      const inline = { id: 'start', name: 'Start', components: [{ type: 'spawn-point', spawnId: 'start' }] }
      const placement = { id: 'start', layerId: 'walls', tileX: 20, tileY: 20, inline }
      rig.host.engine?.executeCommand(new PlaceObjectCommand({ placement }))
      for (const side of [rig.host, rig.guest])
        side.engine?.events.on(EngineEvent.PIECE_SHEETS_WANTED, () =>
          sceneOf(side).mapResource?.mapData?.spriteSets?.push({
            ...{ id: 'terrain', path: '', type: 'spriteset', firstGid: 1 },
          } as SpriteSetReference),
        )
      await settle()
      build(rig.host, [18, 18, 5, 5])
      build(rig.guest, [19, 19, 6, 7])
      await settle()
      const startsOf = (side: Side) =>
        side.map('room').objectPlacements?.flatMap(({ id, tileX, tileY }) => (id === 'start' ? [[tileX, tileY]] : []))
      expect(rig.guest.digest('room')).toBe(rig.host.digest('room'))
      expect(startsOf(rig.host)?.length).toBe(1)
      for (const side of [rig.host, rig.guest]) side.engine?.undo()
      await settle()
      expect(rig.guest.digest('room')).toBe(rig.host.digest('room'))
      expect(startsOf(rig.guest)?.length).toBe(1)
      await rig.close()
    })
  })
}
