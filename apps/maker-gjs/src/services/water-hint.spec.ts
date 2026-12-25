import { describe, expect, it } from '@gjsify/unit'
import type { Command, TileProperties } from '@pixelrpg/engine'
import { CoachMarksService } from './coach-marks.service.ts'
import { WaterHint } from './water-hint.ts'

const paint = (x: number, kind = 'tile.paint'): Command =>
  ({
    kind,
    payload: {},
    footprint: () => ({
      layerId: 'l',
      tiles: [
        { tileX: 0, tileY: 0 },
        { tileX: x, tileY: 0 },
      ],
    }),
  }) as unknown as Command

/** Grass at 0, a lake at 1, a pool with a rim at 2. */
const GROUND: TileProperties[] = [
  { surface: 'grass' },
  { surface: 'water', swimmable: true },
  { surface: 'water' },
] as TileProperties[]

const setup = () => {
  const said: boolean[] = []
  const game = { canSwim: false }
  const hint = new WaterHint(new CoachMarksService(), {
    tile: (_map, x) => GROUND[x],
    canSwim: () => game.canSwim,
    say: (canSwim) => said.push(canSwim),
  })
  return { said, game, hint }
}

export default async () => {
  await describe('WaterHint', async () => {
    await it('speaks at the first water and never again', async () => {
      const { said, hint } = setup()
      hint.commandDone('m', paint(0))
      expect(said).toStrictEqual([])
      hint.commandDone('m', paint(1))
      hint.commandDone('m', paint(1))
      expect(said).toStrictEqual([false])
    })

    await it('says the other thing once too, where the hero can swim', async () => {
      const { said, game, hint } = setup()
      hint.commandDone('m', paint(1))
      game.canSwim = true
      hint.commandDone('m', paint(1))
      hint.commandDone('m', paint(1))
      expect(said).toStrictEqual([false, true])
    })

    await it('stays quiet about water no switch changes, about what others paint and about erasing', async () => {
      const { said, hint } = setup()
      hint.commandDone('m', paint(2))
      hint.commandDone('m', paint(1), 'peer')
      hint.commandDone('m', paint(1, 'tile.erase'))
      expect(said).toStrictEqual([])
    })
  })
}
