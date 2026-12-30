/**
 * What `utils/group-camera.ts` has to know about a run: who is in the picture,
 * and what it is drawn on. Its three askers are `CameraControlSystem` (the zoom),
 * `PlayCameraStrategy` (the place) and `PlayerSystem` (the edge).
 */

import type { Actor, Scene } from 'excalibur'
import { PlayCameraComponent } from '../components/play-camera.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { MapData } from '../types/data/MapData.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import type { GroupMember, GroupStage } from '../utils/group-camera.ts'
import type { Extent, MapArea } from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'
import { actorSpawnPosition, FOOT_COLLIDER_HEIGHT, type TileCoord } from './actor-tile.ts'
import { whose } from './hero-arrival.ts'
import { boundsOf, mapPixelRect } from './map-bounds.ts'
import { scenePixelRatio } from './scene-ui.ts'
import { heroesPlayedHere } from './whose-eyes.ts'

/** What the camera of a run has to know about the map it films. */
export interface FilmedMap {
  readonly id: string
  /** The whole map in world pixels; an axis of 0 is not clamped. */
  readonly area: MapArea
  /** Size of one tile in world pixels. */
  readonly tile: Extent
}

/** `map` the way the camera of a run needs it; without map data nothing is clamped. */
export function filmedMap(map: MapData | undefined): FilmedMap {
  const width = map?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const height = map?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  return {
    id: map?.id ?? '',
    area: map ? mapPixelRect({ ...boundsOf(map), tileWidth: width, tileHeight: height }) : { width: 0, height: 0 },
    tile: { width, height },
  }
}

/** What the run is filmed on now; `null` where nothing is drawn, so there is no picture anybody could leave. */
export function groupStage(scene: Scene, map: FilmedMap): GroupStage | null {
  const play = SessionState.get(scene, PlayCameraComponent)
  const { picture } = play ?? {}
  if (!play || !scene.engine?.screen) return null
  return {
    map: map.area,
    tile: map.tile,
    resolution: picture ?? scene.engine.screen.resolution,
    pixelRatio: picture ? 1 : scenePixelRatio(scene),
    wish: play.wishK,
    widest: play.widestK,
  }
}

/** Everybody who shares the picture of this device, where they are now. */
export function groupMembers(scene: Scene): GroupMember[] {
  return heroesPlayedHere(scene).map((hero) => memberAt(hero, hero.pos.x, hero.pos.y))
}

/** `hero` with their middle at this place of the world. */
export function memberAt(hero: Actor, x: number, y: number): GroupMember {
  // Their collider is only the feet; what is seen of them is as high as their picture.
  const foot = hero.get(PlayerActorComponent)?.footOffsetY
  const halfHeight = foot === undefined ? hero.height / 2 : foot + FOOT_COLLIDER_HEIGHT / 2
  const halfWidth = Math.max(hero.width, hero.graphics.current?.width ?? 0) / 2
  return {
    ...{ id: whose(hero), x, y },
    ...{ left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight },
  }
}

/** `hero` as they would stand on `tile`. */
export function memberOn(hero: Actor, { tileX, tileY }: TileCoord, { tile }: FilmedMap): GroupMember {
  const foot = hero.get(PlayerActorComponent)?.footOffsetY ?? 0
  const { x, y } = actorSpawnPosition(tileX, tileY, foot, tile.width, tile.height)
  return memberAt(hero, x, y)
}
