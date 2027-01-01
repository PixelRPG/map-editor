import { describe, expect, it } from '@gjsify/unit'

import { buildingStamp } from '../resource/building.ts'
import { HOUSE, ROOM } from '../resource/building.test-data.ts'
import type { NamedBuilding } from '../resource/sheet-building.ts'
import { BuildingFinder, type FoundBuilding } from './find-building.ts'
import type { PictureAt } from './tile-surface.ts'

const SHEET = 'sheet'
const GRASS = 500

const named = (name: string, plan: NamedBuilding['plan'], colours: readonly string[] = []): NamedBuilding => ({
  name,
  plan,
  parts: (plan.colours ?? []).map(({ id }) => ({
    id,
    name: 'Wall',
    colours: colours.map((one, tile) => ({ name: one, tile })),
  })),
})
const BUILDINGS = [named('House', HOUSE, ['Sand', 'Grey']), named('Room', ROOM)]
const [house, room] = BUILDINGS

/** A meadow one puts buildings on as the brush does: what lay on the ground makes room. */
class Field {
  private readonly tiles = new Map<string, PictureAt[]>()

  build({ plan }: NamedBuilding, [left, top]: readonly number[], [columns, rows]: readonly number[], colour = 0) {
    const stamp = buildingStamp({ plan, spriteSetId: SHEET, colours: [colour] }, { columns, rows })
    for (const { plane = 'ground', cells } of stamp.piece.layers) {
      for (const [i, stack] of cells.entries()) {
        if (stack.length === 0) continue
        const at = `${left + (i % stamp.columns)},${top + Math.floor(i / stamp.columns)}`
        const others = this.at(at).filter((one) => one.plane !== plane)
        this.tiles.set(at, [...others, ...stack.map(({ spriteId }) => picture(spriteId, plane))])
      }
    }
    return this
  }

  /** What somebody paints by hand with one tile. */
  paint(at: string, spriteId: number) {
    this.tiles.set(at, [...this.at(at).filter(({ plane }) => plane !== 'ground'), picture(spriteId, 'ground')])
    return this
  }

  clear(at: string): void {
    this.tiles.delete(at)
  }

  get finder(): BuildingFinder {
    return new BuildingFinder({
      picturesAt: (x, y) =>
        x < 0 || y < 0 || x > 40 || y > 40
          ? []
          : this.at(`${x},${y}`).toSorted((a, b) => Number(b.plane === 'overlay') - Number(a.plane === 'overlay')),
      buildingsOf: (id) => (id === SHEET ? BUILDINGS : []),
    })
  }

  private at(key: string): PictureAt[] {
    return this.tiles.get(key) ?? [picture(GRASS, 'ground')]
  }
}

const picture = (spriteId: number, plane: PictureAt['plane']): PictureAt => ({
  spriteSetId: SHEET,
  spriteId,
  solid: false,
  layerId: plane,
  plane,
})

const told = (found: FoundBuilding | null) =>
  found && `${found.name} ${found.area.x},${found.area.y} ${found.area.columns}x${found.area.rows}`

export default async () => {
  await describe('the building at a tile', async () => {
    await it('is the same from each of its tiles, and has all of them', async () => {
      const { finder } = new Field().build(house, [2, 3], [7, 6], 1)
      const all = Array.from({ length: 42 }, (_, i) => told(finder.at(2 + (i % 7), 3 + Math.floor(i / 7))))
      expect([...new Set(all)]).toStrictEqual(['House, grey wall 2,3 7x6'])
      // Three windows lie on each of the three rows of its wall.
      expect(finder.at(2, 3)?.cells.length).toBe(42 + 3 * 3)
      expect([finder.at(1, 3), finder.at(9, 3), finder.at(2, 9)]).toStrictEqual([null, null, null])
    })

    await it('is never the one beside it, wall to wall and back to back', async () => {
      const field = new Field()
      for (const [x, y] of [
        [0, 0],
        [5, 0],
        [0, 5],
        [5, 5],
      ]) {
        field.build(house, [x, y], [5, 5])
      }
      const { finder } = field
      expect([
        told(finder.at(4, 2)),
        told(finder.at(5, 2)),
        told(finder.at(4, 6)),
        told(finder.at(5, 9)),
      ]).toStrictEqual(['House 0,0 5x5', 'House 5,0 5x5', 'House 0,5 5x5', 'House 5,5 5x5'])
      expect(finder.on([...Array(100).keys()].map((i) => ({ x: i % 10, y: Math.floor(i / 10) }))).length).toBe(4)
    })

    await it('is one with a wall somebody painted over, and still not the one beside it', async () => {
      const field = new Field().build(house, [0, 0], [5, 5]).build(house, [5, 0], [5, 5], 1)
      // A hole in the wall between them, another tile of the same house, and one in another colour.
      field.paint('4,2', 900).paint('5,2', 900).paint('2,3', 11).paint('7,4', 51)
      const { finder } = field
      expect([told(finder.at(0, 4)), told(finder.at(9, 4))]).toStrictEqual([
        'House 0,0 5x5',
        'House, grey wall 5,0 5x5',
      ])
      // What was painted there is none of it.
      expect(finder.at(4, 2)).toBe(null)
      expect(finder.at(0, 4)?.cells.some(({ x, y }) => (x === 4 && y === 2) || (x === 2 && y === 3))).toBe(false)
      expect(finder.at(9, 4)?.cells.some(({ x, y }) => x === 7 && y === 4)).toBe(true)
    })

    await it('is none where one whole side is gone', async () => {
      const field = new Field().build(house, [0, 0], [5, 5]).build(house, [5, 0], [5, 5])
      for (const y of [0, 1, 2, 3, 4]) field.clear(`5,${y}`)
      const { finder } = field
      expect([told(finder.at(7, 2)), told(finder.at(2, 2))]).toStrictEqual([null, 'House 0,0 5x5'])
    })

    await it('is the one in front where its ridge lies over another', async () => {
      const { finder } = new Field().build(house, [0, 0], [5, 5]).build(house, [1, 4], [3, 5], 1)
      expect([told(finder.at(2, 4)), told(finder.at(0, 4)), told(finder.at(2, 3))]).toStrictEqual([
        'House, grey wall 1,4 3x5',
        'House 0,0 5x5',
        'House 0,0 5x5',
      ])
    })

    await it('is a room from its floor too, and no path of the same tiles beside it', async () => {
      const { finder } = new Field().build(room, [0, 0], [6, 5]).paint('7,2', 1).build(room, [0, 5], [6, 4])
      expect([told(finder.at(3, 2)), told(finder.at(3, 7)), finder.at(7, 2)]).toStrictEqual([
        'Room 0,0 6x5',
        'Room 0,5 6x4',
        null,
      ])
      expect(finder.at(3, 2)?.cells.length).toBe(6 * 5 * 2 - 4 * 3 - 1)
    })
  })
}
