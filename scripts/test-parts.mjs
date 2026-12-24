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
