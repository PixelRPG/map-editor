import { isBody } from '../services/body-name.ts'
import {
  Actor,
  CollisionType,
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemType,
  vec,
  type World,
} from 'excalibur'
import { heroOf, sitsOut } from '../services/heroes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { GroupStepComponent } from '../components/group-step.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { type TapTarget, TapWalkComponent } from '../components/tap-walk.component.ts'
import { TeleportComponent } from '../components/teleport.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { WayMarkComponent } from '../components/way-mark.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actionTargets } from '../services/action-target.ts'
import { actorFoot, type FootPoint, type TileCoord } from '../services/actor-tile.ts'
import { depthSpan, depthZ } from '../services/depth-sort.ts'
import { worldUnder } from '../services/play-camera.ts'
import { isPlayerBusy } from '../services/player-busy.ts'
import type { FootBox } from '../services/round-corner.ts'
import { whoGoes } from '../services/door-taken.ts'
import { areHandsTaken, whenMenuOverRunTurns } from '../services/menu-state.ts'
import { actionWord } from '../services/action-word.ts'
import { cornersToTalk } from '../services/way-to-talk.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { deedOf, tappedThing, tileOf } from '../services/tapped-thing.ts'
import { adjacentTile, triggerAt } from '../services/trigger-at.ts'
import { findWay } from '../services/walk-way.ts'
import { wayMarkGraphic, type WayMarkPicture } from '../services/way-mark.ts'
import { whoPlaysHere } from '../services/whose-eyes.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { pickFacing } from '../utils/player-input.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { ACTION_PROMPT_SLOT } from './action-prompt.system.ts'
import { isOnHudSlot } from './hud.system.ts'

/** So long after a text or a menu a tap is still one more for it, by somebody who reads fast. */
const AFTER_BUSY_MS = 350
/** Held up for so long, the hero looks for another way. */
const HELD_UP_MS = 250
/** So long they lean against the edge of the picture they share with others, who may come after them. */
const HELD_IN_PICTURE_MS = 6000
/** After so many other ways they stay where they are. */
const MOST_DETOURS = 6
/** Whom they walk to walks too; so often they look where that is now. */
const LOOK_AGAIN_MS = 300
/** From feet to feet, in tiles: near enough for any weapon, and as near as one gets to somebody solid. */
const STRIKE_REACH = 1.2
const STRIKE_ASIDE = 0.5
/** One half of a breath of the mark, and how long the cross stays. */
const BREATH_MS = 280
const CROSS_MS = 700
/** As good as on a corner of the way. */
const ARRIVED_PX = 0.05
/** Leans the hero to a side without a step. */
const LEAN = 0.001

/**
 * A tap or a click on the ground walks there, and one on somebody or something
 * walks to them and does what the button does: talk, open, read, take. On an
 * enemy it walks into reach and strikes once: one tap, one blow, as with the
 * button, so nobody is left standing in front of an enemy and nobody fights by
 * themselves either.
 *
 * It is the player's own walking. The way is looked for once
 * (`services/walk-way.ts`); after that this only steers, over
 * {@link InputSourceComponent}, right after `InputSystem` has written what the
 * devices say. So doors, plates, enemies and water are as with the stick. A way
 * past a door does not lead through it. Whoever is behind a counter is spoken to
 * across it, where the counter has the words.
 *
 * **Without a step:** a tap on the word that says what the button does is that button, and so is
 * one on the tile in front of a hero who can put down there what they carry. A phone needs no other button.
 *
 * Any input of the player's own ends it, and a hit, a text, a menu, a scene, a
 * door, a pause and the next tap. While something is open a tap belongs to that.
 */
export class TapWalkSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private triggers: Query<typeof TriggerComponent | typeof TileTransformComponent> | null = null
  private fighters: Query<typeof StatsRuntimeComponent> | null = null
  private marks: Query<typeof WayMarkComponent> | null = null
  /** Each picture is drawn once per map. */
  private readonly pictures = new Map<WayMarkPicture, ReturnType<typeof wayMarkGraphic>>()
  private calmMs = 0
  /** Scratch, so that walking allocates nothing. */
  private readonly feet: FootPoint = { x: 0, y: 0 }
  private readonly before: FootPoint = { x: 0, y: 0 }

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    const { queryManager } = world
    this.triggers = queryManager.createQuery([TriggerComponent, TileTransformComponent])
    this.fighters = queryManager.createQuery([StatsRuntimeComponent])
    this.marks = queryManager.createQuery([WayMarkComponent])
    const end = () => this.end(scene)
    this.subscriptions.add(
      this.events.on(EngineEvent.POINTER_TAP, ({ screenPos }) => this.tap(scene, screenPos)),
      this.events.on(EngineEvent.DAMAGE_DEALT, ({ target }) => {
        const hero = this.hero()
        if (hero && isBody(hero, target)) end()
      }),
      this.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => {
        const goes = whoGoes(scene, door)
        if (!goes || goes.includes(whoPlaysHere(scene, this.localPlayerId) ?? '')) end()
      }),
      this.events.on(EngineEvent.SAVE_LOADED, end),
      SessionState.subscribe(scene, PausedComponent, end),
      whenMenuOverRunTurns(scene, end),
      SessionState.subscribe(scene, RuntimeModeComponent, () => {
        end()
        this.clearMarks(scene)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) {
      this.end(this.scene)
      this.clearMarks(this.scene)
    }
    this.pictures.clear()
    this.scene = null
    this.triggers = null
    this.fighters = null
    this.marks = null
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    if (!scene) return
    this.breathe(scene, elapsedMs)
    this.calmMs = isPlayerBusy(scene) ? 0 : this.calmMs + elapsedMs
    const hero = this.hero()
    const walk = hero?.get(TapWalkComponent)
    const input = hero?.get(InputSourceComponent)
    if (!hero || !walk || !input) return
    const isTaken = isPlayerBusy(scene) || hero.has(MoveRouteComponent)
    if (isTaken || input.moveX || input.moveY || input.actionHeld || input.attackHeld || !this.isStillThere(walk)) {
      this.end(scene)
      return
    }
    this.lead(scene, hero, walk, input, elapsedMs)
  }

  /** Who the finger leads. */
  private hero(): Actor | null {
    return this.scene && heroOf(this.scene, whoPlaysHere(this.scene, this.localPlayerId))
  }

  private size(): { width: number; height: number } {
    const { tileWidth, tileHeight } = this.mapResource.mapData
    return { width: tileWidth, height: tileHeight }
  }

  // ── a tap ─────────────────────────────────────────────────────────

  private tap(scene: Scene, screenPos: { x: number; y: number }): void {
    if (!isRuntimeModeActive(scene) || areHandsTaken(scene) || isPlayerBusy(scene)) return
    const hero = this.hero()
    const point = worldUnder(scene, vec(screenPos.x, screenPos.y))
    if (this.calmMs < AFTER_BUSY_MS || !hero || !point || !this.speed(hero)) return
    if (hero.has(MoveRouteComponent) || sitsOut(hero)) return
    const size = this.size()
    const tile = { tileX: Math.floor(point.x / size.width), tileY: Math.floor(point.y / size.height) }
    const isOnWord = isOnHudSlot(scene, ACTION_PROMPT_SLOT, screenPos)
    const target = isOnWord ? null : tappedThing(this.things(), point, size)
    const goal = (target && tileOf(target.thing, size)) ?? tile
    this.end(scene)
    this.clearMarks(scene)
    const press = isOnWord ? 'action' : !target && this.canPutDownOn(hero, tile) ? 'attack' : null
    if (press) {
      hero.addComponent(new TapWalkComponent(tile, null, press))
      return
    }
    const walk = new TapWalkComponent(goal, target)
    const end = this.plan(hero, walk)
    if (!walk.arrives) {
      this.events.emit(EngineEvent.WAY_BLOCKED, { mapId: this.mapResource.mapData.id, tiles: [goal] })
    }
    if (walk.corners.length === 0 && !target && walk.arrives) return
    if (walk.corners.length === 0 && !walk.arrives && !this.isInReach(hero, walk)) {
      this.mark(scene, goal, 'no', null)
      return
    }
    hero.addComponent(walk)
    this.mark(scene, target ? goal : end, 'here', target?.thing ?? null)
  }

  /** The tile in front. Where that is taken it goes beside it, as with the button. */
  private canPutDownOn(hero: Actor, { tileX, tileY }: TileCoord): boolean {
    if (!hero.get(CarriesComponent)?.isInReach) return false
    const { facing } = hero.get(PlayerActorComponent) ?? {}
    const at = this.tileUnder(hero)
    const ahead = facing && adjacentTile(at.tileX, at.tileY, facing)
    return ahead?.tileX === tileX && ahead.tileY === tileY
  }

  /** What one can go to. No hero is among them: nobody talks to or strikes another player's. */
  private things(): Entity[] {
    const all = new Set<Entity>([...(this.triggers?.entities ?? []), ...(this.fighters?.entities ?? [])])
    return [...all].filter((entity) => !entity.has(PlayerComponent))
  }

  private isStillThere({ target }: TapWalkComponent): boolean {
    return !target || (target.thing.isActive && deedOf(target.thing) === target.deed)
  }

  // ── the way ───────────────────────────────────────────────────────

  private plan(hero: Actor, walk: TapWalkComponent): TileCoord {
    const doors = this.doors()
    const feet = this.box(hero)
    const way = findWay({
      map: this.mapResource,
      feet,
      goal: walk.goal,
      beside: walk.target !== null,
      isInWall: hero.get(PlayerActorComponent)?.isInWall ?? false,
      isAvoided: (tileX, tileY) => doors.has(`${tileX},${tileY}`),
    })
    walk.arrives = way.arrives
    // As near as they are already is no way.
    const here = this.tileUnder(hero)
    const goesOn = here.tileX !== way.end.tileX || here.tileY !== way.end.tileY
    const corners = walk.target?.deed === 'use' ? cornersToTalk(this.mapResource, feet, way, walk.goal) : way.corners
    walk.corners = way.arrives || goesOn ? [...corners] : []
    walk.plannedMs = 0
    walk.heldUpMs = 0
    return way.end
  }

  private box(hero: Actor): FootBox {
    const { x, y } = actorFoot(hero, this.feet)
    const { width, height } = hero.collider.bounds
    return { x, y, halfX: width / 2, halfY: height / 2 }
  }

  /** Where one is taken elsewhere by a step. */
  private doors(): Set<string> {
    const doors = new Set<string>()
    for (const thing of this.triggers?.entities ?? []) {
      const at = thing.get(TileTransformComponent)
      if (!at || !triggerAt(thing, at.tileX, at.tileY, 'walk-onto')) continue
      const leads =
        thing.get(TeleportComponent)?.targetMapId ||
        thing.get(EventActionsComponent)?.actions.some(({ type }) => type === 'teleport')
      if (leads) doors.add(`${at.tileX},${at.tileY}`)
    }
    return doors
  }

  private lead(
    scene: Scene,
    hero: Actor,
    walk: TapWalkComponent,
    input: InputSourceComponent,
    elapsedMs: number,
  ): void {
    if (walk.isThere) {
      this.end(scene)
      return
    }
    if (walk.press) {
      if (walk.press === 'attack') input.attackHeld = true
      else input.actionHeld = true
      walk.isThere = true
      return
    }
    this.followTarget(hero, walk, elapsedMs)
    this.passCorners(hero, walk)
    if (this.isInReach(hero, walk)) {
      this.act(hero, walk, input)
      return
    }
    this.watchProgress(hero, walk, elapsedMs)
    if (walk.detours > MOST_DETOURS || walk.heldUpMs >= HELD_IN_PICTURE_MS) {
      this.end(scene)
      return
    }
    this.lineUp(hero, walk)
    if (!this.steer(hero, walk, input, elapsedMs)) this.end(scene)
  }

  /** Somebody who walks on is walked after. */
  private followTarget(hero: Actor, walk: TapWalkComponent, elapsedMs: number): void {
    walk.plannedMs += elapsedMs
    const at = walk.target && tileOf(walk.target.thing, this.size())
    if (!at || (at.tileX === walk.goal.tileX && at.tileY === walk.goal.tileY)) return
    if (walk.plannedMs < LOOK_AGAIN_MS) return
    walk.goal = at
    this.plan(hero, walk)
  }

  private watchProgress(hero: Actor, walk: TapWalkComponent, elapsedMs: number): void {
    const { x, y } = actorFoot(hero, this.feet)
    const gone = Math.hypot(x - this.before.x, y - this.before.y)
    this.before.x = x
    this.before.y = y
    const isHeldUp = gone < (this.speed(hero) * elapsedMs) / 4000
    walk.heldUpMs = isHeldUp ? walk.heldUpMs + elapsedMs : 0
    if (walk.heldUpMs < HELD_UP_MS) return
    // There is no way round the edge of the picture.
    if (hero.get(GroupStepComponent)?.isHeld) return
    walk.detours++
    this.plan(hero, walk)
  }

  private passCorners(hero: Actor, { corners }: TapWalkComponent): void {
    const { x, y } = actorFoot(hero, this.feet)
    while (corners.length > 0 && Math.hypot(corners[0].x - x, corners[0].y - y) <= ARRIVED_PX) corners.shift()
  }

  /** Steer to the next corner of the way. `false` = there is none left. */
  private steer(hero: Actor, walk: TapWalkComponent, input: InputSourceComponent, elapsedMs: number): boolean {
    if (walk.corners.length === 0) return false
    const { x, y } = actorFoot(hero, this.feet)
    const [dx, dy] = [walk.corners[0].x - x, walk.corners[0].y - y]
    const left = Math.max(Math.hypot(dx, dy), ARRIVED_PX)
    // No further than the corner, or a long step ends beyond it, in what the way goes round.
    const reach = (this.speed(hero) * elapsedMs) / 1000
    const pace = reach > 0 ? Math.min(1, left / reach) / left : 0
    input.moveX = dx * pace
    input.moveY = dy * pace
    return true
  }

  private speed(hero: Actor): number {
    const speed = hero.get(PlayerActorComponent)?.speedPxPerSec ?? 0
    return speed * (hero.get(GroundEffectComponent)?.speedFactor ?? 1)
  }

  /** Beside an enemy but not in line with them: go into line. */
  private lineUp(hero: Actor, { target, arrives, corners }: TapWalkComponent): void {
    if (corners.length > 0 || !arrives || target?.deed !== 'strike') return
    const from = actorFoot(hero, this.feet)
    const to = actorFoot(target.thing as Actor)
    const isAcross = Math.abs(to.x - from.x) > Math.abs(to.y - from.y)
    corners.push(isAcross ? { x: from.x, y: to.y } : { x: to.x, y: from.y })
  }

  // ── what is there ─────────────────────────────────────────────────

  private isInReach(hero: Actor, { target, corners, arrives }: TapWalkComponent): boolean {
    if (!target) return false
    const [dx, dy] = this.toward(hero, target)
    if (target.deed === 'strike') {
      const [ax, ay] = [Math.abs(dx), Math.abs(dy)]
      return Math.max(ax, ay) <= STRIKE_REACH && Math.min(ax, ay) <= STRIKE_ASIDE
    }
    // To the middle of the tile beside them, so it looks right; not after somebody who walks on.
    const isGoing = target.thing.get(NpcWalkComponent)?.moving === true && Math.abs(dx) + Math.abs(dy) <= 1
    if (corners.length > 0 && !isGoing) return false
    const { tileX, tileY } = this.tileUnder(hero)
    const facing = pickFacing(dx, dy, hero.get(PlayerActorComponent)?.facing ?? 'down')
    const stance = { tileX, tileY, facing }
    const inReach = actionTargets(this.triggers?.entities ?? [], stance, hero.has(CarriesComponent))
    // Behind a counter nobody gets nearer: the counter in front of them speaks for them.
    return inReach.includes(target.thing) || (!arrives && this.isBetween(inReach[0], { tileX, tileY }, target.thing))
  }

  /** Whether `thing` has a word for the button and lies in a straight line before `behind`. */
  private isBetween(thing: Entity | undefined, from: TileCoord, behind: Entity): boolean {
    const [at, to] = [thing && tileOf(thing, this.size()), tileOf(behind, this.size())]
    if (!thing || !at || !to || !actionWord(thing)) return false
    const isOneFrom = Math.abs(at.tileX - from.tileX) + Math.abs(at.tileY - from.tileY) === 1
    const isOneFurther = to.tileX - at.tileX === at.tileX - from.tileX && to.tileY - at.tileY === at.tileY - from.tileY
    return isOneFrom && isOneFurther
  }

  /** Turn to them and press the button once: what follows is what always follows on that. */
  private act(hero: Actor, walk: TapWalkComponent, input: InputSourceComponent): void {
    if (!walk.target) return
    const [dx, dy] = this.toward(hero, walk.target)
    input.moveX = Math.sign(dx) * (Math.abs(dx) >= Math.abs(dy) ? LEAN : 0)
    input.moveY = Math.sign(dy) * (Math.abs(dy) >= Math.abs(dx) ? LEAN : 0)
    if (walk.target.deed === 'use') input.actionHeld = true
    else input.attackHeld = true
    walk.isThere = true
  }

  /** From the hero to the thing, in tiles: from feet to feet for an enemy, else from tile to tile. */
  private toward(hero: Actor, { thing, deed }: TapTarget): [number, number] {
    const { width, height } = this.size()
    if (deed === 'strike') {
      const from = actorFoot(hero, this.feet)
      const to = actorFoot(thing as Actor)
      return [(to.x - from.x) / width, (to.y - from.y) / height]
    }
    const at = tileOf(thing, { width, height })
    const { tileX, tileY } = this.tileUnder(hero)
    return at ? [at.tileX - tileX, at.tileY - tileY] : [Number.POSITIVE_INFINITY, 0]
  }

  private tileUnder(hero: Actor): TileCoord {
    const { x, y } = actorFoot(hero, this.feet)
    const { width, height } = this.size()
    return { tileX: Math.floor(x / width), tileY: Math.floor(y / height) }
  }

  // ── the mark ──────────────────────────────────────────────────────

  private mark(scene: Scene, { tileX, tileY }: TileCoord, says: WayMarkComponent['says'], on: Entity | null): void {
    const { width, height } = this.size()
    const mark = new Actor({ name: 'way-mark', collisionType: CollisionType.PreventCollision })
    mark.addComponent(new WayMarkComponent(says, on))
    mark.pos.x = (tileX + 0.5) * width
    mark.pos.y = (tileY + 0.5) * height
    mark.z = this.groundZ()
    scene.add(mark)
    this.show(mark, 0)
  }

  /** On what the hero walks on, under all that stands there. */
  private groundZ(): number {
    return depthZ({ plane: 'hero', depth: 'behind', footY: 0, map: depthSpan(this.mapResource.mapData) })
  }

  private breathe(scene: Scene, elapsedMs: number): void {
    for (const mark of this.marks?.entities.slice() ?? []) this.show(mark as Actor, elapsedMs, scene)
  }

  private show(mark: Actor, elapsedMs: number, scene?: Scene): void {
    const state = mark.get(WayMarkComponent)
    if (!state) return
    state.ageMs += elapsedMs
    if (state.says === 'no' && state.ageMs >= CROSS_MS) {
      scene?.world.remove(mark, false)
      return
    }
    if (state.on) {
      // Around the feet of whoever it is, so it hides no face and is not hidden.
      const thing = state.on as Actor
      const { x, y } = actorFoot(thing)
      mark.pos.x = Math.round(x)
      mark.pos.y = Math.round(y + this.size().height / 2) - 1
      mark.z = Math.max(this.groundZ(), thing.z - 0.001)
    }
    const isNarrow = !this.reducedMotion() && Math.floor(state.ageMs / BREATH_MS) % 2 === 1
    const wanted: WayMarkPicture = state.says === 'no' ? 'no' : isNarrow ? 'narrow' : 'wide'
    if (state.shown === wanted) return
    state.shown = wanted
    const picture = this.pictures.get(wanted) ?? wayMarkGraphic(wanted)
    this.pictures.set(wanted, picture)
    if (picture) mark.graphics.use(picture)
  }

  private clearMarks(scene: Scene, says?: WayMarkComponent['says']): void {
    for (const mark of this.marks?.entities.slice() ?? []) {
      if (!says || mark.get(WayMarkComponent)?.says === says) scene.world.remove(mark, false)
    }
  }

  private end(scene: Scene): void {
    const hero = this.hero()
    if (!hero?.has(TapWalkComponent)) return
    hero.removeComponent(TapWalkComponent, true)
    this.clearMarks(scene, 'here')
  }
}
