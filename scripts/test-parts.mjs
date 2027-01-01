/** How many test processes run side by side, and how long one may take. What is in them: `specs.mjs`. */
import { availableParallelism, freemem } from 'node:os'

/** What the largest of them takes: bundling a test entry of the maker, 1.3 GB. */
const PROCESS_BYTES = 1.5 * 1024 ** 3

/**
 * GitHub's runner has 4 cores; more processes only slow each one down. Fewer
 * where the memory is short, or as many as `PIXELRPG_SIDE_BY_SIDE` says.
 */
export const SIDE_BY_SIDE =
  Number(process.env.PIXELRPG_SIDE_BY_SIDE) ||
  Math.max(1, Math.min(4, availableParallelism(), Math.floor(freemem() / PROCESS_BYTES)))

/**
 * How long one test process may take, for its environment: the one place for
 * every suite. `@gjsify/unit` allows 120 s, which a part that needs 30 s goes
 * over on a busy machine. It is there to end a run that hangs, not to measure
 * one. The same for one test and one `describe`, which `@gjsify/unit` gives 5 s
 * and 30 s; those that need more say so themselves.
 */
export const RUN_LIMIT = {
  GJSIFY_RUN_TIMEOUT: process.env.GJSIFY_RUN_TIMEOUT ?? String(5 * 60 * 1000),
  GJSIFY_SUITE_TIMEOUT: process.env.GJSIFY_SUITE_TIMEOUT ?? String(2 * 60 * 1000),
  GJSIFY_TEST_TIMEOUT: process.env.GJSIFY_TEST_TIMEOUT ?? String(30 * 1000),
}

/** From this share of the limit on, the next slow runner may end the part: GitHub's differ by a factor of two. */
const NEAR_LIMIT = 0.7

/** How much of the time limit a part took: in words, and whether that is too much to leave it so. */
export function shareOfLimit(seconds) {
  const share = (Number(seconds) * 1000) / Number(RUN_LIMIT.GJSIFY_RUN_TIMEOUT)
  return { said: `${Math.round(share * 100)} % of its limit`, isNear: share >= NEAR_LIMIT }
}

/** Runs `job` for each of `items`, so many `atOnce`. The results come in the order of the items. */
export async function runJobs(items, job, atOnce = SIDE_BY_SIDE) {
  const results = []
  const queue = [...items.entries()]
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) results[next[0]] = await job(next[1])
    }),
  )
  return results
}

/**
 * Runs `tasks`, so many `atOnce`. What a task answers with comes next: the parts
 * of a bundle once it is built, while another is still being built.
 */
export function runTasks(tasks, atOnce = SIDE_BY_SIDE) {
  const queue = [...tasks]
  let running = 0
  return new Promise((resolve, reject) => {
    const goOn = () => {
      if (running === 0 && queue.length === 0) resolve()
      while (running < atOnce && queue.length > 0) {
        running++
        queue
          .shift()()
          .then((more = []) => {
            running--
            queue.unshift(...more)
            goOn()
          })
          .catch(reject)
      }
    }
    goOn()
  })
}
