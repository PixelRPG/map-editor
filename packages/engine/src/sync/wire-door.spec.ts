import { describe, expect, it } from '@gjsify/unit'

import { until } from '../until.test-data.ts'
import { NO_ROOM_CODE, TOO_MANY_TRIES_CODE } from './close-codes.ts'
import { type DeviceLine, type HostDevicesOptions, hostDevices, joinDevice } from './device-line.ts'
import { heard, problemOf } from './device-line.test-data.ts'
import type { Knock } from './door-questions.ts'
import type { LineSocketFactory } from './relay-line.ts'
import type { TextWire } from './text-wire.ts'
import { doorOverSocket, WireDoor } from './wire-door.ts'
import { wirePair } from './wire-pair.fixture.ts'

type Pair = ReturnType<typeof wirePair>

/** Neither side has WebRTC, or says so: nothing here may ask for it. */
async function meet(over: Partial<HostDevicesOptions> = {}) {
  const clock = { now: 1_000_000 }
  const door = new WireDoor(() => clock.now, 30)
  const guests: Array<{ line: DeviceLine; seat: number; isBack: boolean }> = []
  const pairs: Pair[] = []
  const room = await hostDevices({
    session: 'play',
    door: door.open,
    connectTimeoutMs: 2_000,
    code: 'abcd2345',
    onDevice: (line, guest) => guests.push({ line, ...guest }),
    ...over,
  } as HostDevicesOptions)
  /** What `doorOverSocket` does with a real one. */
  const way = (from: string) =>
    Object.assign(
      async (roomId: string): Promise<TextWire> => {
        const pair = wirePair()
        pairs.push(pair)
        door.came(pair.host, from)
        pair.guest.send(`k${roomId}`)
        return pair.guest
      },
      { isWholeLine: true as const },
    )
  const join = (more: { code?: string; from?: string; ticket?: string; name?: string } = {}) => {
    const { code = room.code, from = '10.0.0.2', ...rest } = more
    return joinDevice(code, { session: 'play', connectTimeoutMs: 2_000, door: way(from), ...rest })
  }
  return { clock, door, room, guests, pairs, join }
}

/** The code a socket was closed with that said `text`. */
async function answerTo(door: WireDoor, text: string | null, from = '10.0.0.2'): Promise<number | null> {
  const { host, guest } = wirePair()
  const codes: number[] = []
  guest.onCut((code) => codes.push(code))
  door.came(host, from)
  if (text !== null) guest.send(text)
  await until(() => codes.length > 0)
  return codes[0]
}

/** A socket of a browser that opens at once and keeps what is said to it. */
function socketThatOpens() {
  const socket = { readyState: 1, said: [] as string[] }
  const Socket = class {
    get readyState() {
      return socket.readyState
    }
    send(text: string) {
      socket.said.push(text)
    }
    close() {}
    addEventListener(type: string, hears: () => void) {
      if (type === 'open') queueMicrotask(hears)
    }
  }
  return { socket, factory: Socket as unknown as LineSocketFactory }
}

export default async () => {
  await describe('the door for the pages of an app', async () => {
    await it('lets in whoever has the code, and carries both kinds of messages both ways', async () => {
      const { room, join, guests } = await meet()
      const guest = await join({ code: ' ABCD2345 ' })
      await until(() => guests.length === 1)
      const [atHost, atGuest] = [heard(guests[0].line), heard(guest)]
      guest.send({ kind: 'input', payload: 1 })
      guests[0].line.send({ kind: 'state', payload: 2 })
      guest.sendFast({ kind: 'cursor' })
      guests[0].line.sendFast({ kind: 'where' })
      await until(() => atHost.sure.length + atHost.fast.length + atGuest.sure.length + atGuest.fast.length === 4)
      expect([...atHost.sure, ...atGuest.sure]).toStrictEqual([
        { kind: 'input', payload: 1 },
        { kind: 'state', payload: 2 },
      ])
      expect([...atHost.fast, ...atGuest.fast].map(({ kind }) => kind)).toStrictEqual(['cursor', 'where'])
      await guest.leave()
      await until(() => atHost.ends.length === 1)
      expect([atHost.ends, atGuest.ends]).toStrictEqual([['peer'], ['me']])
      room.close()
    })

    await it('hears what a page says at once, before anybody at the host has the line', async () => {
      const heardAtHost: string[][] = [[], []]
      const { room, join, guests, pairs } = await meet({
        onDevice: ({ events }) => {
          for (const all of heardAtHost) events.on('message', ({ kind }) => all.push(kind))
        },
      })
      const coming = join()
      const [{ guest, host }] = pairs
      const hears = guest.frame.bind(guest)
      guest.frame = (text) => {
        hears(text)
        // In the same breath as the host's hello arrives.
        if (text.includes('__session/hello')) for (const kind of ['first', 'second']) host.frame(`s{"kind":"${kind}"}`)
      }
      const line = await coming
      line.send({ kind: 'third' })
      await until(() => heardAtHost[1].includes('third'))
      expect(heardAtHost).toStrictEqual([
        ['first', 'second', 'third'],
        ['first', 'second', 'third'],
      ])
      expect(guests.length).toBe(0)
      room.close()
    })

    await it('hears it before the goodbye when a page is gone again at once', async () => {
      const heardAtHost: string[] = []
      const { room, join, pairs } = await meet({
        onDevice: ({ events }) => {
          events.on('message', ({ kind }) => heardAtHost.push(kind))
          events.on('ended', ({ by }) => heardAtHost.push(`ended by ${by}`))
          pairs[0].host.frame('s{"kind":"only word"}')
          pairs[0].host.frame('bended')
        },
      })
      await join()
      await until(() => heardAtHost.length === 2)
      expect(heardAtHost.join()).toBe('only word,ended by peer')
      room.close()
    })

    await it('asks the person there, with the name the page says', async () => {
      const knocks: Array<Knock | null> = []
      const { room, join, guests } = await meet({ onKnock: (knock) => knocks.push(knock) })
      const coming = join({ name: 'Mia' })
      await until(() => knocks.length === 1)
      expect([knocks[0]?.name, guests.length]).toStrictEqual(['Mia', 0])
      knocks[0]?.answer(false)
      expect(await problemOf(coming)).toBe('turned-away')
      room.close()
    })

    await it('brings somebody back to their seat when the socket broke', async () => {
      const { room, join, guests, pairs } = await meet()
      const first = await join()
      await until(() => guests.length === 1)
      const [atHost, atGuest] = [heard(guests[0].line), heard(first)]
      pairs[0].tear()
      await until(() => atHost.ends.length + atGuest.ends.length === 2)
      expect([atHost.ends, atGuest.ends]).toStrictEqual([['lost'], ['lost']])
      const again = await join({ ticket: first.ticket ?? '' })
      await until(() => guests.length === 2)
      expect([guests[1].seat, guests[1].isBack]).toStrictEqual([guests[0].seat, true])
      room.close()
      await again.leave()
    })

    await it('says nothing more to a socket that goes shut, before its end is told', async () => {
      const { socket, factory } = socketThatOpens()
      const wire = (await doorOverSocket('ws://192.0.2.1/line', factory)('abcd2345')) as TextWire
      wire.send('one')
      socket.readyState = 2
      wire.send('two')
      expect(socket.said).toStrictEqual(['kabcd2345', 'one'])
    })

    await it('says that nobody more fits in', async () => {
      const { room, join } = await meet()
      const first = await join()
      expect(await problemOf(join())).toBe('full')
      room.close()
      await first.leave()
    })
  })

  await describe('who does not get through that door', async () => {
    await it('a wrong code, and no code at all', async () => {
      const { room, door, join, guests } = await meet()
      expect(await problemOf(join({ code: 'abcd2346' }))).toBe('not-found')
      for (const text of ['', 'abcd2345', 'k', 'kabcd2345 ', 's{"kind":"__session/hello","payload":{"version":2}}'])
        expect(await answerTo(door, text)).toBe(NO_ROOM_CODE)
      expect(guests).toHaveLength(0)
      room.close()
    })

    await it('somebody who tries one code after the other, however right the last one is', async () => {
      const { room, door, clock, join } = await meet()
      for (let i = 0; i < 10; i++) expect(await answerTo(door, `kwrong${i}`)).toBe(NO_ROOM_CODE)
      expect(await problemOf(join())).toBe('too-many-tries')
      // Another device has nothing to do with it.
      const other = await join({ from: '10.0.0.3' })
      await other.leave()
      clock.now += 61_000
      const guest = await join()
      room.close()
      await guest.leave()
    })

    await it('tells who is there to whoever has the code, and asks nobody about them', async () => {
      const { room, door, guests } = await meet()
      const heardBy = async (text: string, from?: string) => {
        const { host, guest } = wirePair()
        const words: string[] = []
        const ends: number[] = []
        guest.onText((word) => words.push(word))
        guest.onCut((code) => ends.push(code))
        door.came(host, from ?? '10.0.0.2')
        guest.send(text)
        await until(() => ends.length > 0)
        return [...words, ends[0]]
      }
      expect(await heardBy('aabcd2345')).toStrictEqual([1000])
      door.sign = () => ({ who: 'Mia', game: 'Harvest' })
      expect(await heardBy('aabcd2345')).toStrictEqual(['{"who":"Mia","game":"Harvest"}', 1000])
      expect(guests).toHaveLength(0)
      // A wrong code is one, whatever it is said for.
      for (let i = 0; i < 5; i++) {
        expect(await heardBy(`awrong${i}`)).toStrictEqual([NO_ROOM_CODE])
        expect(await heardBy(`kwrong${i}`)).toStrictEqual([NO_ROOM_CODE])
      }
      expect(await heardBy('aabcd2345')).toStrictEqual([TOO_MANY_TRIES_CODE])
      expect(await heardBy('aabcd2345', '10.0.0.3')).toHaveLength(2)
      room.close()
      expect(await heardBy('aabcd2345', '10.0.0.4')).toStrictEqual([NO_ROOM_CODE])
    })

    await it('somebody who stands there without a word, and more than a few of them', async () => {
      const { room, door } = await meet()
      const silent = [1, 2, 3, 4].map(() => answerTo(door, null))
      expect(await answerTo(door, 'kabcd2345')).toBe(TOO_MANY_TRIES_CODE)
      expect(await Promise.all(silent)).toStrictEqual([NO_ROOM_CODE, NO_ROOM_CODE, NO_ROOM_CODE, NO_ROOM_CODE])
      room.close()
    })

    await it('anybody at all where no room is open, and at once', async () => {
      // Longer than this waits for anything: nobody is listened to first.
      expect(await answerTo(new WireDoor(Date.now, 60_000), null)).toBe(NO_ROOM_CODE)
    })

    await it('the right code, once the room is closed', async () => {
      const { room, door } = await meet()
      room.close()
      expect(await answerTo(door, 'kabcd2345')).toBe(NO_ROOM_CODE)
    })
  })
}
