import type { Actor, EventEmitter, Scene } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { BodyName } from '../types/body-name.ts'
import type { EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { pickFacing } from '../utils/player-input.ts'
import type { TileCoord } from './actor-tile.ts'
import { isBody, sayMoved } from './body-name.ts'
import { standFigure, walkFigure } from './figure-picture.ts'
import { followHero, type HeroStep, isSameTile } from './friend-line.ts'
import { whose } from './hero-arrival.ts'
import { heroesIn, heroOf, sitsOut } from './heroes.ts'
import { whoLeadsOn } from './sitting-out.ts'

/** How long a friend is without a step before its feet stop: longer than the gap between two of the hero's tiles. */
const STAND_AFTER_MS = 80
/** With tiles to catch up on it walks up to twice as fast as the hero. */
const HURRY_PER_TILE = 0.5
const HURRY_TILES = 2

/** What walking needs of the run. */
interface WalkWorld {
  readonly events: EventEmitter<EngineEventMap>
  readonly mapResource: MapResource
}

/**
 * How those who come along walk on `scene`: tile by tile where their hero went, or
 * back from where a scene led them. Who comes along, and with whom, is
 * `CompanionSystem`'s, which gives the `line`: everybody, or those of one player.
 */
export class FriendWalk {
  constructor(
    private readonly scene: Scene,
    private readonly world: WalkWorld,
    private readonly line: (playerId?: string) => readonly Actor[],
  ) {}

  move(friend: Actor, elapsedMs: number): void {
    const state = friend.get(CompanionComponent)
    const at = friend.get(TileTransformComponent)
    if (!state || !at || friend.has(MoveRouteComponent)) return
    if (!state.walking && !this.takeStep(friend, state, at)) {
      state.idleMs += elapsedMs
      if (state.idleMs >= STAND_AFTER_MS) standFigure(friend)
      return
    }
    state.idleMs = 0
    this.walk(friend, state, at, elapsedMs)
  }

  follow(playerId: string, step: HeroStep): void {
    const states: CompanionComponent[] = []
    const on: TileCoord[] = []
    for (const friend of this.line(playerId)) {
      const state = friend.get(CompanionComponent)
      const at = friend.get(TileTransformComponent)
      if (!state || !at) continue
      states.push(state)
      on.push(at)
    }
    followHero(states, on, step)
  }

  /** A scene led a friend one tile on: that is the way back. */
  followScene(who: BodyName): void {
    const friend = this.line().find((one) => isBody(one, who))
    const state = friend?.get(CompanionComponent)
    const at = friend?.get(TileTransformComponent)
    if (!friend || !state || !at) return
    if (at.tileX === state.lastTileX && at.tileY === state.lastTileY) return
    if (friend.has(MoveRouteComponent)) {
      state.trail.unshift({ tileX: state.lastTileX, tileY: state.lastTileY, isBack: true })
      state.walking = false
      state.waits = true
    }
    state.lastTileX = at.tileX
    state.lastTileY = at.tileY
  }

  /** Begin a step, to where it is needed or in the line. `false` = it stands. */
  private takeStep(friend: Actor, state: CompanionComponent, at: TileTransformComponent): boolean {
    const { post } = state
    if (!post) return !state.waits && this.takeNextTile(friend, state, at)
    if (isSameTile(post, at)) return false
    state.trail.unshift({ tileX: at.tileX, tileY: at.tileY, isBack: true })
    this.stepTo(friend, state, at, post, true)
    return true
  }

  /** Make the next tile of the trail its own. `false` = there is none for it. */
  private takeNextTile(friend: Actor, state: CompanionComponent, at: TileTransformComponent): boolean {
    const { trail } = state
    // A way that comes by here again later is cut short: every tile of it was walked, so none is a wall.
    const isNear = ({ tileX, tileY }: TileCoord) => Math.abs(tileX - at.tileX) + Math.abs(tileY - at.tileY) <= 1
    const shortcut = trail.findLastIndex(isNear)
    if (shortcut > 0) trail.splice(0, shortcut)
    if (isSameTile(trail[0], at)) trail.shift()
    const next = trail[0]?.isBack || trail.length > this.placeOf(state) ? trail.shift() : undefined
    if (!next) return false
    // A hero who was thrown over more than a tile in one frame left no way between.
    const isWay = next.isBack || Math.max(Math.abs(next.tileX - at.tileX), Math.abs(next.tileY - at.tileY)) <= 1
    this.stepTo(friend, state, at, next, isWay)
    return true
  }

  /** Make `tile` its own and walk there, or be there at once where nobody can walk between. */
  stepTo(
    friend: Actor,
    state: CompanionComponent,
    at: TileTransformComponent,
    { tileX, tileY }: TileCoord,
    isWay: boolean,
  ): void {
    const [dx, dy] = [tileX - at.tileX, tileY - at.tileY]
    at.tileX = state.lastTileX = tileX
    at.tileY = state.lastTileY = tileY
    if (isWay) {
      state.walking = true
      walkFigure(friend, this.world.mapResource, pickFacing(dx, dy, 'down'))
    } else this.putOn(friend, state)
    sayMoved(this.world.events, friend)
  }

  /** Go on toward the tile it is on its way to, and over it to the next when the frame is long enough. */
  private walk(friend: Actor, state: CompanionComponent, at: TileTransformComponent, elapsedMs: number): void {
    const { width, height } = this.tileSize()
    let left = elapsedMs / 1000
    while (state.walking && left > 0) {
      const behind = Math.max(0, state.trail.length - this.placeOf(state))
      const speed = this.heroSpeed(state.playerId) * (1 + Math.min(behind, HURRY_TILES) * HURRY_PER_TILE)
      const dx = (at.tileX + 0.5) * width - friend.pos.x
      const dy = (at.tileY + 0.5) * height - (friend.pos.y + state.footOffsetY)
      const distance = Math.hypot(dx, dy)
      const step = Math.min(distance, speed * left)
      const share = distance > 0 ? step / distance : 1
      const footY = friend.pos.y + state.footOffsetY + dy * share
      state.footOffsetY = Math.min(state.fullFootOffsetY, state.footOffsetY + step)
      friend.pos.x += dx * share
      friend.pos.y = footY - state.footOffsetY
      left -= step / speed
      if (step < distance) return
      state.walking = false
      if (left > 0 && !state.post && !state.waits) this.takeNextTile(friend, state, at)
    }
  }

  /** How many go before it. The friends of somebody who sits out go behind those of whoever leads on. */
  private placeOf({ place, playerId }: CompanionComponent): number {
    const { scene } = this
    const hero = heroOf(scene, playerId)
    if (!hero || !sitsOut(hero)) return place
    const all = heroesIn(scene)
    const before = [whoLeadsOn(scene), ...all.slice(0, all.indexOf(hero)).filter(sitsOut)]
    return before.reduce((sum, one) => sum + (one ? this.line(whose(one)).length : 0), place)
  }

  /** On the middle of its tile at once. */
  putOn(friend: Actor, state: CompanionComponent): void {
    const at = friend.get(TileTransformComponent)
    if (!at) return
    const { width, height } = this.tileSize()
    state.footOffsetY = state.fullFootOffsetY
    friend.pos.x = (at.tileX + 0.5) * width
    friend.pos.y = (at.tileY + 0.5) * height - state.footOffsetY
    state.walking = false
  }

  isOnMiddle({ pos }: Actor, { footOffsetY }: CompanionComponent, { tileX, tileY }: TileCoord): boolean {
    const { width, height } = this.tileSize()
    return pos.x === (tileX + 0.5) * width && pos.y + footOffsetY === (tileY + 0.5) * height
  }

  private heroSpeed(playerId: string | null): number {
    const hero = heroOf(this.scene, playerId)
    const own = hero?.get(PlayerActorComponent)?.speedPxPerSec ?? 0
    // A hero who cannot walk can still be pushed.
    return (own > 0 ? own : this.tileSize().width) * (hero?.get(GroundEffectComponent)?.speedFactor ?? 1)
  }

  private tileSize(): { width: number; height: number } {
    const map = this.world.mapResource.mapData
    return {
      width: map?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
      height: map?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    }
  }
}
