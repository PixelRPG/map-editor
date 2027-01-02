import type { Actor, Entity, Scene } from 'excalibur'
import {
  emptyPlayerRecord,
  emptySaveRecord,
  type GameSaveRecord,
  GameSaveStateComponent,
  type SavedComponents,
} from '../components/game-save-state.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import type { ComponentSave, ComponentSpecRegistry } from '../entity/component-spec.ts'
import { asObject } from '../utils/checks.ts'
import { SessionState } from '../utils/session-state.ts'
import { whose } from './hero-arrival.ts'
import { mapsOfRun } from './scene-life.ts'

/**
 * The live world into the save record and back, for every component whose
 * spec says `saved`. A map change and a save file use the same pair.
 *
 * Every hero in the run counts, on whichever map they are, each under the id of their player: whoever
 * leads the run writes down everybody. `onlyOf` leaves the other heroes and
 * their entries as they are. Who owns what is in `docs/concepts/save-record.md`.
 */

type SavedSpec = readonly [type: string, save: ComponentSave]
/** Whose half of the record it goes into: that of a player, or the world's for a placed thing. */
type Owner =
  | { readonly playerId: string; readonly placementId?: undefined }
  | { readonly playerId?: undefined; readonly placementId: string }

/**
 * What a save of this moment holds: the scene's record with the component
 * data of the live world written over it. A copy; the scene's own record
 * stays as it is. Data of a type `registry` does not know is kept, and so
 * is that of things on other maps.
 */
export function captureSnapshot(scene: Scene, registry: ComponentSpecRegistry, onlyOf?: string): GameSaveRecord {
  const record = structuredClone(SessionState.get(scene, GameSaveStateComponent)?.record ?? emptySaveRecord())
  visitSaved(scene, registry, onlyOf, (entity, [type, save], owner) => {
    const data = save.read(entity)
    if (data === undefined) return
    const container = containerFor(record, owner)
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
  onlyOf?: string,
): void {
  visitSaved(scene, registry, onlyOf, (entity, spec, { playerId, placementId }) => {
    const saved = playerId === undefined ? record.world.components[placementId] : record.players[playerId]?.components
    applySaved(entity, spec, saved)
  })
}

/** Put what `record` knows of the player of `hero` on them: for one who comes while the run is on. */
export function restoreHero(hero: Actor, record: GameSaveRecord, registry: ComponentSpecRegistry): void {
  const saved = record.players[whose(hero)]?.components
  for (const spec of savedSpecs(registry, 'player')) applySaved(hero, spec, saved)
}

function applySaved(entity: Entity, [type, save]: SavedSpec, saved: SavedComponents | undefined): void {
  if (saved && Object.hasOwn(saved, type)) save.apply(entity, saved[type])
}

/** What a hero lived through so far, put on them again after `change` made something else of them. */
export function keepingLived(hero: Actor, registry: ComponentSpecRegistry, change: () => void): void {
  const lived = savedSpecs(registry, 'player').map((spec) => [spec, spec[1].read(hero)] as const)
  change()
  for (const [[, save], data] of lived) if (data !== undefined) save.apply(hero, data)
}

/** Whoever goes on from `record` has all their hearts: one of whom none are written gets them in `restoredStats`. */
export function restHeroes(record: GameSaveRecord): void {
  for (const { components } of Object.values(record.players)) {
    const stats = asObject(components.stats)
    if (!stats) continue
    const { hp: _, ...kept } = stats
    components.stats = kept
  }
}

/** One walk over the world, on every map of the run: `visit` gets every hero (of `onlyOf`, when given) and every placed thing, per saved spec. */
function visitSaved(
  scene: Scene,
  registry: ComponentSpecRegistry,
  onlyOf: string | undefined,
  visit: (entity: Entity, spec: SavedSpec, owner: Owner) => void,
): void {
  const ofPlayer = savedSpecs(registry, 'player')
  const ofWorld = savedSpecs(registry, 'world')
  if (ofPlayer.length === 0 && ofWorld.length === 0) return
  for (const entity of mapsOfRun(scene).flatMap((map) => map.world.entities)) {
    if (entity.has(PlayerComponent)) {
      const playerId = whose(entity)
      if (onlyOf === undefined || playerId === onlyOf) for (const spec of ofPlayer) visit(entity, spec, { playerId })
      continue
    }
    if (ofWorld.length === 0) continue
    const placementId = entity.get(PlacementIdComponent)?.id
    if (placementId) for (const spec of ofWorld) visit(entity, spec, { placementId })
  }
}

function savedSpecs(registry: ComponentSpecRegistry, half: 'world' | 'player'): SavedSpec[] {
  return Object.values(registry).flatMap(({ type, saved, save }) =>
    saved === half && save ? [[type, save] as const] : [],
  )
}

function containerFor(record: GameSaveRecord, { playerId, placementId }: Owner): SavedComponents {
  if (playerId !== undefined) {
    record.players[playerId] ??= emptyPlayerRecord()
    return record.players[playerId].components
  }
  record.world.components[placementId] ??= {}
  return record.world.components[placementId]
}
