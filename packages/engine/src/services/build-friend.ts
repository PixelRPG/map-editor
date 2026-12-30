import type { Actor, Scene } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { GameSaveStateComponent, heldViewOf } from '../components/game-save-state.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { TriggerFiredComponent } from '../components/trigger-fired.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { buildPlacementEntity } from '../entity/spawn-placement.ts'
import { footOffsetOf } from '../entity/state-overlay.ts'
import type { FriendRecord } from '../format/save-record.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { type LocalizedText, nameText, type ProjectLanguages, textLanguages } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { applyActorDepth } from './actor-depth.ts'
import { footOffsetY, type TileCoord } from './actor-tile.ts'
import type { KnownFriend } from './friend-home.ts'
import { depthMap } from './tile-cover.ts'

/** What a friend is built from, beside who they are. */
export interface FriendWorld {
  readonly mapResource: MapResource
  readonly componentRegistry: ComponentSpecRegistry
  readonly localPlayerId: string
  readonly languages?: ProjectLanguages
  readonly plainTextLanguage?: string
}

/** The body of somebody who comes along with `playerId`, with their feet on that tile. Whoever calls adds it to the scene. */
export function buildFriend(
  scene: Scene,
  { home, placement, definition }: KnownFriend,
  { tileX, tileY }: TileCoord,
  world: FriendWorld,
  playerId: string | null,
): Actor {
  const { mapResource, componentRegistry, localPlayerId } = world
  const store = SessionState.get(scene, GameSaveStateComponent)
  // No layer: the ids of its own map mean nothing here, and a hidden one must not hide it.
  const here = { ...placement, layerId: '', tileX, tileY }
  const friend = buildPlacementEntity(here, definition, mapResource, new Map(), componentRegistry, {
    runtime: true,
    world: store?.world,
    held: heldViewOf(store),
  }) as Actor
  comeAlong(friend, home, nameText(definition, textLanguages(world)), mapResource, playerId)
  const state = friend.get(CompanionComponent)
  if (state) {
    state.footOffsetY = state.fullFootOffsetY
    friend.pos.y -= state.footOffsetY
  }
  // The visit goes on after a load, and this body is new.
  const isSpent = store?.players[localPlayerId]?.wentOff.includes(home.placementId)
  if (isSpent && friend.get(TriggerComponent)?.once) friend.addComponent(new TriggerFiredComponent())
  return friend
}

/** `entity` comes along with `playerId` from now on. */
export function comeAlong(
  entity: Actor,
  home: FriendRecord,
  name: LocalizedText,
  mapResource: MapResource,
  playerId: string | null,
): void {
  const at = entity.get(TileTransformComponent)
  const feet = footOffsetOf(entity)
  entity.addComponent(
    new CompanionComponent(
      { ...home },
      name,
      Math.max(0, footOffsetY(feet * 2)),
      { tileX: at?.tileX ?? 0, tileY: at?.tileY ?? 0 },
      playerId,
    ),
  )
  // Among everybody who walks, whatever layer it was placed on.
  applyActorDepth(entity, 'hero', depthMap(mapResource), 0, feet)
}
