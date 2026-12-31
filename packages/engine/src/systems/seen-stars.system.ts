import { type Actor, type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { bodyOf } from '../services/body-name.ts'
import { setFigureLayer } from '../services/figure-layers.ts'
import { figurePoints } from '../services/figure-points.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { type StarsGraphic, starsRound } from '../services/stars-round-head.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { STARS_MS } from './thrown-hit.system.ts'

/** Once round the head. */
const ROUND_MS = 1100

/**
 * Draws the stars round the head of an enemy that something was thrown at, for as long as it sees them. All
 * of it follows from `THING_HIT`, so each device works it out for itself. They go by the
 * clock of the fight and stand still in a pause; with reduced motion they do so all the time.
 */
export class SeenStarsSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private readonly shown = new Map<Actor, { readonly sinceMs: number; readonly picture: StarsGraphic }>()
  private scene: Scene | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      this.events.on(EngineEvent.THING_HIT, ({ target }) => {
        const enemy = bodyOf(scene, target)
        if (enemy?.isActive) this.show(scene, enemy)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.clear()
    this.scene = null
  }

  public onUpdate(): void {
    if (this.shown.size === 0 || !this.scene) return
    if (!isRuntimeModeActive(this.scene)) {
      this.clear()
      return
    }
    const { nowMs } = combatSession(this.scene)
    for (const [enemy, { sinceMs, picture }] of this.shown) {
      const age = nowMs - sinceMs
      if (age >= STARS_MS || !enemy.isActive) this.remove(enemy)
      else if (!this.reducedMotion()) picture.turn = age / ROUND_MS
    }
  }

  private show(scene: Scene, enemy: Actor): void {
    const picture = starsRound(figurePoints(enemy).headWidth || enemy.graphics.localBounds.width)
    if (!picture) return
    this.shown.set(enemy, { sinceMs: combatSession(scene).nowMs, picture })
    // Above the head, or nobody would see the face.
    setFigureLayer(enemy, 'stars', { picture, at: 'head', x: 0, y: 1 - picture.height / 2 })
  }

  private remove(enemy: Actor): void {
    this.shown.delete(enemy)
    setFigureLayer(enemy, 'stars', null)
  }

  private clear(): void {
    for (const enemy of [...this.shown.keys()]) this.remove(enemy)
  }
}
