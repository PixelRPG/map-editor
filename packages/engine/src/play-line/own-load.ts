import type { Actor, Entity } from 'excalibur'
import { CarriesComponent } from '../components/carries.component.ts'
import { LedBodyComponent } from '../components/led-body.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import type { Stance } from '../services/action-target.ts'
import { actionWord, isLiftable } from '../services/action-word.ts'
import { actorSpawnPosition, type TileCoord } from '../services/actor-tile.ts'
import { standingOf } from '../services/heroes.ts'
import { liftedByOther } from '../services/other-button.ts'
import { pressTargets } from '../services/press-targets.ts'
import { placeFor } from '../services/set-down.ts'
import { throwGoal, wordsOf } from '../services/throw-way.ts'
import { EngineEvent } from '../types/index.ts'
import type { LedScene, LedWorld } from './led-scene.ts'
import type { Place, Places } from './messages.ts'

/** The leader takes a press a step or two after its moment, and only then has their word something to do with it. */
const HEARD_MS = 50
/** So long after its answer the leader's word on a throw may still be on its way. */
const LATE_WORD_MS = 1000

/** A thing the own hero had something to do with. */
interface Touched {
  /** Where it was. For one that never moved the leader says no place at all. */
  readonly before: Place
  /** Where it is by what was pressed here. */
  readonly now: Place
}

/** What the last press did, as far as anybody here can know. */
interface Guess {
  /** The thing it is about. */
  readonly key: number
  /** What is over the head since. */
  readonly carries: Place['carries']
  /** When it was pressed, on the clock of this device. */
  readonly sinceMs: number
}

/**
 * What the hero of the player at this device has over the head, ahead of the leader: a
 * thing is lifted, thrown and put down in the moment they press. It is a guess, by the same rules
 * the leader goes by, and holds until the leader has heard the press. From then on
 * the leader's newest word counts, whatever it is, so what was wrong goes back by itself.
 *
 * It only changes what is seen. The save record comes from the leader and nothing here writes into it.
 * Make a new one for each scene.
 */
export class OwnLoad {
  private readonly touched = new Map<number, Touched>()
  /** `null` = nothing is guessed: the leader has heard the last press. */
  private guess: Guess | null = null
  /** From when on the picture knows the answer, too. It is a little late. */
  private settledMs = Number.NEGATIVE_INFINITY
  private newest: readonly Place[] = []
  /** Thrown here already, so the leader's word about it is no other throw. */
  private readonly thrown = new Set<string>()
  private swings: number
  private readonly stop: { close(): void }

  constructor(
    private readonly led: LedScene,
    private readonly world: Pick<LedWorld, 'events' | 'mapResource'>,
    private readonly playerId: string,
    /** The clock of what is pressed here, which `Places.playedMs` goes by, and how often the other button was. */
    private readonly hands: { readonly timeMs: number; readonly swings: number },
  ) {
    this.swings = hands.swings
    this.stop = world.events.on(EngineEvent.PLAYER_ACTION_PRESSED, (press) => {
      if (press.playerId === playerId) this.use(press)
    })
  }

  dispose(): void {
    this.stop.close()
  }

  /** Look after every frame whether the other button was pressed, which puts a thing down gently, or lifts one that is read. */
  look(): void {
    const { swings } = this.hands
    if (swings === this.swings) return
    this.swings = swings
    const hero = this.led.ownHero
    if (!hero || hero.has(LedBodyComponent)) return
    const thing = hero.get(CarriesComponent)?.thing
    const wanted = thing ? null : liftedByOther(this.led.scene, this.world.mapResource, hero)
    const { tileX, tileY, facing = 'down' } = standingOf(hero)
    if (thing) this.putDown(hero, thing)
    else if (wanted) this.lift(wanted, { tileX, tileY, facing })
  }

  hear({ all, playedMs, atMs }: Places): void {
    this.newest = all
    const { guess } = this
    if (!guess) return
    const isHeard = playedMs !== null && playedMs >= guess.sinceMs + HEARD_MS
    // Somebody else has it, whatever was pressed here. The picture, which is behind, never shows it at two places.
    if (!isHeard && !this.isTaken(guess.key)) return
    this.guess = null
    this.settledMs = atMs
    const now = this.led.placeOfOwn(all)?.carries
    if (!guess.carries && now && this.touched.has(now.key)) this.led.giveBack(now.key)
  }

  /** `all`, the picture at `atMs` or the newest word, with what the hero here has done since. */
  correct(all: readonly Place[], atMs: number): readonly Place[] {
    if (!this.guess && atMs >= this.settledMs) {
      this.touched.clear()
      if (atMs >= this.settledMs + LATE_WORD_MS) this.thrown.clear()
    }
    if (this.touched.size === 0) return all
    const newest = new Map(this.newest.map((place) => [place.key, place]))
    const things = new Map(
      [...this.touched].map(([key, { before, now }]) => [key, this.guess ? now : (newest.get(key) ?? before)]),
    )
    const own = this.led.placeOfOwn(all)?.key
    const corrected = all.map((place) => {
      const thing = things.get(place.key)
      things.delete(place.key)
      if (thing) return { ...place, x: thing.x, y: thing.y, tileX: thing.tileX, tileY: thing.tileY, walks: thing.walks }
      return { ...place, carries: this.over(place, newest.get(place.key), place.key === own) }
    })
    return [...corrected, ...things.values()]
  }

  /** Whether the leader's word about a throw is about one that was seen here already. */
  hasShown(placementId: string): boolean {
    return this.thrown.delete(placementId)
  }

  private over({ carries }: Place, newest: Place | undefined, isOwn: boolean): Place['carries'] {
    if (this.guess) return isOwn ? this.guess.carries : carries
    const isTouched = (load: Place['carries']) => load !== null && this.touched.has(load.key)
    const now = newest?.carries ?? null
    return isOwn || isTouched(carries) || isTouched(now) ? now : carries
  }

  /** Whether somebody else has it by the newest word, which is ahead of the picture. */
  private isTaken(key: number): boolean {
    const own = this.led.placeOfOwn(this.newest)?.key
    return this.newest.some((place) => place.key !== own && place.carries?.key === key)
  }

  private use(stance: Stance): void {
    const hero = this.led.ownHero
    if (!hero || hero.has(LedBodyComponent)) return
    const thing = hero.get(CarriesComponent)?.thing
    const triggers = this.led.scene.world.queryManager.createQuery([TriggerComponent, TileTransformComponent]).entities
    const targets = pressTargets(this.led.scene, this.world.mapResource, triggers, stance, thing)
    if (!thing) {
      const wanted = targets.find(isLiftable)
      if (wanted) this.lift(wanted as Actor, stance)
    } else if (!targets.some((one) => actionWord(one))) this.throw(hero, thing, stance)
  }

  private lift(thing: Actor, stance: Stance): void {
    const { led, world } = this
    const key = led.keyOf(thing)
    const at = placeOfThing(thing, key)
    if (key === undefined || !at || this.isTaken(key)) return
    const isInReach = placeFor(led.scene, world.mapResource, thing, stance) !== null
    const canBeThrown = throwGoal(led.scene, world.mapResource, thing, stance) !== null
    this.expect(at, { key, isInReach, canBeThrown })
  }

  private throw(hero: Actor, thing: Actor, stance: Stance): void {
    const { led, world, playerId } = this
    const goal = throwGoal(led.scene, world.mapResource, thing, stance)
    const placementId = idOf(thing)
    if (!goal || !placementId) {
      this.putDown(hero, thing)
      return
    }
    if (!this.standAt(thing, goal)) return
    this.thrown.add(placementId)
    world.events.emit(EngineEvent.THING_THROWN, { playerId, placementId, ...wordsOf(goal) })
  }

  private putDown(hero: Actor, thing: Actor): void {
    const { tileX, tileY, facing = 'down' } = standingOf(hero)
    const place = placeFor(this.led.scene, this.world.mapResource, thing, { tileX, tileY, facing })
    if (place) this.standAt(thing, place)
  }

  /** `thing` is no more over the head, but on that tile. */
  private standAt(thing: Actor, { tileX, tileY }: TileCoord): boolean {
    const key = this.led.keyOf(thing)
    if (key === undefined) return false
    const { tileWidth, tileHeight } = this.world.mapResource.mapData
    const { x, y } = actorSpawnPosition(tileX, tileY, 0, tileWidth, tileHeight)
    this.expect({ ...standing(key), x, y, tileX, tileY }, null)
    return true
  }

  private expect(now: Place, carries: Place['carries']): void {
    const before = this.touched.get(now.key)?.before ?? this.newest.find(({ key }) => key === now.key) ?? now
    this.touched.set(now.key, { before, now })
    this.guess = { key: now.key, carries, sinceMs: this.hands.timeMs }
  }
}

const idOf = (thing: Entity): string | undefined => thing.get(PlacementIdComponent)?.id

const standing = (key: number) => ({
  key,
  facing: null,
  ...{ walks: false, posed: false, onFoot: false },
  ...{ hearts: null, blinkMs: 0, restMs: 0, carries: null },
})

function placeOfThing(thing: Actor, key: number | undefined): Place | null {
  const at = thing.get(TileTransformComponent)
  if (!at || key === undefined) return null
  return { ...standing(key), x: thing.pos.x, y: thing.pos.y, tileX: at.tileX, tileY: at.tileY }
}
