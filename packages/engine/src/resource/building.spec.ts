import { describe, expect, it } from '@gjsify/unit'

import {
  type BuildingInHand,
  type BuildingPlan,
  buildingSize,
  buildingStamp,
  drawnSize,
  tilesOfBuilding,
} from './building.ts'
import { HOUSE, ROOM } from './building.test-data.ts'

/** Row by row the tiles of every height, `9` on a wall as `41+9`. */
function drawn(plan: BuildingPlan, columns: number, rows: number, more: Partial<BuildingInHand> = {}): string[] {
  const stamp = buildingStamp({ plan, spriteSetId: 's', ...more }, { columns, rows })
  return Array.from({ length: stamp.rows }, (_, y) =>
    Array.from({ length: stamp.columns }, (_, x) =>
      stamp.piece.layers
        .flatMap(({ cells }) => cells[y * stamp.columns + x])
        .map(({ spriteId }) => spriteId)
        .join('+'),
    ).join(' '),
  )
}

const doorOf = (plan: BuildingPlan, columns: number, rows: number) => {
  const [door] = buildingStamp({ plan, spriteSetId: 's', doorId: 'door' }, { columns, rows }).piece.things ?? []
  return [door.x, door.y]
}

export default async () => {
  await describe('a building', async () => {
    await it('has its smallest size, however small one wants it', async () => {
      expect(drawn(HOUSE, 1, 1)).toStrictEqual(['10 11 12', '30 31 32', '40+9 41 42+9', '50 51 52'])
    })

    await it('repeats its middle and its walls, and gets more roof as it gets taller', async () => {
      expect(drawn(HOUSE, 5, 4)).toStrictEqual([
        '10 11 11 11 12',
        '30 31 31 31 32',
        '40 41+9 41 41+9 42',
        '50 51 51 51 52',
      ])
      const first = (rows: number) => drawn(HOUSE, 3, rows).map((row) => row.split(' ')[1])
      expect(first(6)).toStrictEqual(['11', '31', '41', '41', '41', '51'])
      expect(first(7)).toStrictEqual(['11', '21', '31', '41', '41', '41', '51'])
    })

    await it('has its windows the same on both sides and none above the door of an even width', async () => {
      const windows = (columns: number) =>
        drawn(HOUSE, columns, 4)[2]
          .split(' ')
          .flatMap((tile, x) => (tile.endsWith('+9') ? [x] : []))
      expect([4, 5, 6, 7, 8].map(windows)).toStrictEqual(
        [
          [0, 3],
          [1, 3],
          [1, 4],
          [1, 3, 5],
          [0, 2, 7, 5],
        ].map((xs) => [...xs].sort((a, b) => a - b)),
      )
    })

    await it('has its door in the middle, or left of it', async () => {
      expect([3, 4, 5, 6].map((columns) => doorOf(HOUSE, columns, 5))).toStrictEqual([
        [1, 4],
        [1, 4],
        [2, 4],
        [2, 4],
      ])
      expect(buildingStamp({ plan: HOUSE, spriteSetId: 's' }).piece.things).toBeUndefined()
    })

    await it('has the top rows above the hero and the rest below', async () => {
      const { layers } = buildingStamp({ plan: HOUSE, spriteSetId: 's' }).piece
      expect(layers.map(({ plane, cells }) => [plane, cells.map((cell) => cell.length).join('')])).toStrictEqual([
        ['ground', '000111212111'],
        ['overlay', '111000000000'],
      ])
    })

    await it('changes the colour of one part only', async () => {
      expect(drawn(HOUSE, 3, 4, { colours: [1] })).toStrictEqual(['10 11 12', '30 31 32', '60+9 61 62+9', '70 71 72'])
    })

    await it('repeats columns side by side as a block, and others each in its place', async () => {
      const row = (plan: Partial<BuildingPlan>, columns: number) =>
        drawn({ id: 'b', tiles: [[[1, 2, 3, 4, 5, 6]]], ...plan }, columns, 1)[0]
      expect(row({ wider: [1, 2] }, 10)).toBe('1 2 3 2 3 2 3 4 5 6')
      // The gable in the middle stays one, and the roof on both sides of it grows.
      const gable = { columns: [0, 2, 3, 5], wider: [1, 4] }
      expect(row(gable, 4)).toBe('1 3 4 6')
      expect(row(gable, 7)).toBe('1 2 3 4 5 6')
      expect(row(gable, 8)).toBe('1 2 2 3 4 5 5 6')
    })

    await it('is as wide as it says, whichever columns come again and whichever are in its smallest size', async () => {
      const tiles = [[[0, 1, 2, 3, 4]]]
      const picks = Array.from({ length: 31 }, (_, at) => [0, 1, 2, 3, 4].filter((x) => ((at + 1) >> x) & 1))
      for (const columns of picks) {
        for (const wider of picks) {
          const plan = { id: 'wall', tiles, columns, wider }
          const across = (more: number) =>
            drawnSize(plan, { columns: columns.length + more * wider.length, rows: 1 }).across
          expect(across(0)).toStrictEqual(columns)
          expect(across(2).length).toBe(columns.length + 2 * wider.length)
        }
      }
    })

    await it('keeps the ends of its smallest size where only a part of a block is in it', async () => {
      const across = (wider: number[]) =>
        drawnSize({ id: 'wall', tiles: [[[0, 1, 2, 3, 4]]], columns: [0, 2, 4], wider }, { columns: 5, rows: 1 }).across
      expect([across([0, 1]), across([1, 2]), across([3, 4])]).toStrictEqual([
        [0, 1, 0, 2, 4],
        [0, 2, 1, 2, 4],
        [0, 2, 4, 3, 4],
      ])
    })

    await it('has a floor with walls on it where one is inside, and only the floor in its way out', async () => {
      expect(drawn(ROOM, 5, 4)).toStrictEqual([
        '1+2 1+2 1+2 1+2 1+2',
        '1+2 1 1 1 1+2',
        '1+2 1 1 1 1+2',
        '1+3 1+5 1 1+3 1+5',
      ])
      expect(doorOf(ROOM, 5, 4)).toStrictEqual([2, 3])
      const gap = buildingStamp({ plan: { ...ROOM, inside: 'gap' }, spriteSetId: 's', doorId: 'door' })
      expect([gap.piece.things, gap.doorway]).toStrictEqual([undefined, { x: 1, y: 2 }])
      expect(tilesOfBuilding(ROOM).sort()).toStrictEqual([1, 2, 3, 4, 5])
    })

    await it('grows only the way it can', async () => {
      const stall: BuildingPlan = { id: 'stall', tiles: [[[1, 2, 3]]], wider: [1] }
      expect(buildingSize(stall, { columns: 6, rows: 6 })).toStrictEqual({ columns: 6, rows: 1 })
      expect(buildingSize({ id: 'hut', tiles: [[[1]]] }, { columns: 6, rows: 6 })).toStrictEqual({
        columns: 1,
        rows: 1,
      })
    })

    await it('names every tile it may show', async () => {
      expect(tilesOfBuilding(HOUSE).length).toBe(15 + 1 + 6)
    })
  })
}
