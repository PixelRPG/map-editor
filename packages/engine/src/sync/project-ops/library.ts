/** Project ops of the library: people and things, and who of them the players are. */

import { heroOfPlayer } from '../../services/hero-ids.ts'
import { isEntityDefinition } from '../../types/data/EntityDefinition.ts'
import type { EntityDefinition, GameProjectData } from '../../types/index.ts'
import { editedLike, type OnOverruled } from '../../utils/json-edit.ts'
import { MAX_SEATS } from '../../utils/seats.ts'
import { putRecord, type Upsert, upsert } from './edits.ts'
import { ENTITY_REMOVE_KIND, ENTITY_UPSERT_KIND, MORE_HEROES_SET_KIND, PLAYER_SET_KIND } from './kinds.ts'

/** Peer → peers: an entity definition was created or edited; replace it by id. */
export interface EntityUpsertOp {
  kind: typeof ENTITY_UPSERT_KIND
  payload: Upsert<'entity', EntityDefinition>
  peerId: string
  /** Per-peer monotonic sequence. Same envelope shape as a normal Operation. */
  seq: number
}

/** Peer → peers: an entity definition was removed; drop it by id. */
export interface EntityRemoveOp {
  kind: typeof ENTITY_REMOVE_KIND
  payload: { entityId: string }
  peerId: string
  seq: number
}

/** Peer → peers: the project's player actor changed (`playerActorId`). */
export interface PlayerSetOp {
  kind: typeof PLAYER_SET_KIND
  payload: { playerActorId: string | null; before?: string | null }
  peerId: string
  seq: number
}

/** Peer → peers: who one of the further players is (`moreHeroes`). One place each, so two edits both stay. */
export interface MoreHeroesSetOp {
  kind: typeof MORE_HEROES_SET_KIND
  /** `player` is their number, from 2 on; `null` = nobody of their own. */
  payload: { player: number; entityId: string | null; before?: string | null }
  peerId: string
  seq: number
}

/** Build an entity-upsert envelope. */
export function createEntityUpsertOp(args: {
  peerId: string
  seq: number
  entity: EntityDefinition
  before?: EntityDefinition
}): EntityUpsertOp {
  return {
    kind: ENTITY_UPSERT_KIND,
    payload: upsert({ entity: args.entity }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build an entity-remove envelope. */
export function createEntityRemoveOp(args: { peerId: string; seq: number; entityId: string }): EntityRemoveOp {
  return {
    kind: ENTITY_REMOVE_KIND,
    payload: { entityId: args.entityId },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a player-set envelope. */
export function createPlayerSetOp(args: {
  peerId: string
  seq: number
  playerActorId: string | null
  before?: string | null
}): PlayerSetOp {
  const { playerActorId, before } = args
  return {
    kind: PLAYER_SET_KIND,
    payload: { playerActorId, ...(before === undefined ? {} : { before }) },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build an envelope that says who a further player is. */
export function createMoreHeroesSetOp(args: {
  peerId: string
  seq: number
  player: number
  entityId: string | null
  before?: string | null
}): MoreHeroesSetOp {
  const { player, entityId, before } = args
  return {
    kind: MORE_HEROES_SET_KIND,
    payload: { player, entityId, ...(before === undefined ? {} : { before }) },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Apply an entity upsert to project data IN PLACE: replace the
 * `entityLibrary` entry with the same id, or append a new one.
 * Idempotent — applying the same op twice yields the same state.
 */
export function applyEntityUpsert(
  data: GameProjectData,
  entity: EntityDefinition,
  before?: unknown,
  tell?: OnOverruled,
): EntityDefinition | null {
  data.entityLibrary ??= []
  return putRecord(data.entityLibrary, entity, before, (value) => (isEntityDefinition(value) ? value : null), tell)
}

/** Remove an entity definition from project data IN PLACE by id. Idempotent. */
export function applyEntityRemove(data: GameProjectData, entityId: string): void {
  if (!data.entityLibrary) return
  data.entityLibrary = data.entityLibrary.filter((e) => e.id !== entityId)
  // A removed entity can't remain the player.
  if (data.playerActorId === entityId) data.playerActorId = undefined
  // `moreHeroes` keeps its id: without it everybody after them would become
  // somebody else, and it is them again when the definition comes back.
}

/** Set the project's player actor IN PLACE. Idempotent. */
export function applyPlayerSet(
  data: GameProjectData,
  playerActorId: string | null,
  before?: string | null,
  tell?: OnOverruled,
): void {
  if (before !== undefined) {
    editedLike({ hero: data.playerActorId ?? null }, { hero: before }, { hero: playerActorId }, tell)
  }
  data.playerActorId = playerActorId ?? undefined
}

/**
 * Set who a further player is IN PLACE. Idempotent. `false` when that changed
 * nothing, also for a player there cannot be.
 */
export function applyMoreHeroesSet(
  data: GameProjectData,
  { player, entityId, before }: MoreHeroesSetOp['payload'],
  tell?: OnOverruled,
): boolean {
  if (!Number.isInteger(player) || player < 2 || player > MAX_SEATS) return false
  if (entityId !== null && typeof entityId !== 'string') return false
  const now = heroOfPlayer(data, player)
  if (before !== undefined) editedLike({ hero: now }, { hero: before }, { hero: entityId }, tell)
  if (now === (entityId || null)) return false
  const ids = Array.from({ length: MAX_SEATS - 1 }, (_, i) => (i === player - 2 ? entityId : heroOfPlayer(data, i + 2)))
  // An empty place at the end says no more than none.
  while (ids.length > 0 && !ids[ids.length - 1]) ids.pop()
  if (ids.length > 0) data.moreHeroes = ids.map((id) => id ?? '')
  else delete data.moreHeroes
  return true
}
