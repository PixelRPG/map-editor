import type { Actor, Entity, EventEmitter, Scene } from 'excalibur'
import { GameSaveStateComponent, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { CharacterAnimationRole } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { actorSpawnPosition } from './actor-tile.ts'
import type { HeroStart } from './hero-start.ts'
import { isHeroOn } from './heroes.ts'
import { looksOn } from './looks-on.ts'

/** Where a hero comes in, and who hears of it. */
export interface ArrivalWorld {
  readonly scene: Scene
  readonly mapResource: MapResource
  readonly events: EventEmitter<EngineEventMap>
}

/** Put `hero` on the tile where their part of the run begins or goes on, whatever brought them there. */
export function arriveAt(world: ArrivalWorld, hero: Actor, { tileX, tileY, facing }: HeroStart): void {
  const pc = hero.get(PlayerActorComponent)
  if (!pc) return
  if (pc.lastTileX !== tileX || pc.lastTileY !== tileY) letGoOfTiles(world, [hero])
  const { mapData } = world.mapResource
  const tw = mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const th = mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const at = actorSpawnPosition(tileX, tileY, pc.footOffsetY, tw, th)
  hero.pos.x = at.x
  hero.pos.y = at.y
  pc.isInWall = true
  pc.arrivedAt = { x: at.x, y: at.y + pc.footOffsetY }
  pc.facing = facing ?? pc.facing
  const role: CharacterAnimationRole = `idle-${pc.facing}`
  const initialGraphic = pc.animationsByRole[role]
  if (initialGraphic) hero.graphics.use(initialGraphic)
  pc.currentRole = role
  pc.currentSunkPx = 0
  pc.lastTileX = tileX
  pc.lastTileY = tileY
  // A button already down as the run begins (the next map after a
  // teleport, Enter on a focused Play button) is not a press.
  pc.actionWasHeld = true
  rememberStanding(world, hero)
  // Here rather than at the spawn: a run that begins, a door and a
  // loaded save all come through, and before the first input is read.
  world.events.emit(EngineEvent.PLAYER_ARRIVED, { playerId: whose(hero), tileX, tileY })
}

/**
 * Say that `heroes` are off their tiles without a step. Whoever puts heroes somewhere
 * else or takes them off the map in the middle of a run says it before, or what
 * they hold down stays down for good. Before a run nobody stands anywhere yet.
 */
export function letGoOfTiles({ scene, events }: Omit<ArrivalWorld, 'mapResource'>, heroes: readonly Actor[]): void {
  if (!SessionState.get(scene, PlayerSessionComponent)?.wasInRuntime) return
  const leaving = heroes.map(whose)
  const said = new Set<string>()
  for (const hero of heroes) {
    const { lastTileX: tileX, lastTileY: tileY } = hero.get(PlayerActorComponent) ?? {}
    if (typeof tileX !== 'number' || typeof tileY !== 'number' || said.has(`${tileX},${tileY}`)) continue
    said.add(`${tileX},${tileY}`)
    if (!isHeroOn(scene, { tileX, tileY }, leaving)) {
      events.emit(EngineEvent.TILE_LET_GO, { playerId: whose(hero), tileX, tileY })
    }
  }
}

/**
 * Write the tile the hero is known to be on, and the way they face, into their
 * player's half of the save record.
 *
 * Only when they arrive, enter another tile or turn, because that is the
 * resolution a save has: writing every frame would be the same record a
 * hundred times a second. Arriving is no tile change: nobody walked onto the
 * tile, so nothing there may go off.
 */
export function rememberStanding({ scene, mapResource }: Omit<ArrivalWorld, 'events'>, hero: Actor): void {
  const pc = hero.get(PlayerActorComponent)
  if (!pc || pc.lastTileX === null || pc.lastTileY === null || looksOn(scene)) return
  const save = SessionState.get(scene, GameSaveStateComponent)
  if (!save) return
  const { lastTileX: tileX, lastTileY: tileY, facing } = pc
  const mapId = mapResource.mapData?.id ?? null
  const changed = save.placePlayer(whose(hero), { mapId, tileX, tileY, facing })
  // Workspace rule: Excalibur observes no fields, so a write to a
  // session-singleton component is followed by an explicit notify.
  if (changed) SessionState.notifyMutation(scene, save)
}

/** Who plays `hero`. */
export function whose(hero: Entity): string {
  return hero.get(PlayerComponent)?.playerId ?? LOCAL_PLAYER_ID
}
