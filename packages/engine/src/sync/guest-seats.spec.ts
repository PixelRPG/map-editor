import { describe, expect, it } from '@gjsify/unit'

import { until } from '../until.test-data.ts'
import type { DeviceLineEvents, LineEndedBy } from './device-line.ts'
import { type GuestSeat, GuestSeats } from './guest-seats.ts'
import { LineEvents } from './line-events.ts'

function line() {
  const events = new LineEvents<DeviceLineEvents>()
  const end = (by: LineEndedBy) => events.emit('ended', { by })
  const made = {
    events,
    end,
    replaced: 0,
    replace: () => {
      made.replaced++
      end('lost')
    },
  }
  return made
}

const shown = (seats: readonly GuestSeat[]) => seats.map(({ seat, isHere }) => `${seat}${isHere ? '' : '-'}`).join(' ')

function ticketOf(answer: ReturnType<GuestSeats['admit']>): string {
  if (!('ticket' in answer)) throw new Error(answer.refused)
  return answer.ticket
}

export default async () => {
  await describe('the seats for guests', async () => {
    await it('keeps the seat of one who got lost or was too slow, and of nobody else', async () => {
      const ends: LineEndedBy[] = ['lost', 'slow', 'peer', 'me', 'too-much']
      const left = ends.map((by) => {
        const seats = new GuestSeats(1)
        const guest = line()
        seats.admit(guest, undefined)
        guest.end(by)
        const list = shown(seats.list)
        seats.close()
        return list
      })
      expect(left).toStrictEqual(['1-', '1-', '', '', ''])
    })

    await it('knows whoever sat at the door before this one, for as long as after a broken line', async () => {
      const before = new GuestSeats(3)
      for (const _ of [1, 2]) before.admit(line(), undefined)
      const kept = before.tickets
      before.close()
      const changes: string[] = []
      const seats = new GuestSeats(3, 20, (list) => changes.push(shown(list)), kept)
      expect([shown(seats.list), JSON.stringify(seats.list).includes(kept[0]?.ticket ?? '')]).toStrictEqual([
        '1- 2-',
        false,
      ])
      const back = seats.admit(line(), kept[1]?.ticket)
      expect('seat' in back && [back.seat, back.isBack]).toStrictEqual([2, true])
      const isNew = seats.admit(line(), undefined)
      expect('seat' in isNew && [isNew.seat, isNew.isBack]).toStrictEqual([3, false])
      await until(() => changes.at(-1) === '2 3')
      expect('refused' in seats.admit(line(), kept[0]?.ticket) || seats.knows(kept[0]?.ticket)).toBe(false)
      seats.close()
    })

    await it('keeps it for a while only', async () => {
      const changes: string[] = []
      const seats = new GuestSeats(1, 20, (list) => changes.push(shown(list)))
      const guest = line()
      const ticket = ticketOf(seats.admit(guest, undefined))
      guest.end('lost')
      await until(() => changes.length === 3)
      expect(changes).toStrictEqual(['1', '1-', ''])
      expect(seats.admit(line(), ticket)).toMatchObject({ seat: 1, isBack: false })
    })

    await it('waits no longer when the host has enough of it, but never throws out who is there', async () => {
      const changes: string[] = []
      const seats = new GuestSeats(2, 60_000, (list) => changes.push(shown(list)))
      const [guest, other] = [line(), line()]
      const ticket = ticketOf(seats.admit(guest, undefined))
      seats.admit(other, undefined)
      seats.giveUp(1)
      expect(shown(seats.list)).toBe('1 2')
      guest.end('lost')
      seats.giveUp(1)
      expect([changes.at(-1), seats.knows(ticket)]).toStrictEqual(['2', false])
      seats.close()
    })

    await it('stays with the one who came back, however long ago they were lost', async () => {
      const seats = new GuestSeats(1, 20)
      const guest = line()
      const ticket = ticketOf(seats.admit(guest, undefined))
      guest.end('lost')
      seats.admit(line(), ticket)
      // Five times as long as a seat is kept: a timer that still ran would have cleared it.
      await new Promise<void>((resolve) => setTimeout(resolve, 100))
      expect(shown(seats.list)).toBe('1')
    })

    await it('lets the line of before go, and does not mind its end', async () => {
      const seats = new GuestSeats(2)
      const [before, now] = [line(), line()]
      seats.admit(now, ticketOf(seats.admit(before, undefined)))
      expect([before.replaced, now.replaced, shown(seats.list)]).toStrictEqual([1, 0, '1'])
    })

    await it('gives a kept seat away when all others are taken: the one kept longest', async () => {
      const seats = new GuestSeats(3)
      const guests = [line(), line(), line()]
      const tickets = guests.map((guest) => ticketOf(seats.admit(guest, undefined)))
      guests[2].end('lost')
      guests[0].end('lost')
      expect(seats.admit(line(), undefined)).toMatchObject({ seat: 3, isBack: false })
      expect(seats.admit(line(), tickets[0])).toMatchObject({ seat: 1, isBack: true })
      expect(seats.admit(line(), tickets[2])).toStrictEqual({ refused: 'full' })
    })

    await it('lets nobody in once it is closed, and keeps nothing', async () => {
      const seats = new GuestSeats(3)
      const [lost, here] = [line(), line()]
      const ticket = ticketOf(seats.admit(lost, undefined))
      seats.admit(here, undefined)
      lost.end('lost')
      seats.close()
      expect(shown(seats.list)).toBe('2')
      expect(seats.admit(line(), ticket)).toStrictEqual({ refused: 'not-found' })
      here.end('lost')
      expect(seats.list).toHaveLength(0)
    })

    await it('gives everybody another ticket, too long to guess', async () => {
      const seats = new GuestSeats(6)
      const tickets = Array.from({ length: 6 }, () => ticketOf(seats.admit(line(), undefined)))
      expect(new Set(tickets).size).toBe(6)
      expect(tickets.every((ticket) => /^[0-9a-f]{32}$/.test(ticket))).toBe(true)
    })
  })
}
