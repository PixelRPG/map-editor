import {
  type EntityDefinition,
  GameProjectFormat,
  type GameProjectData,
  type MapData,
  renamedThing,
  sameJsonValue,
  takenBack,
} from '@pixelrpg/engine'

import type { Changed, PlaceChange } from '../../services/built-step.ts'
import type { Later, RecordChange } from './difference.ts'
import type { Draft } from './draft.ts'

type Entry = { readonly id: string; readonly name?: unknown; readonly title?: unknown }

/** Takes back what a call did to an entry in a list of the game: somebody, an item, a task and so on. */
export function recordTakenBack({ data, languages }: Draft, { list, id, ...change }: RecordChange, later: Later): void {
  const called = nameOf(change.after ?? change.before, languages.default)
  const entries = (data[list] ?? []) as Entry[]
  const next = without(entries, id, change as Changed<Entry>, () => later(called))
  Object.assign(data, { [list]: next } satisfies Partial<Record<keyof GameProjectData, unknown>>)
}

/** The same for who or what stands on a map. */
export function placeTakenBack(maps: readonly MapData[], { mapId, id, ...change }: PlaceChange, later: Later): void {
  const map = maps.find((one) => one.id === mapId)
  if (!map) return
  const { tileX, tileY } = change.after ?? change.before ?? {}
  map.objectPlacements = without(map.objectPlacements ?? [], id, change, () => later(`${mapId} ${tileX},${tileY}`))
}

/** `list` without what `change` did to the entry `id`. `later` is called where the very same was changed since. */
function without<T extends Entry>(list: readonly T[], id: string, change: Changed<T>, later: () => void): T[] {
  const now = list.find((one) => one.id === id)
  if (!now) return change.after || !change.before ? [...list] : [...list, change.before]
  if (!change.after) return [...list]
  const { before, after } = sinceRenamed(change, now)
  if (!before) {
    if (!sameJsonValue(now, after)) later()
    return list.filter((one) => one !== now)
  }
  const next = takenBack<T>(now, after as T, before, later)
  // A row put above another one since: then the same steps would be there twice.
  if (isBroken(next) && !isBroken(now)) later()
  return list.map((one) => (one === now ? next : one))
}

/** With another name somebody speaks under that one, which is no other talk. */
function sinceRenamed<T extends Entry>({ before, after }: Changed<T>, now: T): Changed<T> {
  if (!isEntity(before) || !isEntity(after) || !isEntity(now)) return { before, after }
  if (before.name !== after.name || now.name === after.name) return { before, after }
  return {
    before: renamedThing(before, now.name) as unknown as T,
    after: renamedThing(after, now.name) as unknown as T,
  }
}

const isEntity = (value: unknown): value is EntityDefinition =>
  typeof value === 'object' && value !== null && 'components' in value && 'name' in value

/** Whether somebody or something is no longer what a file takes. */
const isBroken = (entry: unknown): boolean => isEntity(entry) && GameProjectFormat.entityError(entry) !== null

function nameOf(entry: Entry | null, language: string): string {
  const said = entry?.name ?? entry?.title
  if (typeof said === 'string') return `"${said}"`
  const own = (said ?? {}) as Readonly<Record<string, string>>
  return `"${own[language] ?? Object.values(own)[0] ?? entry?.id}"`
}
