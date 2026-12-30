/** What the players beside the first are called, and which number they go by. */

import { describe, expect, it } from '@gjsify/unit'
import { newPlayerId, playerNumbers, seatNumber } from './players.ts'
import type { Seat } from './seats.ts'

const seats = (...playerIds: string[]): Seat[] =>
  playerIds.map((playerId, place) => ({ playerId, source: { kind: 'gamepad', place } }))
const numbers = (...playerIds: string[]) => [...playerNumbers(seats(...playerIds)).entries()]

export default async () => {
  await describe('the players at one device', async () => {
    await it('are called by the lowest number that is free, whatever the first is called', async () => {
      expect(['7f3c', 'local'].map((first) => newPlayerId(seats(first)))).toStrictEqual(['player-2', 'player-2'])
      expect(newPlayerId(seats('me', 'player-2'))).toBe('player-3')
      expect(newPlayerId(seats('me', 'player-3', 'player-4'))).toBe('player-2')
    })

    await it('get no id when nobody has room, nor before the first', async () => {
      expect(newPlayerId(seats('me', 'player-4', 'player-2', 'player-3'))).toBe(null)
      expect(newPlayerId([])).toBe(null)
    })

    await it('gives nobody the id of somebody who is on their way, as long as there is another', async () => {
      expect(newPlayerId(seats('me'), ['player-2'])).toBe('player-3')
      expect(newPlayerId(seats('me', 'player-3'), ['player-2', 'player-4'])).toBe('player-2')
    })

    await it('keep their number when one before them leaves', async () => {
      expect(numbers('me', 'player-2', 'player-3')).toStrictEqual([
        ['me', 1],
        ['player-2', 2],
        ['player-3', 3],
      ])
      expect(numbers('me', 'player-3')).toStrictEqual([
        ['me', 1],
        ['player-3', 3],
      ])
    })

    await it('are asked for one by one, with a number for somebody without a seat', async () => {
      expect(seatNumber(seats('me', 'player-3'), 'player-3')).toBe(3)
      expect([seatNumber(seats('me'), 'gone'), seatNumber(seats('me'), 'gone', 4)]).toStrictEqual([1, 4])
    })

    await it('have different numbers also with ids from elsewhere', async () => {
      const found = new Map(numbers('me', 'ana', 'player-2', 'bo'))
      expect([...found.values()].sort()).toStrictEqual([1, 2, 3, 4])
      expect(found.get('player-2')).toBe(2)
    })
  })
}
