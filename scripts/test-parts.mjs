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
