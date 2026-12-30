import { newPlayerId } from './players.ts'
import { isShared, type KeyboardPart, type Seat, type SeatSource } from './seats.ts'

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
 */
export function withNewPlayer(seats: readonly Seat[], device: Hand | 'half'): readonly Seat[] | null {
  const playerId = newPlayerId(seats)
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
