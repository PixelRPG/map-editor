import { Keys } from 'excalibur'
import { isAway } from './away.ts'
import { asOneGamepad, type GamepadIntent, type GamepadNow, type GamepadState, gamepadIntent } from './gamepad.ts'
import {
  type InputIntent,
  isActionPressed,
  isAttackPressed,
  isConfirmTapped,
  type KeyboardLike,
  type KeySet,
  mergeInputIntents,
  readMovementInput,
  WHOLE_KEYBOARD,
} from './player-input.ts'
import type { Hand } from './coming-in.ts'
import { SeatError } from './seat.error.ts'

/** More do not find room in one picture. */
export const MAX_SEATS = 4

/** How much of the keyboard is one player's. */
export type KeyboardPart = 'whole' | 'left' | 'right'

/**
 * What one player plays with. A gamepad is known by its `place` in
 * `navigator.getGamepads()` while it is there and by its `name` when it comes
 * back; the engine keeps all three fields up to date. A finger on the screen is
 * always the first seat's, whatever else that one has; `touch` = nothing else.
 * `line` = they are at another device, and nobody here sits there; with
 * `awayMs` nothing comes from them just now, so their hero is off the map and
 * their seat waits, for so long already in whole `AWAY_STEP_MS`.
 */
export type SeatSource =
  | { readonly kind: 'keyboard'; readonly part: KeyboardPart }
  | { readonly kind: 'gamepad'; readonly place: number; readonly name?: string; readonly isMissing?: boolean }
  | { readonly kind: 'touch' }
  | { readonly kind: 'line'; readonly awayMs?: number; readonly name?: string }

/** One player. The first of the list is the one the device belongs to. */
export interface Seat {
  readonly playerId: string
  readonly source: SeatSource
}

/**
 * The keys of each part, by their place on the keyboard and not by their letter.
 * Each half has its way under one hand and its two buttons under the other,
 * with four keys between the hands of the two players (F to L). F and R lie one
 * above the other and in no column with W, A, S or D, and nobody has the space
 * bar: three keys in the corners of a square, or the space bar with two arrows,
 * are what a cheap keyboard swallows. No Shift or Ctrl either: held or pressed
 * often they wake the system. All five letters are where they are on an English
 * and on a German keyboard, so the game can name them.
 */
export const KEYS_OF_PART: Readonly<Record<KeyboardPart, KeySet>> = {
  whole: WHOLE_KEYBOARD,
  left: { up: [Keys.W], down: [Keys.S], left: [Keys.A], right: [Keys.D], action: [Keys.F], attack: [Keys.R] },
  right: {
    up: [Keys.Up],
    down: [Keys.Down],
    left: [Keys.Left],
    right: [Keys.Right],
    action: [Keys.Enter, Keys.NumpadEnter],
    attack: [Keys.L],
  },
}

/** What works the menus while several play: every key that does it for one, and those of the halves. */
const MENU_KEYS: KeySet = {
  ...WHOLE_KEYBOARD,
  action: [...WHOLE_KEYBOARD.action, ...KEYS_OF_PART.left.action],
}

/** The input devices in one step; what is muted is left out already. */
export interface DevicesNow {
  readonly kb?: KeyboardLike
  readonly pads: readonly (GamepadState | null)[]
  readonly touch: (InputIntent & { readonly pauseHeld?: boolean }) | null
}

/** What a player asks of their hero, and whether their button is down at all, also one only tapped. */
export interface Wish extends InputIntent {
  readonly confirmHeld: boolean
}

/** What everything here asks for together, with what only menus and the pause hear of a gamepad. */
export interface WishOfAll extends Wish, GamepadIntent {}

/** What one player asks for on their turn, and whether a key can be theirs. */
export interface WishOfTurn extends Wish {
  readonly cancelHeld: boolean
  readonly hasKeys: boolean
}

export const NO_WISH: Wish = { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false, confirmHeld: false }

/** What the one is called who plays from another device; nobody here is asked for a name. */
export const nameOfSeat = ({ source }: Seat): string | undefined => (source.kind === 'line' ? source.name : undefined)

/** Whether several play at this device. One player alone here has every device, whatever their seat says. */
export function isShared(seats: readonly Seat[]): boolean {
  return seats.filter(({ source }) => source.kind !== 'line').length > 1
}

/**
 * Those whose hero is on the map, which is who counts for "at least so many
 * play": without whoever is away at another device, but with whoever only lost
 * their gamepad, for that hero still stands there. The same list while nobody is away.
 */
export function seatsOnMap(seats: readonly Seat[]): readonly Seat[] {
  return seats.some(isAway) ? seats.filter((seat) => !isAway(seat)) : seats
}

/** The gamepad of one seat; nothing while it is gone, so nothing on it is held. */
export function padOf<T>(source: SeatSource, pads: readonly (T | null)[]): T | null {
  return source.kind === 'gamepad' && !source.isMissing ? (pads[source.place] ?? null) : null
}

/** Everything there is as the wish of one: for the player who is alone, and for what menus hear. */
export function wishOfAll(seats: readonly Seat[], { kb, pads, touch }: DevicesNow): WishOfAll {
  const keys = readKeys(kb, isShared(seats) ? MENU_KEYS : WHOLE_KEYBOARD)
  const pad = gamepadIntent(asOneGamepad(isShared(seats) ? seats.map(({ source }) => padOf(source, pads)) : pads))
  return { ...together(keys, pad, touch), cancelHeld: pad.cancelHeld, pauseHeld: pad.pauseHeld }
}

/** The same of one device alone, for a menu that is worked by one hand. */
export function wishOfHand(hand: Hand, { kb, pads }: DevicesNow): WishOfAll {
  const keys = hand.kind === 'keyboard' ? readKeys(kb, MENU_KEYS) : NO_WISH
  const pad = gamepadIntent(asOneGamepad([hand.kind === 'gamepad' ? (pads[hand.place] ?? null) : null]))
  return { ...together(keys, pad, null), cancelHeld: pad.cancelHeld, pauseHeld: pad.pauseHeld }
}

const PLAYING_KEYS: readonly Keys[] = Object.values(KEYS_OF_PART).flatMap((keys: KeySet) => Object.values(keys).flat())

/** Whether a key that plays somebody is down. */
export function isKeyHeld(kb: KeyboardLike | undefined): boolean {
  if (!kb) return false
  return PLAYING_KEYS.some((key) => kb.isHeld(key))
}

/** What `playerId` asks for with their own source. */
export function wishOf(seats: readonly Seat[], playerId: string, { kb, pads, touch }: DevicesNow): Wish {
  const seat = seats.find((one) => one.playerId === playerId)
  if (!seat) return NO_WISH
  const { source } = seat
  const isFirst = seat === seats[0]
  const part = keysOf(seats, seat)
  const pad = padOf(source, pads)
  return together(part ? readKeys(kb, KEYS_OF_PART[part]) : NO_WISH, pad && gamepadIntent(pad), isFirst ? touch : null)
}

/** The part of the keyboard `seat` plays with. The first one also has all of it, as long as nobody plays with it. */
function keysOf(seats: readonly Seat[], seat: Seat): KeyboardPart | null {
  if (seat.source.kind === 'keyboard') return seat.source.part
  return seat === seats[0] && !seats.some(({ source }) => source.kind === 'keyboard') ? 'whole' : null
}

/** Whether whoever has `seat` has something in the hands now: its gamepad may be gone, or nothing comes from their device. */
export function canPlay(seats: readonly Seat[], seat: Seat, hasKeyboard: boolean): boolean {
  const { source } = seat
  if (source.kind === 'line') return !isAway(seat)
  return !(source.kind === 'gamepad' && source.isMissing) || (hasKeyboard && keysOf(seats, seat) !== null)
}

/** What texts and questions hear while it is the turn of `playerId`. The screen belongs to every turn. */
export function wishOfTurn(seats: readonly Seat[], playerId: string, now: DevicesNow): WishOfTurn {
  const seat = seats.find((one) => one.playerId === playerId)
  if (!seat) return { ...NO_WISH, cancelHeld: false, hasKeys: false }
  const cancelHeld = gamepadIntent(asOneGamepad([padOf(seat.source, now.pads)])).cancelHeld
  const { confirmHeld, ...wish } = wishOf(seats, playerId, { ...now, touch: null })
  const merged = mergeInputIntents(wish, now.touch)
  return {
    ...merged,
    confirmHeld: confirmHeld || merged.actionHeld,
    cancelHeld,
    hasKeys: keysOf(seats, seat) !== null,
  }
}

function together(keys: Wish, pad: InputIntent | null, touch: InputIntent | null): Wish {
  const merged = mergeInputIntents(mergeInputIntents(keys, pad), touch)
  return { ...merged, confirmHeld: merged.actionHeld || keys.confirmHeld }
}

function readKeys(kb: KeyboardLike | undefined, keys: KeySet): Wish {
  if (!kb) return NO_WISH
  const { dx, dy } = readMovementInput(kb, keys)
  return {
    moveX: dx,
    moveY: dy,
    actionHeld: isActionPressed(kb, keys),
    attackHeld: isAttackPressed(kb, keys),
    confirmHeld: isConfirmTapped(kb, keys),
  }
}

/** Throws a {@link SeatError} when `seats` cannot be played by the people at this device. */
export function checkSeats(seats: readonly Seat[], localPlayerId: string): void {
  const [first] = seats
  if (!first) return
  if (first.playerId !== localPlayerId) throw new SeatError('The first seat belongs to the player of this device')
  if (seats.length > MAX_SEATS) throw new SeatError(`No more than ${MAX_SEATS} can play at one device`)
  if (new Set(seats.map(({ playerId }) => playerId)).size < seats.length) throw new SeatError('A player has two seats')
  if (first.source.kind === 'line') throw new SeatError('The first seat is at this device')
  seats.forEach(({ source }, i) => {
    if (source.kind === 'touch' && i > 0) throw new SeatError('The screen belongs to the first seat')
    if (seats.slice(0, i).some((other) => overlap(source, other.source))) {
      throw new SeatError(`Two seats have the same ${source.kind}`)
    }
  })
}

function overlap(a: SeatSource, b: SeatSource): boolean {
  if (a.kind === 'keyboard' && b.kind === 'keyboard') return a.part === b.part || [a.part, b.part].includes('whole')
  if (a.kind === 'gamepad' && b.kind === 'gamepad') return !a.isMissing && !b.isMissing && a.place === b.place
  return false
}

/** A gamepad as it was seen last. */
interface SeenPad {
  readonly name: string
  readonly acts: boolean
}

/** Who sits here, and the gamepads that were there at the last look, by their places. */
export interface SeatPlan {
  readonly seats: readonly Seat[]
  readonly pads: readonly (SeenPad | null)[]
}

export const NOBODY_SEATED: SeatPlan = { seats: [], pads: [] }

/**
 * The plan after a look at the gamepads; the same object while nothing changed.
 * A seat whose pad is gone stays and waits. A pad that comes back takes the
 * waiting seat of its name, of two such seats the one that had this very
 * place. One that was there all the time never takes a seat by itself.
 *
 * No platform tells the number of a single pad. So when two of the same make are
 * gone together and come back in the other order, nobody can tell which is which.
 */
export function followPads(plan: SeatPlan, pads: readonly (GamepadNow | null)[]): SeatPlan {
  const isSame =
    !plan.seats.some(({ source }) => source.kind === 'gamepad' && source.name === undefined && !source.isMissing) &&
    plan.pads.length === pads.length &&
    pads.every((pad, i) => pad?.name === plan.pads[i]?.name && pad?.acts === plan.pads[i]?.acts)
  if (isSame) return plan
  const seats = plan.seats.map((seat) => stillThere(seat, pads))
  const came = pads.flatMap((pad, place) => (pad && plan.pads[place]?.name !== pad.name ? [{ place, ...pad }] : []))
  const comeBack = (isIts: (place: number, lastPlace: number) => boolean) => {
    for (const { place, name } of came) {
      if (seats.some(({ source }) => isAt(source, place))) continue
      const waits = seats.findIndex(
        ({ source }) =>
          source.kind === 'gamepad' &&
          source.isMissing &&
          (source.name === undefined ? source.place === place : source.name === name) &&
          isIts(place, source.place),
      )
      if (waits >= 0) seats[waits] = { ...seats[waits], source: { kind: 'gamepad', place, name } }
    }
  }
  comeBack((place, lastPlace) => place === lastPlace)
  comeBack(() => true)
  return { seats, pads: pads.map((pad) => pad && { name: pad.name, acts: pad.acts }) }
}

function stillThere(seat: Seat, pads: readonly (GamepadNow | null)[]): Seat {
  const { source } = seat
  if (source.kind !== 'gamepad' || source.isMissing) return seat
  const pad = pads[source.place]
  if (pad && (source.name === undefined || source.name === pad.name)) {
    return source.name === undefined ? { ...seat, source: { ...source, name: pad.name } } : seat
  }
  return { ...seat, source: { ...source, isMissing: true } }
}

const isAt = (source: SeatSource, place: number): boolean =>
  source.kind === 'gamepad' && !source.isMissing && source.place === place

/** The places of the pads nobody has a seat with whose acting button went down between two looks. */
export function freePresses(before: SeatPlan, now: SeatPlan): readonly number[] {
  return now.pads.flatMap((pad, place) => {
    const last = before.pads[place]
    const isFresh = pad?.acts && !(last?.acts && last.name === pad.name)
    return isFresh && !now.seats.some(({ source }) => isAt(source, place)) ? [place] : []
  })
}
