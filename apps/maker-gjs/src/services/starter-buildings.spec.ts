import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import { buildingStamp, type SpriteSetData } from '@pixelrpg/engine'

import { planOf, STARTER_BUILDINGS } from './starter-buildings.ts'

const STARTER = JSON.parse(
  new TextDecoder().decode(readFileSync('../../games/blank-starter/spritesets/roguelike.json')),
) as SpriteSetData
const byId = new Map(STARTER.sprites.map((sprite) => [sprite.id, sprite]))

const SIZES = [
  { columns: 1, rows: 1 },
  { columns: 6, rows: 7 },
  { columns: 9, rows: 10 },
]

/** One of them in some sizes, and in every colour. */
const builtOf = (wanted: string) => {
  const building = STARTER_BUILDINGS.find(({ id }) => id === wanted)
  const planned = building && planOf(building, STARTER)
  if (!planned) throw new Error(`no ${wanted}`)
  return SIZES.flatMap((size) =>
    [0, 1, 2, 3].map((colour) => {
      const colours = planned.parts.map((part) => Math.min(colour, part.colours.length - 1))
      return buildingStamp({ plan: planned.plan, spriteSetId: 's', doorId: 'door', colours }, size)
    }),
  )
}
const houses = ['house', 'house-gable'].flatMap(builtOf)

/** The ground of a building row by row: `#` where nobody gets through, `-` where a tile is open, `.` where none is. */
const plainly = ({ piece, columns }: ReturnType<typeof buildingStamp>) =>
  Array.from({ length: piece.layers[0].cells.length / columns }, (_, row) =>
    piece.layers[0].cells
      .slice(row * columns, (row + 1) * columns)
      .map((stack) => (stack.length === 0 ? '.' : stack.some(({ spriteId }) => byId.get(spriteId)?.solid) ? '#' : '-'))
      .join(''),
  )

const without = (column: number, row: number): SpriteSetData => ({
  ...STARTER,
  sprites: STARTER.sprites.filter(({ col, row: r }) => col !== column || r !== row),
})

export default async () => {
  await describe('the buildings of the starter', async () => {
    await it('are houses that stop the hero everywhere below the ridge, where the door stands too', async () => {
      for (const { piece, columns, rows } of houses) {
        const [ground] = piece.layers
        const stops = ground.cells.map((stack) => stack.some(({ spriteId }) => byId.get(spriteId)?.solid === true))
        expect(stops).toStrictEqual(stops.map((_, index) => index >= columns))
        expect(piece.things?.map(({ y }) => y)).toStrictEqual([rows - 1])
      }
    })

    await it('are a castle with a gate between two towers, closed all around', async () => {
      const [smallest, wider, tallest] = [0, 4, 8].map((i) => builtOf('castle')[i])
      expect(plainly(smallest)).toStrictEqual(['.......', '###.###', '#######', '#######', '#######'])
      expect(plainly(tallest)).toStrictEqual([
        '.........',
        '###...###',
        ...Array.from({ length: 8 }, () => '#########'),
      ])
      expect([smallest, wider, tallest].map(({ doorway }) => doorway)).toStrictEqual([
        { x: 3, y: 4 },
        { x: 3, y: 6 },
        { x: 4, y: 9 },
      ])
    })

    await it('are a stall of three rows, where somebody can stand between the cloth and the counter', async () => {
      const [smallest, wider] = [0, 4].map((i) => builtOf('stall')[i])
      expect(plainly(smallest)).toStrictEqual(['...', '#.#', '###'])
      expect(plainly(wider)).toStrictEqual(['......', '#....#', '######'])
      expect([smallest.doorway, smallest.piece.things]).toStrictEqual([undefined, undefined])
    })

    await it('are a room and a cave one is inside of, closed all around but for one way out', async () => {
      const [smallest, wider] = [0, 4].map((i) => builtOf('room')[i])
      expect(plainly(smallest)).toStrictEqual(['#####', '#####', '#---#', '#---#', '##-##'])
      expect(plainly(wider)).toStrictEqual(['######', '######', ...Array(4).fill('#----#'), '##-###'])
      for (const id of ['room', 'cave']) {
        for (const stamp of builtOf(id)) {
          const rows = plainly(stamp)
          const way = { x: Math.floor((stamp.columns - 1) / 2), y: stamp.rows - 1 }
          const open = rows.flatMap((row, y) => [...row].flatMap((sign, x) => (sign === '-' ? [{ x, y }] : [])))
          const isInside = ({ x, y }: { x: number; y: number }) =>
            x > 0 && x < stamp.columns - 1 && y > 1 && y < stamp.rows - 1
          expect(open.filter((at) => !isInside(at))).toStrictEqual([way])
          expect(open.length).toBe((stamp.columns - 2) * (stamp.rows - 3) + 1)
          expect(stamp.doorway).toStrictEqual(way)
          // One just walks into a cave.
          expect(stamp.piece.things?.map(({ x, y }) => ({ x, y }))).toStrictEqual(id === 'room' ? [way] : undefined)
        }
      }
    })

    await it('are a cave whose rocks are never the same beside each other', async () => {
      const rows = (stamp: ReturnType<typeof buildingStamp>) =>
        stamp.piece.layers[0].cells.map((stack) => stack.at(1)?.spriteId)
      for (const stamp of builtOf('cave')) {
        const rocks = rows(stamp)
        rocks.forEach((rock, i) => {
          if (rock === undefined || i < stamp.columns * 2) return
          const isLast = i % stamp.columns === stamp.columns - 1
          expect(!isLast && rocks[i + 1] === rock).toBe(false)
          expect(rocks[i + stamp.columns] === rock).toBe(false)
        })
      }
    })

    await it('are open above the hero, whatever the sheet says of their tiles', async () => {
      for (const { id } of STARTER_BUILDINGS.filter(({ above }) => above)) {
        for (const { piece } of builtOf(id)) {
          const above = piece.layers.find(({ plane }) => plane === 'overlay')?.cells.flat() ?? []
          expect([id, above.length > 0, above.every(({ solid }) => solid === false)]).toStrictEqual([id, true, true])
        }
      }
    })

    await it('are houses with the ridge above the hero, of roofs whose top one walks behind', async () => {
      const crowns = (STARTER.pieces ?? []).flatMap(({ col, row, columns, above = 0 }) =>
        Array.from(
          { length: columns * above },
          (_, i) => (row + Math.floor(i / columns)) * STARTER.columns + col + (i % columns),
        ),
      )
      for (const { piece } of houses) {
        const above = piece.layers.find(({ plane }) => plane === 'overlay')
        const ridge = above?.cells.flat().map(({ spriteId }) => spriteId) ?? []
        expect(ridge.length > 0 && ridge.every((id) => crowns.includes(id))).toBe(true)
      }
    })

    await it('have all colours of their parts, each another picture', async () => {
      const colours = STARTER_BUILDINGS.map((building) =>
        planOf(building, STARTER)?.parts.map(
          ({ id, colours }) => `${id} ${new Set(colours.map(({ tile }) => tile)).size}`,
        ),
      )
      expect(colours).toStrictEqual([
        ['wall 4', 'roof 4'],
        ['wall 4', 'roof 4'],
        ['stone 4', 'flag 3'],
        ['awning 2'],
        ['wall 4', 'floor 4'],
        ['stone 4', 'rock 4'],
      ])
    })

    await it('are not there where a sheet has lost one of their tiles, and have no colour that lacks one', async () => {
      const gone = (column: number, row: number) =>
        STARTER_BUILDINGS.filter((building) => !planOf(building, without(column, row))).map(({ id }) => id)
      expect(gone(18, 15)).toStrictEqual(['house', 'house-gable'])
      // The gable is on one of them only.
      expect(gone(20, 21)).toStrictEqual(['house-gable'])
      expect(gone(45, 8)).toStrictEqual(['castle'])
      expect(gone(13, 4)).toStrictEqual(['stall'])
      expect(gone(14, 12)).toStrictEqual(['room'])
      // One of the rocks that take turns.
      expect(gone(56, 21)).toStrictEqual(['cave'])
      const house = planOf(STARTER_BUILDINGS[0], without(32, 16))
      expect(house?.parts[0].colours.map(({ name }) => name)).toStrictEqual(['Sand', 'Grey', 'Brown'])
      expect(house?.plan.colours?.map(({ tiles }) => tiles.length)).toStrictEqual([3, 4])
    })
  })
}
