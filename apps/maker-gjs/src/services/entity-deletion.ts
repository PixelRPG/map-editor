import { type Command, type EntityDefinition, type GameProjectData, type MapData, playersOf } from '@pixelrpg/engine'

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
  /** Whether it is the hero: without one the game cannot be played. */
  readonly isHero: boolean
  /** The numbers of the further players who are it. */
  readonly players: readonly number[]
}

/**
 * Delete a thing or person of the library, and take it off every map: left
 * there it would be invisible, and nobody could find it to delete it. The
 * toast's Undo is the way back (REDESIGN.md § 4.4). Only one that stands on a
 * map, that a condition asks about, or that somebody plays, is asked about first, for none of it is on screen.
 */
export function deleteEntity(
  store: ProjectStore,
  host: EntityDeleteHost,
  source: EntityLibraryChangeSource,
  id: string,
  changed: () => void,
): void {
  deleteEntities(store, host, source, [id], changed)
}

/** {@link deleteEntity} for several at once: one question, one message, one Undo, and one step on each map. */
export function deleteEntities(
  store: ProjectStore,
  host: EntityDeleteHost,
  source: EntityLibraryChangeSource,
  ids: readonly string[],
  changed: () => void,
): void {
  const data = store.data
  const remove = () => {
    // The question was open for a while.
    const gone = store.data === data ? takeOutOfGame(store, source, ids) : []
    if (gone.length === 0) return
    changed()
    host.reportEntitiesDeleted(gone, deletionOffer(store, source, gone, changed))
  }
  const asked = captured(store, ids)
  if (asked.length === 0) return
  const union = (of: (id: string) => readonly string[]) => [...new Set(asked.flatMap(({ entity }) => of(entity.id)))]
  const uses = {
    maps: union((id) => store.mapsWith(id)),
    askers: union((id) => store.askersFor(id)),
    needers: union((id) => store.needersOf(id)),
    isHero: asked.some(({ wasPlayer }) => wasPlayer),
    players: data ? playersWhoAre(data, ids) : [],
  }
  if (uses.isHero || uses.maps.length + uses.askers.length + uses.players.length > 0)
    host.confirmEntityDelete(asked.map(deletedEntityLabel), uses, remove)
  else remove()
}

/** The further players who look like the hero once `ids` are gone. Only those who can play. */
export function playersWhoAre(
  project: Pick<GameProjectData, 'moreHeroes' | 'gameSystems'>,
  ids: readonly string[],
): number[] {
  const figures = (project.moreHeroes ?? []).slice(0, playersOf(project) - 1)
  return figures.flatMap((id, i) => (ids.includes(id) ? [i + 2] : []))
}

const captured = (store: ProjectStore, ids: readonly string[]): EntityDeletion[] =>
  ids.flatMap((id) => captureEntityDeletion(store.entities(), id, store.data?.playerActorId) ?? [])

/** `again`: the step of a map that is being done again, and does its own part itself. */
function takeOutOfGame(
  store: ProjectStore,
  source: EntityLibraryChangeSource,
  ids: readonly string[],
  again?: { step: Command; go: () => void },
): EntityDeletion[] {
  const found = captured(store, ids)
  const places = placesOf(ids, store.mapDatas())
  again?.go()
  if (found.length === 0) return []
  const gone = found.map((one) => ({
    ...one,
    places: places.filter(({ placement }) => placement.defId === one.entity.id),
  }))
  const known = gone.map(({ entity }) => entity.id)
  const steps = store.takeOffMaps(known)
  store.deletionSteps.keep(gone, again ? [again.step, ...steps] : steps)
  store.removeEntities(known, source)
  for (const one of gone) {
    store.deleted.keep({ kind: 'entity', ...one, places: withMapNames(one.places, store.mapDatas()) })
  }
  return gone
}

/**
 * One step back or forward on the open map. Is `step` what a delete in the
 * Library took off this map, the whole delete goes back or is done again with
 * it: its part on this map alone would put something there that the Library
 * does not have.
 */
export function stepWithDeletion<T>(store: ProjectStore, which: 'undo' | 'redo', step: Command | null, go: () => T): T {
  const gone = step && store.deletionSteps.of(step)
  if (!step || !gone) return go()
  let done: { readonly answer: T } | null = null
  const goOnce = () => {
    done ??= { answer: go() }
  }
  if (which === 'redo') {
    const ids = gone.map(({ entity }) => entity.id)
    takeOutOfGame(store, 'game', ids, { step, go: goOnce })
  } else bringBack(store, 'game', gone, { step, go: goOnce })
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
 * to {@link restoreDeletions}, and the store's own writes replace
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

/** The way back from a delete, for as long as one of `gone` is away. One that came back another way is left alone. */
export function deletionOffer(
  store: ProjectStore,
  source: EntityLibraryChangeSource,
  gone: readonly EntityDeletion[],
  restored: () => void,
): UndoOffer {
  return {
    undo() {
      bringBack(store, source, gone)
      restored()
    },
    left: () => gone.some(({ entity }) => store.findEntity(entity.id) === null),
  }
}

/** Those of `gone` that are still away. `by`: the step of a map that is being undone, and does its own part itself. */
function bringBack(
  store: ProjectStore,
  source: EntityLibraryChangeSource,
  gone: readonly EntityDeletion[],
  by?: { step: Command; go: () => void },
): void {
  const away = gone.filter(({ entity }) => !store.findEntity(entity.id))
  if (!restoreDeletions(store, source, away, by?.go)) return
  for (const { entity } of away) store.entityIsBack(entity.id, by?.step)
}

/**
 * Put captured deletions back: re-upsert the definitions and, when one was
 * the hero and no other hero was chosen since, restore `playerActorId` too. Both writes are the ordinary
 * project-op path, so peers converge on the same library. `inLibrary` is called
 * before they are put on the maps.
 */
export function restoreDeletions(
  store: Pick<ProjectStore, 'data' | 'upsertEntities' | 'putOnMaps' | 'setPlayerActor'>,
  source: EntityLibraryChangeSource,
  gone: readonly EntityDeletion[],
  inLibrary?: () => void,
): boolean {
  const entities = gone.map(({ entity }) => entity)
  if (!store.upsertEntities(entities, source)) return false
  inLibrary?.()
  store.putOnMaps(gone.flatMap(({ places = [] }) => places))
  const hero = gone.find(({ wasPlayer }) => wasPlayer)
  if (hero && !store.data?.playerActorId) store.setPlayerActor(hero.entity.id, source)
  return true
}

/**
 * The window's side of a library delete: show the "… deleted" toast with an
 * Undo button. Implemented by `ApplicationWindow`, which
 * owns the toast overlay; the controllers only hold this slice of it.
 */
export interface EntityDeleteHost {
  /** Ask before something is deleted that is used. */
  confirmEntityDelete(names: readonly string[], uses: EntityUses, onConfirmed: () => void): void
  /** `gone` are those who come back with the Undo. */
  reportEntitiesDeleted(gone: readonly EntityDeletion[], offer: UndoOffer): void
}

/** What a toast says about an animation. */
export type AnimationChange = 'added' | 'changed' | 'cleared'

/** The window's side of a change to an animation: a toast with Undo. */
export interface AnimationChangeHost {
  reportAnimationChange(change: AnimationChange, animationId: string, offer: UndoOffer): void
}
