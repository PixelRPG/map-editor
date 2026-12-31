import type { Scene } from 'excalibur'
import { PlaysElsewhereComponent } from '../components/plays-elsewhere.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { PlaysElsewhere } from '../types/plays-elsewhere.ts'
import { SessionState } from '../utils/session-state.ts'
import { whose } from './hero-arrival.ts'
import { heroOf } from './heroes.ts'
import { waitedForOn } from './map-waits.ts'
import { isHeld, mapsOfRun } from './scene-life.ts'
import { heroesByNumber, nameOfHero } from './whose-turn.ts'

/** Who is known to play on another map than `scene`. */
export function playsElsewhere(scene: Scene): readonly PlaysElsewhere[] {
  return SessionState.get(scene, PlaysElsewhereComponent)?.all ?? []
}

/** From now on these play on another map than `scene`. The same ones again change nothing. */
export function notePlaysElsewhere(scene: Scene, all: readonly PlaysElsewhere[]): void {
  const known = playsElsewhere(scene)
  if (all.length === known.length && JSON.stringify(all) === JSON.stringify(known)) return
  if (all.length > 0) SessionState.set(scene, new PlaysElsewhereComponent(all))
  else SessionState.unset(scene, PlaysElsewhereComponent)
}

/** Read off the other maps of the run, where it is led. Whoever is away for a moment plays nowhere. */
export function lookElsewhere(scene: Scene): readonly PlaysElsewhere[] {
  const maps = mapsOfRun(scene)
  if (maps.length < 2) return []
  return maps.flatMap((map) => {
    const mapId = map === scene || isHeld(map) ? null : idOfMap(map)
    if (mapId === null) return []
    return heroesByNumber(map).map(({ hero, number }) => {
      const name = nameOfHero(map, hero)
      const stats = hero.get(StatsRuntimeComponent)
      return {
        playerId: whose(hero),
        number,
        mapId,
        ...(name !== undefined && { name }),
        ...(stats && { hearts: { hp: stats.hp, maxHp: stats.maxHp } }),
      }
    })
  })
}

/** The map each of them is on, or that waits for them; empty while all are on one. */
export function mapsOfPlayers(scene: Scene, playerIds: readonly string[]): ReadonlyMap<string, string> {
  const maps = mapsOfRun(scene)
  if (maps.length < 2) return new Map()
  const found = playerIds.flatMap((playerId) => {
    const map = maps.find((one) => heroOf(one, playerId) || waitedForOn(one).includes(playerId))
    const mapId = map && idOfMap(map)
    return mapId ? [[playerId, mapId] as const] : []
  })
  return new Map(found)
}

function idOfMap(scene: Scene): string | null {
  return (scene as Partial<MapScene>).mapResource?.mapData?.id ?? null
}
