import { describe, expect, it } from '@gjsify/unit'
import { laidWords, takenWords } from './piece-words.ts'

const stamp = { columns: 2, rows: 1, spriteIds: [1, 2] }

export default async () => {
  await describe('what is said about a piece of the map', async () => {
    await it('names the things that stay, before anything else', async () => {
      expect(takenWords({ stamp, things: 2, atLimit: true })).toContain('people stay')
      expect(takenWords({ stamp: null, things: 1, atLimit: false })).toContain('people stay')
    })

    await it('says when there was nothing, and when the frame could not grow', async () => {
      expect(takenWords({ stamp: null, things: 0, atLimit: false })).toContain('nothing')
      expect(takenWords({ stamp, things: 0, atLimit: true })).toContain('bigger')
      expect(takenWords({ stamp, things: 0, atLimit: false })).toBe(null)
    })

    await it('says of a laid piece only what went another way', async () => {
      expect(laidWords({ moved: [], closed: false, sheetGone: false })).toBe(null)
      expect(laidWords({ moved: ['hero'], closed: false, sheetGone: false })).toContain('nearest')
      expect(laidWords({ moved: ['hero'], closed: true, sheetGone: false })).toContain('locked')
      expect(laidWords({ moved: [], closed: false, sheetGone: true })).toContain('tileset')
    })
  })
}
