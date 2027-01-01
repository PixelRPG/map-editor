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

/** Every building in some sizes, and in every colour. */
const built = STARTER_BUILDINGS.flatMap((building) => {
  const planned = planOf(building, STARTER)
  if (!planned) throw new Error(`no ${building.id}`)
  return SIZES.flatMap((size) =>
    [0, 1, 2, 3].map((colour) =>
      buildingStamp({ plan: planned.plan, spriteSetId: 's', doorId: 'door', colours: [colour, colour] }, size),
    ),
  )
})

const without = (column: number, row: number): SpriteSetData => ({
  ...STARTER,
  sprites: STARTER.sprites.filter(({ col, row: r }) => col !== column || r !== row),
})

export default async () => {
  await describe('the houses of the starter', async () => {
    await it('stop the hero everywhere below the ridge, where the door stands too', async () => {
      for (const { piece, columns, rows } of built) {
        const [ground] = piece.layers
        const stops = ground.cells.map((stack) => stack.some(({ spriteId }) => byId.get(spriteId)?.solid === true))
        expect(stops).toStrictEqual(stops.map((_, index) => index >= columns))
        expect(piece.things?.map(({ y }) => y)).toStrictEqual([rows - 1])
      }
    })

    await it('have the ridge above the hero, of roofs whose top one walks behind', async () => {
      const crowns = (STARTER.pieces ?? []).flatMap(({ col, row, columns, above = 0 }) =>
        Array.from(
          { length: columns * above },
          (_, i) => (row + Math.floor(i / columns)) * STARTER.columns + col + (i % columns),
        ),
      )
      for (const { piece } of built) {
        const above = piece.layers.find(({ plane }) => plane === 'overlay')
        const ridge = above?.cells.flat().map(({ spriteId }) => spriteId) ?? []
        expect(ridge.length > 0 && ridge.every((id) => crowns.includes(id))).toBe(true)
      }
    })

    await it('have a wall and a roof in four colours each', async () => {
      for (const building of STARTER_BUILDINGS) {
        const parts = planOf(building, STARTER)?.parts ?? []
        expect(parts.map(({ id, colours }) => [id, new Set(colours.map(({ tile }) => tile)).size])).toStrictEqual([
          ['wall', 4],
          ['roof', 4],
        ])
      }
    })

    await it('are not there where a sheet has lost one of their tiles, and have no colour that lacks one', async () => {
      const there = (sheet: SpriteSetData) => STARTER_BUILDINGS.map((building) => planOf(building, sheet))
      expect(there(without(18, 15))).toStrictEqual([null, null])
      // The gable is on one of them only.
      expect(there(without(20, 21)).map(Boolean)).toStrictEqual([true, false])
      const [house] = there(without(32, 16))
      expect(house?.parts[0].colours.map(({ name }) => name)).toStrictEqual(['Sand', 'Grey', 'Brown'])
      expect(house?.plan.colours?.map(({ tiles }) => tiles.length)).toStrictEqual([3, 4])
    })
  })
}
