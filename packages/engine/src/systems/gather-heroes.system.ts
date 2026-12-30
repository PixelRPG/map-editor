import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { GroupStepComponent } from '../components/group-step.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { PlayCameraComponent } from '../components/play-camera.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { SightComponent } from '../components/sight.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { isThreat } from '../services/calm-moment.ts'
import { GATHER_SLOT, GATHER_WORDS } from '../services/gather-words.ts'
import { filmedMap, groupMembers, groupStage, memberAt, memberOn } from '../services/group-film.ts'
import { arriveAt, whose } from '../services/hero-arrival.ts'
import { placesBeside } from '../services/hero-places.ts'
import type { HeroStart } from '../services/hero-start.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { isPlayerBusy, NEWS_LINE_MS, NEWS_READ_MS } from '../services/player-busy.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { seatsOf } from '../services/seats.ts'
import { triggerAt } from '../services/trigger-at.ts'
import { heroesPlayedHere } from '../services/whose-eyes.ts'
import {
  effectiveLanguages,
  type LocalizedText,
  type ProjectLanguages,
  resolveText,
} from '../types/data/LocalizedText.ts'
import type { EngineEventMap } from '../types/index.ts'
import { fitsInPicture, type GroupMember, letGroupGlide } from '../utils/group-camera.ts'
import { playerNumbers } from '../utils/players.ts'
import { SessionState } from '../utils/session-state.ts'

/** So long somebody has to have asked nothing of their hero before the hero is brought. */
export const GATHER_IDLE_MS = 4000
/** So long, when they hold something down for the others, or an enemy is near. */
export const GATHER_HOLDING_MS = 20_000
/** And so long somebody else has to have pushed against the edge of the picture. */
export const GATHER_PUSHED_MS = 1000
/** So long somebody is out of the picture before they are brought: a window that is being laid out is tiny for a moment. */
export const GATHER_LOST_MS = 500

/** What this system needs of the game. */
export interface GatherHeroesWorld {
  readonly mapResource: MapResource
  readonly events: EventEmitter<EngineEventMap>
  readonly localPlayerId: string
  readonly languages?: ProjectLanguages
  readonly locale?: string
}

/** Who pushes, and against whom. */
interface Pull {
  readonly pusher: Actor
  readonly behind: Actor
}

/**
 * Keeps those who play on one screen together (`services/group-edge.ts` holds
 * them in the picture). Somebody who has put their gamepad away would lock the
 * others in, so when one of these pushes on for a moment, whoever is behind and
 * asks nothing of their hero is brought beside them.
 *
 * Nobody is taken off something that works only while they stand on it: that is
 * how two help each other through a door. Whoever pushes is told so. After a long
 * while without any input they come all the same.
 *
 * Whoever is out of the picture altogether, because a scene led them away or the
 * window got smaller, is brought to the first hero as soon as no scene goes on:
 * nobody can steer a hero they do not see.
 *
 * After `SeatedHeroesSystem`, so it finds whoever plays now.
 */
export class GatherHeroesSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private scene: Scene | null = null
  private triggers: Query<typeof TriggerComponent> | null = null
  private enemies: Query<typeof SightComponent> | null = null
  private locale: string | undefined
  /** How long the line on the screen stays at least. */
  private lineMs = 0

  constructor(private readonly game: GatherHeroesWorld) {
    super()
    this.locale = game.locale
  }

  /** Switch the language of the line; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.triggers = world.queryManager.createQuery([TriggerComponent])
    this.enemies = world.queryManager.createQuery([SightComponent])
  }

  public dispose(): void {
    if (this.scene) setHudSlot(this.scene, GATHER_SLOT, null)
    this.scene = null
    this.triggers = null
    this.enemies = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    if (!scene) return
    const heroes = heroesPlayedHere(scene)
    this.lineMs -= elapsedMs
    // Nobody stands idle in a scene, a text or a menu: there is nothing else to do.
    if (heroes.length < 2 || !isRuntimeModeActive(scene) || isRunPaused(scene) || isPlayerBusy(scene)) {
      this.lineMs = 0
      setHudSlot(scene, GATHER_SLOT, null)
      return
    }
    for (const hero of heroes) count(hero, elapsedMs)
    if (this.bringLost(scene, heroes, elapsedMs)) return
    const pull = pullOf(scene, heroes)
    if (pull) this.answer(scene, pull)
    else if (this.lineMs <= 0) setHudSlot(scene, GATHER_SLOT, null)
  }

  /** Bring whoever is behind, or say why they do not come. */
  private answer(scene: Scene, { pusher, behind }: Pull): void {
    const holds = this.holdsDown(behind)
    const waits = holds || this.isInDanger(pusher) || this.isInDanger(behind) ? GATHER_HOLDING_MS : GATHER_IDLE_MS
    if ((behind.get(GroupStepComponent)?.idleMs ?? 0) >= waits) {
      this.bring(scene, pusher, behind)
      return
    }
    const words = holds ? GATHER_WORDS.holdsDown(this.numberOf(scene, behind)) : GATHER_WORDS.stayTogether
    this.say(scene, words, [pusher], NEWS_READ_MS)
  }

  private bring(scene: Scene, to: Actor, hero: Actor): void {
    const { mapResource, events } = this.game
    arriveAt({ scene, mapResource, events }, hero, this.placeBeside(scene, to, hero))
    for (const one of [to, hero]) Object.assign(one.get(GroupStepComponent) ?? {}, { pushedMs: 0, lostMs: 0 })
    const play = SessionState.get(scene, PlayCameraComponent)
    if (play) letGroupGlide(play.group)
    this.say(scene, GATHER_WORDS.comesAlong(this.numberOf(scene, hero)), [to, hero], NEWS_LINE_MS)
  }

  private placeBeside(scene: Scene, to: Actor, hero: Actor): HeroStart {
    const others = heroesIn(scene).filter((one) => one !== hero && one !== to)
    const [place] = placesBeside(scene, this.game.mapResource, standingOf(to), 1, others.map(standingOf))
    return place
  }

  /** Bring one who has been out of the picture for a while. Says whether anybody was. */
  private bringLost(scene: Scene, heroes: readonly Actor[], elapsedMs: number): boolean {
    const map = filmedMap(this.game.mapResource.mapData)
    const stage = groupStage(scene, map)
    const first = heroOf(scene, this.game.localPlayerId)
    if (!stage || !first) return false
    const isLed = heroes.some((hero) => hero.has(MoveRouteComponent))
    const isWhole = isLed || fitsInPicture(groupMembers(scene), stage, 0)
    const seen = [memberAt(first, first.pos.x, first.pos.y)]
    for (const hero of heroes) {
      const step = hero.get(GroupStepComponent)
      if (!step || hero === first) continue
      const member = memberAt(hero, hero.pos.x, hero.pos.y)
      const isSeen = isWhole || fitsInPicture([...seen, member], stage, 0)
      step.lostMs = isSeen ? 0 : step.lostMs + elapsedMs
      if (isSeen) seen.push(member)
      if (step.lostMs < GATHER_LOST_MS) continue
      // In a window smaller than a few tiles it would help nobody.
      const place = memberOn(hero, this.placeBeside(scene, first, hero), map)
      if (!fitsInPicture([...seen, place], stage, 0)) continue
      this.bring(scene, first, hero)
      return true
    }
    return false
  }

  /** Whether they stand on something that works for as long as they do: it goes off as one steps on it, and off it. */
  private holdsDown(hero: Actor): boolean {
    const { tileX, tileY } = standingOf(hero)
    const goesOff = (on: 'walk-onto' | 'walk-off') =>
      (this.triggers?.entities ?? []).some((thing) => triggerAt(thing, tileX, tileY, on) !== null)
    return goesOff('walk-off') && goesOff('walk-onto')
  }

  private isInDanger(hero: Actor): boolean {
    return (this.enemies?.entities ?? []).some((enemy) => enemy.isActive && isThreat(enemy, standingOf(hero)))
  }

  private numberOf(scene: Scene, hero: Actor): number {
    return playerNumbers(seatsOf(scene.engine)).get(whose(hero)) ?? 1
  }

  private say(scene: Scene, words: LocalizedText, about: readonly Actor[], ms: number): void {
    const { default: fallback } = effectiveLanguages(this.game.languages)
    this.lineMs = ms
    setHudSlot(scene, GATHER_SLOT, { text: resolveText(words, this.locale ?? fallback, fallback) }, about)
  }
}

/** For how long their player has pushed, and for how long asked nothing. */
function count(hero: Actor, elapsedMs: number): void {
  const step = hero.get(GroupStepComponent)
  const input = hero.get(InputSourceComponent)
  if (!step || !input) return
  const asks = input.moveX !== 0 || input.moveY !== 0
  const isIdle = !asks && !input.actionHeld && !input.attackHeld && !input.actionDown
  step.idleMs = isIdle ? step.idleMs + elapsedMs : 0
  // A blow that throws somebody against the edge is no wish to go on.
  step.pushedMs = asks && step.isHeld ? step.pushedMs + elapsedMs : 0
}

/** Whoever has pushed for long enough, and the one at the other end, who holds them. */
function pullOf(scene: Scene, heroes: readonly Actor[]): Pull | null {
  const pusher = heroes.find((hero) => (hero.get(GroupStepComponent)?.pushedMs ?? 0) >= GATHER_PUSHED_MS)
  const { heldX = 0, heldY = 0 } = pusher?.get(GroupStepComponent) ?? {}
  if (!pusher) return null
  const members = groupMembers(scene).filter(({ id }) => id !== whose(pusher))
  /** How far behind they are, on the side they hold the pusher from. */
  const behind = ({ left, right, top, bottom }: GroupMember) =>
    heldX !== 0 ? (heldX > 0 ? -left : right) : heldY > 0 ? -top : bottom
  const last = members.reduce((one, other) => (behind(other) > behind(one) ? other : one))
  const hero = heroOf(scene, last.id)
  return hero && { pusher, behind: hero }
}

/** The tile a hero is known to be on, and the way they look. */
function standingOf(hero: Actor): HeroStart & TileCoord {
  const pc = hero.get(PlayerActorComponent)
  return { tileX: pc?.lastTileX ?? 0, tileY: pc?.lastTileY ?? 0, facing: pc?.facing }
}
