/** Somebody builds in a run while a friend plays on, at two whole engines: what each of them has. */

import { PlacementIdComponent } from '../components/index.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { heroOf } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import { copyMap } from '../sync/map-copy.ts'
import { EngineEvent } from '../types/index.ts'
import { named } from '../utils/named.fixture.ts'
import { GUEST, hearDoors, playTwo, type TwoDevices, type TwoPlayed } from './two-devices-rig.ts'
import { type Tile, tileOf } from './two-heroes-rig.ts'

type Device = TwoPlayed['leader']
/** Somebody who can be hurt, and stays where they are. */
export const GUARD = [
  { type: 'collision' },
  { type: 'stats', maxHp: 5 },
  { type: 'hurtbox' },
  { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0, respawn: false },
]
export const mapAt = ({ game }: Device, mapId: string): MapResource | undefined => {
  const { loader } = game.engine as unknown as { loader: { resource: { maps: Map<string, MapResource> } } }
  return loader.resource.maps.get(mapId)
}

/** Layers, tiles, things and areas of a map in the copy of that device. */
export function contentAt(device: Device, mapId = 'room') {
  const map = mapAt(device, mapId)
  // What was painted on a map that is shown is in its tilemaps until somebody asks.
  map?.syncShadowToMapData()
  if (!map) return null
  const { layers, tiles, objectPlacements, zones } = copyMap(map.mapData)
  return JSON.parse(JSON.stringify({ layers, tiles, objectPlacements, zones }))
}

export const bodyAt = ({ game }: Device, id: string) =>
  game.scene().world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === id)
export const hearts = (device: Device, id: string) => bodyAt(device, id)?.get(StatsRuntimeComponent)?.hp ?? null

/** On which tile the friend is, at the leader and at themselves, on whichever map. */
export const friendTiles = (rig: TwoPlayed) =>
  [rig.leader, rig.guest].map(({ game }) => {
    const hero = livingMaps(game.scene().engine).flatMap((map) => heroOf(map as MapScene, GUEST) ?? [])[0]
    return hero ? tileOf(hero) : null
  })

/** Whoever leads builds, and the friend stands at `friendAt`. */
export async function building(friendAt: Tile = [7, 5], ground: TwoDevices = {}) {
  const rig = await playTwo({ canPaint: true, hasRoofs: true, ...ground })
  const { engine } = rig.leader.game
  hearDoors(rig)
  engine.buildInRun(true)
  const scene = rig.leader.game.scene()
  const hero = rig.hero(rig.leader, GUEST)
  const [tileX, tileY] = friendAt
  if (hero) arriveAt({ scene, mapResource: scene.mapResource, events: scene.mapEvents }, hero, { tileX, tileY })
  await rig.pass(500)
  const hurt = (id: string, amount: number) => {
    const target = bodyAt(rig.leader, id)
    if (target) scene.mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount })
  }
  return { ...rig, engine, hurt }
}
