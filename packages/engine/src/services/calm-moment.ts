import type { Entity, Scene } from 'excalibur'
import { AskStateComponent } from '../components/ask-state.component.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import { SightComponent } from '../components/sight.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TitleStateComponent } from '../components/title-state.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from './actor-tile.ts'
import { SessionState } from '../utils/session-state.ts'
import { hasAutoListWaiting } from './auto-list.ts'
import { hasStoryEnded } from './run-over.ts'
import { heroRefusal } from './save-refusal.ts'
import { isTileOpen } from './tile-entry.ts'

/** So near is somebody who hurts whoever touches them, also one that never comes closer by itself. */
const TOO_NEAR_TILES = 2

/**
 * Whether this is a moment to come back to: the hero stands on open ground,
 * nobody who fights is near or sees them, and no scene, text, question or door is under way.
 * A pause does not matter. Walks the entities, so not for every frame.
 */
export function isCalmMoment(scene: Scene, mapResource: MapResource, localPlayerId: string): boolean {
  const session = SessionState.get(scene, SaveSessionComponent)
  if (!session || session.leaving || session.autosaveDue) return false
  // On the title page nobody plays yet.
  const holding = [TitleStateComponent, ControlLockComponent, DialogueStateComponent, AskStateComponent]
  if (holding.some((held) => SessionState.get(scene, held))) return false
  // One of the lists may end the game, and "Continue" would lead into the same end again.
  if (hasStoryEnded(scene) || hasAutoListWaiting(scene) || heroRefusal(scene, localPlayerId)) return false
  // Where a load would put the hero.
  const { tileX, tileY } = SessionState.get(scene, GameSaveStateComponent)?.record.players[localPlayerId] ?? {}
  if (typeof tileX !== 'number' || typeof tileY !== 'number' || !isTileOpen(mapResource, tileX, tileY)) return false
  return !scene.world.entities.some((entity) => isThreat(entity, { tileX, tileY }))
}

/** Whether `entity` is an enemy near enough to `hero` to see or hurt them. */
export function isThreat(entity: Entity, hero: TileCoord): boolean {
  const sight = entity.get(SightComponent)
  const at = sight && entity.get(TileTransformComponent)
  if (!sight || !at) return false
  return Math.hypot(at.tileX - hero.tileX, at.tileY - hero.tileY) <= Math.max(sight.tiles, TOO_NEAR_TILES) + 1
}
