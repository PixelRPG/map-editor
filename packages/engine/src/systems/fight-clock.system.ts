import { type Scene, System, SystemType, type World } from 'excalibur'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { combatSession } from '../utils/combat.ts'

/**
 * The one clock of a fight. Excalibur hands systems an elapsed time and no
 * timestamp; how long a hero blinks, when an enemy comes back and when the
 * next swing may begin need one shared now, or they drift apart. It is the
 * first of `combat-action`'s systems, so everybody after it reads the time of
 * this frame, and it runs wherever a fight is shown: without it a scene that
 * only looks on would blink for ever. Outside a run it stands still.
 */
export class FightClockSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private scene: Scene | null = null

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    combatSession(scene)
  }

  public onUpdate(elapsedMs: number): void {
    if (this.scene && isRuntimeModeActive(this.scene)) combatSession(this.scene).nowMs += elapsedMs
  }
}
