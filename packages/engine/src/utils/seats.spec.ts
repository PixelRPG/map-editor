/** Who plays with what at one device: the halves of the keyboard, and which gamepad is whose. */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, Keys } from 'excalibur'
import { standInPad } from './gamepad.fixture.ts'
import { readGamepad } from './gamepad.ts'
import type { KeySet } from './player-input.ts'
import { SeatError } from './seat.error.ts'
import {
  canPlay,
  checkSeats,
  followPads,
  freePresses,
  isShared,
  KEYS_OF_PART,
  NOBODY_SEATED,
  type Seat,
  type SeatPlan,
  type SeatSource,
  seatsOnMap,
  wishOf,
  wishOfAll,
  wishOfTurn,
} from './seats.ts'

const LEFT: SeatSource = { kind: 'keyboard', part: 'left' }
const RIGHT: SeatSource = { kind: 'keyboard', part: 'right' }
const WHOLE: SeatSource = { kind: 'keyboard', part: 'whole' }
const TOUCH: SeatSource = { kind: 'touch' }
const pad = (place: number): SeatSource => ({ kind: 'gamepad', place })
const seatsWith = (...sources: SeatSource[]): Seat[] =>
  sources.map((source, i) => ({ playerId: ['me', 'ana', 'bo', 'cem', 'dua'][i], source }))

const keys = (...held: Keys[]) => ({ isHeld: (key: Keys) => held.includes(key) })
const NOTHING = { pads: [], touch: null }

/** A gamepad of this make, or an empty place. */
const make = (id: string | null, held: Buttons[] = []) =>
  id === null ? null : readGamepad(standInPad(held, [0, 0], { id }))
/** Each look sees these makes at the places 0, 1, 2 … */
const after = (plan: SeatPlan, ...looks: (string | null)[][]) =>
  looks.reduce(
    (last, makes) =>
      followPads(
        last,
        makes.map((id) => make(id)),
      ),
    plan,
  )
const placesOf = ({ seats }: SeatPlan) =>
  seats.map(({ source }) => (source.kind === 'gamepad' ? (source.isMissing ? 'gone' : source.place) : source.kind))

export default async () => {
  await describe('the halves of the keyboard', async () => {
    const all = (set: KeySet): Keys[] => Object.values(set).flat()

    await it('have no key in common, and none that pauses, leaves or wakes the system', async () => {
      const [left, right] = [all(KEYS_OF_PART.left), all(KEYS_OF_PART.right)]
      expect(left.filter((key) => right.includes(key))).toStrictEqual([])
      const others = [Keys.P, Keys.Escape, Keys.Tab, Keys.Space, Keys.ShiftLeft, Keys.ShiftRight]
      expect([...left, ...right].filter((key) => others.includes(key))).toStrictEqual([])
    })

    await it('walk, act and hit, each its own player alone', async () => {
      const seats = seatsWith(LEFT, RIGHT)
      const kb = keys(Keys.D, Keys.F, Keys.Up, Keys.L)
      const said = (playerId: string) => {
        const { moveX, moveY, actionHeld, attackHeld } = wishOf(seats, playerId, { kb, ...NOTHING })
        return [moveX, moveY, actionHeld, attackHeld]
      }
      expect(said('me')).toStrictEqual([1, 0, true, false])
      expect(said('ana')).toStrictEqual([0, -1, false, true])
      expect(said('nobody')).toStrictEqual([0, 0, false, false])
    })

    await it('both work a menu, and so do the keys that belong to nobody', async () => {
      const seats = seatsWith(LEFT, RIGHT)
      for (const key of [Keys.F, Keys.Enter, Keys.Space]) {
        expect(wishOfAll(seats, { kb: keys(key), ...NOTHING }).confirmHeld).toBe(true)
      }
      expect(wishOf(seats, 'me', { kb: keys(Keys.Space), ...NOTHING }).confirmHeld).toBe(false)
      // For one alone F is no button.
      expect(wishOfAll([], { kb: keys(Keys.F), ...NOTHING }).confirmHeld).toBe(false)
    })
  })

  await describe('a source for each player', async () => {
    const touch = { moveX: 0, moveY: 1, actionHeld: true, attackHeld: false }

    await it('is everything there is for one alone, whatever their seat says', async () => {
      const pads = [make('A', [Buttons.Face3]), make('B', [Buttons.DpadLeft])]
      for (const seats of [[], seatsWith(pad(1)), seatsWith(LEFT)]) {
        const { attackHeld, moveX } = wishOfAll(seats, { kb: keys(Keys.Space), pads, touch: null })
        expect([attackHeld, moveX]).toStrictEqual([true, -1])
        expect(wishOfAll(seats, { kb: keys(Keys.Space), pads, touch: null }).actionHeld).toBe(true)
      }
    })

    await it('gives the finger to the first one, beside what they have', async () => {
      const seats = seatsWith(pad(0), WHOLE)
      const now = { kb: keys(Keys.Left), pads: [make('A', [Buttons.Face3])], touch }
      const [me, ana] = ['me', 'ana'].map((id) => wishOf(seats, id, now))
      expect([me.moveX, me.moveY, me.actionHeld, me.attackHeld]).toStrictEqual([0, 1, true, true])
      expect([ana.moveX, ana.moveY, ana.actionHeld, ana.attackHeld]).toStrictEqual([-1, 0, false, false])
    })

    await it('leaves a gamepad nobody has a seat with out, in menus too', async () => {
      const seats = seatsWith(WHOLE, pad(0))
      const pads = [make('A'), make('B', [Buttons.Face1, Buttons.Start])]
      const all = wishOfAll(seats, { pads, touch: null })
      expect([all.confirmHeld, all.pauseHeld]).toStrictEqual([false, false])
    })

    await it('is of nobody here for a hero who is played at another device', async () => {
      const line: Seat = { playerId: 'player-2', source: { kind: 'line' } }
      const [me, pad2] = [
        { playerId: 'me', source: { kind: 'keyboard', part: 'left' } } as const,
        { playerId: 'player-3', source: { kind: 'gamepad', place: 0 } } as const,
      ]
      expect(
        [
          [me, line],
          [me, line, pad2],
          [me, pad2],
        ].map(isShared),
      ).toStrictEqual([false, true, true])
      expect(() => checkSeats([line, me], 'player-2')).toThrow()
      checkSeats([me, line, { playerId: 'player-4', source: { kind: 'line' } }], 'me')
      const away: Seat = { ...line, source: { kind: 'line', awayMs: 0 } }
      expect(seatsOnMap([me, away, pad2])).toStrictEqual([me, pad2])
      // Whose gamepad fell asleep still stands there, and counts.
      const asleep: Seat = { ...pad2, source: { ...pad2.source, isMissing: true } }
      expect(seatsOnMap([me, away, asleep])).toStrictEqual([me, asleep])
      const all = [me, line]
      expect(seatsOnMap(all) === all).toBe(true)
    })

    await it('can be had by one player only', async () => {
      const refused = (seats: Seat[]) => {
        try {
          checkSeats(seats, 'me')
          return false
        } catch (error) {
          return error instanceof SeatError
        }
      }
      for (const fine of [[], [WHOLE], [LEFT, RIGHT], [TOUCH, WHOLE, pad(0), pad(1)]]) {
        expect(refused(seatsWith(...fine))).toBe(false)
      }
      for (const wrong of [
        [LEFT, LEFT],
        [WHOLE, RIGHT],
        [pad(1), pad(1)],
        [WHOLE, TOUCH],
        [WHOLE, pad(0), pad(1), pad(2), pad(3)],
      ]) {
        expect(refused(seatsWith(...wrong))).toBe(true)
      }
      expect(refused([{ playerId: 'ana', source: WHOLE }])).toBe(true)
      expect(refused(seatsWith(LEFT, RIGHT).map((seat) => ({ ...seat, playerId: 'me' })))).toBe(true)
    })
  })

  await describe('the hands of whoever has the turn', async () => {
    const said = (seats: readonly Seat[], playerId: string, now: Parameters<typeof wishOfTurn>[2]) => {
      const { confirmHeld, cancelHeld, hasKeys } = wishOfTurn(seats, playerId, now)
      return [confirmHeld, cancelHeld, hasKeys]
    }

    await it('are their own device alone, and the screen, which belongs to every turn', async () => {
      const seats = seatsWith(WHOLE, pad(0), pad(1))
      const pads = [make('A', [Buttons.Face1]), make('B', [Buttons.Face2])]
      const now = { kb: keys(), pads, touch: null }
      expect(said(seats, 'me', now)).toStrictEqual([false, false, true])
      expect(said(seats, 'ana', now)).toStrictEqual([true, false, false])
      expect(said(seats, 'bo', now)).toStrictEqual([false, true, false])
      expect(said(seats, 'nobody', now)).toStrictEqual([false, false, false])
      const touch = { moveX: 0, moveY: 0, actionHeld: true, attackHeld: false }
      for (const { playerId } of seats)
        expect(wishOfTurn(seats, playerId, { ...NOTHING, touch }).confirmHeld).toBe(true)
    })

    await it('are one half of the keyboard where two share it, with the key that acts there', async () => {
      const seats = seatsWith(LEFT, RIGHT)
      for (const [key, whose] of [
        [Keys.F, 'me'],
        [Keys.Enter, 'ana'],
      ] as const) {
        const now = { kb: keys(key), ...NOTHING }
        expect(['me', 'ana'].filter((id) => wishOfTurn(seats, id, now).confirmHeld)).toStrictEqual([whose])
      }
    })

    await it('are there as long as a gamepad is, or the keyboard that is left to the first one', async () => {
      const gone: SeatSource = { kind: 'gamepad', place: 0, isMissing: true }
      const play = (sources: SeatSource[], hasKeyboard: boolean) => {
        const seats = seatsWith(...sources)
        return seats.map((seat) => canPlay(seats, seat, hasKeyboard))
      }
      expect(play([gone, pad(1)], true)).toStrictEqual([true, true])
      expect(play([gone, pad(1)], false)).toStrictEqual([false, true])
      expect(play([gone, WHOLE], true)).toStrictEqual([false, true])
      expect(play([TOUCH, gone], true)).toStrictEqual([true, false])
      expect(play([TOUCH, { kind: 'line' }], true)).toStrictEqual([true, true])
      expect(play([TOUCH, { kind: 'line', awayMs: 0 }], true)).toStrictEqual([true, false])
    })
  })

  await describe('whose gamepad it is', async () => {
    const two = after({ ...NOBODY_SEATED, seats: seatsWith(pad(0), pad(1)) }, ['A', 'B'])
    const equal = after({ ...NOBODY_SEATED, seats: seatsWith(pad(0), pad(1)) }, ['A', 'A'])

    await it('stays the same plan while nothing changes', async () => {
      expect(after(two, ['A', 'B']) === two).toBe(true)
    })

    await it('is that of its player again when it comes back, at any place', async () => {
      const gone = after(two, ['A', null])
      expect(placesOf(gone)).toStrictEqual([0, 'gone'])
      expect(placesOf(after(gone, ['A', 'B']))).toStrictEqual([0, 1])
      expect(placesOf(after(gone, ['A', null, 'B']))).toStrictEqual([0, 2])
    })

    await it('is that of its player when both come back in the other order', async () => {
      expect(placesOf(after(two, [null, null], ['B', null], ['B', 'A']))).toStrictEqual([1, 0])
    })

    await it('is not taken over by another make, nor by one that was there all the time', async () => {
      expect(placesOf(after(two, ['A', null], ['A', 'C']))).toStrictEqual([0, 'gone'])
      const third = after(equal, ['A', 'A', 'A'])
      expect(placesOf(after(third, ['A', null, 'A']))).toStrictEqual([0, 'gone'])
      expect(placesOf(after(third, ['A', null, 'A'], ['A', 'A', 'A']))).toStrictEqual([0, 1])
    })

    await it('does not change between two of the same make', async () => {
      for (const [gone, back] of [
        [
          [null, 'A'],
          ['A', 'A'],
        ],
        [
          ['A', null],
          ['A', 'A'],
        ],
      ]) {
        expect(placesOf(after(equal, gone, back))).toStrictEqual([0, 1])
      }
      // The second came back at the place the first left.
      expect(placesOf(after(equal, [null, 'A'], [null, 'A', 'A']))).toStrictEqual([2, 1])
      expect(placesOf(after(equal, [null, null], ['A', 'A']))).toStrictEqual([0, 1])
      // Both were gone, and the second is back first.
      expect(placesOf(after(equal, [null, null], [null, 'A']))).toStrictEqual(['gone', 1])
    })

    await it('is another one when another make is at its place all at once', async () => {
      expect(placesOf(after(two, ['C', 'B']))).toStrictEqual(['gone', 1])
      expect(placesOf(after(two, ['B', 'A']))).toStrictEqual([1, 0])
    })

    await it('is found by its place when it was not there yet', async () => {
      const early = after({ ...NOBODY_SEATED, seats: seatsWith(WHOLE, pad(1)) }, ['A', null])
      expect(placesOf(early)).toStrictEqual(['keyboard', 'gone'])
      expect(placesOf(after(early, ['A', 'B']))).toStrictEqual(['keyboard', 1])
    })
  })

  await describe('a gamepad nobody has a seat with', async () => {
    const plan = after({ ...NOBODY_SEATED, seats: seatsWith(WHOLE, pad(0)) }, ['A', 'B'])
    const press = (before: SeatPlan, ...pads: ReturnType<typeof make>[]) => {
      const now = followPads(before, pads)
      return { now, places: freePresses(before, now) }
    }

    await it('is heard once for each press of the button that acts', async () => {
      const first = press(plan, make('A'), make('B', [Buttons.Face1]))
      expect(first.places).toStrictEqual([1])
      expect(press(first.now, make('A'), make('B', [Buttons.Face1])).places).toStrictEqual([])
      const up = press(first.now, make('A'), make('B', [Buttons.Face3]))
      expect(up.places).toStrictEqual([])
      expect(press(up.now, make('A'), make('B', [Buttons.Face1])).places).toStrictEqual([1])
    })

    await it('is heard when it shows itself by that press, as in a browser', async () => {
      expect(press(plan, make('A'), make('B'), make('C', [Buttons.Face1])).places).toStrictEqual([2])
    })

    await it('is not one that has a seat, nor one that comes back to its seat', async () => {
      expect(press(plan, make('A', [Buttons.Face1]), make('B')).places).toStrictEqual([])
      const gone = after(plan, [null, 'B'])
      expect(press(gone, make('A', [Buttons.Face1]), make('B')).places).toStrictEqual([])
    })
  })
}
