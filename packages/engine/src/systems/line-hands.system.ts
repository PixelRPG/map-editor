import { type Actor, type Scene, System, SystemType, type World } from 'excalibur'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { LedBodyComponent } from '../components/led-body.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroesIn, sitsOut } from '../services/heroes.ts'
import { lineHandsOf } from '../services/line-hands.ts'
import { looksOn } from '../services/looks-on.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * The wish of every hero whose player is at another device than the one that
 * leads: there it writes what came over the line, at the player's own it tells
 * what the devices said and lets the hero go by just that.
 *
 * After `InputSystem` and `TapWalkSystem`, which know nothing of a line, and
 * before `PlayerSystem`, which walks the hero.
 */
export class LineHandsSystem extends System {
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
    if (!scene || !isRuntimeModeActive(scene)) return
    const isLocked = SessionState.get(scene, ControlLockComponent) !== null
    for (const hero of heroesIn(scene)) {
      const through = lineHandsOf(scene.engine, whose(hero))
      const isFree = !isLocked && !hero.has(MoveRouteComponent) && !sitsOut(hero)
      if (through) through.steer(hero, { elapsedMs, isFree })
      else if (looksOn(scene) && !hero.has(LedBodyComponent)) letGo(hero)
    }
  }
}

/** Their line is gone and the last picture stays, so they do too. */
function letGo(hero: Actor): void {
  const input = hero.get(InputSourceComponent)
  if (input) Object.assign(input, { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false })
}
