/** A finger on water, with something over the head: it is thrown in, from wherever a throw gets there. */

import { describe, expect, it } from '@gjsify/unit'
import { TapWalkComponent } from '../components/index.ts'
import { putDown } from '../services/carrying.ts'
import { EngineEvent } from '../types/index.ts'
import { carryField, stone } from './carry-rig.ts'
import { carriedOverLine } from './carry-over-a-line-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND } from './seated-rig.ts'
import { type Field, ME, type Tile } from './two-heroes-rig.ts'

const TILE = 16
const LONG = 300
/** Right after the beginning a tap may still be one for a text. */
const CALM = 30
type Facing = 'up' | 'down' | 'left' | 'right'
const middleOf = ([x, y]: Tile) => ({ screenPos: { x: (x + 0.5) * TILE, y: (y + 0.5) * TILE } })
/** In these games a tap is said in px of the map. */
const SAME_PLACE = { screenToWorldCoordinates: (at: { x: number; y: number }) => at }

async function tapperAt(from: Tile, facing: Facing, ground: Partial<Field>, hasStone = true) {
  const { things = [], ...more } = ground
  const game = await carryField([], { start: [1, 9], ...more, things: [stone('thing', [2, 2]), ...things] })
  Object.assign(game.engine.excalibur.screen, SAME_PLACE)
  const fell: string[] = []
  const blocked: unknown[] = []
  game.engine.events.on(EngineEvent.THING_SPLASHED, ({ tileX, tileY }) => void fell.push(`${tileX},${tileY}`))
  game.engine.events.on(EngineEvent.WAY_BLOCKED, () => void blocked.push(true))
  if (hasStone) {
    game.stand(ME, [2, 3], 'up')
    game.use(ME)
    expect(game.carried(ME)).toBe('thing')
  }
  game.stand(ME, from, facing)
  game.frame(CALM)
  return {
    ...game,
    fell,
    blocked,
    isWalking: () => game.heroOf(ME).has(TapWalkComponent),
    /** Gives where the hero was meanwhile. */
    tap(at: Tile, frames = LONG): string[] {
      const been = new Set<string>()
      game.engine.mapEvents?.emit(EngineEvent.POINTER_TAP, middleOf(at))
      for (let i = 0; i < frames; i++) {
        game.frame()
        been.add(String(game.places()[0]))
      }
      return [...been]
    },
  }
}

const WELL: readonly Tile[] = [
  [5, 5],
  [6, 5],
]
const WISH = {
  id: 'wish',
  at: [5, 5] as const,
  components: [
    { type: 'trigger', on: 'action-button' },
    { type: 'dialogue', lines: ['Plop!'] },
  ],
}

export default async () => {
  await describe('a tap on water with something over the head', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }

    await it('throws it into a well, from where they are or from as near as need be', async () => {
      for (const [from, facing, isNear] of [
        [[5, 6], 'up', true],
        [[5, 6], 'down', true],
        [[5, 8], 'left', true],
        [[3, 5], 'down', true],
        [[1, 8], 'down', false],
        [[9, 2], 'right', false],
      ] as [Tile, Facing, boolean][]) {
        for (const things of [[], [WISH]]) {
          const game = await tapperAt(from, facing, { wells: WELL, things })
          const been = game.tap([5, 5])
          expect([from, game.fell.length, game.carried(ME), game.isWalking()]).toStrictEqual([from, 1, null, false])
          // With a wish there it is the thing that was tapped, and they go beside it.
          if (isNear && things.length === 0) expect([from, been]).toStrictEqual([from, [String(from)]])
        }
      }
    })

    await it('throws it from where they are when it falls in right beside the finger, and goes round what is between', async () => {
      const beside = await tapperAt([6, 8], 'left', { wells: WELL })
      expect(beside.tap([5, 5])).toStrictEqual(['6,8'])
      expect(beside.fell).toStrictEqual(['6,5'])
      // Straight ahead it would go into the nearer one.
      const two: Partial<Field> = {
        wells: [
          [3, 5],
          [7, 5],
        ],
        walls: [
          [4, 5],
          [5, 5],
          [6, 5],
        ],
      }
      const behind = await tapperAt([4, 8], 'up', two)
      behind.tap([7, 5])
      expect(behind.fell).toStrictEqual(['7,5'])
      const near = await tapperAt([2, 5], 'down', {
        wells: [
          [3, 5],
          [5, 5],
        ],
        walls: [[4, 5]],
      })
      near.tap([5, 5])
      expect(near.fell).toStrictEqual(['5,5'])
    })

    await it('throws it from the shore, whether one could swim there or wade, and nobody gets wet', async () => {
      for (const isDeep of [true, false]) {
        for (const at of [
          [8, 5],
          [9, 7],
          [7, 2],
        ] as Tile[]) {
          const game = await tapperAt([2, 5], 'down', { waterFrom: 7, isDeep })
          const been = game.tap(at)
          expect([at, game.fell.length, game.tileOfThing('thing')]).toStrictEqual([at, 1, null])
          expect(been.filter((tile) => Number(tile.split(',')[0]) >= 7)).toStrictEqual([])
        }
      }
    })

    await it('throws it as far as it gets when the middle of a lake was meant', async () => {
      const game = await tapperAt([1, 5], 'down', { waterFrom: 3, isDeep: true })
      game.tap([9, 5])
      expect([game.fell, game.places()[0], game.blocked.length]).toStrictEqual([['5,5'], [2, 5], 0])
    })

    await it('keeps it where nobody gets to the water, and says so', async () => {
      const walls = [2, 3, 4, 5, 6, 7, 8].flatMap((x): Tile[] => [
        [x, 2],
        [x, 8],
        ...(x === 2 || x === 8 ? [3, 4, 5, 6, 7].map((y): Tile => [x, y]) : []),
      ])
      const game = await carryField([], { start: [1, 9], wells: WELL, walls, things: [stone('thing', [1, 5])] })
      Object.assign(game.engine.excalibur.screen, SAME_PLACE)
      game.stand(ME, [1, 6], 'up')
      game.use(ME)
      const blocked: unknown[] = []
      game.engine.events.on(EngineEvent.WAY_BLOCKED, () => void blocked.push(true))
      game.frame(CALM)
      game.engine.mapEvents?.emit(EngineEvent.POINTER_TAP, middleOf([5, 5]))
      game.frame(LONG)
      expect([game.carried(ME), blocked.length]).toStrictEqual(['thing', 1])
    })

    await it('is given up when they have it no more on the way', async () => {
      const game = await tapperAt([1, 9], 'up', { wells: WELL })
      game.tap([5, 5], 10)
      expect(game.isWalking()).toBe(true)
      // Its own conditions may take it away, and nobody has pressed anything.
      putDown(game.scene().mapResource, game.heroOf(ME))
      game.frame(LONG)
      expect([game.isWalking(), game.places()[0][1] > 7, game.fell]).toStrictEqual([false, true, []])
    })

    await it('is a way on dry ground, and a way into the water with free hands, as ever', async () => {
      const dry = await tapperAt([4, 7], 'left', { wells: WELL })
      dry.tap([3, 7], 30)
      expect([dry.places()[0], dry.tileOfThing('thing')]).toStrictEqual([
        [4, 7],
        [3, 7],
      ])
      const far = await tapperAt([4, 7], 'left', { wells: WELL })
      far.tap([1, 7])
      expect([far.places()[0], far.carried(ME)]).toStrictEqual([[1, 7], 'thing'])
      const free = await tapperAt([5, 5], 'down', { waterFrom: 7, isDeep: true }, false)
      free.tap([8, 5])
      expect(free.places()[0]).toStrictEqual([8, 5])
    })
  })

  await describe('a tap on water with something over the head, over a line', async () => {
    if (!DOM_AVAILABLE) return

    await it('throws it in for whoever plays along, from near and from further off', async () => {
      const shore: Partial<Field> = { waterFrom: 5, isDeep: true }
      for (const [ground, from, water] of [
        [{ wells: [[6, 5]] }, [5, 5], [6, 5]],
        [{ wells: [[6, 5]] }, [1, 8], [6, 5]],
        [shore, [2, 8], [6, 5]],
      ] as [Partial<Field>, Tile, Tile][]) {
        const run = await carriedOverLine(1, { start: [1, 9], ...ground, things: [stone('thing', [4, 2])] })
        const { game } = run.device(SECOND)
        Object.assign(game.engine.excalibur.screen, SAME_PLACE)
        await run.stand(SECOND, [3, 2], 'right', 1000)
        await run.press(SECOND)
        await run.stand(SECOND, from, 'down', 1000)
        expect([from, run.heads()]).toStrictEqual([from, [[`${SECOND} thing`], [`${SECOND} thing`]]])
        const fell = [run.leader.scene(), game.scene()].map((scene) => {
          const tiles: string[] = []
          scene.mapEvents.on(EngineEvent.THING_SPLASHED, ({ tileX, tileY }) => void tiles.push(`${tileX},${tileY}`))
          return tiles
        })
        game.engine.mapEvents?.emit(EngineEvent.POINTER_TAP, middleOf(water))
        await run.pass(5000)
        expect([from, fell.map(({ length }) => length), run.heads()]).toStrictEqual([from, [1, 1], [[], []]])
        expect(fell[0]).toStrictEqual(fell[1])
        expect(run.differences()).toStrictEqual([])
      }
    })
  })
}
