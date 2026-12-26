import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { twoAtRandom } from './two-at-random.test-data.ts'

/**
 * The same seeds each time, so that nobody's change is red by chance. Others,
 * for whoever changes how two games stay the same: `PIXELRPG_SEEDS=100-106`.
 * About twenty at once fit into the time a suite has.
 */
const [FIRST, LAST] = (GLib.getenv('PIXELRPG_SEEDS') ?? '1-5').split('-').map(Number)

/** A machine that has much to do needs longer. */
const PATIENT = { timeout: 20_000 }

const EDGES = ['openMap', 'resizeOpen', 'resize', 'paintEdge', 'paintMore', 'place', 'movePlacement', 'undo', 'redo']

async function same(run: Parameters<typeof twoAtRandom>[0]): Promise<void> {
  const { differences, saidToDiffer, log } = await twoAtRandom(run)
  if (differences.length > 0 || saidToDiffer > 0) console.log(`${JSON.stringify(run)}:\n${log.join('\n')}`)
  expect(differences).toStrictEqual([])
  expect(saidToDiffer).toBe(0)
}

export default async () => {
  await on('Gjs', async () => {
    await describe('two people who do whatever comes to their mind, over a slow line', async () => {
      for (let seed = FIRST; seed <= (LAST ?? FIRST); seed++) {
        await it(`have the same game in the end (seed ${seed})`, () => same({ seed }), PATIENT)
      }
      await it(
        'also when one moves the edges of a map where the other paints',
        () => same({ seed: FIRST, only: EDGES }),
        PATIENT,
      )
      await it(
        'also when a message is more than a second on its way',
        () => same({ seed: FIRST, rounds: 1, delay: 1_500 }),
        PATIENT,
      )
    }, 100_000)
  })
}
