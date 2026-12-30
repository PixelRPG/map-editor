import { AWAY_STEP_MS } from '../utils/away.ts'
import type { Seat } from '../utils/seats.ts'
import { newPlayerId } from '../utils/players.ts'
import { hasRoom } from './play-along.ts'
import { seatPlayers, seatsOf } from './seats.ts'

/**
 * The seats of those who play along from another device. They bring a hero like
 * any seat (`SeatedHeroesSystem`) and count for how many can play, but nobody at
 * this device sits in them.
 */

/** Per engine, who is still on their way from the run before. */
const kept = new WeakMap<object, readonly string[]>()

/** These players come back in a moment: nobody new gets their number, and with it their hero and their things. */
export function keepPlayers(engine: object, playerIds: readonly string[]): void {
  kept.set(engine, playerIds)
}

export function keptPlayers(engine: object): readonly string[] {
  return kept.get(engine) ?? []
}

/**
 * A seat for one more, `null` when the game has none left. Returns whose hero they have:
 * that of `before`, who they were in the last run, unless somebody has it.
 */
export function takeLineSeat(
  engine: object,
  localPlayerId: string,
  name?: string | null,
  before?: string,
): string | null {
  const first: Seat = { playerId: localPlayerId, source: { kind: 'keyboard', part: 'whole' } }
  const seats = seatsOf(engine).length > 0 ? seatsOf(engine) : [first]
  const isTheirs = before !== undefined && !seats.some((seat) => seat.playerId === before)
  const next = isTheirs ? before : newPlayerId(seats, keptPlayers(engine))
  const playerId = hasRoom(engine) ? next : null
  if (playerId !== null)
    seatPlayers(engine, [...seats, { playerId, source: { kind: 'line', ...(name && { name }) } }], localPlayerId)
  return playerId
}

/** They are gone for good, and the next one gets their seat. */
export function leaveLineSeat(engine: object, playerId: string, localPlayerId: string): void {
  const seats = seatsOf(engine)
  const left = seats.filter((seat) => !isLineSeatOf(seat, playerId))
  if (left.length < seats.length) seatPlayers(engine, left.length > 1 ? left : [], localPlayerId)
}

/** For so long nothing has come from them, so their hero waits off the map; `null` = they are there. */
export function setLineSeatAway(engine: object, playerId: string, ms: number | null, localPlayerId: string): void {
  const awayMs = ms === null ? undefined : Math.floor(ms / AWAY_STEP_MS) * AWAY_STEP_MS
  const seats = seatsOf(engine)
  const seat = seats.find((one) => isLineSeatOf(one, playerId))
  if (seat?.source.kind !== 'line' || seat.source.awayMs === awayMs) return
  const { awayMs: _, ...source } = seat.source
  const now: Seat = { playerId, source: awayMs === undefined ? source : { ...source, awayMs } }
  seatPlayers(
    engine,
    seats.map((one) => (one === seat ? now : one)),
    localPlayerId,
  )
}

/** Whoever has the lines, per engine: ends that of a player. */
const goodbyes = new WeakMap<object, (playerId: string) => void>()

export function endLinesWith(engine: object, sendAway: (playerId: string) => void): void {
  goodbyes.set(engine, sendAway)
}

/** Somebody here wants `playerId` to stop: their line ends, and with it their seat. */
export function sendLineAway(engine: object, playerId: string): void {
  goodbyes.get(engine)?.(playerId)
}

const isLineSeatOf = (seat: Seat, playerId: string): boolean =>
  seat.playerId === playerId && seat.source.kind === 'line'
