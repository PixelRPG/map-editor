/** Edits of a thing on a map as the difference between two states of it, see `json-edit.ts`. */

import { withSoundLists } from '../types/data/action-list.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { editedLike, type OnOverruled, takenBack } from './json-edit.ts'

/** A column of one and a row of another would be a place that nobody chose, so the place is one value: a text. */
type Whole = Omit<ObjectPlacement, 'tileX' | 'tileY'> & { readonly at: string }

/** Do to `now` what turned `from` into `to`; where both changed the same, `to` wins and `tell` hears of it. */
export function editedThing(
  now: ObjectPlacement,
  from: ObjectPlacement,
  to: ObjectPlacement,
  tell?: OnOverruled,
): ObjectPlacement {
  return withSoundLists(apart(editedLike(whole(now), whole(from), whole(to), tell), now), to)
}

/** The same for an undo or a redo: what somebody changed since stays, and `kept` hears of it. */
export function thingTakenBack(
  now: ObjectPlacement,
  from: ObjectPlacement,
  to: ObjectPlacement,
  kept?: OnOverruled,
): ObjectPlacement {
  const [ours, theirs, goal] = [now, from, to].map((thing) => withRoom(whole(thing)))
  const result = apart(withoutRoom(takenBack(ours, theirs, goal, kept), to), now)
  const sound = withSoundLists(result, now)
  if (sound === now && result !== now) kept?.({ path: [], was: now, next: to })
  return sound
}

function whole({ tileX, tileY, ...rest }: ObjectPlacement): Whole {
  return { ...rest, at: `${tileX},${tileY}` }
}

/** With the keys in the order `like` has them, for a file that changes little. */
function apart({ at, ...rest }: Whole, like: ObjectPlacement): ObjectPlacement {
  const [tileX, tileY] = at.split(',').map(Number)
  const thing: Record<string, unknown> = { ...rest, tileX, tileY }
  const keys = new Set([...Object.keys(like), ...Object.keys(thing)])
  const entries = [...keys].flatMap((key) => (key in thing ? [[key, thing[key]] as const] : []))
  return Object.fromEntries(entries) as unknown as ObjectPlacement
}

/** The first words or parts of its own are an edit in a list, so that those of somebody else beside them stay. */
function withRoom({ overrides, ...rest }: Whole): Whole {
  return { ...rest, overrides: { ...overrides, components: overrides?.components ?? [] } }
}

/** What {@link withRoom} added goes again, unless something came into it. */
function withoutRoom({ overrides = {}, ...rest }: Whole, goal: ObjectPlacement): Whole {
  const { components = [], ...words } = overrides
  const hasParts = components.length > 0 || goal.overrides?.components !== undefined
  const own = { ...words, ...(hasParts ? { components } : {}) }
  const isEmpty = Object.keys(own).length === 0 && goal.overrides === undefined
  return isEmpty ? rest : { ...rest, overrides: own }
}
