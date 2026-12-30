import type { GamepadNow } from '../utils/gamepad.ts'
import {
  checkSeats,
  followPads,
  freePresses,
  isShared,
  nameOfSeat,
  type KeyboardPart,
  NOBODY_SEATED,
  type Seat,
  type SeatPlan,
  type SeatSource,
} from '../utils/seats.ts'

export { newPlayerId } from '../utils/players.ts'
export { SeatError } from '../utils/seat.error.ts'
export type { KeyboardPart, Seat, SeatSource } from '../utils/seats.ts'

const WHOLE_KEYBOARD_SEAT: SeatSource = { kind: 'keyboard', part: 'whole' }

/** Per engine and not per scene: a door is no reason to sit down anew. */
const plans = new WeakMap<object, SeatPlan>()

/** By player, also of those who have no seat any more. */
const names = new WeakMap<object, Map<string, string | undefined>>()

const planOf = (engine: object): SeatPlan => plans.get(engine) ?? NOBODY_SEATED

/** Who plays at this device, and with what. None = nobody was seated, so its one player has everything. */
export function seatsOf(engine: object): readonly Seat[] {
  return planOf(engine).seats
}

/** Whether the hero of `playerId` is played at another device than this one, which leads. */
export function isSeatedOverLine(engine: object, playerId: string): boolean {
  return seatsOf(engine).some((seat) => seat.playerId === playerId && seat.source.kind === 'line')
}

/** From now on these play. @throws SeatError when they cannot, and all stays as it was. */
export function seatPlayers(engine: object, seats: readonly Seat[], localPlayerId: string): void {
  checkSeats(seats, localPlayerId)
  plans.set(engine, { ...planOf(engine), seats: [...seats] })
  const called = names.get(engine) ?? new Map<string, string | undefined>()
  names.set(engine, called)
  for (const seat of seats) called.set(seat.playerId, nameOfSeat(seat))
}

/** What `playerId` is called, or was before they stopped: their things are spoken of after that. `undefined` = nobody has said. */
export function nameOfPlayer(engine: object, playerId: string): string | undefined {
  return names.get(engine)?.get(playerId)
}

/** Nobody at this device is seated any more. Who plays along from another one stays. */
export function forgetSeats(engine: object): void {
  const [first, ...others] = seatsOf(engine)
  const overLine = others.filter(({ source }) => source.kind === 'line')
  const seats = overLine.length > 0 ? [{ ...first, source: WHOLE_KEYBOARD_SEAT }, ...overLine] : []
  plans.set(engine, { ...planOf(engine), seats })
}

/** Let the seats follow their gamepads. Says which free ones asked to play, by their places. */
export function lookForGamepads(engine: object, pads: readonly (GamepadNow | null)[]): readonly number[] {
  const before = planOf(engine)
  const now = followPads(before, pads)
  if (now === before) return []
  plans.set(engine, now)
  return freePresses(before, now)
}

/** The parts of the keyboard somebody plays with, those of the first seat first. */
export function keyboardParts(engine: object): readonly KeyboardPart[] {
  const seats = seatsOf(engine)
  if (!isShared(seats)) return ['whole']
  return seats.flatMap(({ source }) => (source.kind === 'keyboard' ? [source.part] : []))
}

/** The part whose keys are named to the player of this device. */
export function namedPart(engine: object): KeyboardPart {
  const [first] = seatsOf(engine)
  return isShared(seatsOf(engine)) && first.source.kind === 'keyboard' ? first.source.part : 'whole'
}
