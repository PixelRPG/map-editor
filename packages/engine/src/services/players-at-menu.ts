import type { Scene } from 'excalibur'
import { MenuHandComponent } from '../components/menu-hand.component.ts'
import { playerNumbers } from '../utils/players.ts'
import { isShared, type SeatSource } from '../utils/seats.ts'
import type { Hand } from '../utils/coming-in.ts'
import { SessionState } from '../utils/session-state.ts'
import { seatsOf } from './seats.ts'

/**
 * The players the hand on the open menu can be, with their numbers: one for a
 * gamepad, both for a keyboard two share, because P and Escape do not tell whose
 * finger it was, and all at this device where no hand opened it. Nobody while one plays alone here.
 */
export function playersAtMenu(scene: Scene): readonly { readonly playerId: string; readonly number: number }[] {
  const seats = seatsOf(scene.engine)
  if (!isShared(seats)) return []
  const hand = SessionState.get(scene, MenuHandComponent)?.hand
  const theirs = seats.filter(({ source }) => (hand ? isOf(hand, source) : source.kind !== 'line'))
  // Keys and screen nobody plays with are the first player's.
  const players = theirs.length > 0 ? theirs : seats.slice(0, 1)
  const numbers = playerNumbers(seats)
  return players.map(({ playerId }) => ({ playerId, number: numbers.get(playerId) ?? 1 }))
}

const isOf = (hand: Hand, source: SeatSource): boolean =>
  hand.kind === 'gamepad'
    ? source.kind === 'gamepad' && !source.isMissing && source.place === hand.place
    : source.kind === hand.kind
