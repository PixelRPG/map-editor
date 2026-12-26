/**
 * The part lists of a test entry that runs in several processes:
 *
 *     const PARTS = {
 *       name: {
 *         someSuite,
 *       },
 *     }
 *
 * Read from the source, because the runner and the spec guard both need them
 * without building the entry.
 */
import { availableParallelism } from 'node:os'

/** GitHub's runner has 4 cores; more processes only slow each one down. */
export const SIDE_BY_SIDE = Math.min(4, availableParallelism())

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

/** @returns {Map<string, string[]> | undefined} part name → suite names, or undefined without `PARTS`. */
export function readParts(source) {
  const block = source.replace(/\/\/.*$/gm, '').match(/^const PARTS = \{\n([\s\S]*?)^\}/m)
  if (!block) return undefined
  const parts = new Map()
  for (const [, name, body] of block[1].matchAll(/^ {2}(\w+): \{([^}]*)\}/gm)) {
    parts.set(name, body.split(/[\s,]+/).filter(Boolean))
  }
  return parts
}
