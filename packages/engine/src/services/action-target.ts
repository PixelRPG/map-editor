import type { Entity } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { FigureLayersComponent } from '../components/figure-layers.component.ts'
import { FliesComponent } from '../components/flies.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import { actionWord, answersOverCounter, isLiftable } from './action-word.ts'
import { COUNTER_TILES, counterGroundOf, placesOverCounter } from './counter.ts'
import { adjacentTile, triggerAt } from './trigger-at.ts'

/** Where the hero stands and looks. */
export interface Stance {
  readonly tileX: number
  readonly tileY: number
  readonly facing: Facing
}

/**
 * What a press of the action button uses: everything on the tile the hero
 * faces, and where nothing there answers, the nearest thing that does. Whoever
 * stands beside or on somebody and presses means them. Not a friend who is busy
 * with an enemy: they are often right in front, and a talk would stop the fight. Nor a thing in the air.
 * Somebody who goes about may stand on a thing one can walk over, like a hole in
 * the ground. They are what one sees there, so they answer before it.
 *
 * What can be lifted has to be faced, and is meant then rather than somebody merely near, or a stone in a
 * narrow way beside a sign would lock it. Whoever `carries` something has no hand free for
 * another, and uses only what they face: else they could put nothing down in a village.
 *
 * Where nothing is near that answers, or only a friend who comes along, somebody behind a counter of `map` does.
 */
export function actionTargets(
  all: readonly Entity[],
  hero: Stance,
  map: MapResource | undefined,
  carries = false,
): readonly Entity[] {
  const things = all.filter((thing) => thing.isActive && !isBusy(thing) && !(carries && isLiftable(thing)))
  const ahead = adjacentTile(hero.tileX, hero.tileY, hero.facing)
  const faced = things.filter((thing) => triggerAt(thing, ahead.tileX, ahead.tileY, 'action-button'))
  const toLift = faced.find(isLiftable)
  if (toLift && !faced.some((thing) => !followsHero(thing) && !isLiftable(thing) && actionWord(thing))) return [toLift]
  // One list runs at a time, that of the first.
  if (faced.some((thing) => actionWord(thing))) return faced.sort((a, b) => turnOf(a) - turnOf(b))
  if (carries) return faced
  let nearest: Entity | null = null
  let least = Number.POSITIVE_INFINITY
  for (const thing of things) {
    const distance = farness(thing, hero, ahead)
    if (distance >= least || !actionWord(thing) || isLiftable(thing)) continue
    nearest = thing
    least = distance
  }
  const keeper = !nearest || followsHero(nearest) ? overCounter(things, hero, map) : null
  const answers = keeper ?? nearest
  return answers ? [...faced, answers] : faced
}

/** Who stands behind the counter the hero faces and answers. The map is asked only where somebody does stand there. */
function overCounter(things: readonly Entity[], hero: Stance, map: MapResource | undefined): Entity | null {
  if (!map) return null
  const isAhead = ({ tileX, tileY }: TileTransformComponent): boolean => {
    let at = adjacentTile(hero.tileX, hero.tileY, hero.facing)
    for (let deep = 1; deep <= COUNTER_TILES; deep++) {
      at = adjacentTile(at.tileX, at.tileY, hero.facing)
      if (at.tileX === tileX && at.tileY === tileY) return true
    }
    return false
  }
  const ground = counterGroundOf(map)
  const found = things.find((thing) => {
    const at = thing.get(TileTransformComponent)
    if (!at || !isAhead(at) || followsHero(thing) || !answersOverCounter(thing)) return false
    if (!triggerAt(thing, at.tileX, at.tileY, 'action-button')) return false
    return placesOverCounter(at, ground).some(
      ({ tileX, tileY, facing }) => tileX === hero.tileX && tileY === hero.tileY && facing === hero.facing,
    )
  })
  return found ?? null
}

/**
 * Whether nobody can turn to `thing` now: a friend at an enemy or on the way there, or what was
 * thrown and is not on its tile yet. Where the run is led that is known, elsewhere it is what one sees.
 */
export function isBusy(thing: Entity): boolean {
  if (thing.has(FliesComponent) || thing.get(FigureLayersComponent)?.move?.isThrown) return true
  return Boolean(thing.get(CompanionComponent)?.post)
}

/** Whether `thing` goes where the hero goes, so that being beside it says nothing. */
export function followsHero(thing: Entity): boolean {
  return thing.has(CompanionComponent) || thing.get(NpcRouteComponent)?.behavior === 'follow'
}

/** Who goes about, what is there, and last whoever follows: a friend must not get in before the thing they stand on. */
function turnOf(thing: Entity): number {
  if (followsHero(thing)) return 1
  const { behavior = 'still' } = thing.get(NpcRouteComponent) ?? {}
  return behavior === 'still' ? 0 : -1
}

/** The own tile, beside, behind, over a corner; then whoever follows. Infinite = out of reach. */
function farness(thing: Entity, hero: Stance, ahead: { tileX: number; tileY: number }): number {
  const at = thing.get(TileTransformComponent)
  if (!at || !triggerAt(thing, at.tileX, at.tileY, 'action-button')) return Number.POSITIVE_INFINITY
  const [dx, dy] = [at.tileX - hero.tileX, at.tileY - hero.tileY]
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) return Number.POSITIVE_INFINITY
  // 1 toward what is ahead, -1 behind.
  const forward = dx * (ahead.tileX - hero.tileX) + dy * (ahead.tileY - hero.tileY)
  return 4 * Number(followsHero(thing)) + dx * dx + dy * dy - forward / 4
}
