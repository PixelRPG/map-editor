import {
  type EntityDefinition,
  type GameProjectData,
  type ItemDefinition,
  type LocalizedText,
  type MapData,
  type RoutineDefinition,
  speakerNamed,
  type TaskData,
  type TextPlace,
  textPlaces,
  withTextAt,
} from '@pixelrpg/engine'

import type { PlacementChange } from './own-map-edit.ts'

/** The slice of the `ProjectStore` that texts are read and written through. */
export interface TextsStore {
  readonly data: GameProjectData | null
  mapDatas(): readonly MapData[]
  findEntity(id: string): EntityDefinition | null
  upsertEntity(entity: EntityDefinition, source: 'game'): unknown
  items(): readonly ItemDefinition[]
  upsertItem(item: ItemDefinition): unknown
  routines(): readonly RoutineDefinition[]
  upsertRoutine(routine: RoutineDefinition): unknown
  tasks(): readonly TaskData[]
  upsertTask(task: TaskData): unknown
  changePlacement(mapId: string, placementId: string, change: PlacementChange): boolean
}

/** Write `text` where `place` says, in the library or on a map. `false` when no text is there any more. */
export function writeTextAt(store: TextsStore, { owner, placement, path }: TextPlace, text: LocalizedText): boolean {
  if (placement) {
    return store.changePlacement(placement.mapId, placement.placementId, (now) => withTextAt(now, path, text))
  }
  const put = <T extends object>(holder: T | null | undefined, upsert: (next: T) => unknown): boolean => {
    const next = holder ? withTextAt(holder, path, text) : null
    return next !== null && upsert(next) !== null
  }
  const byId = <T extends { id: string }>(list: readonly T[]) => list.find(({ id }) => id === owner.id)
  switch (owner.kind) {
    case 'thing':
      return put(store.findEntity(owner.id), (entity) => store.upsertEntity(entity, 'game'))
    case 'item':
      return put(byId(store.items()), (item) => store.upsertItem(item))
    case 'routine':
      return put(byId(store.routines()), (routine) => store.upsertRoutine(routine))
    case 'task':
      return put(byId(store.tasks()), (task) => store.upsertTask(task))
    default:
      return false
  }
}

/**
 * Somebody of the library was called `before` until now: whoever speaks under
 * that name speaks under the new one, in the words a map keeps for itself, in
 * scenes and in routines. A map can give its own name to a person, who then
 * keeps it there. When somebody else has the old name too, only the words of
 * the renamed one follow, for the others may be theirs.
 */
export function speakersFollow(store: TextsStore, id: string, before: string): void {
  const { data } = store
  const name = store.findEntity(id)?.name ?? ''
  if (!data || !before || !name || before === name) return
  const maps = store.mapDatas()
  const isShared = data.entityLibrary?.some((other) => other.id !== id && other.name === before)
  const things = new Map(
    maps.flatMap((map) => (map.objectPlacements ?? []).map((thing) => [`${map.id} ${thing.id}`, thing] as const)),
  )
  for (const place of textPlaces(data, maps)) {
    if (place.path.at(-1) !== 'speaker') continue
    const thing = place.placement && things.get(`${place.placement.mapId} ${place.placement.placementId}`)
    const isOwn = thing ? thing.defId === id : place.owner.kind === 'thing' && place.owner.id === id
    if (thing?.overrides?.name === before || (isShared && !isOwn)) continue
    const speaker = speakerNamed(place.text, before, name)
    if (speaker !== place.text) writeTextAt(store, place, speaker)
  }
}
