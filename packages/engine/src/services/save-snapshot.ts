import type { Entity, Scene } from 'excalibur'
import {
  asObject,
  emptyPlayerRecord,
  emptySaveRecord,
  type GameSaveRecord,
  GameSaveStateComponent,
  LOCAL_PLAYER_ID,
  type SavedComponents,
} from '../components/game-save-state.component.ts'
import { InventoryComponent } from '../components/inventory.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import type { ComponentSave, ComponentSpecRegistry } from '../entity/component-spec.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * The live world into the save record and back, for every component whose
 * spec says `saved`. A map change and a save file use the same pair.
 *
 * Both touch one player only, the local one: another player's hero and
 * their entry in the record belong to the peer that plays them. Who owns
 * what is in `docs/concepts/save-record.md`.
 */

type SavedSpec = readonly [type: string, save: ComponentSave]

/**
 * What a save of this moment holds: the scene's record with the component
 * data of the live world written over it. A copy; the scene's own record
 * stays as it is. Data of a type `registry` does not know is kept, and so
 * is that of things on other maps.
 */
export function captureSnapshot(
  scene: Scene,
  registry: ComponentSpecRegistry,
  localPlayerId: string = LOCAL_PLAYER_ID,
): GameSaveRecord {
  const record = structuredClone(SessionState.get(scene, GameSaveStateComponent)?.record ?? emptySaveRecord())
  visitSaved(scene, registry, localPlayerId, (entity, [type, save], placementId) => {
    const data = save.read(entity)
    if (data === undefined) return
    const container = containerFor(record, placementId, localPlayerId)
    const [before, now] = [asObject(container[type]), asObject(data)]
    // Beside the keys this build writes, those of a newer one stay.
    container[type] = before && now ? { ...before, ...now } : data
  })
  return record
}

/**
 * Put the component data of `record` on the entities of a map that was just
 * built. The rest of the record is not applied here: the scene is
 * constructed with it (`MapSceneOptions.saveRecord`), because things already
 * spawn in the state it describes. Data of a type `registry` does not know
 * is skipped.
 */
export function restoreSnapshot(
  scene: Scene,
  record: GameSaveRecord,
  registry: ComponentSpecRegistry,
  localPlayerId: string = LOCAL_PLAYER_ID,
): void {
  visitSaved(scene, registry, localPlayerId, (entity, [type, save], placementId) => {
    const saved =
      placementId === null ? record.players[localPlayerId]?.components : record.world.components[placementId]
    if (saved && Object.hasOwn(saved, type)) save.apply(entity, saved[type])
  })
}

/** Whoever goes on from `record` has all their hearts: one of whom none are written gets them in `restoredStats`. */
export function restHero(record: GameSaveRecord, localPlayerId: string): void {
  const components = record.players[localPlayerId]?.components
  const stats = components && asObject(components.stats)
  if (!stats) return
  const { hp: _, ...kept } = stats
  components.stats = kept
}

/** Whether `entity` is the hero of the local player `localPlayerId`. */
export function isHeroOf(entity: Entity, localPlayerId: string): boolean {
  // The bag names whose hero it is; one without a bag yet is the local one, fresh from the spawn.
  return entity.has(PlayerComponent) && (entity.get(InventoryComponent)?.playerId ?? localPlayerId) === localPlayerId
}

/** One walk over the world: `visit` gets the local hero (`placementId` null) and every placed thing, per saved spec. */
function visitSaved(
  scene: Scene,
  registry: ComponentSpecRegistry,
  localPlayerId: string,
  visit: (entity: Entity, spec: SavedSpec, placementId: string | null) => void,
): void {
  const ofPlayer = savedSpecs(registry, 'player')
  const ofWorld = savedSpecs(registry, 'world')
  if (ofPlayer.length === 0 && ofWorld.length === 0) return
  for (const entity of scene.world.entities) {
    if (entity.has(PlayerComponent)) {
      if (isHeroOf(entity, localPlayerId)) for (const spec of ofPlayer) visit(entity, spec, null)
      continue
    }
    if (ofWorld.length === 0) continue
    const placementId = entity.get(PlacementIdComponent)?.id
    if (placementId) for (const spec of ofWorld) visit(entity, spec, placementId)
  }
}

function savedSpecs(registry: ComponentSpecRegistry, half: 'world' | 'player'): SavedSpec[] {
  return Object.values(registry).flatMap(({ type, saved, save }) =>
    saved === half && save ? [[type, save] as const] : [],
  )
}

function containerFor(record: GameSaveRecord, placementId: string | null, playerId: string): SavedComponents {
  if (placementId === null) {
    record.players[playerId] ??= emptyPlayerRecord()
    return record.players[playerId].components
  }
  record.world.components[placementId] ??= {}
  return record.world.components[placementId]
}
