import { type Scene, System, SystemPriority, SystemType, type World } from 'excalibur'
import { whose } from '../services/hero-arrival.ts'
import { heroesIn } from '../services/heroes.ts'
import { lineHandsOf } from '../services/line-hands.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'

/**
 * Says that a step begins, before anything moves in it, to whatever steers a hero
 * over a line (`LineHands.begin`). `LineHandsSystem` has the other half.
 */
export class LineStepSystem extends System {
  static priority = SystemPriority.Highest
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private scene: Scene | null = null

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
  }

  public dispose(): void {
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    if (!scene || !isRuntimeModeActive(scene) || !(elapsedMs > 0)) return
    for (const hero of heroesIn(scene)) lineHandsOf(scene.engine, whose(hero))?.begin(hero, elapsedMs)
  }
}
