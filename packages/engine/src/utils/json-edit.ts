/**
 * Edits of JSON-shaped data as the difference between two states, so that one
 * person's edit leaves alone what another changed in the same object.
 */

type Json = Record<string, unknown>

/**
 * Structural equality. Comparing `JSON.stringify` would be shorter, but the
 * ORDER of keys would decide, and that depends on who built the object. A key
 * that is `undefined` counts as absent, as it does in a file.
 */
export function sameJsonValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, i) => sameJsonValue(item, b[i]))
  }
  if (typeof a !== 'object') return false
  const left = a as Json
  const right = b as Json
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) {
    if (!sameJsonValue(left[key], right[key])) return false
  }
  return true
}

/**
 * Do to `now` what turned `from` into `to`, and nothing else. Doing it twice is
 * the same as doing it once. Where both changed the very same value, `to`
 * wins; a list that grew or shrank on either side counts as one value, because
 * its positions no longer mean the same. A list of components is matched by type.
 */
export function editedLike<T>(now: T, from: T, to: T): T {
  return edited(now, from, to) as T
}

function edited(now: unknown, from: unknown, to: unknown): unknown {
  if (sameJsonValue(from, to)) return now
  if (isObject(now) && isObject(from) && isObject(to)) return editedObject(now, from, to)
  if (Array.isArray(now) && Array.isArray(from) && Array.isArray(to)) {
    if ([now, from, to].every(hasTypes)) return editedByType(now as Json[], from as Json[], to as Json[])
    if (now.length === from.length && to.length === from.length)
      return now.map((item, i) => edited(item, from[i], to[i]))
  }
  return to
}

function editedObject(now: Json, from: Json, to: Json): Json {
  const result = { ...now }
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (sameJsonValue(from[key], to[key])) continue
    if (to[key] === undefined) delete result[key]
    else result[key] = edited(now[key], from[key], to[key])
  }
  return result
}

/** In the order of `to`, then what only `now` has: so the order does not depend on who came first. */
function editedByType(now: readonly Json[], from: readonly Json[], to: readonly Json[]): Json[] {
  const of = (list: readonly Json[], type: unknown) => list.find((item) => item.type === type)
  const wanted = to.flatMap((after) => {
    const [before, item] = [of(from, after.type), of(now, after.type)]
    if (item) return [edited(item, before, after) as Json]
    // Somebody took it away: only a change brings it back, with all it held.
    return sameJsonValue(before, after) ? [] : [after]
  })
  return [...wanted, ...now.filter(({ type }) => !of(to, type) && !of(from, type))]
}

function isObject(value: unknown): value is Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A list of components: each has a type, and no two the same. */
function hasTypes(list: readonly unknown[]): boolean {
  const types = list.map((item) => (isObject(item) ? item.type : undefined))
  return types.every((type) => typeof type === 'string') && new Set(types).size === types.length
}
