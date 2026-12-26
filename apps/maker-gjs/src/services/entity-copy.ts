import { type EntityDefinition, withAskers } from '@pixelrpg/engine'

import { newFlag } from './flags-edit.ts'
import { flagOfSwitch } from './openers.ts'
import { uniqueIdFrom } from './project-store-sprite-sets.ts'
import { duplicateMapName } from './project-store-maps.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

type CopyStore = Pick<
  ProjectStore,
  | 'data'
  | 'entities'
  | 'findEntity'
  | 'takenThingIds'
  | 'idMark'
  | 'upsertEntity'
  | 'removeEntity'
  | 'mapsWith'
  | 'flags'
  | 'upsertFlag'
  | 'removeFlag'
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
  const copy = { ...ofItself(original, id, copyId), id: copyId, name }
  const switched = switchOfItsOwn(store, original, copy)
  store.upsertEntity(switched?.entity ?? copy, 'game')
  return {
    id: copyId,
    offer: {
      undo: () => {
        store.removeEntity(copyId, 'game')
        if (switched) store.removeFlag(switched.flag)
      },
      // Taken back while it stands on a map, it would leave one there that the library does not know.
      left: () => store.mapsWith(copyId).length === 0 && JSON.stringify(store.findEntity(copyId)),
    },
  }
}

/** The copy of a switch sets a flag of its own, or both would open the same gate. `null` for anything else. */
function switchOfItsOwn(
  store: CopyStore,
  original: EntityDefinition,
  copy: EntityDefinition,
): { entity: EntityDefinition; flag: string } | null {
  const before = store.flags().find(({ id }) => id === flagOfSwitch(original))
  if (!before) return null
  const name = before.name.replace(original.name, () => copy.name)
  const flag = newFlag(
    store.flags(),
    name === before.name ? copy.name : name,
    before.kind,
    before.scope,
    store.idMark(),
  )
  if (!store.upsertFlag(flag)) return null
  const entity = JSON.parse(JSON.stringify(copy), (key, value: unknown) =>
    key === 'flag' && value === before.id ? flag.id : value,
  ) as EntityDefinition
  return { entity, flag: flag.id }
}

/** A copy whose own steps and questions are about itself: "Comes along" on Ann's copy is not about Ann. */
export function ofItself(entity: EntityDefinition, id: string, copyId: string): EntityDefinition {
  const about = JSON.parse(JSON.stringify(entity), (key, value: unknown) =>
    key === 'entityId' && value === id ? copyId : value,
  ) as EntityDefinition
  return withAskers(about, (by) => (by.kind === 'thing' && by.id === id ? { ...by, id: copyId } : null))
}
