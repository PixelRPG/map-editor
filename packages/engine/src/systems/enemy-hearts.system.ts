import { bodyOf } from '../services/body-name.ts'
import {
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
import { EnemyHeartsComponent } from '../components/enemy-hearts.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import { enemyHearts, heartsPlace } from '../services/enemy-hearts.ts'
import { HudGraphic, rasterHudSlot } from '../services/hud-raster.ts'
import { sceneSkin } from '../services/scene-skin.ts'
import { type SceneSurface, sceneSurface } from '../services/scene-ui.ts'
import { SKIN_ICON_SIZE } from '../services/skin-sheet.ts'
import { figuresOnScreen } from '../services/talk-place.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { uiScale } from '../utils/pixel-scale.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** Long enough to stay up between the hits of a fight, and gone soon after it. */
export const HEARTS_SHOWN_MS = 1500
const HEARTS_PER_ROW = 5
/** The hearts of the hero, drawn by the same hand. */
const HEARTS: HudSlotSpec = { id: 'enemy-hearts', kind: 'pips', icon: 'heart', anchor: 'top', order: 0 }

/**
 * Says how much an enemy still has: hearts like the hero's stand over it for a
 * moment after each hit. An enemy with one heart shows none.
 *
 * They are drawn on the screen and not on the map, so they are as large as the
 * hero's and just as readable on a phone, and no camera makes them small.
 */
export class EnemyHeartsSystem extends System {
  /** After the camera has moved, so they do not trail behind their enemy. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private shown: Query<typeof EnemyHeartsComponent> | null = null

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.shown = world.queryManager.createQuery([EnemyHeartsComponent])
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
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        if (!running) this.clear()
      }),
    )
  }

  public dispose(): void {
    this.clear()
    this.subscriptions.closeAll()
    this.scene = null
    this.shown = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene || !this.shown?.entities.length) return
    const { nowMs } = combatSession(scene)
    const surface = sceneSurface(scene)
    for (const enemy of this.shown.entities.slice()) {
      if (nowMs >= enemy.get(EnemyHeartsComponent).untilMs) remove(enemy)
      else if (surface) this.show(scene, enemy, surface)
    }
  }

  private show(scene: Scene, enemy: Entity, { viewport, ratio }: SceneSurface): void {
    const shown = enemy.get(EnemyHeartsComponent)
    const live = enemy.get(StatsRuntimeComponent)
    const hearts = live && enemyHearts(live.hp, live.maxHp)
    const [figure] = hearts ? figuresOnScreen(scene, [enemy], ratio) : []
    if (!shown || !hearts || !figure) return
    const k = uiScale(viewport)
    const key = `${hearts.filled}/${hearts.total}@${k}:${ratio}`
    if (key !== shown.drawn) {
      const picture = rasterHudSlot(sceneSkin(scene), HEARTS, hearts, k, HEARTS_PER_ROW * SKIN_ICON_SIZE)
      if (!picture) return
      shown.drawn = key
      if (!shown.element) {
        // Below the hero's own hearts and every box.
        shown.element = new ScreenElement({ name: 'enemy-hearts', x: 0, y: 0, z: 990, anchor: vec(0, 0) })
        scene.add(shown.element)
      }
      shown.element.graphics.use(new HudGraphic(picture.canvas, ratio))
    }
    const { width = 0, height = 0 } = shown.element?.graphics.current ?? {}
    const at = heartsPlace(figure, { width: width * ratio, height: height * ratio }, viewport)
    if (shown.element) shown.element.pos = vec(at.x / ratio, at.y / ratio)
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
