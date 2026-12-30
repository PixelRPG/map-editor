import { type Actor, Buttons, type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { heroesIn, isHeroOf, sitsOut } from '../services/heroes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MenuHandComponent } from '../components/menu-hand.component.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MutedInputComponent } from '../components/muted-input.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { TapWalkComponent } from '../components/tap-walk.component.ts'
import { TouchInputComponent } from '../components/touch-input.component.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { isCancelPressed, isPauseTapped, type KeyboardLike, withoutKeys } from '../utils/player-input.ts'
import { type GamepadNow, withoutButtons } from '../utils/gamepad.ts'
import type { Hand } from '../utils/coming-in.ts'
import {
  type DevicesNow,
  isKeyHeld,
  isShared,
  NO_WISH,
  padOf,
  type Seat,
  type Wish,
  type WishOfAll,
  wishOf,
  wishOfAll,
  wishOfHand,
  wishOfTurn,
} from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { gamepadsNow } from '../services/gamepads.ts'
import { noteGamepad } from '../services/keyboard-seen.ts'
import { isForSeveral, lookAtPads, noteBegun, type PadsAtHand } from '../services/play-along.ts'
import { frameStep } from '../services/frame-steps.ts'
import { keyTimes } from '../services/key-times.ts'
import { isMenuOverRun, whenMenuOverRunTurns } from '../services/menu-state.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { isSeatedOverLine, lookForGamepads, seatsOf } from '../services/seats.ts'
import { whoPlaysHere } from '../services/whose-eyes.ts'
import { looksOn } from '../services/looks-on.ts'
import { whoseTurn } from '../services/whose-turn.ts'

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
 * phone and a keyboard cannot each half-write the contract. Where several
 * play at this device, each has a seat with a source of their own (`utils/seats.ts`).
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
 * it must not end it, nor the Enter that said "Continue" open a chest. A menu over a run that
 * goes on ({@link isMenuOverRun}) does the same, and only its pages hear anything meanwhile.
 */
export class InputSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private keyWasHeld = false

  constructor(
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
    private readonly events?: EventEmitter<EngineEventMap>,
  ) {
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
      whenMenuOverRunTurns(scene, () => {
        this.release(scene)
        this.mute(scene)
      }),
    )
    // It came through a door with its page, and maybe with a finger on a key.
    if (isMenuOverRun(scene)) this.mute(scene)
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    // Nobody hears the keys any more, so nobody goes on by the last of them.
    if (this.scene) this.release(this.scene)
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
    // A pad that comes back takes its seat first, or it would count as a new one.
    const seats = this.seatsNow(scene, devices.pads)
    const atHand = lookAtPads(scene.engine, devices.pads)
    this.tellUses(menus, devices, atHand)
    // A pad nobody was asked about plays no hero; the pages of the game hear it, for they are there for everybody.
    const isStrange = (place: number) => atHand.strange.has(place)
    const known = devices.pads.map((pad, place) => (isStrange(place) ? null : pad))
    this.noteHand(scene, seats, known)
    const kb = devices.kb && withoutKeys(devices.kb, muted?.keys)
    const unmuted = (pads: Devices['pads']) =>
      muted ? pads.map((pad, i) => pad && withoutButtons(pad, muted.buttons.get(i))) : pads
    const touch = SessionState.get(scene, TouchInputComponent)
    const now: DevicesNow = { kb, pads: unmuted(known), touch }
    const all = wishOfAll(seats, now)
    // A sequenced action list holds the controls (`ControlLockComponent`):
    // steering stops, everything else keeps ticking. Confirm still gets
    // through so the text box a locked list opened can be closed.
    // A move route nobody waits for can outlive that lock, so a hero it
    // walks counts as locked too.
    const pause = SessionState.get(scene, PausedComponent)
    const isInMenu = isMenuOverRun(scene)
    const locked = SessionState.get(scene, ControlLockComponent) !== null || pause !== null || isInMenu
    for (const hero of heroesIn(scene)) {
      const asked = this.askedOf(hero, seats, all, now)
      const isLed = locked || hero.has(MoveRouteComponent)
      steer(hero, isLed ? NO_WISH : asked, asked.confirmHeld && !isInMenu)
      if (!isLed && isSteered(hero, asked)) noteBegun(scene.engine)
    }
    const everybody = pause?.byPlayer === false ? { ...now, pads: unmuted(devices.pads) } : now
    this.tellMenus(scene, menus, seats, everybody)
  }

  /**
   * What menus, text boxes, questions and the title hear: whoever has a seat, and
   * the whole keyboard, or the one hand that opened the page ({@link MenuHandComponent}).
   * While a list holds the game up, whoever has the turn; the others can still pause.
   */
  private tellMenus(scene: Scene, menus: MenuIntentComponent, seats: readonly Seat[], now: DevicesNow): void {
    const only = SessionState.get(scene, MenuHandComponent)
    const hand = only && isThere(only.hand, now) ? only.hand : null
    const all = hand ? wishOfHand(hand, now) : wishOfAll(seats, now)
    const theirs = hand || !isShared(seats) || isRunPaused(scene) || looksOn(scene) ? null : whoseTurn(scene)
    // In the talk of somebody at another device everybody here turns the pages for themselves (`replyTo`).
    const player = theirs !== null && isSeatedOverLine(scene.engine, theirs) ? null : theirs
    const turn = player === null ? null : wishOfTurn(seats, player, now)
    const heard = turn ?? all
    const { kb, touch } = now
    menus.confirmHeld = heard.confirmHeld
    menus.othersConfirm = turn !== null && all.confirmHeld && !turn.confirmHeld
    // They read the pre-lock movement: the lock silences steering, not choosing.
    menus.menuX = direction(heard.moveX)
    menus.menuY = direction(heard.moveY)
    const escapeHeld = kb ? isCancelPressed(kb) : false
    const pauseKey = kb ? isPauseTapped(kb) : false
    const hearsKeys = turn ? turn.hasKeys : hand === null || hand.kind === 'keyboard'
    const leaves = only?.isLeftByAll ? wishOfAll(seats, now).cancelHeld || escapeHeld : false
    menus.cancelHeld = (hearsKeys && escapeHeld) || heard.cancelHeld || leaves
    // The key alone: B hurries a text along in many hands, and must not take a whole scene with it.
    menus.skipHeld = hearsKeys && escapeHeld
    // Escape does nothing in the talk of somebody else, so there it only means pause.
    const pausesByKey = turn ? pauseKey || (escapeHeld && !turn.hasKeys) : hearsKeys && pauseKey
    menus.pauseHeld = pausesByKey || all.pauseHeld || (touch?.pauseHeld ?? false)
    menus.pauseHand = pauseKey || escapeHeld ? { kind: 'keyboard' } : pauseHandOf(all, now)
  }

  /** Which devices were used since the last step, for whoever lets people play along. */
  private tellUses(menus: MenuIntentComponent, { kb }: Devices, { used, strange }: PadsAtHand): void {
    menus.usedPads = used
    menus.strangePads = used.filter((place) => strange.has(place))
    const isHeld = this.scene !== null && isForSeveral(this.scene.engine) && isKeyHeld(kb)
    menus.usedKeyboard = isHeld && !this.keyWasHeld
    this.keyWasHeld = isHeld
  }

  /**
   * Which device plays whom, and the one place that says so. Whoever is alone here
   * has `all` devices; where several play, each has the source of their seat.
   * Nobody asks anything of a hero who is played elsewhere, or who sits out.
   */
  private askedOf(hero: Actor, seats: readonly Seat[], all: Wish, now: DevicesNow): Wish {
    const mine = this.scene && whoPlaysHere(this.scene, this.localPlayerId)
    if (mine === null || sitsOut(hero)) return NO_WISH
    // Whoever plays along elsewhere has every device here: the seats are those of another run.
    if (!isShared(seats) || (this.scene && looksOn(this.scene))) return isHeroOf(hero, mine) ? all : NO_WISH
    return wishOf(seats, hero.get(PlayerComponent)?.playerId ?? '', now)
  }

  /** The seats, with each gamepad where it is now. */
  private seatsNow({ engine }: Scene, pads: Devices['pads']): readonly Seat[] {
    for (const place of lookForGamepads(engine, pads)) {
      this.events?.emit(EngineEvent.FREE_GAMEPAD_PRESSED, { place, name: pads[place]?.name ?? '' })
    }
    return seatsOf(engine)
  }

  /** The words are for the first seat, so another one's pad does not change them. */
  private noteHand({ engine }: Scene, seats: readonly Seat[], pads: Devices['pads']): void {
    const inHand = isShared(seats) ? [padOf(seats[0].source, pads)] : pads
    if (inHand.some((pad) => pad && pad.held.size > 0)) noteGamepad(engine)
  }

  /** Nothing is held any more, menus included. */
  private release(scene: Scene): void {
    for (const hero of heroesIn(scene)) steer(hero, NO_WISH, false)
    const menus = SessionState.get(scene, MenuIntentComponent)
    if (!menus) return
    menus.confirmHeld = false
    menus.othersConfirm = false
    menus.menuX = 0
    menus.menuY = 0
    menus.cancelHeld = false
    menus.skipHeld = false
    menus.pauseHeld = false
  }

  private mute(scene: Scene): void {
    const { kb, pads } = devicesOf(scene)
    const buttons = new Map<number, Set<number>>()
    pads.forEach((pad, place) => {
      if (pad && pad.held.size > 0) buttons.set(place, new Set(pad.held))
    })
    const muted = new MutedInputComponent(new Set(kb?.getKeys?.()), buttons)
    if (muted.keys.size + muted.buttons.size > 0) SessionState.set(scene, muted)
  }

  /** What is still down of the muted input; the component goes with the last of it. */
  private stillMuted(scene: Scene, { kb, pads }: Devices): MutedInputComponent | null {
    const muted = SessionState.get(scene, MutedInputComponent)
    if (!muted) return null
    for (const key of muted.keys) if (!kb?.isHeld(key)) muted.keys.delete(key)
    for (const [place, buttons] of muted.buttons) {
      for (const button of buttons) if (!pads[place]?.held.has(button)) buttons.delete(button)
      if (buttons.size === 0) muted.buttons.delete(place)
    }
    if (muted.keys.size + muted.buttons.size > 0) return muted
    SessionState.unset(scene, MutedInputComponent)
    return null
  }
}

function steer(hero: Actor, intent: Wish, actionDown: boolean): void {
  const input = hero.get(InputSourceComponent)
  if (!input) return
  input.moveX = intent.moveX
  input.moveY = intent.moveY
  input.actionHeld = intent.actionHeld
  input.attackHeld = intent.attackHeld
  input.actionDown = actionDown
}

/** Whether this hero goes or does something because somebody here wants it. */
const isSteered = (hero: Actor, { moveX, moveY, actionHeld, attackHeld }: Wish): boolean =>
  moveX !== 0 || moveY !== 0 || actionHeld || attackHeld || hero.has(TapWalkComponent)

/** A pad may go away while it works a menu, and then everybody does. */
const isThere = (hand: Hand, { pads }: DevicesNow): boolean => hand.kind !== 'gamepad' || !!pads[hand.place]

/** Whose hand begins a pause, when it is no key. */
function pauseHandOf({ pauseHeld }: WishOfAll, { pads, touch }: DevicesNow): Hand | null {
  if (touch?.pauseHeld) return { kind: 'touch' }
  const place = pauseHeld ? pads.findIndex((pad) => pad?.held.has(Buttons.Start)) : -1
  return place < 0 ? null : { kind: 'gamepad', place }
}

/** A stick has to lean well over to one side to count. */
const direction = (move: number): number => (Math.abs(move) > 0.5 ? Math.sign(move) : 0)

interface Devices {
  kb?: KeyboardLike
  readonly pads: readonly (GamepadNow | null)[]
}

function devicesOf({ engine }: Scene): Devices {
  const input = (engine as { input?: { keyboard?: KeyboardLike } } | undefined)?.input
  return { kb: input?.keyboard, pads: gamepadsNow(engine) }
}
