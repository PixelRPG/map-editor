import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { AskStateComponent } from '../components/ask-state.component.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { PauseControlComponent } from '../components/pause-control.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SkipOfferComponent } from '../components/skip-offer.component.ts'
import { looksOn } from '../services/looks-on.ts'
import { isMenuOverRun } from '../services/menu-state.ts'
import { isRunPaused, pauseRun, resumeRun } from '../services/run-pause.ts'
import { replyTo } from '../services/whose-turn.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Begins a pause when the player asks for one: P, the pause button on screen and
 * a controller's start button always, Escape when nothing nearer wants it.
 * The first three end it too. What is shown meanwhile, and what else ends it,
 * is up to `MenuSystem`. Where another device leads the run nobody here can pause it:
 * the same keys ask for the menu that opens over it.
 *
 * Runs right after `InputSystem` and before Skip and the question read the
 * same Escape, so it decides on what the player saw when they pressed.
 */
export class RunPauseSystem extends System {
  public readonly systemType = SystemType.Update
  /** Begins a pause only where the run is led. */
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null

  constructor(private readonly events?: EventEmitter<EngineEventMap>) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, () => SessionState.set(scene, new PauseControlComponent())),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(): void {
    const scene = this.scene
    const input = scene && SessionState.get(scene, MenuIntentComponent)
    const control = scene && SessionState.get(scene, PauseControlComponent)
    if (!scene || !input || !control) return
    const asked = input.pauseHeld && !control.pauseWasHeld
    const escaped = input.skipHeld && !control.escapeWasHeld
    control.pauseWasHeld = input.pauseHeld
    control.escapeWasHeld = input.skipHeld
    if (looksOn(scene)) {
      // An open menu hears Escape itself: it leads one page back.
      const leads = escaped && !isMenuOverRun(scene) && !escapeHasAUse(scene)
      if (asked || leads) this.events?.emit(EngineEvent.MENU_REQUESTED, {})
      return
    }
    if (isRunPaused(scene)) {
      if (asked) resumeRun(scene)
      return
    }
    if (asked || (escaped && !escapeHasAUse(scene))) pauseRun(scene)
  }
}

/** Skip and a question with a way out are nearer to the player than the pause. */
function escapeHasAUse(scene: Scene): boolean {
  const ask = SessionState.get(scene, AskStateComponent)
  // The way out of a question somebody else is asked is not theirs who look on.
  const isLeft = ask !== null && ask.cancelIndex !== null && (!looksOn(scene) || replyTo(scene, ask) !== null)
  return SessionState.get(scene, SkipOfferComponent) !== null || isLeft
}
