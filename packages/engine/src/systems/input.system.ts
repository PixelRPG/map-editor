import { type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MutedInputComponent } from '../components/muted-input.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TouchInputComponent } from '../components/touch-input.component.ts'
import {
  type InputIntent,
  isActionPressed,
  isAttackPressed,
  isCancelPressed,
  isConfirmTapped,
  isPauseTapped,
  type KeyboardLike,
  mergeInputIntents,
  readMovementInput,
  withoutKeys,
} from '../utils/player-input.ts'
import { type GamepadState, gamepadIntent } from '../utils/gamepad.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { gamepadsNow } from '../services/gamepads.ts'
import { noteGamepad } from '../services/keyboard-seen.ts'
import { frameStep } from '../services/frame-steps.ts'
import { keyTimes } from '../services/key-times.ts'
import { isRunPaused } from '../services/run-pause.ts'

const NEUTRAL: InputIntent = { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false }

/**
 * Polls the LOCAL input devices each tick and publishes the result as
 * the session-singleton's {@link InputSourceComponent} — the single
 * device-facing system. Everything gameplay-side (`PlayerSystem`)
 * reads the component, never a device (transport-ready rule 3:
 * remote/replay/AI input sources write the same component).
 *
 * Three local producers exist: the host keyboard and the gamepads, polled here,
 * and the on-screen touch controls, which publish {@link TouchInputComponent}
 * (`TouchControlSystem`). This system is the one
 * place they are combined, via the pure `mergeInputIntents` — so a
 * phone and a keyboard cannot each half-write the contract.
 *
 * Runs BEFORE `PlayerSystem` (registration order in `MapScene`), so
 * the component always carries the current frame's intent when the
 * player consumes it.
 *
 * Outside runtime mode, while the controls are locked, during a pause and while a move
 * route walks the hero (or with no keyboard, e.g. headless specs) the
 * intent resets to neutral, so a mode exit also stops the player.
 *
 * A pause lets go of everything, as it begins and as it ends, and mutes whatever
 * is down until it comes up ({@link MutedInputComponent}): the Escape that began
 * it must not end it, nor the Enter that said "Continue" open a chest.
 */
export class InputSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  /** The hero, while a move route walks it. */
  private walkedHero: Query<typeof PlayerComponent | typeof MoveRouteComponent> | null = null

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.walkedHero = world.queryManager.createQuery([PlayerComponent, MoveRouteComponent])
    SessionState.set(scene, new InputSourceComponent())
    // Seed the touch producer too: `TouchControlSystem` writes it in place.
    SessionState.set(scene, new TouchInputComponent())
    let paused = isRunPaused(scene)
    this.subscriptions.add(
      SessionState.subscribe(scene, PausedComponent, (pause) => {
        if (paused === (pause !== null)) return
        paused = pause !== null
        const input = SessionState.get(scene, InputSourceComponent)
        if (input) this.release(input)
        this.mute(scene)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene) return
    const input = SessionState.get(scene, InputSourceComponent)
    if (!input) return

    const inRuntime = SessionState.get(scene, RuntimeModeComponent) !== null
    if (!inRuntime) {
      this.release(input)
      return
    }

    // No keyboard is normal, not an error: the headless specs have none,
    // and neither does a phone. Touch alone has to be able to drive the
    // hero, so a missing keyboard contributes neutral rather than
    // short-circuiting the whole merge.
    const devices = devicesOf(scene)
    // As they were in this step of the frame, or a tap is a whole long frame of walking, or nothing.
    if (devices.kb) devices.kb = keyTimes(scene.engine)?.during(devices.kb, frameStep(scene.engine)) ?? devices.kb
    const muted = this.stillMuted(scene, devices)
    const pad = gamepadIntent(devices.pads, muted?.buttons)
    if (devices.pads.held.size > 0) noteGamepad(scene.engine)
    const kb = devices.kb && withoutKeys(devices.kb, muted?.keys)
    const keyboard = kb ? this.readKeyboard(kb) : NEUTRAL
    const touch = SessionState.get(scene, TouchInputComponent)
    const merged = mergeInputIntents(mergeInputIntents(keyboard, pad), touch)
    // A sequenced action list holds the controls (`ControlLockComponent`):
    // steering stops, everything else keeps ticking. Confirm still gets
    // through so the text box a locked list opened can be closed.
    // A move route nobody waits for can outlive that lock, so the hero it
    // walks counts as locked too.
    const locked =
      SessionState.get(scene, ControlLockComponent) !== null ||
      isRunPaused(scene) ||
      (this.walkedHero?.entities.length ?? 0) > 0
    this.publish(input, locked ? NEUTRAL : merged)
    input.confirmHeld = merged.actionHeld || (kb ? isConfirmTapped(kb) : false)
    // Menus read the pre-lock movement: the lock silences steering, not choosing.
    input.menuX = direction(merged.moveX)
    input.menuY = direction(merged.moveY)
    const escapeHeld = kb ? isCancelPressed(kb) : false
    input.cancelHeld = escapeHeld || pad.cancelHeld
    // The key alone: B hurries a text along in many hands, and must not take a whole scene with it.
    input.skipHeld = escapeHeld
    input.pauseHeld = (kb ? isPauseTapped(kb) : false) || pad.pauseHeld || (touch?.pauseHeld ?? false)
  }

  /** Nothing is held any more, menus included. */
  private release(input: InputSourceComponent): void {
    this.publish(input, NEUTRAL)
    input.confirmHeld = false
    input.menuX = 0
    input.menuY = 0
    input.cancelHeld = false
    input.skipHeld = false
    input.pauseHeld = false
  }

  private mute(scene: Scene): void {
    const { kb, pads } = devicesOf(scene)
    const muted = new MutedInputComponent(new Set(kb?.getKeys?.()), new Set(pads.held))
    if (muted.keys.size + muted.buttons.size > 0) SessionState.set(scene, muted)
  }

  /** What is still down of the muted input; the component goes with the last of it. */
  private stillMuted(scene: Scene, { kb, pads }: Devices): MutedInputComponent | null {
    const muted = SessionState.get(scene, MutedInputComponent)
    if (!muted) return null
    for (const key of muted.keys) if (!kb?.isHeld(key)) muted.keys.delete(key)
    for (const button of muted.buttons) if (!pads.held.has(button)) muted.buttons.delete(button)
    if (muted.keys.size + muted.buttons.size > 0) return muted
    SessionState.unset(scene, MutedInputComponent)
    return null
  }

  private readKeyboard(kb: KeyboardLike): InputIntent {
    const { dx, dy } = readMovementInput(kb)
    return {
      moveX: dx,
      moveY: dy,
      actionHeld: isActionPressed(kb),
      attackHeld: isAttackPressed(kb),
    }
  }

  private publish(input: InputSourceComponent, intent: InputIntent): void {
    input.moveX = intent.moveX
    input.moveY = intent.moveY
    input.actionHeld = intent.actionHeld
    input.attackHeld = intent.attackHeld
  }
}

/** A stick has to lean well over to one side to count. */
const direction = (move: number): number => (Math.abs(move) > 0.5 ? Math.sign(move) : 0)

interface Devices {
  kb?: KeyboardLike
  readonly pads: GamepadState
}

function devicesOf({ engine }: Scene): Devices {
  const input = (engine as { input?: { keyboard?: KeyboardLike } } | undefined)?.input
  return { kb: input?.keyboard, pads: gamepadsNow(engine) }
}
