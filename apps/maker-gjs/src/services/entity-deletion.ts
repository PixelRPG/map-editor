import type { Command, EntityDefinition, MapData } from '@pixelrpg/engine'

import type { KeptPlace } from './deleted-parts.ts'
import { type PlacedThing, placesOf } from './placed-things.ts'
import type { EntityLibraryChangeSource } from './project-store-events.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * Deleting a character or a thing from the library, and taking it back.
 *
 * Library deletes are project-level data (`__project/entity.remove`), so
 * they ride no undo stack — REDESIGN.md § 4.4 still asks for a Delete that
 * is "undoable by toast". A map the thing stood on has the delete as a step all
 * the same, and the arrow there takes all of it back ({@link stepWithDeletion}). The snapshot taken here IS that undo: restoring
 * it is a plain, idempotent `entity.upsert` (plus `player.set` when the
 * deleted entity happened to be the hero, and the places it had on maps), which broadcasts to peers like
 * any other library write. For 30 days the same is kept for "Deleted characters"
 * and "Deleted things" (`deleted-parts.ts`), which bring back what still fits (`part-comes-back.ts`).
 *
 * The capture half is pure so it can be unit-tested headlessly; the apply
 * half needs the store and is kept beside it so both ends of the round trip
 * read as one thing.
 */

/** Everything needed to put a deleted library entry back. */
export interface EntityDeletion {
  /** The definition as it stood before the delete. */
  readonly entity: EntityDefinition
  /** Whether the project's `playerActorId` pointed at it. */
  readonly wasPlayer: boolean
  /** Where it stood on maps. */
  readonly places?: readonly PlacedThing[]
}

/** Where something of the library is used, by name. */
export interface EntityUses {
  /** The maps it stands on. */
  readonly maps: readonly string[]
  /** What has a condition that asks about it. */
  readonly askers: readonly string[]
  /** What has a step about it: a scene where it walks. */
  readonly needers: readonly string[]
}

/**
 * Delete a thing or person of the library, and take it off every map: left
 * there it would be invisible, and nobody could find it to delete it. The
 * toast's Undo is the way back (REDESIGN.md § 4.4). Only one that stands on a
 * map or that a condition asks about is asked about first, for neither is on screen.
 */
export function deleteEntity(
  store: ProjectStore,
  host: EntityDeleteHost,
  source: EntityLibraryChangeSource,
  id: string,
  changed: () => void,
): void {
  const data = store.data
  const remove = () => {
    // The question was open for a while.
    const deletion = store.data === data && takeOutOfGame(store, source, id)
    if (!deletion) return
    changed()
    host.reportEntityDeleted(deletedEntityLabel(deletion), entityDeletionOffer(store, source, deletion, changed), id)
  }
  const asked = captureEntityDeletion(store.entities(), id, data?.playerActorId)
  if (!asked) return
  const uses = { maps: store.mapsWith(id), askers: store.askersFor(id), needers: store.needersOf(id) }
  if (uses.maps.length + uses.askers.length > 0) host.confirmEntityDelete(deletedEntityLabel(asked), uses, remove)
  else remove()
}

/** `again`: the step of a map that is being done again, and does its own part itself. */
function takeOutOfGame(
  store: ProjectStore,
  source: EntityLibraryChangeSource,
  id: string,
  again?: { step: Command; go: () => void },
): EntityDeletion | null {
  const found = captureEntityDeletion(store.entities(), id, store.data?.playerActorId)
  const places = placesOf(id, store.mapDatas())
  again?.go()
  if (!found) return null
  const deletion = { ...found, places }
  const steps = store.takeOffMaps(id)
  store.deletionSteps.keep(deletion, again ? [again.step, ...steps] : steps)
  store.removeEntity(id, source)
  store.deleted.keep({ kind: 'entity', ...found, places: withMapNames(places, store.mapDatas()) })
  return deletion
}

/**
 * One step back or forward on the open map. Is `step` what a delete in the
 * Library took off this map, the whole delete goes back or is done again with
 * it: its part on this map alone would put something there that the Library
 * does not have.
 */
export function stepWithDeletion<T>(store: ProjectStore, which: 'undo' | 'redo', step: Command | null, go: () => T): T {
  const deletion = step && store.deletionSteps.of(step)
  if (!step || !deletion) return go()
  const { id } = deletion.entity
  let done: { readonly answer: T } | null = null
  const goOnce = () => {
    done ??= { answer: go() }
  }
  if (which === 'redo') takeOutOfGame(store, 'game', id, { step, go: goOnce })
  else if (!store.findEntity(id) && restoreEntityDeletion(store, 'game', deletion, goOnce)) store.entityIsBack(id, step)
  goOnce()
  return (done as unknown as { readonly answer: T }).answer
}

/** The maps can be gone when somebody has to be told where it does not stand any more. */
function withMapNames(places: readonly PlacedThing[], maps: readonly MapData[]): KeptPlace[] {
  const names = new Map(maps.map(({ id, name }) => [id, name?.trim() || id]))
  return places.map((place) => ({ ...place, mapName: names.get(place.mapId) ?? place.mapId }))
}

/**
 * Snapshot the entity about to be deleted, or `null` when the id names
 * nothing (then there is nothing to delete and nothing to restore).
 *
 * The entity is captured by reference: callers hand the snapshot straight
 * to {@link restoreEntityDeletion}, and the store's own writes replace
 * array entries rather than mutating them in place.
 */
export function captureEntityDeletion(
  entities: readonly EntityDefinition[],
  id: string,
  playerActorId: string | null | undefined,
): EntityDeletion | null {
  const entity = entities.find((candidate) => candidate.id === id)
  if (!entity) return null
  return { entity, wasPlayer: playerActorId === id }
}

/** What to call a deleted entry in the toast — its name, or the bare id. */
export function deletedEntityLabel(deletion: EntityDeletion): string {
  const name = deletion.entity.name.trim()
  return name.length > 0 ? name : deletion.entity.id
}

/** The way back from a delete, for as long as nothing else has the id. */
export function entityDeletionOffer(
  store: ProjectStore,
  source: EntityLibraryChangeSource,
  deletion: EntityDeletion,
  restored: () => void,
): UndoOffer {
  return {
    undo() {
      if (restoreEntityDeletion(store, source, deletion)) store.entityIsBack(deletion.entity.id)
      restored()
    },
    left: () => store.findEntity(deletion.entity.id) === null,
  }
}

/**
 * Put a captured deletion back: re-upsert the definition and, when it was
 * the hero and no other hero was chosen since, restore `playerActorId` too. Both writes are the ordinary
 * project-op path, so peers converge on the same library. `inLibrary` is called
 * before it is put on the maps.
 */
export function restoreEntityDeletion(
  store: Pick<ProjectStore, 'data' | 'upsertEntity' | 'putOnMaps' | 'setPlayerActor'>,
  source: EntityLibraryChangeSource,
  deletion: EntityDeletion,
  inLibrary?: () => void,
): boolean {
  if (!store.upsertEntity(deletion.entity, source)) return false
  inLibrary?.()
  store.putOnMaps(deletion.places ?? [])
  if (deletion.wasPlayer && !store.data?.playerActorId) store.setPlayerActor(deletion.entity.id, source)
  return true
}

/**
 * The window's side of a library delete: show the "… deleted" toast with an
 * Undo button. Implemented by `ApplicationWindow`, which
 * owns the toast overlay; the controllers only hold this slice of it.
 */
export interface EntityDeleteHost {
  /** Ask before something is deleted that is used. */
  confirmEntityDelete(name: string, uses: EntityUses, onConfirmed: () => void): void
  /** `id` is who comes back with the Undo. */
  reportEntityDeleted(name: string, offer: UndoOffer, id: string): void
}

/** What a toast says about an animation. */
export type AnimationChange = 'added' | 'changed' | 'cleared'

/** Says that one of several talks of a thing was taken out; the way back stands while its page is open. */
export interface TalkHost {
  reportTalkTakenOut(words: string, offer: UndoOffer): void
}

/** The window's side of a change to an animation: a toast with Undo. */
export interface AnimationChangeHost {
  reportAnimationChange(change: AnimationChange, animationId: string, offer: UndoOffer): void
}
