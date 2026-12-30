/** Who sits where after somebody came or went. */

import { describe, expect, it } from '@gjsify/unit'
import { seatsAgain, seatsNow, withNewPlayer, withOtherPad, withoutPlayer } from './coming-in.ts'
import { mostPlayers } from '../game-systems/how-many-players.ts'
import { readGamepad } from './gamepad.ts'
import { standInPad } from './gamepad.fixture.ts'
import { checkSeats, type Seat, type SeatSource } from './seats.ts'
import { seatNews } from './seat-news.ts'

const WHOLE: SeatSource = { kind: 'keyboard', part: 'whole' }
const LEFT: SeatSource = { kind: 'keyboard', part: 'left' }
const RIGHT: SeatSource = { kind: 'keyboard', part: 'right' }
const pad = (place: number): SeatSource => ({ kind: 'gamepad', place })
const gone = (place: number): SeatSource => ({ kind: 'gamepad', place, isMissing: true })
const seats = (...sources: SeatSource[]): Seat[] =>
  sources.map((source, i) => ({ playerId: i === 0 ? 'me' : `player-${i + 1}`, source }))
const sources = (list: readonly Seat[] | null) => list?.map(({ source }) => source)

export default async () => {
  await describe('how many can play', async () => {
    await it('is one to four, and one for everything else', async () => {
      expect([1, 2, 3, 4].map(mostPlayers)).toStrictEqual([1, 2, 3, 4])
      expect([undefined, null, 0, -1, 5, 2.5, '2', Number.NaN].map(mostPlayers)).toStrictEqual(Array(8).fill(1))
    })
  })

  await describe('somebody comes', async () => {
    await it('and whoever was alone keeps what they had in their hands', async () => {
      for (const [hand, source] of [
        [{ kind: 'keyboard' }, WHOLE],
        [{ kind: 'gamepad', place: 2 }, pad(2)],
        [{ kind: 'touch' }, { kind: 'touch' }],
      ] as const) {
        const next = withNewPlayer(seatsNow([], 'me', hand), { kind: 'gamepad', place: 0 })
        expect(next).toStrictEqual([
          { playerId: 'me', source },
          { playerId: 'player-2', source: pad(0) },
        ])
        checkSeats(next ?? [], 'me')
      }
    })

    await it('and whoever plays along from another device stays, also when one is alone here again', async () => {
      const line: Seat = { playerId: 'player-2', source: { kind: 'line' } }
      const before = seatsNow([{ playerId: 'me', source: WHOLE }, line], 'me', { kind: 'gamepad', place: 3 })
      expect(before).toStrictEqual([{ playerId: 'me', source: pad(3) }, line])
      const three = withNewPlayer(before, { kind: 'keyboard' }) ?? []
      expect(three.map(({ playerId }) => playerId)).toStrictEqual(['me', 'player-2', 'player-3'])
      expect(withoutPlayer(three, 'player-3')).toStrictEqual(before)
    })

    await it('to share the keyboard of whoever has it, also when that is not the first', async () => {
      expect(sources(withNewPlayer(seats(WHOLE), 'half'))).toStrictEqual([LEFT, RIGHT])
      expect(sources(withNewPlayer(seats(pad(0), WHOLE), 'half'))).toStrictEqual([pad(0), LEFT, RIGHT])
      expect(withNewPlayer(seats(LEFT, RIGHT), 'half')).toBe(null)
    })

    await it('and is the lowest number that is free, up to four', async () => {
      const [me, , third] = seats(WHOLE, pad(0), pad(1))
      expect(withNewPlayer([me, third], { kind: 'gamepad', place: 2 })?.at(-1)?.playerId).toBe('player-2')
      expect(withNewPlayer(seats(WHOLE, pad(0), pad(1), pad(2)), { kind: 'gamepad', place: 3 })).toBe(null)
    })
  })

  await describe('somebody goes', async () => {
    await it('and nobody stays with half a keyboard', async () => {
      expect(withoutPlayer(seats(LEFT, RIGHT), 'player-2')).toStrictEqual([])
      expect(sources(withoutPlayer(seats(LEFT, RIGHT, pad(0)), 'player-2'))).toStrictEqual([WHOLE, pad(0)])
      expect(sources(withoutPlayer(seats(pad(0), LEFT, RIGHT), 'player-2'))).toStrictEqual([pad(0), WHOLE])
      expect(sources(withoutPlayer(seats(LEFT, RIGHT, pad(0)), 'player-3'))).toStrictEqual([LEFT, RIGHT])
      expect(sources(withOtherPad(seats(LEFT, RIGHT), 'player-2', 3))).toStrictEqual([WHOLE, pad(3)])
    })
  })

  await describe('the same people again', async () => {
    const there = (...ids: (string | null)[]) => ids.map((id) => id && readGamepad(standInPad([], [0, 0], { id })))
    const named = (place: number, name: string): SeatSource => ({ kind: 'gamepad', place, name })
    const again = (last: Seat[], most: number, ...ids: (string | null)[]) => {
      const { seats: now, isEverybody } = seatsAgain(last, most, there(...ids) as Parameters<typeof seatsAgain>[2])
      return [sources(now), isEverybody]
    }

    await it('sit where they sat, each gamepad where it is now', async () => {
      expect(again(seats(LEFT, RIGHT), 2)).toStrictEqual([[LEFT, RIGHT], true])
      const last = seats(named(0, 'Red'), named(1, 'Blue'))
      expect(again(last, 2, 'Red', 'Blue')).toStrictEqual([[named(0, 'Red'), named(1, 'Blue')], true])
      expect(again(last, 2, 'Blue', null, 'Red')).toStrictEqual([[named(2, 'Red'), named(0, 'Blue')], true])
    })

    await it('are not everybody without their gamepad, and nobody without the first of them', async () => {
      expect(again([], 2)).toStrictEqual([[], false])
      expect(again(seats(WHOLE, named(0, 'Red')), 2)).toStrictEqual([[], false])
      expect(again(seats(named(0, 'Red'), LEFT, RIGHT), 3)).toStrictEqual([[], false])
      expect(again(seats(LEFT, RIGHT, named(0, 'Red')), 3)).toStrictEqual([[LEFT, RIGHT], false])
    })

    await it('are as many as the game is for now', async () => {
      const last = seats(LEFT, named(0, 'Red'), RIGHT)
      expect(again(last, 2, 'Red')).toStrictEqual([[WHOLE, named(0, 'Red')], true])
      expect(again(seats(LEFT, RIGHT), 1)).toStrictEqual([[], false])
    })

    await it('are those at this device', async () => {
      const line: Seat = { playerId: 'player-2', source: { kind: 'line' } }
      expect(again([...seats(WHOLE), line], 2)).toStrictEqual([[], false])
    })
  })

  await describe('what is told of it', async () => {
    await it('is who came, who went, and whose gamepad it is about', async () => {
      const told = (before: Seat[], now: Seat[]) => seatNews(before, now)
      expect(told([], seats(WHOLE, pad(0)))).toStrictEqual([{ what: 'came', number: 2 }])
      expect(told(seats(WHOLE, pad(0)), [])).toStrictEqual([{ what: 'left', number: 2 }])
      expect(told(seats(LEFT, RIGHT), [])).toStrictEqual([{ what: 'left-keys', number: 2, keysOf: 1 }])
      const [me, second, third] = seats(pad(0), LEFT, RIGHT)
      expect(told([me, second, third], [me, { ...third, source: WHOLE }])).toStrictEqual([
        { what: 'left-keys', number: 2, keysOf: 3 },
      ])
      expect(told(seats(WHOLE, pad(0)), seats(WHOLE, gone(0)))).toStrictEqual([{ what: 'pad-gone', number: 2 }])
      expect(told(seats(gone(0), pad(1)), seats(pad(4), pad(1)))).toStrictEqual([{ what: 'pad-back', number: 1 }])
    })

    await it('is nothing when somebody only takes another pad or the keyboard is shared', async () => {
      expect(seatNews(seats(WHOLE, pad(0)), seats(WHOLE, pad(1)))).toStrictEqual([])
      expect(seatNews(seats(WHOLE, pad(0)), seats(LEFT, pad(0), RIGHT))).toStrictEqual([{ what: 'came', number: 3 }])
    })
  })
}
