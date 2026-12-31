import { describe, expect, it } from '@gjsify/unit'

import { until } from '../until.test-data.ts'
import { type DeviceLine, type HostDevicesOptions, hostDevices, joinDevice, LINE_VERSION } from './device-line.ts'
import { guestEnd, heard, meet, problemOf } from './device-line.test-data.ts'
import type { GuestSeat } from './guest-seats.ts'

/** A host who writes down who came to which seat. */
async function group(over: Partial<HostDevicesOptions> = {}) {
  const came: Array<{ line: DeviceLine; seat: number; isBack: boolean }> = []
  const changes: string[] = []
  const rig = await meet({
    guests: 3,
    onDevice: (line, guest) => came.push({ line, ...guest }),
    onGuests: (seats) => changes.push(shown(seats)),
    ...over,
  })
  const joinWith = (ticket: string | null) => joinDevice(rig.room.code, { ...rig.opts, ticket: ticket ?? undefined })
  /** The way to the relay breaks and the line falls silent, without a word. */
  const vanish = () => {
    guestEnd(rig.ends).fallSilent()
    rig.net.guests.at(-1)?.hangUp(1006)
  }
  const seats = () => shown(rig.room.guests)
  const end = async (...lines: DeviceLine[]) => {
    rig.room.close()
    await Promise.all(lines.map((line) => line.leave()))
  }
  return { ...rig, came, changes, joinWith, vanish, seats, end }
}

/** `1 2-` is: the first is here, the second is away. */
const shown = (seats: readonly GuestSeat[]) => seats.map(({ seat, isHere }) => `${seat}${isHere ? '' : '-'}`).join(' ')

export default async () => {
  await describe('a host and its guests', async () => {
    await it('lets three in who come at the same moment, each on a line of their own', async () => {
      const { join, came, seats, end } = await group()
      const guests = await Promise.all([join(), join(), join()])
      await until(() => came.length === 3)
      expect(seats()).toBe('1 2 3')
      expect(came.map(({ seat }) => seat).sort()).toStrictEqual([1, 2, 3])

      const atGuests = guests.map(heard)
      const atHost = came.map(({ line }) => heard(line))
      for (const { line, seat } of came) line.send({ kind: 'you are', payload: seat })
      await until(() => atGuests.every(({ sure }) => sure.length > 0))
      expect(atGuests.map(({ sure }) => sure.length)).toStrictEqual([1, 1, 1])
      expect(atGuests.map(({ sure }) => sure[0]?.payload).sort()).toStrictEqual([1, 2, 3])
      guests[0].send({ kind: 'mine' })
      await until(() => atHost.some(({ sure }) => sure.length > 0))
      expect(atHost.map(({ sure }) => sure.length).sort()).toStrictEqual([0, 0, 1])
      await end(...guests)
    })

    await it('says `full` to the one too many, also when all come at once', async () => {
      const { join, came, failed, seats, end } = await group()
      const lines: DeviceLine[] = []
      const problems = await Promise.all(
        Array.from({ length: 5 }, () => problemOf(join().then((line) => lines.push(line)))),
      )
      expect(problems.filter((problem) => problem === 'full')).toHaveLength(2)
      expect([lines.length, seats()]).toStrictEqual([3, '1 2 3'])
      await until(() => failed.length === 2 && came.length === 3)
      expect(failed).toStrictEqual(['full', 'full'])
      expect(lines.every(({ isOpen }) => isOpen)).toBe(true)
      await end(...lines)
    })

    await it('leaves the one it turns away the time to read why', async () => {
      const states: string[] = []
      const { ends, join, end } = await group({
        guests: 1,
        onFailed: () => states.push(ends.findLast(({ isHost }) => isHost)?.connectionState ?? 'none'),
      })
      const first = await join()
      expect(await problemOf(join())).toBe('full')
      await until(() => states.length === 1)
      expect(states).toStrictEqual(['new'])
      await end(first)
    })

    await it('gives the seat of one who left to the next', async () => {
      const { join, came, changes, seats, end } = await group({ guests: 2 })
      const first = await join()
      const second = await join()
      expect(await problemOf(join())).toBe('full')
      await first.leave()
      await until(() => seats() === '2')
      const third = await join()
      await until(() => came.length === 3)
      expect([came[2].seat, came[2].isBack]).toStrictEqual([1, false])
      expect(changes).toStrictEqual(['1', '1 2', '2', '1 2'])
      await end(second, third)
    })

    await it('one leaves while another is still at the door', async () => {
      const { net, join, came, seats, end } = await group()
      const first = await join()
      const dialled = net.guests.length
      const coming = join()
      await until(() => net.guests.length > dialled)
      await Promise.all([first.leave(), coming])
      const second = await coming
      await until(() => came.length === 2 && seats().length === 1)
      expect([second.isOpen, seats()]).toStrictEqual([true, String(came[1].seat)])
      await end(second)
    })

    await it('one hangs up at the door, and the others do not notice', async () => {
      const { net, room, opts, join, failed, came, seats, end } = await group()
      const first = await join()
      new net.socketFactory(`${opts.relayUrl}room/${room.code}?role=joiner`)
      const [second] = await Promise.all([join(), until(() => net.guests.length === 3)])
      net.guests[1].hangUp(1006)
      await until(() => failed.length === 1 && came.length === 2)
      expect([failed, seats(), first.isOpen, second.isOpen]).toStrictEqual([['no-answer'], '1 2', true, true])
      await end(first, second)
    })

    await it('notices one who vanishes without a word, keeps the seat, and the others play on', async () => {
      const { join, vanish, came, seats, end } = await group()
      const first = await join()
      await join()
      await until(() => came.length === 2)
      const [atFirst, atSecond] = came.map(({ line }) => heard(line))
      vanish()
      await until(() => atSecond.ends.length === 1)
      expect([atSecond.ends, atFirst.ends, seats()]).toStrictEqual([['lost'], [], '1 2-'])
      first.send({ kind: 'still here' })
      await until(() => atFirst.sure.length === 1)
      expect(atFirst.sure).toHaveLength(1)
      await end(first)
    })

    await it('says so when the two apps do not speak the same, and has room for the next', async () => {
      const { onWire, join, failed, seats, end } = await group({ guests: 1 })
      onWire.change = (frame) => frame.replace(`"version":${LINE_VERSION}`, `"version":${LINE_VERSION + 1}`)
      expect(await problemOf(join())).toBe('other-version')
      await until(() => failed.length === 1)
      expect([failed, seats()]).toStrictEqual([['other-version'], ''])
      onWire.change = (frame) => frame
      const next = await join()
      expect(next.isOpen).toBe(true)
      await end(next)
    })

    await it('does not take a room for more than fit, or for nobody', async () => {
      const { opts, end } = await group()
      for (const guests of [0, 7, 1.5]) {
        let error: unknown = null
        await hostDevices({ ...opts, guests, onDevice: () => {} }).catch((err: unknown) => {
          error = err
        })
        expect(error instanceof RangeError).toBe(true)
      }
      await end()
    })
  })

  await describe('a guest who comes back', async () => {
    await it('has the same seat with the ticket, also when all others are taken', async () => {
      const { join, joinWith, vanish, came, seats, end } = await group({ guests: 2 })
      const first = await join()
      const lost = await join()
      vanish()
      await until(() => seats() === '1 2-')
      const back = await joinWith(lost.ticket)
      await until(() => came.length === 3)
      expect([came[2].seat, came[2].isBack, seats()]).toStrictEqual([2, true, '1 2'])
      expect(back.ticket).toBe(lost.ticket)
      expect(await problemOf(join())).toBe('full')
      await end(first, back)
    })

    await it('takes no second seat when nobody noticed yet that they were gone', async () => {
      const { ends, join, joinWith, came, seats, end } = await group()
      const lost = await join()
      await until(() => came.length === 1)
      const atHost = heard(came[0].line)
      guestEnd(ends).fallSilent()
      const back = await joinWith(lost.ticket)
      await until(() => came.length === 2 && atHost.ends.length === 1)
      expect([came[1].seat, came[1].isBack, seats(), atHost.ends.length]).toStrictEqual([1, true, '1', 1])
      expect(back.isOpen).toBe(true)
      await end(back)
    })

    await it('has the same seat at another door with the same code, when that one keeps it', async () => {
      const before = await group()
      const lost = await before.join()
      const { code, tickets } = before.room
      expect(tickets).toStrictEqual([{ seat: 1, ticket: lost.ticket }])
      const { came, joinWith, room, seats, end } = await group({ code, kept: tickets })
      expect([room.code, seats()]).toStrictEqual([code, '1-'])
      const back = await joinWith(lost.ticket)
      await until(() => came.length === 1)
      expect([came[0].seat, came[0].isBack, seats()]).toStrictEqual([1, true, '1'])
      await before.end(lost)
      await end(back)
    })

    await it('is somebody new with a wrong ticket', async () => {
      const { joinWith, join, vanish, came, seats, end } = await group({ guests: 2 })
      const lost = await join()
      vanish()
      await until(() => seats() === '1-')
      const stranger = await joinWith('0'.repeat(32))
      await until(() => came.length === 2)
      expect([came[1].seat, came[1].isBack, seats()]).toStrictEqual([2, false, '1- 2'])
      expect(stranger.ticket === lost.ticket).toBe(false)
      const back = await joinWith(lost.ticket)
      expect(await problemOf(joinWith('0'.repeat(32)))).toBe('full')
      await end(stranger, back)
    })

    await it('is somebody new after a goodbye, for the ticket ends with it', async () => {
      const { join, joinWith, came, seats, end } = await group()
      const first = await join()
      await first.leave()
      await until(() => seats() === '')
      const again = await joinWith(first.ticket)
      await until(() => came.length === 2)
      expect(came[1].isBack).toBe(false)
      expect(again.ticket === first.ticket).toBe(false)
      await end(again)
    })
  })
}
