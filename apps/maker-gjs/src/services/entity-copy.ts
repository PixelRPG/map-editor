import { type EntityDefinition, withAskers } from '@pixelrpg/engine'

import { uniqueIdFrom } from './project-store-sprite-sets.ts'
import { duplicateMapName } from './project-store-maps.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

type CopyStore = Pick<
  ProjectStore,
  'data' | 'entities' | 'findEntity' | 'takenThingIds' | 'idMark' | 'upsertEntity' | 'removeEntity' | 'mapsWith'
>

/** A name for the copy of `id`: `template` with its name, numbered where that is taken. */
export function copiedName(store: Pick<ProjectStore, 'entities' | 'findEntity'>, id: string, template: string): string {
  const names = store.entities().map(({ name }) => name)
  return duplicateMapName(store.findEntity(id)?.name ?? id, names, template)
}

/**
 * A second one of a character or a thing: everything the first has, under
 * another name. It stands on no map yet, and the copy of the hero is not the
 * hero. Answers its id and the way back, or `null` for an unknown `id`.
 */
export function copyEntity(store: CopyStore, id: string, name: string): { id: string; offer: UndoOffer } | null {
  const original = store.findEntity(id)
  if (!original) return null
  const copyId = uniqueIdFrom(name, store.takenThingIds(), 'item', store.idMark())
  store.upsertEntity({ ...ofItself(original, id, copyId), id: copyId, name }, 'game')
  return {
    id: copyId,
    offer: {
      undo: () => void store.removeEntity(copyId, 'game'),
      // Taken back while it stands on a map, it would leave one there that the library does not know.
      left: () => store.mapsWith(copyId).length === 0 && JSON.stringify(store.findEntity(copyId)),
    },
  }
}

/** A copy whose own steps and questions are about itself: "Comes along" on Ann's copy is not about Ann. */
export function ofItself(entity: EntityDefinition, id: string, copyId: string): EntityDefinition {
  const about = JSON.parse(JSON.stringify(entity), (key, value: unknown) =>
    key === 'entityId' && value === id ? copyId : value,
  ) as EntityDefinition
  return withAskers(about, (by) => (by.kind === 'thing' && by.id === id ? { ...by, id: copyId } : null))
}
