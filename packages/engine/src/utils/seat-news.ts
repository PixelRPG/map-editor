import type { PlayerNews } from '../services/play-along-menu.ts'
import { isAway } from './away.ts'
import { playerNumbers } from './players.ts'
import { nameOfSeat, type Seat } from './seats.ts'

/** What is worth telling the people here when the seats were these `before` and are these `now`. The first player neither comes nor goes. */
export function seatNews(before: readonly Seat[], now: readonly Seat[]): PlayerNews[] {
  if (before === now) return []
  const numbers = new Map([...playerNumbers(before), ...playerNumbers(now)])
  const numberOf = ({ playerId }: Seat) => numbers.get(playerId) ?? 1
  const inList = (seats: readonly Seat[], { playerId }: Seat) => seats.find((seat) => seat.playerId === playerId)
  const left = before.slice(1).filter((seat) => !inList(now, seat))
  const typist = left.length > 0 ? hasAllKeysAgain(before, now) : undefined
  return [
    ...left.map((seat): PlayerNews => {
      const isPartner = typist && isHalf(seat)
      return isPartner
        ? { what: 'left-keys', number: numberOf(seat), keysOf: numberOf(typist) }
        : { what: 'left', number: numberOf(seat), ...named(seat) }
    }),
    ...now
      .slice(1)
      .flatMap((seat): PlayerNews[] =>
        inList(before, seat) ? [] : [{ what: 'came', number: numberOf(seat), ...named(seat) }],
      ),
    ...now.flatMap((seat): PlayerNews[] => {
      const last = inList(before, seat)
      if (!last) return []
      const number = numberOf(seat)
      if (isAway(last) !== isAway(seat)) return [ofLine(last, seat, number)]
      if (isMissing(last) === isMissing(seat)) return []
      return [{ what: isMissing(seat) ? 'pad-gone' : 'pad-back', number }]
    }),
  ]
}

function ofLine(last: Seat, seat: Seat, number: number): PlayerNews {
  const name = nameOfSeat(seat)
  if (isAway(seat)) return { what: 'line-gone', number, name }
  // Whoever got the seat that waited for somebody else is not back, but new.
  return nameOfSeat(last) === name ? { what: 'line-back', number, name } : { what: 'came', number, ...named(seat) }
}

function named(seat: Seat): { readonly name?: string } {
  const name = nameOfSeat(seat)
  return name === undefined ? {} : { name }
}

/** Who had half the keyboard and has all of it now: whoever is alone has everything. */
function hasAllKeysAgain(before: readonly Seat[], now: readonly Seat[]): Seat | undefined {
  const still =
    now.length === 0 ? before.slice(0, 1) : before.filter((seat) => now.some((n) => n.playerId === seat.playerId))
  return still.find((seat) => isHalf(seat) && !now.some((n) => n.playerId === seat.playerId && isHalf(n)))
}

const isHalf = ({ source }: Seat): boolean => source.kind === 'keyboard' && source.part !== 'whole'
const isMissing = ({ source }: Seat): boolean => source.kind === 'gamepad' && source.isMissing === true
