/**
 * Edits of JSON-shaped data as the difference between two states, so that one
 * person's edit leaves alone what another changed in the same object.
 */

type Json = Record<string, unknown>

/** A value somebody else had put where an edit now writes `next`: what they chose there no longer holds. */
export interface Overruled {
  /** Where it was, by key; in a list of records by the id. */
  readonly path: readonly string[]
  readonly was: unknown
  readonly next: unknown
}

export type OnOverruled = (overruled: Overruled) => void

/** Where in the value we are, and whom to tell. */
interface Way {
  readonly path: readonly string[]
  readonly tell?: OnOverruled
}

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
 * `tell` hears of each value that `to` won over.
 */
export function editedLike<T>(now: T, from: T, to: T, tell?: OnOverruled): T {
  return edited(now, from, to, { path: [], tell }) as T
}

/**
 * {@link editedLike} for a list of records that each have an id. They are
 * matched by it, in the order of `to`; a record somebody took away stays away.
 */
export function editedById<T extends { id: string | number }>(
  now: readonly T[],
  from: readonly T[],
  to: readonly T[],
  tell?: OnOverruled,
): T[] {
  const of = (list: readonly T[], id: string | number) => list.find((item) => item.id === id)
  const wanted = to.flatMap((after) => {
    const [before, item] = [of(from, after.id), of(now, after.id)]
    if (!before) {
      // Two new ones of one id are not two halves of the same.
      if (item) overrule(item, undefined, after, { path: [String(after.id)], tell })
      return [after]
    }
    return item ? [edited(item, before, after, { path: [String(after.id)], tell }) as T] : []
  })
  return [...wanted, ...now.filter(({ id }) => !of(to, id) && !of(from, id))]
}

/**
 * Each value that is another one in `to` than in `from`. Lists are matched like
 * in {@link editedLike} and {@link editedById}; one that cannot be is one value.
 */
export function differences(from: unknown, to: unknown, path: readonly string[] = []): Overruled[] {
  if (sameJsonValue(from, to)) return []
  if (isObject(from) && isObject(to)) {
    return [...new Set([...Object.keys(from), ...Object.keys(to)])].flatMap((key) =>
      differences(from[key], to[key], [...path, key]),
    )
  }
  if (Array.isArray(from) && Array.isArray(to)) {
    const key = [from, to].every(hasTypes) ? 'type' : [from, to].every(hasIds) ? 'id' : null
    if (key) {
      return from.flatMap((item) => {
        const after = to.find((other) => other[key] === item[key])
        return after ? differences(item, after, [...path, String(item[key])]) : []
      })
    }
    if (from.length === to.length) {
      return from.flatMap((item, i) => differences(item, to[i], [...path, String(i)]))
    }
  }
  return [{ path, was: from, next: to }]
}

function hasIds(list: readonly unknown[]): boolean {
  return list.every((item) => isObject(item) && typeof item.id === 'string')
}

function edited(now: unknown, from: unknown, to: unknown, way: Way): unknown {
  if (sameJsonValue(from, to)) return now
  if (isObject(now) && isObject(from) && isObject(to)) return editedObject(now, from, to, way)
  if (Array.isArray(now) && Array.isArray(from) && Array.isArray(to)) {
    if ([now, from, to].every(hasTypes)) return editedByType(now as Json[], from as Json[], to as Json[], way)
    if (now.length === from.length && to.length === from.length)
      return now.map((item, i) => edited(item, from[i], to[i], below(way, String(i))))
  }
  overrule(now, from, to, way)
  return to
}

function below({ path, tell }: Way, key: string): Way {
  return { path: [...path, key], tell }
}

function overrule(now: unknown, from: unknown, to: unknown, { path, tell }: Way): void {
  if (tell && !sameJsonValue(now, from) && !sameJsonValue(now, to)) tell({ path, was: now, next: to })
}

function editedObject(now: Json, from: Json, to: Json, way: Way): Json {
  const result = { ...now }
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (sameJsonValue(from[key], to[key])) continue
    if (to[key] !== undefined) result[key] = edited(now[key], from[key], to[key], below(way, key))
    else {
      overrule(now[key], from[key], undefined, below(way, key))
      delete result[key]
    }
  }
  return result
}

/** In the order of `to`, then what only `now` has: so the order does not depend on who came first. */
function editedByType(now: readonly Json[], from: readonly Json[], to: readonly Json[], way: Way): Json[] {
  const of = (list: readonly Json[], type: unknown) => list.find((item) => item.type === type)
  const wanted = to.flatMap((after) => {
    const [before, item] = [of(from, after.type), of(now, after.type)]
    if (item) return [edited(item, before, after, below(way, String(after.type))) as Json]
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
