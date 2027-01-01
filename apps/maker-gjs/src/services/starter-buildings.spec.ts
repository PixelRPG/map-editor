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

    await it('are open above the hero, whatever the sheet says of their tiles', async () => {
      for (const { id } of STARTER_BUILDINGS) {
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
      expect(colours).toStrictEqual([['wall 4', 'roof 4'], ['wall 4', 'roof 4'], ['stone 4', 'flag 3'], ['awning 2']])
    })

    await it('are not there where a sheet has lost one of their tiles, and have no colour that lacks one', async () => {
      const there = (sheet: SpriteSetData) => STARTER_BUILDINGS.map((building) => planOf(building, sheet))
      expect(there(without(18, 15)).map(Boolean)).toStrictEqual([false, false, true, true])
      // The gable is on one of them only.
      expect(there(without(20, 21)).map(Boolean)).toStrictEqual([true, false, true, true])
      expect(there(without(45, 8)).map(Boolean)).toStrictEqual([true, true, false, true])
      expect(there(without(13, 4)).map(Boolean)).toStrictEqual([true, true, true, false])
      const [house] = there(without(32, 16))
      expect(house?.parts[0].colours.map(({ name }) => name)).toStrictEqual(['Sand', 'Grey', 'Brown'])
      expect(house?.plan.colours?.map(({ tiles }) => tiles.length)).toStrictEqual([3, 4])
    })
  })
}
