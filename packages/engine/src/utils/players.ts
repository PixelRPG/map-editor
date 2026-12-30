import { MAX_SEATS, type Seat } from './seats.ts'

/**
 * Who the players at one device are beside the first, whose id comes from the
 * host (`Engine.setLocalPlayerId`). **The one place that makes their ids**: the
 * key of their half of the save record (`GameSaveRecord.players`).
 *
 * They are the same on every device on purpose. A save that moves to another one
 * renames only the player who saved, so a second player finds their bag there
 * because they are `player-2` there too. It also means that two devices in one
 * game both have a `player-2`: whoever lets them play together has to tell the two apart.
 */
const ID = 'player-'
const NAMED = /^player-([2-4])$/

/**
 * The id for somebody who sits down: the lowest that is free, `null` when nobody has room.
 * One of `kept` is somebody's who is on their way, and only given when there is no other.
 */
export function newPlayerId(seats: readonly Seat[], kept: readonly string[] = []): string | null {
  const taken = new Set(playerNumbers(seats).values())
  const free = seats.length === 0 ? [] : OTHERS.filter((one) => !taken.has(one)).map((one) => `${ID}${one}`)
  return free.find((id) => !kept.includes(id)) ?? free[0] ?? null
}

/** The numbers beside the first player's 1. */
const OTHERS = Array.from({ length: MAX_SEATS - 1 }, (_, i) => i + 2)

/**
 * The number each player goes by, 1 to 4: it says which figure, colour and mark
 * they have. It is in the id, so it stays when somebody before them leaves. One
 * with an id made elsewhere gets the lowest that is left.
 */
export function playerNumbers(seats: readonly Seat[]): ReadonlyMap<string, number> {
  const numbers = new Map<string, number>()
  const [first, ...others] = seats
  if (first) numbers.set(first.playerId, 1)
  for (const { playerId } of others) {
    const named = NAMED.exec(playerId)
    if (named) numbers.set(playerId, Number(named[1]))
  }
  for (const { playerId } of others) {
    if (numbers.has(playerId)) continue
    const taken = new Set(numbers.values())
    numbers.set(playerId, OTHERS.find((one) => !taken.has(one)) ?? MAX_SEATS)
  }
  return numbers
}

/** The number of whoever has one of `seats`, `unknown` for everybody else. */
export function seatNumber(seats: readonly Seat[], playerId: string, unknown = 1): number {
  return playerNumbers(seats).get(playerId) ?? unknown
}

/** The number of somebody who may have no seat any more: the one they went by, and will again. */
export function numberOfPlayer(playerId: string, seats: readonly Seat[], localPlayerId: string): number {
  const known = playerNumbers(seats).get(playerId)
  if (known !== undefined) return known
  const source = { kind: 'line' } as const
  const [first = { playerId: localPlayerId, source }, ...others] = seats
  return playerNumbers([first, ...others, { playerId, source }]).get(playerId) ?? MAX_SEATS
}
