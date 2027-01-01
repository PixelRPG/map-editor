import {
  type EntityDefinition,
  findFlagUsages,
  findItemUsages,
  findRoutineUsages,
  type FlagData,
  type GameProjectData,
  isInBounds,
  type MapData,
  newFlagId,
  newItemId,
  newRoutineId,
  newTaskId,
  taskFlagId,
} from '@pixelrpg/engine'

import {
  type DeletedEntity,
  type DeletedFlag,
  type DeletedItem,
  type DeletedMap,
  type DeletedPart,
  type DeletedRoutine,
  type DeletedSheet,
  type DeletedTask,
  type KeptPlace,
  partId,
  type PartKind,
  type PartOf,
} from './deleted-parts.ts'
import { ofItself } from './entity-copy.ts'
import { restoreDeletions } from './entity-deletion.ts'
import type { PlacedThing } from './placed-things.ts'
import { duplicateMapName } from './project-store-maps.ts'
import { uniqueIdFrom } from './project-store-sprite-sets.ts'
import type { ProjectStore } from './project-store.ts'
import { sheetsNamedIn } from './sheet-users.ts'
import { restoreTask } from './tasks-edit.ts'

/** What comes back this way; a map and a sheet are files and have their own (`ProjectStore.bringMapBack`, `ComingSheets.bringBack`). */
export type EntryKind = Exclude<PartKind, 'map' | 'sheet'>
type DeletedEntry = Exclude<DeletedPart, DeletedMap | DeletedSheet>

/** What did not come back, because the game went on without it. */
export interface NotReturned {
  /** The maps it stood on that are gone, by name. */
  readonly mapsGone: readonly string[]
  /** The maps where its place is taken by something else, or cut off. */
  readonly placesTaken: readonly string[]
  /** The sheet with its picture was deleted since. */
  readonly hasNoPicture: boolean
  /** It gives, asks for or plays something that is not in the game any more. */
  readonly lacksSomething: boolean
}

export const isAllBack = ({ mapsGone, placesTaken, hasNoPicture, lacksSomething }: NotReturned): boolean =>
  mapsGone.length + placesTaken.length === 0 && !hasNoPicture && !lacksSomething

type Store = Pick<
  ProjectStore,
  | 'data'
  | 'deleted'
  | 'entities'
  | 'entityIsBack'
  | 'findEntity'
  | 'flags'
  | 'idMark'
  | 'items'
  | 'mapDatas'
  | 'orderTasks'
  | 'putOnMaps'
  | 'routines'
  | 'setPlayerActor'
  | 'takenThingIds'
  | 'tasks'
  | 'upsertEntities'
  | 'upsertEntity'
  | 'upsertFlag'
  | 'upsertItem'
  | 'upsertRoutine'
  | 'upsertTask'
>

/** The entries of the game that `part` was one of. */
function entriesLike({ kind }: DeletedEntry, store: Store): readonly { readonly id: string }[] {
  switch (kind) {
    case 'entity':
      return store.entities()
    case 'item':
      return store.items()
    case 'routine':
      return store.routines()
    case 'task':
      return store.tasks()
    case 'flag':
      return store.flags()
  }
}

function entryOf(part: DeletedEntry): { readonly id: string } {
  switch (part.kind) {
    case 'entity':
      return part.entity
    case 'item':
      return part.item
    case 'routine':
      return part.routine
    case 'task':
      return part.task
    case 'flag':
      return part.flag
  }
}

/** What of `kind` can be brought back. One that is there again just as it was is not: a friend had deleted it, too, and brought it back. */
export function partsToBringBack<K extends EntryKind>(store: Store, kind: K): PartOf<K>[] {
  if (!store.data) return []
  return store.deleted.list(kind).filter((part) => {
    const now = entriesLike(part, store).find(({ id }) => id === partId(part))
    return !now || JSON.stringify(now) !== JSON.stringify(entryOf(part))
  })
}

/**
 * Bring something deleted back into the game as it is now, and say what could
 * not come with it. Where somebody made a new one with its id meanwhile, both
 * stay: the old one gets an id of its own. `null` when there is no such part.
 */
export function bringPartBack(store: Store, kind: EntryKind, id: string): { id: string; missing: NotReturned } | null {
  const data = store.data
  const part = partsToBringBack(store, kind).find((one) => partId(one) === id)
  if (!data || !part) return null
  const isFree = !entriesLike(part, store).some((entry) => entry.id === id)
  const { fits, mapsGone, placesTaken } = sortPlaces(part.kind === 'entity' ? part.places : [], store.mapDatas())
  const backId = putBack(store, part.kind === 'entity' ? { ...part, places: fits } : part, isFree)
  if (backId === null) return null
  if (kind === 'entity') store.entityIsBack(id)
  else store.deleted.drop(kind, id)
  const isKnown = (sheet: string) => !!data.spriteSets?.some((one) => one.id === sheet)
  return {
    id: backId,
    missing: {
      mapsGone,
      placesTaken,
      hasNoPicture: [...sheetsNamedIn(entryOf(part))].some((sheet) => !isKnown(sheet)),
      lacksSomething: lacksSomething(part, data),
    },
  }
}

function putBack(store: Store, part: DeletedEntry, isFree: boolean): string | null {
  switch (part.kind) {
    case 'entity':
      return putEntityBack(store, part, isFree)
    case 'item':
      return putItemBack(store, part, isFree)
    case 'routine':
      return putRoutineBack(store, part, isFree)
    case 'task':
      return putTaskBack(store, part, isFree)
    case 'flag':
      return putFlagBack(store, part, isFree)
  }
}

function putEntityBack(store: Store, { entity, places, wasPlayer }: DeletedEntity, isFree: boolean): string | null {
  if (isFree) return restoreDeletions(store, 'game', [{ entity, wasPlayer, places }]) ? entity.id : null
  const id = uniqueIdFrom(entity.name, store.takenThingIds(), 'item', store.idMark())
  const moved = places.map(({ mapId, placement }): PlacedThing => ({ mapId, placement: { ...placement, defId: id } }))
  const own: EntityDefinition = { ...ofItself(entity, entity.id, id), id }
  return restoreDeletions(store, 'game', [{ entity: own, wasPlayer, places: moved }]) ? id : null
}

function putItemBack(store: Store, { item }: DeletedItem, isFree: boolean): string | null {
  const id = isFree ? item.id : newItemId(store.items(), item.id, store.idMark())
  return store.upsertItem({ ...item, id })?.item.id ?? null
}

function putRoutineBack(store: Store, { routine }: DeletedRoutine, isFree: boolean): string | null {
  const id = isFree ? routine.id : newRoutineId(store.routines(), routine.id, store.idMark())
  return store.upsertRoutine({ ...routine, id })?.routine.id ?? null
}

/** Its flag has its id in it, so a task with a new id has a new flag, too. */
function putTaskBack(store: Store, { task, flag, after }: DeletedTask, isFree: boolean): string | null {
  if (isFree) return restoreTask(store, { task, flag, after }) ? task.id : null
  const id = newTaskId(store.tasks(), store.flags(), task.id, store.idMark())
  const [oldFlag, newFlag] = [taskFlagId(task.id), taskFlagId(id)]
  const own = JSON.parse(JSON.stringify(task), (_key, value: unknown) => (value === oldFlag ? newFlag : value))
  const ownFlag = flag && { ...flag, id: newFlag }
  return restoreTask(store, { task: { ...own, id }, flag: ownFlag, after }) ? id : null
}

/** Two of one name could not be told apart in any list, so the second is numbered. */
function putFlagBack(store: Store, { flag }: DeletedFlag, isFree: boolean): string | null {
  const names = store.flags().map(({ name }) => name)
  const name = names.includes(flag.name) ? duplicateMapName(flag.name, names, '%s') : flag.name
  const id = isFree ? flag.id : newFlagId(store.flags(), name, store.idMark())
  const own: FlagData = { ...flag, id, name }
  return store.upsertFlag(own)?.flag.id ?? null
}

/** Which of `places` can be stood on again. */
export function sortPlaces(
  places: readonly KeptPlace[],
  maps: readonly MapData[],
): { fits: KeptPlace[]; mapsGone: string[]; placesTaken: string[] } {
  const fits: KeptPlace[] = []
  const mapsGone = new Set<string>()
  const placesTaken = new Set<string>()
  for (const place of places) {
    const map = maps.find(({ id }) => id === place.mapId)
    if (!map) mapsGone.add(place.mapName)
    else if (hasRoomFor(map, place)) fits.push(place)
    else placesTaken.add(map.name?.trim() || map.id)
  }
  return { fits, mapsGone: [...mapsGone], placesTaken: [...placesTaken] }
}

function hasRoomFor(map: MapData, { placement: { layerId, tileX, tileY } }: KeptPlace): boolean {
  const hasLayer = map.layers.some(({ id }) => id === layerId)
  const isTaken = map.objectPlacements?.some((other) => other.tileX === tileX && other.tileY === tileY)
  return hasLayer && isInBounds(map, tileX, tileY) && !isTaken
}

/** Whether `part` names an item, a flag or a scene the game does not have. */
function lacksSomething(part: DeletedEntry, data: GameProjectData): boolean {
  const alone = {
    entityLibrary: part.kind === 'entity' ? [part.entity] : [],
    items: part.kind === 'item' ? [part.item] : [],
    routines: part.kind === 'routine' ? [part.routine] : [],
    tasks: part.kind === 'task' ? [part.task] : [],
  }
  const isLost = (named: ReadonlyMap<string, unknown>, list: readonly { id: string }[] = []) =>
    [...named.keys()].some((id) => id !== '' && !list.some((entry) => entry.id === id))
  return (
    isLost(findItemUsages(alone, []), data.items) ||
    isLost(findRoutineUsages(alone, []), data.routines) ||
    // The own flag of a task may have a new id by now, and is there.
    isLost(withoutOwnFlag(findFlagUsages(alone, []), part), data.flags)
  )
}

function withoutOwnFlag(named: ReadonlyMap<string, unknown>, part: DeletedEntry): ReadonlyMap<string, unknown> {
  if (part.kind !== 'task' || !part.flag) return named
  const own = part.flag.id
  return new Map([...named].filter(([id]) => id !== own))
}
