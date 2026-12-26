import {
  type ComponentData,
  editedLike,
  type EntityDefinition,
  isCharacterEntity,
  sameJsonValue,
} from '@pixelrpg/engine'
import { ngettext } from 'gettext'

import { DEFAULT_SPEED_TILES_PER_SEC } from './cast-view-model.ts'
import { deleteEntities, type EntityDeleteHost } from './entity-deletion.ts'
import { itemLikeThing } from './item-picture.ts'
import type { EntityLibraryChangeSource } from './project-store-events.ts'
import type { ProjectStore } from './project-store.ts'
import { loadStarterPacks } from './starter-pack-catalog.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** A part that things and people have in common, as it is changed for several at once. */
export type SharedPart = 'visual' | 'movement'

/** What the bar of the chosen rows does. */
export interface ManyActions {
  entity(id: string): EntityDefinition | null
  /** Whether it is the one who is played. That one is not deleted among others. */
  isHero(id: string): boolean
  /** Give the `part` of each of them what `change` answers; `null` leaves it. */
  change(ids: readonly string[], part: SharedPart, change: (now: ComponentData) => ComponentData | null): void
  delete(ids: readonly string[]): void
}

/** The window's side: one message with one Undo for all of them. */
export interface ManyChangedHost {
  reportManyChanged(message: string, offer: UndoOffer): void
}

/** A figure without a speed of its own has the usual one, as its page says. */
export function partOf(entity: EntityDefinition | null, part: SharedPart): ComponentData | undefined {
  const own = entity?.components.find(({ type }) => type === part)
  const isUsual = !own && part === 'movement' && entity !== null && isCharacterEntity(entity)
  return isUsual ? { type: part, tilesPerSec: DEFAULT_SPEED_TILES_PER_SEC } : own
}

/** The one value all of them have, `null` where they differ or there are none. */
export function sharedValue<T>(values: readonly T[]): T | null {
  const [first] = values
  return first !== undefined && values.every((value) => sameJsonValue(value, first)) ? first : null
}

interface Change {
  readonly before: EntityDefinition
  readonly after: EntityDefinition
}

/** Both lists of the Library change what is chosen in them in this one way. */
export function manyActions(
  store: ProjectStore,
  host: EntityDeleteHost & ManyChangedHost,
  source: EntityLibraryChangeSource,
  changed: () => void,
): ManyActions {
  const isHero = (id: string) => store.data?.playerActorId === id
  return {
    entity: (id) => store.findEntity(id),
    isHero,
    change(ids, part, change) {
      const changes = ids.flatMap((id): Change[] => {
        const before = store.findEntity(id)
        const now = partOf(before, part)
        const next = now && change(now)
        if (!before || !next || sameJsonValue(now, next)) return []
        return [{ before, after: withPart(before, next) }]
      })
      if (changes.length === 0) return
      write(store, source, changes)
      changed()
      const words = ngettext('Changed %d', 'Changed %d', changes.length).replace('%d', String(changes.length))
      host.reportManyChanged(words, wayBack(store, source, part, changes, changed))
    },
    delete(ids) {
      const others = ids.filter((id) => !isHero(id))
      deleteEntities(store, host, source, others, changed)
    },
  }
}

function withPart(entity: EntityDefinition, next: ComponentData): EntityDefinition {
  const at = entity.components.findIndex(({ type }) => type === next.type)
  return { ...entity, components: at < 0 ? [...entity.components, next] : entity.components.with(at, next) }
}

/** One operation for each. A thing to pick up and its item keep one picture, as on the page of the thing. */
function write(store: ProjectStore, source: EntityLibraryChangeSource, changes: readonly Change[]): void {
  const { data } = store
  const edited = changes.map(({ after }) => after)
  if (!data || !store.upsertEntities(edited, source)) return
  const context = { project: data, packs: loadStarterPacks().map(({ pack }) => pack) }
  for (const { before, after } of changes) {
    const item = itemLikeThing(before, after, store.entities(), context)
    if (item) store.upsertItem(item)
  }
}

/** One that somebody gave something else since keeps it; what else was written in any of them stays. */
function wayBack(
  store: ProjectStore,
  source: EntityLibraryChangeSource,
  part: SharedPart,
  changes: readonly Change[],
  restored: () => void,
): UndoOffer {
  const asChanged = () =>
    changes.flatMap(({ before, after }) => {
      const now = store.findEntity(after.id)
      return now && sameJsonValue(partOf(now, part), partOf(after, part)) ? [{ now, before, after }] : []
    })
  return {
    undo() {
      const back = asChanged().map(({ now, before, after }) => ({ before: now, after: editedLike(now, after, before) }))
      write(store, source, back)
      restored()
    },
    left: () => asChanged().length > 0,
  }
}
