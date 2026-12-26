import { describe, expect, it } from '@gjsify/unit'
import { laidWords, takenWords, withoutThings } from './piece-words.ts'

const stamp = { columns: 2, rows: 1, spriteIds: [1, 2] }

export default async () => {
  await describe('what is said about a piece of the map', async () => {
    await it('counts the things that come along, before anything else', async () => {
      expect(takenWords({ stamp, things: 2, atLimit: true })).toBe('2 things come along.')
      expect(takenWords({ stamp, things: 1, atLimit: false })).toBe('1 thing comes along.')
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
      expect(takenWords({ stamp: null, things: 0, atLimit: false })).toContain('nothing')
      expect(takenWords({ stamp, things: 0, atLimit: true })).toContain('bigger')
      expect(takenWords({ stamp, things: 0, atLimit: false })).toBe(null)
    })

    await it('says of a laid piece only what went another way', async () => {
      expect(laidWords({ moved: [], closed: false, sheetGone: false })).toBe(null)
      expect(laidWords({ moved: ['hero'], closed: false, sheetGone: false })).toBe(null)
      expect(laidWords({ moved: ['hero', 'overlay'], closed: false, sheetGone: false })).toContain('above the hero')
      expect(laidWords({ moved: ['hero'], closed: true, sheetGone: false })).toContain('locked')
      expect(laidWords({ moved: [], closed: false, sheetGone: true })).toContain('tileset')
    })
  })
}
