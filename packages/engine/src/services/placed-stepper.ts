import type { Actor, EventEmitter } from 'excalibur'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { actorFoot, type FootPoint } from './actor-tile.ts'
import { type CanEnter, confineStep, isBlockedAhead, type TileSize } from './foot-step.ts'
import { HERO_HALF_X_PX, HERO_HALF_Y_PX } from './stands-on-tile.ts'
import { isTileOpen, isWaterToSwim } from './tile-entry.ts'

/** How near a hero's feet may be to a tile, in px, before it counts as theirs: half their foot box and a little more. */
const HERO_REACH_X_PX = 8
const HERO_REACH_Y_PX = 6

/** Whether the hero whose feet are at `feet` has a part of them on tile `(x, y)`. */
function isHeroOnTile(feet: Readonly<FootPoint>, x: number, y: number, size: Readonly<TileSize>): boolean {
  return (
    Math.abs(feet.x - (x + 0.5) * size.width) < size.width / 2 + HERO_REACH_X_PX &&
    Math.abs(feet.y - (y + 0.5) * size.height) < size.height / 2 + HERO_REACH_Y_PX
  )
}

/**
 * Whether the hero whose feet are at `feet` stands against tile `(x, y)`: where a
 * wall there stops them, but not past its corner.
 */
function isHeroAgainstTile(feet: Readonly<FootPoint>, x: number, y: number, size: Readonly<TileSize>): boolean {
  if (!isHeroOnTile(feet, x, y, size)) return false
  return (
    Math.abs(feet.x - (x + 0.5) * size.width) < size.width / 2 + HERO_HALF_X_PX ||
    Math.abs(feet.y - (y + 0.5) * size.height) < size.height / 2 + HERO_HALF_Y_PX
  )
}

/**
 * Keeps a placed thing that moves by pixels on the ground it may stand on, and
 * its {@link TileTransformComponent} up to date.
 *
 * Holds only scratch for the thing it is asked about; {@link take} says which.
 */
export class PlacedStepper {
  /** The map's tile size, as of the last {@link measure}. */
  public readonly size: TileSize = {
    width: EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    height: EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
  }
  private at: TileTransformComponent | undefined
  private ashore = false
  private readonly reached: FootPoint = { x: 0, y: 0 }
  private readonly heroFeet: FootPoint = { x: 0, y: 0 }
  private readonly canEnter: CanEnter = (x, y) => {
    // The tile it blocks is its own.
    if (x === this.at?.tileX && y === this.at.tileY) return true
    if (!isTileOpen(this.mapResource, x, y, false, this.at)) return false
    return !this.ashore || !isWaterToSwim(this.mapResource, x, y)
  }

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {}

  /** Read the tile size of the map; once a frame is enough. */
  measure(): TileSize {
    const map = this.mapResource.mapData
    this.size.width = map?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    this.size.height = map?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    return this.size
  }

  /** Everything below is about `actor` from here on; `ashore` keeps it out of water. */
  take(actor: Actor, ashore: boolean): void {
    this.at = actor.get(TileTransformComponent)
    this.ashore = ashore
  }

  /** Take back what `actor` moved into something closed since it stood at `last`, and note where it is now. */
  settle(actor: Actor, last: FootPoint): void {
    const { pos } = actor
    if (pos.x === last.x && pos.y === last.y) return
    const { x, y } = pos
    this.reached.x = x
    this.reached.y = y
    confineStep(last, this.reached, this.size, this.canEnter)
    if (this.reached.x !== x) pos.x = this.reached.x
    if (this.reached.y !== y) pos.y = this.reached.y
    last.x = this.reached.x
    last.y = this.reached.y
  }

  /** Whether something closed is right in front of it, along `axis` toward `dir`. */
  isBlocked(at: FootPoint, axis: 'x' | 'y', dir: number): boolean {
    return isBlockedAhead(at, axis, dir, this.size, this.canEnter)
  }

  /** Whether the map and the things on it leave tile `(x, y)` to what is being asked about. */
  isOpen(x: number, y: number): boolean {
    return this.canEnter(x, y)
  }

  /** Whether one of `heroes` has a foot on the tile under `actor`. */
  sharesTile(actor: Actor, heroes: readonly Actor[]): boolean {
    const { width, height } = this.size
    return this.isAnyOnTile(heroes, Math.floor(actor.pos.x / width), Math.floor(actor.pos.y / height))
  }

  /** Whether the hero stands against the tile `actor` is on. */
  isAgainst(actor: Actor, hero: Readonly<FootPoint>): boolean {
    const { width, height } = this.size
    return isHeroAgainstTile(hero, Math.floor(actor.pos.x / width), Math.floor(actor.pos.y / height), this.size)
  }

  /** Whether `actor` is on the tile it blocks. */
  isOnItsTile({ pos }: Actor): boolean {
    const { width, height } = this.size
    return this.at?.tileX === Math.floor(pos.x / width) && this.at.tileY === Math.floor(pos.y / height)
  }

  /**
   * Make the tile under `actor` its own, so what blocks there blocks here and
   * the last one is free. Not while one of `heroes` has a foot on it: they would stand
   * in a wall. Answers whether it is a new one.
   */
  claim(actor: Actor, heroes: readonly Actor[]): boolean {
    const at = this.at
    if (!at) return false
    const x = Math.floor(actor.pos.x / this.size.width)
    const y = Math.floor(actor.pos.y / this.size.height)
    if (x === at.tileX && y === at.tileY) return false
    if (this.isAnyOnTile(heroes, x, y)) return false
    at.tileX = x
    at.tileY = y
    this.events.emit(EngineEvent.NPC_TILE_CHANGED, { entityId: actor.id })
    return true
  }

  private isAnyOnTile(heroes: readonly Actor[], x: number, y: number): boolean {
    for (const hero of heroes) if (isHeroOnTile(actorFoot(hero, this.heroFeet), x, y, this.size)) return true
    return false
  }
}
