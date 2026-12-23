import { describe, expect, it } from '@gjsify/unit'

import type { ZoneData, ZoneRun } from '../types/data/index.ts'
import { zoneCellsError } from '../types/data/ZoneData.ts'
import { addCells, removeCells, sharedCells, unzonedCells, zoneAt, zoneCellsWithin } from './zone-cells.ts'

const SIZE = { columns: 7, rows: 3 }

/** Every cell on its own, as a set the runs can be compared with. */
function cellsOf(runs: readonly ZoneRun[]): string[] {
  return runs.flatMap(([row, first, last]) => Array.from({ length: last - first + 1 }, (_, i) => `${row},${first + i}`))
}

/** The map's cells whose bit is set in `mask`, in runs. */
function patch(mask: number): ZoneRun[] {
  const loose: ZoneRun[] = []
  for (let bit = 0; bit < SIZE.columns * SIZE.rows; bit++) {
    const column = bit % SIZE.columns
    if (mask & (1 << bit)) loose.push([Math.floor(bit / SIZE.columns), column, column])
  }
  return addCells([], loose)
}

export default async () => {
  await describe('zone cells', async () => {
    await it('joins neighbours in a row, and only there', async () => {
      expect(addCells([[2, 4, 6]], [[2, 7, 8]])).toStrictEqual([[2, 4, 8]])
      expect(addCells([[2, 4, 6]], [[2, 8, 9]])).toStrictEqual([
        [2, 4, 6],
        [2, 8, 9],
      ])
      expect(addCells([[2, 4, 6]], [[3, 4, 6]])).toStrictEqual([
        [2, 4, 6],
        [3, 4, 6],
      ])
      expect(addCells([[2, 0, 9]], [[2, 3, 4]])).toStrictEqual([[2, 0, 9]])
    })

    await it('gives the same runs whatever the order of painting', async () => {
      const cells: ZoneRun[] = [
        [1, 3, 3],
        [0, 2, 2],
        [1, 1, 1],
        [1, 2, 2],
        [0, 2, 2],
      ]
      const forward = cells.reduce<ZoneRun[]>((runs, cell) => addCells(runs, [cell]), [])
      const backward = cells.reduceRight<ZoneRun[]>((runs, cell) => addCells(runs, [cell]), [])
      expect(forward).toStrictEqual([
        [0, 2, 2],
        [1, 1, 3],
      ])
      expect(backward).toStrictEqual(forward)
      expect(addCells([], cells)).toStrictEqual(forward)
    })

    await it('cuts a hole, an edge and a whole run', async () => {
      expect(
        removeCells(
          [[1, 0, 9]],
          [
            [1, 0, 1],
            [1, 4, 5],
            [1, 9, 9],
          ],
        ),
      ).toStrictEqual([
        [1, 2, 3],
        [1, 6, 8],
      ])
      expect(removeCells([[1, 2, 3]], [[1, 0, 9]])).toStrictEqual([])
      expect(
        removeCells(
          [
            [1, 0, 2],
            [1, 4, 6],
          ],
          [[1, 2, 4]],
        ),
      ).toStrictEqual([
        [1, 0, 1],
        [1, 5, 6],
      ])
    })

    await it('agrees with sets of single cells, on many shapes', async () => {
      const full = 1 << (SIZE.columns * SIZE.rows)
      let seed = 1
      const next = () => {
        seed = (seed * 48271) % 2147483647
        return seed % full
      }
      for (let round = 0; round < 300; round++) {
        const [a, b] = [next(), next()]
        for (const [runs, mask] of [
          [addCells(patch(a), patch(b)), a | b],
          [removeCells(patch(a), patch(b)), a & ~b],
          [sharedCells(patch(a), patch(b)), a & b],
        ] as const) {
          expect(cellsOf(runs).join(' ')).toBe(cellsOf(patch(mask)).join(' '))
          expect(zoneCellsError(runs, SIZE)).toBe(null)
        }
      }
    })

    await it('changes none of the lists it is given', async () => {
      const a = Object.freeze([Object.freeze([0, 0, 3] as const), Object.freeze([1, 0, 3] as const)])
      const b = Object.freeze([Object.freeze([0, 2, 5] as const)])
      addCells(a, b)
      removeCells(a, b)
      sharedCells(a, b)
      expect(a).toStrictEqual([
        [0, 0, 3],
        [1, 0, 3],
      ])
    })
  })

  await describe('zones of a map', async () => {
    const pond: ZoneData = { id: 'pond', name: 'Pond', cells: [[2, 1, 3]] }
    const wood: ZoneData = { id: 'wood', name: 'Wood', cells: [[2, 4, 5]] }
    const map = { zones: [pond, wood] }

    await it('finds the zone at a tile, both ends of a run included', async () => {
      expect(zoneAt(map, 1, 2)).toBe(pond)
      expect(zoneAt(map, 3, 2)).toBe(pond)
      expect(zoneAt(map, 4, 2)).toBe(wood)
      expect(zoneAt(map, 0, 2)).toBe(null)
      expect(zoneAt(map, 2, 1)).toBe(null)
      expect(zoneAt({}, 2, 1)).toBe(null)
    })

    await it('says who holds which part of an area, and what nobody holds', async () => {
      const area: ZoneRun[] = [[2, 0, 4]]
      expect(zoneCellsWithin(map, area)).toStrictEqual([
        { zoneId: 'pond', cells: [[2, 1, 3]] },
        { zoneId: 'wood', cells: [[2, 4, 4]] },
      ])
      expect(unzonedCells(map, area)).toStrictEqual([[2, 0, 0]])
      expect(zoneCellsWithin({}, area)).toStrictEqual([])
    })
  })
}
