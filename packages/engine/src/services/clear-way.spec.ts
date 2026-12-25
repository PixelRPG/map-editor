import { describe, expect, it } from '@gjsify/unit'
import { isWayClear } from './clear-way.ts'

/** `.` open, `#` closed, from A to B. */
function clear(...rows: string[]): boolean {
  const find = (mark: string) => {
    const tileY = rows.findIndex((row) => row.includes(mark))
    return { tileX: rows[tileY].indexOf(mark), tileY }
  }
  return isWayClear(find('A'), find('B'), (x, y) => (rows[y]?.[x] ?? '#') !== '#')
}

export default async () => {
  await describe('a straight way', async () => {
    await it('is free along a row, over a corner and to where one is', async () => {
      expect(clear('A..B')).toBe(true)
      expect(clear('A..', '...', '..B')).toBe(true)
      expect(isWayClear({ tileX: 1, tileY: 1 }, { tileX: 1, tileY: 1 }, () => false)).toBe(true)
    })

    await it('is not with a wall on it, a corner in the way or a closed end', async () => {
      expect(clear('A.#B')).toBe(false)
      expect(clear('A#', '.B')).toBe(false)
      expect(clear('A#.', '..B')).toBe(false)
      expect(isWayClear({ tileX: 0, tileY: 0 }, { tileX: 2, tileY: 0 }, (x) => x < 2)).toBe(false)
    })
  })
}
