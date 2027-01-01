import { bodyOf } from '../services/body-name.ts'
import {
  type Actor,
  type Component,
  type ComponentCtor,
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  ScreenElement,
  System,
  SystemPriority,
  SystemType,
  vec,
  type World,
} from 'excalibur'
import { BesideBodyComponent } from '../components/beside-body.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { EnemyHeartsComponent } from '../components/enemy-hearts.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { type BarGround, barPlace, enemyHearts, heartsBar } from '../services/enemy-hearts.ts'
import { figureOf, headOnScreen } from '../services/head-on-screen.ts'
import { HudGraphic } from '../services/hud-raster.ts'
import { pixelCanvas } from '../services/pixel-picture.ts'
import { clearGround, type SceneSurface, sceneSurface } from '../services/scene-ui.ts'
import type { UiRect } from '../services/ui-anchor.ts'
import { whenWorldTurns } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** Long enough to stay up between the hits of a fight, and gone soon after it. */
export const HEARTS_SHOWN_MS = 1500
/** Smaller than this in device pixels nobody makes out the notches. */
const LEAST_PIXEL = 2

/**
 * Says how much an enemy still has: a bar with notches stands over it for a
 * moment after each hit. An enemy with one heart shows none.
 *
 * It is as fine as the pictures of the map and no wider than its enemy, so in a
 * crowd one sees who fights. It is drawn on the screen, so the night does not
 * darken it, and it never gets too small for a phone.
 */
export class EnemyHeartsSystem extends System {
  /** After the camera has moved, so they do not trail behind their enemy. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private shown: Query<typeof EnemyHeartsComponent> | null = null
  private fighters: readonly Query<ComponentCtor<Component>>[] = []

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.shown = world.queryManager.createQuery([EnemyHeartsComponent])
    const fighters = [PlayerActorComponent, CompanionComponent, HostileComponent]
    this.fighters = fighters.map((kind) => world.queryManager.createQuery<ComponentCtor<Component>>([kind]))
    // A beaten enemy takes them along.
    const { entityRemoved$ } = this.shown
    entityRemoved$.subscribe(putAway)
    this.subscriptions.add(
      () => entityRemoved$.unsubscribe(putAway),
      this.events.on(EngineEvent.DAMAGE_DEALT, ({ target }) => {
        const enemy = bodyOf(scene, target)
        if (!enemy?.isActive || !enemy.has(HostileComponent)) return
        const untilMs = combatSession(scene).nowMs + HEARTS_SHOWN_MS
        const hearts = enemy.get(EnemyHeartsComponent)
        if (hearts) hearts.untilMs = untilMs
        else enemy.addComponent(new EnemyHeartsComponent(untilMs))
      }),
      whenWorldTurns(scene, (isAlive) => {
        if (!isAlive) this.clear()
      }),
    )
  }

  public dispose(): void {
    this.clear()
    this.subscriptions.closeAll()
    this.scene = null
    this.shown = null
    this.fighters = []
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene || !this.shown?.entities.length) return
    const { nowMs } = combatSession(scene)
    const enemies = this.shown.entities.slice() as Actor[]
    for (const enemy of enemies) if (nowMs >= enemy.get(EnemyHeartsComponent).untilMs) remove(enemy)
    const surface = sceneSurface(scene)
    if (!surface || !this.shown.entities.length) return
    const { ratio } = surface
    const fighters = this.whoFights()
      .filter(({ graphics }) => graphics.current && graphics.isVisible)
      .map((actor) => ({ actor, head: headOnScreen(scene, actor, ratio) }))
    const safe = clearGround(surface)
    const bars: UiRect[] = []
    for (const enemy of enemies) {
      if (!enemy.has(EnemyHeartsComponent)) continue
      const others = fighters.flatMap(({ actor, head }) => (actor === enemy ? [] : head))
      const taken = [...others.map(({ face }) => face), ...bars]
      const bar = this.show(scene, enemy, surface, { safe, figures: others.map(figureOf), taken })
      if (bar) bars.push(bar)
    }
  }

  /** Everybody a bar could hide: heroes, friends and enemies. */
  private whoFights(): Actor[] {
    return [...new Set(this.fighters.flatMap(({ entities }) => entities as Actor[]))].filter(({ isActive }) => isActive)
  }

  /** The bar of `enemy` in this frame, and the ground it covers; `null` where none can be seen. */
  private show(
    scene: Scene,
    enemy: Actor,
    { ratio }: SceneSurface,
    ground: Omit<BarGround, 'gap' | 'wasBelow'>,
  ): UiRect | null {
    const shown = enemy.get(EnemyHeartsComponent)
    const live = enemy.get(StatsRuntimeComponent)
    const hearts = live && enemyHearts(live.hp, live.maxHp)
    if (shown.element) shown.element.graphics.isVisible = false
    if (!hearts || !enemy.graphics.current || !enemy.graphics.isVisible) return null
    const head = headOnScreen(scene, enemy, ratio)
    const onMap = Math.max(1, Math.round(scene.camera.zoom * ratio))
    const size = Math.max(LEAST_PIXEL, onMap)
    if (shown.room?.size !== size) {
      // As wide as the enemy, or as the tile it stands on: so it lies on nobody beside it.
      const tile = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
      const wide = Math.max(head.face.width, tile * onMap)
      shown.room = { size, pixels: Math.floor(wide / size) }
    }
    const { pixels } = shown.room
    const key = `${hearts.filled}/${hearts.total}@${pixels}:${size}:${ratio}`
    if (key !== shown.drawn) {
      const canvas = pixelCanvas(heartsBar(hearts, pixels), size)
      if (!canvas) return null
      shown.drawn = key
      if (!shown.element) {
        // Below the hero's own hearts and every box.
        shown.element = new ScreenElement({ name: 'enemy-hearts', x: 0, y: 0, z: 990, anchor: vec(0, 0) })
        shown.element.addComponent(new BesideBodyComponent(enemy))
        scene.add(shown.element)
      }
      shown.element.graphics.use(new HudGraphic(canvas, ratio))
    }
    const { element } = shown
    if (!element?.graphics.current) return null
    const { width, height } = element.graphics.current
    const area = { width: width * ratio, height: height * ratio }
    const place = barPlace(head, area, { ...ground, gap: onMap, wasBelow: shown.isBelow })
    if (!place) return null
    element.graphics.isVisible = true
    shown.isBelow = place.isBelow
    element.pos = vec(place.x / ratio, place.y / ratio)
    return { x: place.x, y: place.y, ...area }
  }

  private clear(): void {
    for (const enemy of this.shown?.entities.slice() ?? []) remove(enemy)
  }
}

function remove(enemy: Entity): void {
  putAway(enemy)
  enemy.removeComponent(EnemyHeartsComponent, true)
}

function putAway(enemy: Entity): void {
  const hearts = enemy.get(EnemyHeartsComponent)
  hearts?.element?.kill()
  if (hearts) hearts.element = null
}
