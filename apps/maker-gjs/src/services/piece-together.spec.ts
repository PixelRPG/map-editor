/** A copied piece of the map while two people draw on it: it arrives whole, and undo takes back only one's own. */

import { describe, expect, it } from '@gjsify/unit'
import {
  buildPieceCommand,
  EngineEvent,
  isPieceStamp,
  type MapScene,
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
function copy({ engine }: Side, size: number, x: number, y: number): void {
  const scene = engine?.excalibur?.currentScene as MapScene
  const { stamp } = takePiece(scene, { x: 0, y: 0, columns: size, rows: size })
  if (!engine || !isPieceStamp(stamp)) throw new Error('nothing was taken')
  const bring = () => {
    const sheet: SpriteSetReference = { id: 'terrain', path: '', type: 'spriteset', firstGid: 1 }
    scene.mapResource?.mapData?.spriteSets?.push(sheet)
  }
  engine.events.once(EngineEvent.PIECE_SHEETS_WANTED, bring)
  const command = buildPieceCommand({ scene, stamp, origin: { x, y }, events: engine.events })
  if (!command) throw new Error('nothing was laid')
  engine.executeCommand(command)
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
  })
}
