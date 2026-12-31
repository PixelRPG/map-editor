import type { Entity } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { Facing } from '../types/data/index.ts'
import { actionWord, isLiftable } from './action-word.ts'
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
 * with an enemy: they are often right in front, and a talk would stop the fight.
 * Somebody who goes about may stand on a thing one can walk over, like a hole in
 * the ground. They are what one sees there, so they answer before it.
 *
 * What can be lifted has to be faced, and is meant then rather than somebody merely near, or a stone in a
 * narrow way beside a sign would lock it. Whoever `carries` something has no hand free for
 * another, and uses only what they face: else they could put nothing down in a village.
 */
export function actionTargets(all: readonly Entity[], hero: Stance, carries = false): readonly Entity[] {
  const things = all.filter((thing) => !isBusy(thing) && !(carries && isLiftable(thing)))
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
  return nearest ? [...faced, nearest] : faced
}

/** Whether `thing` is a friend at an enemy, or on the way there. */
export function isBusy(thing: Entity): boolean {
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
