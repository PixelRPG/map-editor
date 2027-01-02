import type { Actor, EventEmitter, Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { PlayerNumberComponent } from '../components/player-number.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import type { EngineEventMap } from '../types/index.ts'
import { seatNumber } from '../utils/players.ts'
import { MAX_SEATS } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { isUnderway } from '../utils/underway.ts'
import { buildHero, changeAbilities, changeLook, isOutdated } from './build-hero.ts'
import { type ArrivalWorld, arriveAt, whose } from './hero-arrival.ts'
import { placesWithFirst } from './hero-places.ts'
import type { HeroStart } from './hero-start.ts'
import { heroesIn, isHeroOf, standingOf } from './heroes.ts'
import type { HeroFigure, HeroFigureOf } from './player-character.ts'
import { isPlayerBusy } from './player-busy.ts'
import { keepingLived, restoreHero } from './save-snapshot.ts'
import { seatsOf } from './seats.ts'

/** What it takes to bring somebody onto a map. */
export interface HeroWorld {
  readonly mapResource: MapResource
  readonly events: EventEmitter<EngineEventMap>
  readonly entityLibrary: readonly EntityDefinition[]
  readonly componentRegistry: ComponentSpecRegistry
  readonly localPlayerId: string
  readonly heroFigure?: HeroFigureOf
}

/** Put the hero of `playerId` on the map, hidden, with their feet on `at`. */
export function addHero(scene: Scene, world: HeroWorld, playerId: string, at: HeroStart): Actor {
  const { mapResource, entityLibrary: library, componentRegistry: registry } = world
  const hero = buildHero(playerId, at, { mapResource, library, registry, ...figureOf(scene, world, playerId) })
  scene.add(hero)
  return hero
}

/**
 * `first` arrives at `start` and `others` where they were (`saved`) or beside
 * them, on no tile of somebody who is on the map already.
 */
export function arriveTogether(
  world: ArrivalWorld,
  first: Actor | undefined,
  others: readonly Actor[],
  start: HeroStart,
  saved?: ReadonlyMap<string, HeroStart>,
): void {
  const { scene, mapResource } = world
  const isHere = (hero: Actor) => hero !== first && !others.includes(hero)
  const taken = heroesIn(scene).filter(isHere).map(standingOf)
  const places = placesWithFirst(scene, mapResource, start, others.map(whose), saved, taken)
  // The first hero comes last: whoever goes along with them looks for room between the others.
  for (const [i, hero] of others.entries()) arriveAt(world, hero, places[i])
  if (first) arriveAt(world, first, start)
}

/** `playerIds` come onto a map that is played already, together, and as the save record knows them. */
export function comeOnto(scene: Scene, world: HeroWorld, playerIds: readonly string[], start: HeroStart): void {
  const heroes = playerIds.map((playerId) => addHero(scene, world, playerId, start))
  const record = SessionState.get(scene, GameSaveStateComponent)?.record
  if (record) for (const hero of heroes) restoreHero(hero, record, world.componentRegistry)
  const first = heroes.find((hero) => isHeroOf(hero, world.localPlayerId)) ?? heroes[0]
  const others = heroes.filter((hero) => hero !== first)
  arriveTogether({ scene, mapResource: world.mapResource, events: world.events }, first, others, start)
}

/** Every hero of the map looks as the game has them now. `of`: only these entries of the library changed. */
export function renewLooks(scene: Scene, world: HeroWorld, of?: { has(entityId: string): boolean }): void {
  const { mapResource, entityLibrary: library } = world
  for (const hero of heroesIn(scene)) {
    // Where the leader brings everybody it says which of the players they are.
    const figure = figureOf(scene, world, whose(hero), hero.get(PlayerNumberComponent)?.number)
    if (of && !(figure.character && of.has(figure.character.id))) continue
    changeLook(hero, { mapResource, library, ...figure })
  }
}

/**
 * Whoever can do something else by now than the hero they were built as is built as that, as soon as
 * nothing is underway that it would break off. What they lived through stays, as behind a door.
 */
export function renewAbilities(scene: Scene, world: HeroWorld): void {
  const { mapResource, entityLibrary: library, componentRegistry: registry } = world
  for (const hero of heroesIn(scene)) {
    if (!isOutdated(hero, library, registry) || !isAtRest(scene, hero)) continue
    const figure = figureOf(scene, world, whose(hero), hero.get(PlayerNumberComponent)?.number)
    keepingLived(hero, registry, () => changeAbilities(hero, { mapResource, library, registry, ...figure }))
  }
}

/** They stand, have free hands, and nobody tells them something. */
function isAtRest(scene: Scene, hero: Actor): boolean {
  const { moveX = 0, moveY = 0 } = hero.get(InputSourceComponent) ?? {}
  const stands = hero.get(PlayerActorComponent)?.currentRole.startsWith('idle') && moveX === 0 && moveY === 0
  return stands === true && !isUnderway(hero) && !isPlayerBusy(scene)
}

function figureOf(
  scene: Scene,
  { localPlayerId, heroFigure }: HeroWorld,
  playerId: string,
  known?: number,
): HeroFigure {
  const number = known ?? (playerId === localPlayerId ? 1 : seatNumber(seatsOf(scene.engine), playerId, MAX_SEATS))
  return heroFigure?.(number) ?? {}
}
