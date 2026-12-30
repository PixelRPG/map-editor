import type { Actor, Entity, Query, Scene, World } from 'excalibur'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { actorFoot, type FootPoint, type TileCoord } from './actor-tile.ts'
import type { HeroStart } from './hero-start.ts'
import { mapsOfRun } from './scene-life.ts'

/**
 * Which of the heroes on a map is meant. There can be one for each player, so
 * nobody asks for "the" hero: ask for that of a player ({@link heroOf}), for
 * whoever is nearest ({@link nearestHero}), for all ({@link heroesIn}), or for all
 * who are on their feet ({@link standingHeroes}).
 */

const queries = new WeakMap<World, Query<typeof PlayerComponent>>()
/** Scratch, so measuring allocates nothing. */
const feet: FootPoint = { x: 0, y: 0 }

/** Every hero in the scene, in the order they came. Empty before the first has spawned. */
export function heroesIn({ world }: Scene): readonly Actor[] {
  let query = queries.get(world)
  if (!query) {
    query = world.queryManager.createQuery([PlayerComponent])
    queries.set(world, query)
  }
  return query.entities as readonly Entity[] as readonly Actor[]
}

/**
 * The heroes who are really there: whoever sits out ({@link SitsOutComponent}) is no
 * target, is in nobody's way and holds nothing down.
 */
export function standingHeroes(scene: Scene): readonly Actor[] {
  const heroes = heroesIn(scene)
  return heroes.some(sitsOut) ? heroes.filter((hero) => !sitsOut(hero)) : heroes
}

/** Whether `hero` has no hearts and waits until they are back. */
export function sitsOut(hero: Entity): boolean {
  return hero.has(SitsOutComponent)
}

/** The hero `playerId` plays in this scene, `null` when they have none here (yet), or nobody is meant. */
export function heroOf(scene: Scene, playerId: string | null): Actor | null {
  if (playerId === null) return null
  for (const hero of heroesIn(scene)) if (isHeroOf(hero, playerId)) return hero
  return null
}

/** Whether `playerId` has a hero on any map of the run `scene` is played in: whoever has none here may be on another one. */
export function hasHeroInRun(scene: Scene, playerId: string): boolean {
  return mapsOfRun(scene).some((map) => heroOf(map, playerId) !== null)
}

/** The tile `hero` is known to be on, `null` before they were put on one. */
export function tileStoodOn(hero: Actor | null): TileCoord | null {
  const { lastTileX: tileX = null, lastTileY: tileY = null } = hero?.get(PlayerActorComponent) ?? {}
  return tileX === null || tileY === null ? null : { tileX, tileY }
}

/** Whether `entity` is the hero of `playerId`. */
export function isHeroOf(entity: Entity, playerId: string): boolean {
  return entity.get(PlayerComponent)?.playerId === playerId
}

/** Whether a hero stands on this tile who is not one of `butFor`, by the players they are of. */
export function isHeroOn(scene: Scene, { tileX, tileY }: TileCoord, butFor: readonly string[]): boolean {
  return standingHeroes(scene).some((hero) => {
    if (!hero.isActive || butFor.some((playerId) => isHeroOf(hero, playerId))) return false
    const at = hero.get(PlayerActorComponent)
    return at?.lastTileX === tileX && at.lastTileY === tileY
  })
}

/** The one of `heroes` whose feet are nearest to `place`, in world pixels. Of two as near, who came first. */
export function nearestHero(heroes: readonly Actor[], place: Readonly<FootPoint>): Actor | null {
  if (heroes.length < 2) return heroes[0] ?? null
  let nearest: Actor | null = null
  let least = Number.POSITIVE_INFINITY
  for (const hero of heroes) {
    const { x, y } = actorFoot(hero, feet)
    const away = Math.hypot(x - place.x, y - place.y)
    if (away >= least) continue
    nearest = hero
    least = away
  }
  return nearest
}

/** The tile a hero is known to be on, and the way they look. */
export function standingOf(hero: Actor): HeroStart {
  const pc = hero.get(PlayerActorComponent)
  return { tileX: pc?.lastTileX ?? 0, tileY: pc?.lastTileY ?? 0, facing: pc?.facing }
}
