import type { GamepadNow } from './gamepad.ts'
import { newPlayerId } from './players.ts'
import { followPads, isShared, type KeyboardPart, type Seat, type SeatSource } from './seats.ts'

/** A device somebody has in their hands. The keyboard is one, also for two: P and Escape do not tell whose hand it was. */
export type Hand =
  | { readonly kind: 'keyboard' }
  | { readonly kind: 'gamepad'; readonly place: number }
  | { readonly kind: 'touch' }

const WHOLE: SeatSource = { kind: 'keyboard', part: 'whole' }

/** The seats before somebody comes in: whoever plays alone keeps what they have in their hands. */
export function seatsNow(seats: readonly Seat[], localPlayerId: string, inHand: Hand): readonly Seat[] {
  if (isShared(seats)) return seats
  const source: SeatSource = inHand.kind === 'keyboard' ? WHOLE : inHand
  return [{ playerId: localPlayerId, source }, ...seats.filter((seat) => seat.source.kind === 'line')]
}

/** The player with the whole keyboard, who can share it. */
export function whoCanShare(seats: readonly Seat[]): Seat | undefined {
  return seats.find(({ source }) => source.kind === 'keyboard' && source.part === 'whole')
}

/** Whether nobody plays with a key. */
export function isKeyboardFree(seats: readonly Seat[]): boolean {
  return !seats.some(({ source }) => source.kind === 'keyboard')
}

/**
 * Somebody more, with a device nobody has, or with the right half of the
 * keyboard: who had all of it keeps the left one. `null` where there is no room.
 * For `kept` see {@link newPlayerId}.
 */
export function withNewPlayer(
  seats: readonly Seat[],
  device: Hand | 'half',
  kept: readonly string[] = [],
): readonly Seat[] | null {
  const playerId = newPlayerId(seats, kept)
  if (playerId === null) return null
  if (device !== 'half') return [...seats, { playerId, source: device.kind === 'keyboard' ? WHOLE : device }]
  const sharing = whoCanShare(seats)
  if (!sharing) return null
  return [
    ...seats.map((seat) => (seat === sharing ? withPart(seat, 'left') : seat)),
    { playerId, source: half('right') },
  ]
}

/** Without `playerId`. Whoever is left with half a keyboard has all of it again, and one alone needs no seat. */
export function withoutPlayer(seats: readonly Seat[], playerId: string): readonly Seat[] {
  const left = seats.filter((seat) => seat.playerId !== playerId)
  return left.length > 1 ? withWholeKeyboard(left) : []
}

/**
 * The seats of a run before for the next one: `most` of them at the most, each gamepad where it is
 * now, and without anybody whose gamepad is gone. Without the first player there is nobody.
 * `isEverybody`: at least two, and no device is missing.
 */
export function seatsAgain(
  last: readonly Seat[],
  most: number,
  pads: readonly (GamepadNow | null)[],
): { readonly seats: readonly Seat[]; readonly isEverybody: boolean } {
  const here = last.filter(({ source }) => source.kind !== 'line')
  const kept = here.slice(most).reduce(withoutSeat, here)
  // As if each pad had been away and came back, so one at another place is found by its name.
  const waiting = kept.map((seat) =>
    seat.source.kind === 'gamepad' ? { ...seat, source: { ...seat.source, isMissing: true } } : seat,
  )
  const found = followPads({ seats: waiting, pads: [] }, pads).seats
  const gone = found.filter(({ source }) => source.kind === 'gamepad' && source.isMissing)
  const seats = gone.includes(found[0]) ? [] : gone.reduce(withoutSeat, found)
  return { seats: isShared(seats) ? seats : [], isEverybody: isShared(seats) && gone.length === 0 }
}

const withoutSeat = (seats: readonly Seat[], { playerId }: Seat): readonly Seat[] => withoutPlayer(seats, playerId)

/** `playerId` goes on with the gamepad at `place` and puts away what they had. */
export function withOtherPad(seats: readonly Seat[], playerId: string, place: number): readonly Seat[] {
  return withWholeKeyboard(
    seats.map((seat) => (seat.playerId === playerId ? { playerId, source: { kind: 'gamepad', place } } : seat)),
  )
}

/** A half without the other one is worth nothing. */
function withWholeKeyboard(seats: readonly Seat[]): readonly Seat[] {
  const typing = seats.filter(({ source }) => source.kind === 'keyboard')
  return typing.length === 1 ? seats.map((seat) => (seat === typing[0] ? withPart(seat, 'whole') : seat)) : seats
}

const half = (part: KeyboardPart): SeatSource => ({ kind: 'keyboard', part })
const withPart = (seat: Seat, part: KeyboardPart): Seat => ({ ...seat, source: half(part) })
