import { type Actor, type Scene, System, SystemType, type World } from 'excalibur'
import { heroesIn, isHeroOf } from '../services/heroes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MutedInputComponent } from '../components/muted-input.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { TouchInputComponent } from '../components/touch-input.component.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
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
 * Polls the LOCAL input devices each tick and publishes the result: what steers
 * as {@link InputSourceComponent} on each hero (who plays whom is in `askedOf`), what
 * text boxes and menus hear as {@link MenuIntentComponent} on the session
 * singleton. It is the single device-facing system. Everything gameplay-side
 * (`PlayerSystem`) reads the component, never a device (transport-ready rule 3:
 * remote/replay/AI input sources write the same component on the hero they steer).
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
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null

  constructor(private readonly localPlayerId: string = LOCAL_PLAYER_ID) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    SessionState.set(scene, new MenuIntentComponent())
    // Seed the touch producer too: `TouchControlSystem` writes it in place.
    SessionState.set(scene, new TouchInputComponent())
    let paused = isRunPaused(scene)
    this.subscriptions.add(
      SessionState.subscribe(scene, PausedComponent, (pause) => {
        if (paused === (pause !== null)) return
        paused = pause !== null
        this.release(scene)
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
    const menus = SessionState.get(scene, MenuIntentComponent)
    if (!menus) return

    const inRuntime = isRuntimeModeActive(scene)
    if (!inRuntime) {
      this.release(scene)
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
    // A move route nobody waits for can outlive that lock, so a hero it
    // walks counts as locked too.
    const locked = SessionState.get(scene, ControlLockComponent) !== null || isRunPaused(scene)
    menus.confirmHeld = merged.actionHeld || (kb ? isConfirmTapped(kb) : false)
    for (const hero of heroesIn(scene)) {
      const asked = this.askedOf(hero, merged)
      const isLed = locked || hero.has(MoveRouteComponent)
      steer(hero, isLed ? NEUTRAL : asked, asked !== NEUTRAL && menus.confirmHeld)
    }
    // Menus read the pre-lock movement: the lock silences steering, not choosing.
    menus.menuX = direction(merged.moveX)
    menus.menuY = direction(merged.moveY)
    const escapeHeld = kb ? isCancelPressed(kb) : false
    menus.cancelHeld = escapeHeld || pad.cancelHeld
    // The key alone: B hurries a text along in many hands, and must not take a whole scene with it.
    menus.skipHeld = escapeHeld
    menus.pauseHeld = (kb ? isPauseTapped(kb) : false) || pad.pauseHeld || (touch?.pauseHeld ?? false)
  }

  /**
   * Which device plays whom, and the one place that says so. For now `all` devices
   * here play the hero of the player at this device, and nobody asks anything
   * of any other. Who shares the screen gets a device of their own here.
   */
  private askedOf(hero: Actor, all: InputIntent): InputIntent {
    return isHeroOf(hero, this.localPlayerId) ? all : NEUTRAL
  }

  /** Nothing is held any more, menus included. */
  private release(scene: Scene): void {
    for (const hero of heroesIn(scene)) steer(hero, NEUTRAL, false)
    const menus = SessionState.get(scene, MenuIntentComponent)
    if (!menus) return
    menus.confirmHeld = false
    menus.menuX = 0
    menus.menuY = 0
    menus.cancelHeld = false
    menus.skipHeld = false
    menus.pauseHeld = false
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
}

function steer(hero: Actor, intent: InputIntent, actionDown: boolean): void {
  const input = hero.get(InputSourceComponent)
  if (!input) return
  input.moveX = intent.moveX
  input.moveY = intent.moveY
  input.actionHeld = intent.actionHeld
  input.attackHeld = intent.attackHeld
  input.actionDown = actionDown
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
