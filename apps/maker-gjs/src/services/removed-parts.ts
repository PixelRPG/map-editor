import { type EntityDefinition, isLocalizedText, sameJsonValue } from '@pixelrpg/engine'

/** Entries that went out of one list. */
export interface RemovedPart {
  /** Where the list is, by key; in a list by the id or the type of the entry, else by its place. */
  readonly path: readonly string[]
  readonly gone: readonly unknown[]
  /** It was the one choice of a field, not an entry of a list. */
  readonly isPick?: boolean
}

export type Json = Record<string, unknown>

/**
 * What went away between two versions of a thing; empty when something came as
 * well. Then it was moved into another list, or put in another way.
 */
export function removedParts(before: unknown, after: unknown): RemovedPart[] {
  const found = changedLists(before, after, [])
  if (found.length === 0) return removedPick(before, after)
  return found.some(({ came }) => came) ? [] : found.filter(({ gone }) => gone.some((entry) => !isEmpty(entry)))
}

/** The fields somebody picks something for: they hold its id, where a text is typed letter by letter. */
const PICKED = /(?:Id|[sS]ound)$/

/**
 * "Remove" at an item, a sound or a person somebody had picked. Nothing else
 * changes with it; a field that empties along with its neighbour is another
 * choice there, like "everybody" instead of somebody.
 */
function removedPick(before: unknown, after: unknown): RemovedPart[] {
  const [change, ...more] = changedValues(before, after, [])
  if (!change || more.length > 0 || !PICKED.test(change.path.at(-1) ?? '')) return []
  const isRemoved = typeof change.was === 'string' && change.was !== '' && !change.next
  return isRemoved ? [{ path: change.path, gone: [change.was], isPick: true }] : []
}

interface ChangedValue {
  readonly path: readonly string[]
  readonly was: unknown
  readonly next: unknown
}

/** Every value that is another one, as far as the lists on the way have the same entries. */
function changedValues(was: unknown, next: unknown, path: readonly string[]): ChangedValue[] {
  if (sameJsonValue(was, next)) return []
  if (isObject(was) && isObject(next)) {
    return [...new Set([...Object.keys(was), ...Object.keys(next)])].flatMap((key) =>
      changedValues(was[key], next[key], [...path, key]),
    )
  }
  if (!Array.isArray(was) || !Array.isArray(next) || was.length !== next.length) return [{ path, was, next }]
  const key = keyOf(path, [...was, ...next])
  return was.flatMap((entry, i) => {
    const step = key ? String((entry as Json)[key]) : String(i)
    const same = key ? next.find((one) => (one as Json)[key] === (entry as Json)[key]) : next[i]
    return changedValues(entry, same, [...path, step])
  })
}

interface ChangedList extends RemovedPart {
  readonly came: boolean
}

function changedLists(from: unknown, to: unknown, path: readonly string[]): ChangedList[] {
  if (sameJsonValue(from, to)) return []
  if (isObject(from) && isObject(to)) {
    return [...new Set([...Object.keys(from), ...Object.keys(to)])].flatMap((key) =>
      changedLists(from[key], to[key], [...path, key]),
    )
  }
  // A condition of another kind has no list any more, and nobody pressed "Remove".
  if (path.at(-1) === CONDITIONS && !(Array.isArray(from) && Array.isArray(to))) return []
  if (!Array.isArray(from ?? []) || !Array.isArray(to ?? [])) return []
  const [was, now] = [(from ?? []) as unknown[], (to ?? []) as unknown[]]
  const key = keyOf(path, [...was, ...now])
  if (key) {
    const other = (list: unknown[], entry: unknown) => list.find((one) => (one as Json)[key] === (entry as Json)[key])
    const inside = was.flatMap((entry) => {
      const same = other(now, entry)
      return same ? changedLists(entry, same, [...path, String((entry as Json)[key])]) : []
    })
    const gone = was.filter((entry) => !other(now, entry))
    const came = now.some((entry) => !other(was, entry))
    return gone.length > 0 || came ? [{ path, gone, came }, ...inside] : inside
  }
  if (was.length === now.length) return was.flatMap((entry, i) => changedLists(entry, now[i], [...path, String(i)]))
  // Of two that say the same only one went.
  const gone = was.filter((entry, i) => count(was.slice(0, i + 1), entry) > count(now, entry))
  return [{ path, gone, came: now.length > was.length }]
}

/** The list of a condition that asks several things. */
export const CONDITIONS = 'of'

/** What tells the entries of a list apart; `null` for one of plain words or of conditions. */
function keyOf(path: readonly string[], entries: readonly unknown[]): 'id' | 'type' | null {
  if (path.at(-1) === 'components') return 'type'
  return entries.every((entry) => isObject(entry) && typeof entry.id === 'string') ? 'id' : null
}

const count = (list: readonly unknown[], entry: unknown) => list.filter((one) => sameJsonValue(one, entry)).length

export const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** A line or an answer nobody wrote anything into yet. */
function isEmpty(entry: unknown): boolean {
  if (isObject(entry) && 'label' in entry && Array.isArray(entry.actions)) {
    return entry.actions.length === 0 && isEmpty(entry.label)
  }
  if (!isLocalizedText(entry)) return false
  return (typeof entry === 'string' ? [entry] : Object.values(entry)).every((words) => words.trim() === '')
}

/** Whether what was removed is still gone, and the list it was in still there. */
export function isStillGone(
  now: EntityDefinition | null,
  before: EntityDefinition,
  { path, gone, isPick }: RemovedPart,
): boolean {
  if (isPick) {
    const field = valueAt(now, path)
    return isObject(field.owner) && !field.value
  }
  const [list, was] = [listAt(now, path), listAt(before, path)]
  if (!list || !was) return false
  const key = keyOf(path, [...list, ...was])
  if (!key) return gone.every((entry) => count(list, entry) < count(was, entry))
  return !gone.some((entry) => list.some((one) => (one as Json)[key] === (entry as Json)[key]))
}

function listAt(entity: EntityDefinition | null, path: readonly string[]): unknown[] | null {
  const { value, owner } = valueAt(entity, path)
  if (Array.isArray(value)) return value
  // The last one took the list with it.
  return isObject(owner) && value === undefined ? [] : null
}

/** What is at `path`, and what it is in. */
function valueAt(entity: EntityDefinition | null, path: readonly string[]): { value: unknown; owner: unknown } {
  let at: unknown = entity
  let owner: unknown = null
  path.forEach((step, i) => {
    owner = at
    if (Array.isArray(at)) {
      const key = keyOf(path.slice(0, i), at)
      at = key ? at.find((entry) => (entry as Json)[key] === step) : at[Number(step)]
    } else at = isObject(at) ? at[step] : undefined
  })
  return { value: at, owner }
}
