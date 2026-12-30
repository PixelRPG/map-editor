import type { Actor, Entity } from 'excalibur'
import { CompanionComponent, type TrailTile } from '../components/companion.component.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { TileCoord } from './actor-tile.ts'

/**
 * How many come along at once, with all who play together. With one hero that is
 * a family of four: each can still be told apart in a line of four tiles on a
 * phone, and the team page shows everybody without scrolling. With four heroes
 * there are seven in one picture.
 */
export const MAX_FRIENDS = 3

/** What the game says to a hero who asks one more. */
export const LINE_IS_FULL: LocalizedText = {
  en: 'Three friends come with you already. Somebody has to go home first.',
  de: 'Es kommen schon drei Freunde mit. Erst muss jemand nach Hause gehen.',
}

/** Everybody among `entities` who comes along now, or with `playerId` alone, the one behind the hero first. */
export function friendLine(entities: Iterable<Entity>, playerId?: string): Actor[] {
  const line: Actor[] = []
  for (const entity of entities) {
    if (!entity.isActive || placeOf(entity) === null) continue
    if (playerId === undefined || entity.get(CompanionComponent)?.playerId === playerId) line.push(entity as Actor)
  }
  return line.sort((a, b) => (placeOf(a) ?? 0) - (placeOf(b) ?? 0))
}

/** Whether `entity` cannot come along, because as many as may come along do so without it. */
export function isLineFullFor(entity: Entity, entities: Iterable<Entity>): boolean {
  return placeOf(entity) === null && friendLine(entities).length >= MAX_FRIENDS
}

function placeOf(entity: Entity): number | null {
  const state = entity.get(CompanionComponent)
  return state?.following ? state.place : null
}

/**
 * The hero went from `previous` to `now`: what that is for everybody in `line`.
 *
 * Each has the whole way of the hero before them and keeps as many tiles of it
 * as others go in front. So nobody depends on where the next one is.
 *
 * A hero who turns back and steps onto somebody changes places with them, and
 * they are the first in line then. Everybody else is near enough and waits.
 */
export function followHero(line: readonly CompanionComponent[], on: readonly TileCoord[], step: HeroStep): void {
  const { previous, now } = step
  const met = line.findIndex((_, i) => isSameTile(on[i], now))
  line.forEach((friend, i) => {
    friend.waits = false
    friend.trail = isSameTile(on[i], now) ? [previous] : untilTile([...friend.trail, previous], now)
    if (met >= 0) friend.place = i === met ? 0 : i < met ? i + 1 : i
  })
}

export interface HeroStep {
  readonly previous: TileCoord
  readonly now: TileCoord
}

export function isSameTile(a: TileCoord | undefined, b: TileCoord): boolean {
  return a?.tileX === b.tileX && a.tileY === b.tileY
}

/** `way` up to where the hero is on it: what comes after leads away from them. */
function untilTile(way: TrailTile[], tile: TileCoord): TrailTile[] {
  const at = way.findIndex((step) => isSameTile(step, tile))
  return at < 0 ? way : way.slice(0, at)
}
