import { type Scene, System, SystemType, type World } from 'excalibur'
import { lookElsewhere, notePlaysElsewhere } from '../services/who-is-elsewhere.ts'

/**
 * Keeps on each map of a run who plays on another one (`PlaysElsewhereComponent`), for the hearts, the
 * line of news and whoever plays along. Each map has its own, for each is told to somebody else.
 */
export class WhoIsElsewhereSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private scene: Scene | null = null

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
  }

  public dispose(): void {
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    const { scene } = this
    if (scene) notePlaysElsewhere(scene, lookElsewhere(scene))
  }
}
