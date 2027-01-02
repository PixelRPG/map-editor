/**
 * Water in a wall: a well, a fountain, a gap in a bridge. Something is thrown in, and nobody ever
 * gets in themselves, though the same game has water one can swim in.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Keys } from 'excalibur'
import { zFor } from '../components/tilemap-plane.component.ts'
import { GroundEffectComponent } from '../components/index.ts'
import { howAway } from '../services/away-things.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { EngineEvent } from '../types/index.ts'
import { carryField, note, stone } from './carry-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { type Field, ME, type Tile } from './two-heroes-rig.ts'

const ALL_OVER = 120
const WELL: readonly Tile[] = [
  [5, 5],
  [6, 5],
]
/** Solid, and its picture is a tile of water. */
const GAP = (at: Tile) => ({
  id: 'gap',
  at,
  components: [{ type: 'visual', spriteSetId: 'tiles', spriteId: 5 }, { type: 'collision' }],
})
const CRATE = (at: Tile) => ({ id: 'crate', at, components: [{ type: 'collision' }] })
/** As at the front of a fountain: one does something there, and it does not stop anybody. */
const WISH = (at: Tile) => ({
  id: 'wish',
  at,
  components: [
    { type: 'trigger', on: 'action-button' },
    { type: 'dialogue', lines: ['Plop!'] },
  ],
})

async function throwerAt(
  from: Tile,
  facing: 'up' | 'down' | 'left' | 'right',
  ground: Partial<Field> = {},
  make: typeof stone | typeof note = stone,
) {
  const { things = [], ...more } = ground
  const game = await carryField([], {
    start: [1, 9],
    wells: WELL,
    ...more,
    things: [make('thing', [2, 2]), ...things],
  })
  const fell: string[] = []
  game.engine.events.on(EngineEvent.THING_SPLASHED, ({ tileX, tileY }) => void fell.push(`${tileX},${tileY}`))
  game.stand(ME, [2, 3], 'up')
  if (make === note) game.putDown(ME)
  else game.use(ME)
  game.stand(ME, from, facing)
  expect(game.carried(ME)).toBe('thing')
  return { ...game, fell, at: () => game.tileOfThing('thing')?.join() ?? null }
}

async function falls(...args: Parameters<typeof throwerAt>) {
  const game = await throwerAt(...args)
  expect(game.word()).toMatch(/Throw$/)
  game.use(ME)
  game.frame(ALL_OVER)
  return [game.fell.join(' ') || null, game.at()]
}

export default async () => {
  await describe('a thing thrown into a well', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }

    await it('falls in from every side, and from two steps away', async () => {
      expect(await falls([5, 6], 'up')).toStrictEqual(['5,5', null])
      expect(await falls([5, 7], 'up')).toStrictEqual(['5,5', null])
      expect(await falls([5, 4], 'down')).toStrictEqual(['5,5', null])
      expect(await falls([4, 5], 'right')).toStrictEqual(['6,5', null])
      expect(await falls([8, 5], 'left')).toStrictEqual(['5,5', null])
      const game = await throwerAt([5, 7], 'up')
      game.use(ME)
      game.frame(ALL_OVER)
      expect(howAway(game.scene(), 'thing')).toBe('sank')
    })

    await it('lies before it again if somebody may still have to read it', async () => {
      expect(await falls([5, 7], 'up', {}, note)).toStrictEqual(['5,5', '5,6'])
      expect(await falls([3, 5], 'right', {}, note)).toStrictEqual(['6,5', '4,5'])
    })

    await it('falls through a gap in a bridge, and not through a crate there', async () => {
      const bridge = { wells: [], walls: [] }
      expect(await falls([3, 5], 'right', { ...bridge, things: [GAP([5, 5])] })).toStrictEqual(['5,5', null])
      expect(await falls([3, 5], 'right', { ...bridge, things: [CRATE([5, 5])] })).toStrictEqual([null, '4,5'])
      expect(await falls([3, 5], 'right', { ...bridge, things: [GAP([5, 5]), CRATE([5, 5])] })).toStrictEqual([
        null,
        '4,5',
      ])
    })

    await it('goes before what one does there with free hands', async () => {
      const things = [WISH([5, 5]), WISH([6, 5])]
      expect(await falls([5, 6], 'up', { things: [WISH([5, 5])] })).toStrictEqual(['5,5', null])
      expect(await falls([4, 5], 'right', { things })).toStrictEqual(['6,5', null])
      expect(await falls([5, 7], 'up', { things: [WISH([5, 5])] })).toStrictEqual(['5,5', null])
      const game = await throwerAt([5, 6], 'up', { things })
      const said: unknown[] = []
      game.engine.events.on(EngineEvent.TRIGGER_FIRED, () => void said.push('wish'))
      game.use(ME)
      // The word of the wish would lie on the splash.
      const words = Array.from({ length: 30 }, () => {
        game.frame()
        return game.word()
      })
      expect(words.every((word) => word === null)).toBe(true)
      game.frame(ALL_OVER)
      expect([said.length, game.word() !== null, game.word()?.endsWith('Throw')]).toStrictEqual([0, true, false])
      game.use(ME)
      game.frame()
      expect(said).toStrictEqual(['wish'])
    })

    await it('leaves their word to somebody who stands in it, and to what is at water one can get into', async () => {
      const person = { ...WISH([5, 5]), components: [...WISH([5, 5]).components, { type: 'collision' }] }
      for (const ground of [{ things: [person] }, { wells: [], ponds: WELL, things: [WISH([5, 5])] }]) {
        const game = await throwerAt([5, 6], 'up', ground)
        expect(game.word()).not.toMatch(/Throw$/)
        game.use(ME)
        game.frame(ALL_OVER)
        expect([game.carried(ME), game.fell]).toStrictEqual(['thing', []])
      }
    })

    await it('is before the posts that stand over it, and behind them for who throws from behind', async () => {
      for (const [from, facing, isBefore] of [
        [[5, 7], 'up', true],
        [[5, 4], 'down', false],
      ] as const) {
        const game = await throwerAt([...from], facing, { canPaint: true, hasRoofs: true }, note)
        game.engine.paintTileAt('roofs', 5, 4, 1)
        const own = () => game.thing('thing')?.z ?? 0
        game.use(ME)
        game.frame(6)
        expect([facing, own() > zFor('overlay')]).toStrictEqual([facing, isBefore])
        for (let i = 0; i < ALL_OVER && game.fell.length === 0; i++) game.frame()
        const splash = game.entities().find(({ name }) => name === 'splash') as { z: number } | undefined
        expect((splash?.z ?? 0) > zFor('overlay')).toBe(true)
        const isSeen = () => (game.thing('thing') as Actor).graphics.isVisible
        for (let i = 0; i < ALL_OVER && !isSeen(); i++) game.frame()
        // On its way out it is where it was on its way in.
        expect([facing, isSeen(), own() > zFor('overlay')]).toStrictEqual([facing, true, isBefore])
        game.frame(ALL_OVER)
        // On the ground it is among all the others again.
        expect(own() < zFor('overlay')).toBe(true)
      }
    })
  })

  await describe('a well in a game where one swims', async () => {
    if (!DOM_AVAILABLE) return

    await it('is a wall for everybody, and nobody swims beside it', async () => {
      const game = await carryField([], { start: [4, 5], wells: WELL, ponds: [[4, 8]], isDeep: true })
      const map = game.scene().mapResource
      expect([isTileOpen(map, 5, 5, true), isTileOpen(map, 4, 8, true)]).toStrictEqual([false, true])
      const swims = () => game.heroOf(ME).has(GroundEffectComponent)
      game.holdKeys([Keys.Right])
      game.frame(60)
      expect([game.places()[0], swims()]).toStrictEqual([[4, 5], false])
      game.holdKeys([Keys.Down])
      game.frame(60)
      game.holdKeys([])
      // In the pond below they do.
      game.put(ME, [4, 8])
      game.frame(2)
      expect(swims()).toBe(true)
    })
  })
}
