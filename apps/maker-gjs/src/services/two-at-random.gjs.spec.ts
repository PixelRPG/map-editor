import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { twoAtRandom } from './two-at-random.test-data.ts'

/**
 * The same seeds each time, so that nobody's change is red by chance. Others,
 * for whoever changes how two games stay the same: `PIXELRPG_SEEDS=100-106`.
 * About twenty at once fit into the time a suite has. `PIXELRPG_AT_RANDOM=edges`
 * plays only that case, with each of them. `scripts/random-games.mjs` does so
 * for hours, on CI every night.
 */
const [FIRST, LAST] = (GLib.getenv('PIXELRPG_SEEDS') ?? '1-5').split('-').map(Number)

/** A machine that has much to do needs longer. */
const PATIENT = { timeout: 60_000 }

/** Many strokes over each other just before somebody goes. */
const COVERED = 24

const EDGES = ['openMap', 'resizeOpen', 'resize', 'paintEdge', 'paintMore', 'place', 'movePlacement', 'undo', 'redo']
const TILES = ['openMap', 'switchMap', 'closeMap', 'resizeOpen', 'paint', 'paintEdge', 'paintMore', 'undo', 'redo']

const DRAWS = ['draw', 'undoDrawing', 'redoDrawing']
const STEPS = ['drawStep', 'changeSteps']
const SHEETS = ['addSheet', 'removeSheet', 'renameSheet', 'tagTiles']

type Run = Parameters<typeof twoAtRandom>[0]

/** By the name `PIXELRPG_AT_RANDOM` and the nightly run have for them; `scripts/random-games.mjs` reads the names here. */
const CASES = {
  two: (seed) => ({ seed }),
  three: (seed) => ({ seed, friends: 2 }),
  four: (seed) => ({ seed, friends: 3 }),
  back: (seed) => ({ seed, friends: 3, comeBack: true }),
  covered: (seed) => ({ seed, friends: 3, comeBack: true, only: [...TILES, 'copyLayer', 'moveLayer'] }),
  edges: (seed) => ({ seed, only: EDGES, friends: 2 }),
  drawn: (seed) => ({ seed, friends: 3, comeBack: true, only: [...DRAWS, ...SHEETS] }),
  steps: (seed) => ({ seed, friends: 3, comeBack: true, only: [...DRAWS, ...STEPS, ...STEPS, ...SHEETS] }),
  spoilt: (seed) => ({ seed, friends: 2, spoils: true }),
  slow: (seed) => ({ seed, rounds: 2, delay: 1_000, friends: 2 }),
} satisfies Record<string, (seed: number) => Run>

const isCase = (name: string): name is keyof typeof CASES => Object.hasOwn(CASES, name)

/** Each once, beside the seeds of two people alone. */
const ALSO: readonly (readonly [name: keyof typeof CASES, seed: number, what: string])[] = [
  ['three', FIRST, '2 friends build along'],
  ['four', FIRST, '3 friends build along'],
  ['back', FIRST, 'friends go in the middle of it and come back'],
  ['covered', COVERED, 'friends come and go and all of them only paint, resize and undo'],
  ['edges', FIRST, 'one moves the edges of a map where the other paints'],
  ['drawn', FIRST, 'friends come and go and all of them draw on the same pictures'],
  ['steps', FIRST, 'friends come and go and all of them draw on the steps of the same pictures'],
  ['spoilt', FIRST, 'a map of a guest is changed by no edit'],
  ['slow', FIRST, 'a message is more than a second on its way'],
]

async function same(run: Run): Promise<void> {
  const { differences, saidToDiffer, log } = await twoAtRandom(run)
  if (differences.length > 0 || saidToDiffer > 0) console.log(`${JSON.stringify(run)}:\n${log.join('\n')}`)
  expect(differences).toStrictEqual([])
  expect(saidToDiffer).toBe(0)
}

export default async () => {
  await on('Gjs', async () => {
    await describe('two people who do whatever comes to their mind, over a slow line', async () => {
      const asked = GLib.getenv('PIXELRPG_AT_RANDOM')
      if (asked) {
        if (!isCase(asked)) throw new RangeError(`no case "${asked}", only ${Object.keys(CASES).join(', ')}`)
        for (let seed = FIRST; seed <= (LAST ?? FIRST); seed++) {
          await it(`${asked} (seed ${seed})`, () => same(CASES[asked](seed)), PATIENT)
        }
        return
      }
      for (let seed = FIRST; seed <= (LAST ?? FIRST); seed++) {
        await it(`have the same game in the end (seed ${seed})`, () => same(CASES.two(seed)), PATIENT)
      }
      for (const [name, seed, what] of ALSO) {
        await it(`also when ${what} (seed ${seed})`, () => same(CASES[name](seed)), PATIENT)
      }
    }, 240_000)
  })
}
