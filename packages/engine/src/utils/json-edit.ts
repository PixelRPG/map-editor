/**
 * Edits of JSON-shaped data as the difference between two states, so that one
 * person's edit leaves alone what another changed in the same object.
 */

import type { OwnMovementStep } from '../types/data/index.ts'
import { isOwnMovement, withoutPixels } from './picture-movement.ts'

type Json = Record<string, unknown>

/** A value somebody else had put where an edit now writes `next`: what they chose there no longer holds. */
export interface Overruled {
  /** Where it was, by key; in a list of records by the id. */
  readonly path: readonly string[]
  readonly was: unknown
  readonly next: unknown
}

export type OnOverruled = (overruled: Overruled) => void

/** Where in the value we are, and whom to tell. `isCareful`: a value somebody changed since stays, see {@link takenBack}. */
interface Way {
  readonly path: readonly string[]
  readonly tell?: OnOverruled
  readonly isCareful?: boolean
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
 * wins, and `tell` hears of it. A list of components is matched by type and one
 * of steps or answers by id, see {@link editedList}; of any other list that
 * grew or shrank, what each of the two added stays, see {@link joinedLists}.
 */
export function editedLike<T>(now: T, from: T, to: T, tell?: OnOverruled): T {
  return edited(now, from, to, { path: [], tell }) as T
}

/**
 * {@link editedLike} for an undo or a redo: only what is still as in `from`
 * becomes as in `to`. What somebody changed since stays, and `kept` hears of it.
 */
export function takenBack<T>(now: T, from: T, to: T, kept?: OnOverruled): T {
  return edited(now, from, to, { path: [], tell: kept, isCareful: true }) as T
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
 * {@link editedById} for a list out of a file, where anything may stand: an entry without an id is
 * the same one as long as nothing in it changed, and what is no list has no entries.
 */
export function editedEntries(now: unknown, from: unknown, to: unknown, tell?: OnOverruled): unknown[] {
  return editedById(allNamed(now), allNamed(from), allNamed(to), tell).map((entry) =>
    UNNAMED in entry ? entry[UNNAMED] : entry,
  )
}

const UNNAMED = Symbol('an entry without an id')

const allNamed = (list: unknown): ({ id: string } | { id: string; [UNNAMED]: unknown })[] =>
  (Array.isArray(list) ? list : []).map((entry: unknown) =>
    hasIds([entry]) ? (entry as { id: string }) : { id: JSON.stringify(entry), [UNNAMED]: entry },
  )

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

/** How a picture moves is one choice: half of one and half of another is what nobody chose. */
const ONE_VALUE: ReadonlySet<string | undefined> = new Set(['moves'])

/**
 * Two lists of steps somebody drew are no two choices: each step is somebody's work. They are matched by id, and what
 * is drawn in them is nobody's business here, for strokes cross on their own (`SpriteSetPixelsOp.step`).
 */
function editedSteps(now: unknown, from: unknown, to: unknown, way: Way): unknown {
  if (!isOwnMovement(now) || !isOwnMovement(from) || !isOwnMovement(to)) return undefined
  const [ours, was, wanted] = [now, from, to].map(withoutPixels)
  const { steps, ...rest } = editedObject(
    ours as unknown as Json,
    was as unknown as Json,
    wanted as unknown as Json,
    way,
  )
  const drawn = new Map([...to.steps, ...now.steps].map((step) => [step.id, step]))
  return { ...rest, steps: (steps as OwnMovementStep[]).map((step) => ({ ...drawn.get(step.id), ...step })) }
}

function edited(now: unknown, from: unknown, to: unknown, way: Way): unknown {
  if (sameJsonValue(from, to)) return now
  if (ONE_VALUE.has(way.path.at(-1))) {
    return editedSteps(now, from, to, way) ?? (overrule(now, from, to, way) ? now : to)
  }
  if (isObject(now) && isObject(from) && isObject(to)) return editedObject(now, from, to, way)
  // The first entry of a list makes the list, too.
  const was = from ?? []
  if (Array.isArray(now) && Array.isArray(was) && Array.isArray(to)) return editedArray(now, was, to, way)
  return overrule(now, from, to, way) ? now : to
}

function editedArray(now: readonly unknown[], from: readonly unknown[], to: readonly unknown[], way: Way): unknown[] {
  const all = [now, from, to]
  // A friend's edit says how long they are, and each entry is compared with each.
  const isShort = all.every((list) => list.length <= MAX_ENTRIES)
  // Ids first: steps have a type as well, and may be the only one of it.
  if (isShort && all.every(hasOwnIds)) return editedList(now as Entry[], from as Entry[], to as Entry[], way)
  if (isShort && all.every(hasTypes)) return editedByType(now as Json[], from as Json[], to as Json[], way)
  if (now.length === from.length && to.length === from.length) {
    return now.map((item, i) => edited(item, from[i], to[i], below(way, String(i))))
  }
  if (isShort) return joinedLists(now, from, to)
  return [...(overrule(now, from, to, way) ? now : to)]
}

function below(way: Way, key: string): Way {
  return { ...way, path: [...way.path, key] }
}

/** Answers whether `now` stays. */
function overrule(now: unknown, from: unknown, to: unknown, { path, tell, isCareful = false }: Way): boolean {
  if (sameJsonValue(now, from) || sameJsonValue(now, to)) return false
  tell?.({ path, was: now, next: to })
  return isCareful
}

function editedObject(now: Json, from: Json, to: Json, way: Way): Json {
  const result = { ...now }
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (sameJsonValue(from[key], to[key])) continue
    if (to[key] !== undefined) result[key] = edited(now[key], from[key], to[key], below(way, key))
    else if (!overrule(now[key], from[key], undefined, below(way, key))) delete result[key]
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
    if (sameJsonValue(before, after)) return []
    return before && overrule(undefined, before, after, below(way, String(after.type))) ? [] : [after]
  })
  const stays = (item: Json) => {
    const before = of(from, item.type)
    return !before || (way.isCareful && overrule(item, before, undefined, below(way, String(item.type))))
  }
  return [...wanted, ...now.filter((item) => !of(to, item.type) && stays(item))]
}

/** A longer list counts as one value. */
const MAX_ENTRIES = 500

type Entry = Json & { id: string }

/**
 * A list of steps or answers, matched by id. Nothing anybody wrote is lost: two
 * new ones that got the same id both stay, and one that somebody took away
 * stays when the other changed it. The order is that of whoever moved
 * something, and a new one keeps the place behind its neighbour.
 */
function editedList(now: readonly Entry[], from: readonly Entry[], to: readonly Entry[], way: Way): Entry[] {
  const of = (list: readonly Entry[], id: string) => list.find((item) => item.id === id)
  const items = new Map<string, Entry>()
  for (const item of now) {
    const [before, after] = [of(from, item.id), of(to, item.id)]
    if (before && after) items.set(item.id, edited(item, before, after, below(way, item.id)) as Entry)
    else if (!before) items.set(item.id, item)
    else if (!sameJsonValue(item, before)) {
      if (way.isCareful) overrule(item, before, undefined, below(way, item.id))
      items.set(item.id, item)
    }
  }
  const idsOfTo = to.map((item) => {
    const before = of(from, item.id)
    const isNew = !before
    const entry = isNew ? named(item, now, [...from, ...to]) : item
    const isMissing = !isNew && !of(now, item.id) && !sameJsonValue(before, item)
    const isLeftOut = isMissing && way.isCareful && overrule(undefined, before, item, below(way, item.id))
    if (isNew || (isMissing && !isLeftOut)) items.set(entry.id, entry)
    return entry.id
  })
  const inBoth = (list: readonly Entry[]) => list.filter(({ id }) => of(from, id) && of(to, id)).map(({ id }) => id)
  const isMoved = !sameJsonValue(inBoth(from), inBoth(to))
  const idsOfNow = now.map(({ id }) => id)
  const order = isMoved ? woven(idsOfTo, idsOfNow) : woven(idsOfNow, idsOfTo)
  return order.flatMap((id) => items.get(id) ?? [])
}

/** A new entry with an id of its own beside those that are there. What came before is itself. */
function named(item: Entry, now: readonly Entry[], known: readonly Entry[]): Entry {
  if (!now.some(({ id }) => id === item.id)) return item
  const there = now.find((other) => sameJsonValue({ ...other, id: '' }, { ...item, id: '' }))
  if (there) return there
  const taken = new Set([...now, ...known].map(({ id }) => id))
  let id = item.id
  for (let n = 2; taken.has(id); n++) id = `${item.id}-${n}`
  return { ...item, id }
}

/** All of `main`, and what only `other` has behind the one it stands behind there. */
function woven(main: readonly string[], other: readonly string[]): string[] {
  const result = [...main]
  other.forEach((id, i) => {
    if (result.includes(id)) return
    const before = other.slice(0, i).findLast((one) => result.includes(one))
    let at = before === undefined ? 0 : result.indexOf(before) + 1
    // Behind what `main` added in the same place.
    while (at < result.length && !other.includes(result[at])) at++
    result.splice(at, 0, id)
  })
  return result
}

/**
 * Two lists that came from the same one, without anything to know their entries
 * by: lines of text. What one took away is gone, what each added stays, in the
 * place it was added. The same words added by both are there once.
 */
function joinedLists(now: readonly unknown[], from: readonly unknown[], to: readonly unknown[]): unknown[] {
  const [ours, theirs] = [placesOf(from, now), placesOf(from, to)]
  const result: unknown[] = []
  let [nextOurs, nextTheirs] = [0, 0]
  // What was added up to the next entry that both still have.
  const addUpTo = (endOurs: number, endTheirs: number) => {
    const isNew = (places: readonly number[], start: number) => (_item: unknown, i: number) =>
      !places.includes(start + i)
    const mine = now.slice(nextOurs, endOurs).filter(isNew(ours, nextOurs))
    const other = to.slice(nextTheirs, endTheirs).filter(isNew(theirs, nextTheirs))
    result.push(...mine, ...other.filter((item) => !mine.some((one) => sameJsonValue(one, item))))
    ;[nextOurs, nextTheirs] = [endOurs + 1, endTheirs + 1]
  }
  from.forEach((item, i) => {
    if (ours[i] < 0 || theirs[i] < 0) return
    addUpTo(ours[i], theirs[i])
    result.push(item)
  })
  addUpTo(now.length, to.length)
  return result
}

/** Where each entry of `from` is in `list`, `-1` for one that is not: the longest part both have in one order. */
function placesOf(from: readonly unknown[], list: readonly unknown[]): number[] {
  const longest = Array.from({ length: from.length + 1 }, () => new Array<number>(list.length + 1).fill(0))
  for (let i = from.length - 1; i >= 0; i--) {
    for (let j = list.length - 1; j >= 0; j--) {
      longest[i][j] = sameJsonValue(from[i], list[j])
        ? longest[i + 1][j + 1] + 1
        : Math.max(longest[i + 1][j], longest[i][j + 1])
    }
  }
  let at = 0
  return from.map((item, i) => {
    while (at < list.length && !sameJsonValue(item, list[at]) && longest[i][at + 1] === longest[i][at]) at++
    if (at >= list.length || !sameJsonValue(item, list[at])) return -1
    return at++
  })
}

function isObject(value: unknown): value is Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Each entry has an id, and no two the same. */
function hasOwnIds(list: readonly unknown[]): boolean {
  return hasIds(list) && new Set(list.map((item) => (item as Entry).id)).size === list.length
}

/** A list of components: each has a type, and no two the same. */
function hasTypes(list: readonly unknown[]): boolean {
  const types = list.map((item) => (isObject(item) ? item.type : undefined))
  return types.every((type) => typeof type === 'string') && new Set(types).size === types.length
}

/**
 * `data` with the keys `change` answers written into each of its parts, however deep; `null` leaves a part
 * as it is. Gives back the very same where nothing changed.
 */
export function withParts<T>(data: T, change: (part: Readonly<Json>) => Json | null): T {
  if (Array.isArray(data)) {
    const all = data.map((one) => withParts(one, change))
    return all.every((one, i) => one === data[i]) ? data : (all as T)
  }
  if (typeof data !== 'object' || data === null) return data
  const before = data as Json
  const entries = Object.entries(before).map(([key, value]) => [key, withParts(value, change)] as const)
  const now = entries.every(([key, value]) => value === before[key]) ? data : (Object.fromEntries(entries) as T)
  const changed = change(before)
  return changed ? { ...now, ...changed } : now
}
