import { describe, expect, it } from '@gjsify/unit'
import type { ObjectPlacement, TileStamp } from '@pixelrpg/engine'
import { laidWords, takenWords, withoutThings } from './piece-words.ts'

const stamp = { columns: 2, rows: 1, spriteIds: [1, 2] }
const nobody = () => ({ name: '', leadsTo: null })

/** A piece with one thing of each of `defIds`. */
const holding = (defIds: readonly string[]): TileStamp => {
  const things = defIds.map((defId, x) => {
    const placement = { id: `${defId}${x}`, layerId: 'grass', tileX: x, tileY: 0, defId }
    return { layerId: 'grass', plane: 'ground' as const, level: 0, x, y: 0, placement }
  })
  return { ...stamp, piece: { mapId: 'field', layers: [], things } }
}

export default async () => {
  await describe('what is said about a piece of the map', async () => {
    await it('names what comes along, and the map behind a door, before anything else', async () => {
      const known = ({ defId = '' }: ObjectPlacement) => ({ name: defId, leadsTo: defId === 'Door' ? 'Room' : null })
      const said = (...defIds: string[]) => takenWords({ stamp: holding(defIds), atLimit: true }, known)
      expect(said('Door')).toBe('“Door” comes along and leads to “Room”.')
      expect(said('Sign')).toBe('Comes along: “Sign”.')
      expect(said('Sign', 'Door', 'Sign')).toBe('Come along: 2 × “Sign”, “Door”. “Door” leads to “Room”.')
      expect(said('Tom', 'Ann', 'Sign', 'Chest')).toBe('Come along: “Tom”, “Ann”, “Sign”, ….')
    })

    await it('can leave the things out, where there is something besides them', async () => {
      const layer = { layerId: 'grass', plane: 'ground' as const, level: 0, cells: [[], []] }
      const placement = { id: 'sign', layerId: 'grass', tileX: 0, tileY: 0, defId: 'sign' }
      const things = [{ layerId: 'grass', plane: 'ground' as const, level: 0, x: 0, y: 0, placement }]
      const piece = { mapId: 'field', layers: [layer], things }
      expect(withoutThings({ ...stamp, piece })).toStrictEqual({ ...stamp, piece: { mapId: 'field', layers: [layer] } })
      expect(withoutThings({ ...stamp, piece: { ...piece, layers: [] } })).toBe(null)
      expect(withoutThings(stamp)).toBe(null)
    })

    await it('says when there was nothing, and when the frame could not grow', async () => {
      expect(takenWords({ stamp: null, atLimit: false }, nobody)).toContain('nothing')
      expect(takenWords({ stamp, atLimit: true }, nobody)).toContain('bigger')
      expect(takenWords({ stamp, atLimit: false }, nobody)).toBe(null)
    })

    await it('says of a laid piece only what is missing', async () => {
      expect(laidWords({ closed: false, sheetGone: false })).toBe(null)
      expect(laidWords({ closed: true, sheetGone: false })).toContain('locked')
      expect(laidWords({ closed: false, sheetGone: true })).toContain('tileset')
    })
  })
}
