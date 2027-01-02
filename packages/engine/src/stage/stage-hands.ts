import type { Actor, Entity } from 'excalibur'

import { AskStateComponent } from '../components/ask-state.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { GroupStepComponent } from '../components/group-step.component.ts'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { type TapDeed, TapWalkComponent } from '../components/tap-walk.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { isLiftable } from '../services/action-word.ts'
import { carriedBy } from '../services/carrying.ts'
import { heroesIn, heroOf, sitsOut } from '../services/heroes.ts'
import { isInBounds } from '../services/map-bounds.ts'
import { isPlayerBusy } from '../services/player-busy.ts'
import { doorTiles, placesToTalkOver, planTapWay } from '../services/tap-way.ts'
import { SITS_OUT_MS } from '../services/sitting-out.ts'
import { deedOf, tileOf } from '../services/tapped-thing.ts'
import { whoseTurn } from '../services/whose-turn.ts'
import { EngineEvent } from '../types/engine-events.ts'
import { SessionState } from '../utils/session-state.ts'
import { FRAME_MS } from './hand-clock.ts'
import type { StageKey } from './hand-keys.ts'
import { type Choice, highlightedRow, openChoice } from './open-choice.ts'
import type { Stage } from './stage.ts'
import { StuckError } from './stuck.error.ts'
import { type MapTile, type WayOnMap, wayOnMap } from './way-on-map.ts'

/** Something that stood in the text box. */
export interface Said {
  readonly speaker: string | null
  readonly text: string
}

/** A key is down for so long, and up for so long before the next. */
const PRESS_MS = 2 * FRAME_MS
/** So long nothing goes on, and what somebody did is over. Longer than a door or a scene takes to begin. */
const QUIET_MS = 250
/** No scene and no fight is longer. */
const LONGEST_MS = 180_000
/** So long somebody is on their feet for one deed: far more than the longest way over the largest map. */
const WALK_MS = 60_000
/** The walk after a tap sees 30 tiles far; a longer way is cut into such parts. */
const PART = 20
/** So often somebody is in the way before it counts as no way. */
const TRIES = 8
const WAIT_FOR_ROOM_MS = 500
/** A long answer is read on by some of them, and a page that came by itself hears none for 800 ms. */
const PRESSES = 80

/** Where a walk led. */
interface Led {
  /** All tiles they stepped onto, also one that took them away at once. */
  readonly tiles: readonly MapTile[]
  /** At its end they leaned against the edge of the picture they share with the others. */
  readonly isHeld: boolean
}
const STAYED: Led = { tiles: [], isHeld: false }
/** Whoever stands idle is brought along, so this is about somebody who is not. */
const HELD =
  'One picture shows all who play, and it does not reach that far: one of them stays behind, who holds something down or has an enemy near'

/** A door led there, or the start is there: from no tile of the map one gets back. */
const BEYOND = 'The hero is beyond the edge of the map, and nothing leads back'

const NO_HEARTS = `The hero has no hearts left and comes back after ${SITS_OUT_MS / 1000} s`

/** The end of a run and its pages go by the clock on the wall, for a run that is over has no time of its own. */
const realTime = () => new Promise<void>((done) => setTimeout(done, FRAME_MS))

/**
 * The hands of somebody who plays on a {@link Stage}: they walk to things, talk,
 * choose and hit as a player does with a finger and a few keys, so all that
 * happens is what the game does with that. Whatever is said on the way is read at once.
 *
 * With several players they lead one hero after the other ({@link playerId}). The
 * others stay where they are, unless the game itself brings them along.
 */
export class StageHands {
  /** All that was said, the latest last. Whoever has told it may empty it. */
  readonly said: Said[] = []
  /** Whose hero they lead now. */
  playerId: string
  private seen: DialogueStateComponent | null = null

  constructor(private readonly stage: Stage) {
    this.playerId = stage.engine.localPlayerId
  }

  /** What waits to be chosen. As long as it does nothing else can be done. */
  get choice(): Choice | null {
    return openChoice(this.scene, this.stage.engine)
  }

  /** Who reads on and answers now: the one whose talk it is, whoever is led. */
  get answers(): string {
    return whoseTurn(this.scene) ?? this.playerId
  }

  /** Read on until nothing goes on any more, or something waits to be chosen. */
  async settle(): Promise<void> {
    let quietMs = 0
    for (let ms = 0; quietMs < QUIET_MS; ms += FRAME_MS) {
      const box = SessionState.get(this.scene, DialogueStateComponent)
      this.hear(box)
      if (this.choice) return
      if (ms > LONGEST_MS) throw new StuckError('The scene goes on for minutes and never gives the hero back')
      quietMs = this.isBusy() ? 0 : quietMs + FRAME_MS
      // The last page of a question reveals its answers by itself: a press for it would take the first of them.
      if (box && !(box.hold && box.page === box.pages.length - 1)) await this.press('use', this.answers)
      else await this.stage.pass(FRAME_MS)
      if (SessionState.get(this.scene, GameOverStateComponent)) await realTime()
    }
  }

  async press(key: StageKey, playerId = this.playerId): Promise<void> {
    this.stage.hold(playerId, key, true)
    await this.stage.pass(PRESS_MS)
    this.stage.hold(playerId, key, false)
    await this.stage.pass(PRESS_MS)
  }

  /** Go onto a tile. */
  async walkTo(x: number, y: number): Promise<void> {
    const isThere = ([atX, atY]: MapTile) => atX === x && atY === y
    await this.walk(
      isThere,
      () => [x, y],
      () => new TapWalkComponent({ tileX: x, tileY: y }),
    )
  }

  /**
   * Go to a thing and do with it what a tap on it does: talk, open, take, read.
   * What has nothing to press is walked onto.
   */
  async use(id: string): Promise<void> {
    const thing = this.thing(id)
    if (deedOf(thing) !== 'use') {
      const { tileX, tileY } = this.tile(thing)
      await this.walkTo(tileX, tileY)
      return
    }
    await this.approach(id, 'use')
    await this.settle()
  }

  /** Hit somebody until they are gone. */
  async beat(id: string): Promise<void> {
    if (deedOf(this.thing(id)) !== 'strike') throw new StuckError('Nobody can hit that now')
    const { mapId } = this
    for (const end = this.stage.passedMs + LONGEST_MS; this.stage.passedMs < end; ) {
      await this.approach(id, 'strike')
      // The next blow comes when the last one is over; whoever was hit may say something.
      if (this.choice || this.isBusy()) await this.settle()
      else await this.stage.pass(PRESS_MS)
      if (this.choice || this.mapId !== mapId) return
      const left = this.find(id)
      if (!left || deedOf(left) !== 'strike') {
        await this.settle()
        return
      }
    }
    throw new StuckError('They are still there after three minutes of hitting')
  }

  /** Take a row of what waits to be chosen. */
  async choose(row: number): Promise<void> {
    const { choice } = this
    if (!choice?.rows[row]?.isButton) throw new StuckError('There is nothing like that to choose')
    for (let i = 0; highlightedRow(this.scene) !== row; i++) {
      if (i > 2 * choice.rows.length) throw new StuckError(`Nobody gets to "${choice.rows[row].label}" with the keys`)
      await this.press(choice.kind === 'page' && highlightedRow(this.scene) > row ? 'up' : 'down', this.answers)
    }
    await this.confirm('use')
  }

  /** Leave a question or a page without choosing. */
  async leave(): Promise<void> {
    if (!this.choice?.canLeave) throw new StuckError('One cannot leave this without choosing')
    await this.confirm('leave')
  }

  /** The tile their hero is on; without one there is nothing they could do. */
  standsOn(): MapTile {
    const { tileX, tileY } = this.tile(this.hero)
    return [tileX, tileY]
  }

  /** The way to a tile over the whole map, or as near as one gets. */
  wayTo(goal: MapTile, isGoal = ([x, y]: MapTile) => x === goal[0] && y === goal[1]): WayOnMap {
    const doors = this.doors()
    return wayOnMap(this.scene.mapResource, this.standsOn(), isGoal, goal, (tile) => doors.has(tile.join()))
  }

  /**
   * The id of the first thing one has to lift or beat to get within `reach` of a tile;
   * `null` where that does not help.
   */
  inTheWay(goal: MapTile, reach: 0 | 1): string | null {
    const doors = this.doors()
    // What somebody has over the head keeps its old tile, and is in nobody's way.
    const carried = new Set<Entity | null>(heroesIn(this.scene).map(carriedBy))
    const movable = new Map(
      this.scene.world.entities
        .filter((thing) => !carried.has(thing) && (isLiftable(thing) || deedOf(thing) === 'strike'))
        .map((thing) => {
          const { tileX, tileY } = this.tile(thing)
          return [`${tileX},${tileY}`, thing.get(PlacementIdComponent)?.id]
        }),
    )
    const { tiles, arrives } = wayOnMap(
      this.scene.mapResource,
      this.standsOn(),
      ([x, y]) => Math.abs(x - goal[0]) + Math.abs(y - goal[1]) <= reach,
      goal,
      (tile) => doors.has(tile.join()),
      (tile) => movable.has(tile.join()),
    )
    const first = arrives ? tiles.find((tile) => movable.has(tile.join())) : undefined
    return (first && movable.get(first.join())) ?? null
  }

  // ── on the way ────────────────────────────────────────────────────

  /** Walk until the hero has done `deed` with it, looking for it anew when something came between. */
  private async approach(id: string, deed: TapDeed): Promise<void> {
    const goal = (): MapTile => {
      const { tileX, tileY } = this.tile(this.thing(id))
      return [tileX, tileY]
    }
    const isBeside = ([x, y]: MapTile) =>
      Math.abs(x - goal()[0]) + Math.abs(y - goal()[1]) <= 1 ||
      (deed === 'use' && this.overCounter(id).some(({ tileX, tileY }) => tileX === x && tileY === y))
    await this.walk(
      isBeside,
      goal,
      () => new TapWalkComponent(this.tile(this.thing(id)), { thing: this.thing(id), deed }),
    )
  }

  /** `walkOf` is the walk to the goal: one to a thing is over once the hero did what they came for. */
  private async walk(
    isGoal: (tile: MapTile) => boolean,
    goal: () => MapTile,
    walkOf: () => TapWalkComponent,
  ): Promise<void> {
    const { mapId } = this
    let isOpen = false
    // A scene on the way may send the hero to and fro, and each time they got somewhere: that is no try, but takes time.
    let walkedMs = 0
    for (let tries = 0; tries < TRIES && walkedMs < WALK_MS; ) {
      const { scene } = this
      if (sitsOut(this.hero)) throw new StuckError(NO_HEARTS)
      const [from, whole] = [this.tile(this.hero), this.planned(walkOf())]
      if (!whole.target && isGoal([from.tileX, from.tileY])) return
      const walk = whole.arrives ? whole : (this.partOfWay(goal(), isGoal) ?? whole)
      isOpen = walk.arrives
      // Across a counter one talks to somebody nobody gets to.
      const began = this.stage.passedMs
      const { tiles, isHeld } = walk.arrives || walk.target ? await this.lead(walk) : STAYED
      walkedMs += this.stage.passedMs - began
      await this.settle()
      if (walk.isThere || this.choice || this.mapId !== mapId) return
      // The stairs they went to may lead to another place of the same map.
      if (tiles.some(([x, y]) => x === goal()[0] && y === goal()[1])) return
      if (isHeld) throw new StuckError(HELD)
      const now = this.tile(this.hero)
      if (this.scene === scene && (now.tileX !== from.tileX || now.tileY !== from.tileY)) continue
      // Set down elsewhere on the map, or somebody stands in a narrow place and goes on in a moment.
      tries++
      await this.stage.pass(WAIT_FOR_ROOM_MS)
    }
    throw new StuckError(isOpen ? 'The way is open, but the hero is always stopped or brought back' : 'There is no way')
  }

  private overCounter(id: string) {
    const { mapResource, world } = this.scene
    return placesToTalkOver(mapResource, this.thing(id), world.entities, this.hero.has(CarriesComponent))
  }

  private planned(walk: TapWalkComponent): TapWalkComponent {
    planTapWay(this.scene.mapResource, this.hero, walk, this.scene.world.entities)
    return walk
  }

  /** The beginning of a way that is too long for one walk, `null` where none leads there. */
  private partOfWay(goal: MapTile, isGoal: (tile: MapTile) => boolean): TapWalkComponent | null {
    const { tiles, arrives } = this.wayTo(goal, isGoal)
    const last = arrives ? tiles[Math.min(PART, tiles.length) - 1] : undefined
    return last ? this.planned(new TapWalkComponent({ tileX: last[0], tileY: last[1] })) : null
  }

  /** Let the hero go that way until something ends it. */
  private async lead(walk: TapWalkComponent): Promise<Led> {
    const { hero, playerId: led } = this
    let isHeld = false
    const tiles: MapTile[] = []
    const steps = this.scene.mapEvents.on(EngineEvent.PLAYER_TILE_CHANGED, ({ playerId, tileX, tileY }) => {
      if (playerId === led) tiles.push([tileX, tileY])
    })
    const end = this.stage.passedMs + WALK_MS
    hero.addComponent(walk)
    while (hero.has(TapWalkComponent) && this.stage.passedMs < end) {
      // In its last frame a walk asks for nothing any more.
      isHeld = hero.get(GroupStepComponent)?.isHeld ?? false
      await this.stage.pass(FRAME_MS)
    }
    steps.close()
    hero.removeComponent(TapWalkComponent)
    // The button counts from the step after.
    await this.stage.pass(PRESS_MS)
    return { tiles, isHeld }
  }

  private isBusy(): boolean {
    // Whoever stopped playing by the menu has none any more.
    return isPlayerBusy(this.scene) || (heroOf(this.scene, this.playerId)?.has(MoveRouteComponent) ?? false)
  }

  // ── what is open ──────────────────────────────────────────────────

  private hear(box: DialogueStateComponent | null): void {
    if (box === this.seen) return
    this.seen = box
    if (box) this.said.push({ speaker: box.speaker, text: box.pages.map((page) => page.join(' ')).join(' ') })
  }

  /** Until what was open is gone; a page that came by itself hears nothing at first. */
  private async confirm(key: StageKey): Promise<void> {
    const open = () =>
      SessionState.get(this.scene, MenuStateComponent) ?? SessionState.get(this.scene, AskStateComponent)
    const [was, revision] = [open(), SessionState.get(this.scene, MenuStateComponent)?.revision]
    for (let i = 0; i < PRESSES; i++) {
      await this.press(key, this.answers)
      if (SessionState.get(this.scene, MenuStateComponent)) await realTime()
      if (open() !== was || SessionState.get(this.scene, MenuStateComponent)?.revision !== revision) break
    }
    await this.settle()
  }

  // ── who is there ──────────────────────────────────────────────────

  private get scene(): MapScene {
    return this.stage.scene
  }

  private get mapId(): string {
    return this.scene.mapResource.mapData.id
  }

  private get hero(): Actor {
    const hero = heroOf(this.scene, this.playerId)
    if (!hero) throw new StuckError('Nobody has a hero here')
    const { tileX, tileY } = this.tile(hero)
    if (!isInBounds(this.scene.mapResource.mapData, tileX, tileY)) throw new StuckError(BEYOND)
    return hero
  }

  private find(id: string): Entity | undefined {
    return this.scene.world.entities.find((entity) => entity.get(PlacementIdComponent)?.id === id)
  }

  private thing(id: string): Entity {
    const found = this.find(id)
    if (!found) throw new StuckError('That is not there any more')
    return found
  }

  private tile(thing: Entity): TileCoord {
    const { tileWidth: width, tileHeight: height } = this.scene.mapResource.mapData
    const at = tileOf(thing, { width, height })
    if (!at) throw new StuckError('That is nowhere on the map')
    return at
  }

  private doors(): Set<string> {
    return doorTiles(this.scene.world.entities)
  }
}
