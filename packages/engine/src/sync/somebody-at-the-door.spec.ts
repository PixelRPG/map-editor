import { describe, expect, it } from '@gjsify/unit'

import { until } from '../until.test-data.ts'
import { LINE_BUSY_CODE } from './close-codes.ts'
import { type DeviceLine, type HostDevicesOptions, hostDevices, joinDevice, LINE_VERSION } from './device-line.ts'
import { devices, guestEnd, meet, problemOf } from './device-line.test-data.ts'
import { DoorQuestions, type Knock } from './door-questions.ts'
import type { AtTheDoor, OpenDoor } from './doors.ts'
import { makeTransportPair } from './in-memory-transport.ts'
import { JoinError, type JoinProblem } from './join-error.ts'
import { LineEvents } from './line-events.ts'
import type { SignallingTransport } from './types.ts'

/** A host whose person is asked, and writes down what is said to them. */
async function asked(over: Partial<HostDevicesOptions> = {}) {
  const knocks: Array<Knock | null> = []
  const onWire: string[] = []
  const rig = await meet({ guests: 3, name: 'Mia', onKnock: (knock) => knocks.push(knock), ...over })
  rig.onWire.change = (frame) => {
    onWire.push(frame)
    return frame
  }
  const waits: string[] = []
  const join = (name?: string, ticket?: string) =>
    joinDevice(rig.room.code, { ...rig.opts, name, ticket, onWaiting: () => waits.push(name ?? '') })
  const now = async () => {
    await until(() => knocks.at(-1) != null)
    return knocks.at(-1) as Knock
  }
  const words = () => onWire.filter((frame) => !frame.includes('__pulse')).map((frame) => JSON.parse(frame))
  const end = async (...lines: DeviceLine[]) => {
    rig.room.close()
    await Promise.all(lines.map((line) => line.leave()))
  }
  return { ...rig, knocks, waits, join, now, words, end }
}

/** One who knocks at {@link DoorQuestions} itself. */
function visitor(name: string, from?: string) {
  const events = new LineEvents<{ ended: { by: string } }>()
  return { name, from, events, goes: () => events.emit('ended', { by: 'lost' }) }
}

/** A door in this process that knows from where somebody comes. */
function ownDoor() {
  const { rtcFactory } = devices()
  const rooms = new Map<string, AtTheDoor>()
  const open: OpenDoor = async (roomId, on) => {
    rooms.set(roomId, on)
    return { close: () => rooms.delete(roomId) }
  }
  const to = (from: string) => async (roomId: string) => {
    const room = rooms.get(roomId)
    if (!room) throw new Error('nobody listens')
    const { hostTransport, joinerTransport } = makeTransportPair()
    room.onPeerConnected(hostTransport, from)
    return joinerTransport
  }
  return { open, to, rooms, line: { session: 'play' as const, rtcFactory, connectTimeoutMs: 2_000 } }
}

export default async () => {
  await describe('somebody new is at the door', async () => {
    await it('the person is asked, and the guest is in after a Yes', async () => {
      const { join, now, knocks, waits, guests, end } = await asked()
      const joining = join('Fox')
      const knock = await now()
      await until(() => waits.length === 1)
      expect([knock.name, waits, guests.length]).toStrictEqual(['Fox', ['Fox'], 0])
      knock.answer(true)
      const line = await joining
      await until(() => guests.length === 1)
      expect([line.otherName, guests[0].otherName]).toStrictEqual(['Mia', 'Fox'])
      // The question is off the screen.
      expect(knocks.at(-1)).toBeNull()
      await end(line)
    })

    await it('hears `turned-away` after a No, and the next one is asked about', async () => {
      const { join, now, failed, room, end } = await asked()
      const joining = problemOf(join('Fox'))
      ;(await now()).answer(false)
      expect(await joining).toBe('turned-away')
      await until(() => failed.length === 1)
      expect([failed, room.guests.length]).toStrictEqual([['turned-away'], 0])
      const second = join('Ben')
      const knock = await now()
      expect(knock.name).toBe('Ben')
      knock.answer(true)
      await end(await second)
    })

    await it('hears `not-answered` when the person says nothing', async () => {
      const { join, knocks, end } = await asked({ answerMs: 50 })
      expect(await problemOf(join('Fox'))).toBe('not-answered')
      expect(knocks.at(-1)).toBeNull()
      await end()
    })

    await it('nothing but the name, the version and that there is a question crosses before the Yes', async () => {
      const { join, now, words, end } = await asked()
      const joining = join('Fox')
      const knock = await now()
      await until(() => words().length === 2)
      expect(words()).toStrictEqual([
        { kind: '__session/hello', payload: { version: LINE_VERSION, name: 'Fox' } },
        { kind: '__session/wait' },
      ])
      knock.answer(true)
      await end(await joining)
    })

    await it('the name of the host is not said to one who is turned away', async () => {
      const { join, now, words, end } = await asked()
      const joining = problemOf(join('Fox'))
      ;(await now()).answer(false)
      await joining
      expect(JSON.stringify(words())).not.toContain('Mia')
      await end()
    })

    await it('hears the No also when it was lost once and comes a second late', async () => {
      const { join, now, ends, end } = await asked()
      const joining = problemOf(join('Fox'))
      const knock = await now()
      const channel = guestEnd(ends).channel('op')
      const read = channel.onmessage
      channel.onmessage = (event) => setTimeout(() => read?.(event), 1_000)
      knock.answer(false)
      expect(await joining).toBe('turned-away')
      await end()
    })

    await it('shows a name that was made to do harm as a short line', async () => {
      const { join, now, end } = await asked()
      const joining = problemOf(join(`Fox\n\u202e${'x'.repeat(400)}`))
      const knock = await now()
      expect(knock.name).toBe(`Fox ${'x'.repeat(20)}`)
      knock.answer(false)
      await joining
      await end()
    })

    await it('what they send before the Yes is heard by nobody', async () => {
      const heard: string[] = []
      const { join, now, ends, guests, end } = await asked({
        onDevice: (line) => {
          guests.push(line)
          line.events.on('message', ({ kind }) => heard.push(kind))
        },
      })
      const joining = join('Fox')
      const knock = await now()
      const say = (message: object) => guestEnd(ends).channel('op').send(JSON.stringify(message))
      say({ kind: 'early' })
      // Nor does another name take the place of the one that is asked about.
      say({ kind: '__session/hello', payload: { version: LINE_VERSION, name: 'Grandma' } })
      knock.answer(true)
      const line = await joining
      line.send({ kind: 'late' })
      await until(() => heard.length > 0)
      expect([heard, guests[0].otherName]).toStrictEqual([['late'], 'Fox'])
      await end(line)
    })

    await it('takes the question away when the guest goes, and nobody has a seat', async () => {
      const { join, now, ends, knocks, room, end } = await asked()
      const joining = problemOf(join('Fox'))
      const knock = await now()
      guestEnd(ends).channel('op').close()
      expect(await joining).toBe('no-answer')
      await until(() => knocks.at(-1) === null)
      // The person pressed Yes in the same moment.
      knock.answer(true)
      expect(room.guests).toStrictEqual([])
      await end()
    })

    await it('takes the question away when they call it off, and they are not in', async () => {
      const { rig, now, knocks, guests, end } = await asked().then((rig) => ({ rig, ...rig }))
      const calling = new AbortController()
      const joining = problemOf(joinDevice(rig.room.code, { ...rig.opts, name: 'Fox', signal: calling.signal }))
      await now()
      calling.abort()
      await until(() => knocks.at(-1) === null)
      expect([(await joining) !== null, guests.length]).toStrictEqual([true, 0])
      // Too late to be asked at all.
      const never = await problemOf(joinDevice(rig.room.code, { ...rig.opts, signal: calling.signal }))
      expect([never, knocks.length]).toStrictEqual(['failed', 2])
      await end()
    })

    await it('keeps no seat for one who goes in the moment of the Yes', async () => {
      const { join, now, ends, failed, room, end } = await asked()
      const joining = problemOf(join('Fox'))
      const knock = await now()
      knock.answer(true)
      ends
        .findLast(({ isHost }) => isHost)
        ?.channel('op')
        .close()
      expect(await joining).not.toBeNull()
      await until(() => failed.length === 1)
      expect(room.guests).toStrictEqual([])
      await end()
    })

    await it('asks nobody about one who comes back with the ticket', async () => {
      const { join, now, knocks, ends, guests, net, room, end } = await asked()
      const joining = join('Fox')
      ;(await now()).answer(true)
      const first = await joining
      const before = knocks.length
      guestEnd(ends).fallSilent()
      net.guests.at(-1)?.hangUp(1006)
      await until(() => room.guests[0]?.isHere === false)
      const again = await join('Fox', first.ticket ?? '')
      await until(() => guests.length === 2)
      expect([knocks.length, room.guests.length]).toStrictEqual([before, 1])
      await end(again)
    })

    await it('asks nobody about one who comes back by themselves and is too late', async () => {
      const host = await asked()
      const back = (ticket?: string) =>
        problemOf(joinDevice(host.room.code, { ...host.opts, name: 'Ben', ticket, onlyBack: true }))
      expect([await back('made up'), await back()]).toStrictEqual(['too-late', 'too-late'])
      expect([host.knocks, host.room.guests]).toStrictEqual([[], []])
      await host.end()
    })

    await it('lets them in who come back by themselves in time, also after a line they dropped', async () => {
      const host = await asked()
      const joining = host.join('Ben')
      ;(await host.now()).answer(true)
      const line = await joining
      line.drop()
      await until(() => host.room.guests[0]?.isHere === false)
      const again = await joinDevice(host.room.code, { ...host.opts, ticket: line.ticket ?? '', onlyBack: true })
      expect(host.room.guests).toStrictEqual([{ seat: 1, isHere: true }])
      await host.end(again)
    })

    await it('asks about one with a ticket that was made up', async () => {
      const { join, now, end } = await asked()
      const joining = problemOf(join('Fox', 'f'.repeat(32)))
      ;(await now()).answer(false)
      expect(await joining).toBe('turned-away')
      await end()
    })

    await it('asks nobody when there is no room anyway', async () => {
      const { join, now, knocks, end } = await asked({ guests: 1 })
      const joining = join('Fox')
      ;(await now()).answer(true)
      const first = await joining
      const before = knocks.length
      expect(await problemOf(join('Ben'))).toBe('full')
      expect(knocks.length).toBe(before)
      await end(first)
    })

    await it('everybody who waits hears No when the door is closed', async () => {
      const { join, now, room } = await asked()
      const joining = Promise.all([problemOf(join('Fox')), problemOf(join('Ben'))])
      await now()
      room.close()
      for (const problem of await joining) expect(['turned-away', 'not-found']).toContain(problem)
    })
  })

  await describe('many questions', async () => {
    await it('hears `is-building` while the person works on the game, and is asked about when they play again', async () => {
      const { join, now, knocks, waits, room, end } = await asked()
      room.rest(true)
      const error = await join('Fox').catch((why: unknown) => why)
      expect(error instanceof JoinError && [error.problem, error.by]).toStrictEqual(['is-building', 'Mia'])
      expect([knocks, waits]).toStrictEqual([[], []])
      room.rest(false)
      const joining = join('Fox')
      ;(await now()).answer(true)
      await end(await joining)
    })

    await it('hears the same when the person goes back to building with the question open', async () => {
      const { join, now, knocks, room, end } = await asked()
      const joining = [problemOf(join('Fox')), problemOf(join('Ben'))]
      await now()
      room.rest(true)
      expect(await Promise.all(joining)).toStrictEqual(['is-building', 'is-building'])
      expect(knocks.at(-1)).toBeNull()
      await end()
    })

    await it('comes back with the ticket also while the person builds, and nobody else does', async () => {
      const { join, now, guests, room, opts, end } = await asked()
      const joining = join('Fox')
      ;(await now()).answer(true)
      const line = await joining
      await until(() => guests.length === 1)
      room.rest(true)
      line.drop()
      await until(() => room.guests.every(({ isHere }) => !isHere))
      const madeUp = joinDevice(room.code, { ...opts, name: 'Owl', ticket: 'x', onlyBack: true })
      expect(await problemOf(madeUp)).toBe('too-late')
      const back = await join('Fox', line.ticket ?? '')
      await until(() => guests.length === 2)
      expect(room.guests).toStrictEqual([{ seat: 1, isHere: true }])
      await end(back)
    })

    await it('come one after the other, and no more than a few wait', async () => {
      const said: Array<string | null> = []
      let now: Knock | null = null
      const questions = new DoorQuestions((knock) => {
        now = knock
        if (knock) said.push(knock.name)
      })
      const answers = ['a', 'b', 'c', 'd', 'e'].map((name) => questions.mayComeIn(visitor(name)))
      expect(said).toStrictEqual(['a'])
      expect(await answers[4]).toBe('no')
      for (let i = 0; i < 4; i++) (now as Knock | null)?.answer(i % 2 === 0)
      expect(await Promise.all(answers)).toStrictEqual(['yes', 'no', 'yes', 'no', 'no'])
      expect([said, now]).toStrictEqual([['a', 'b', 'c', 'd'], null])
    })

    await it('one that waits and goes is never asked about', async () => {
      const said: Array<string | null> = []
      const questions = new DoorQuestions((knock) => knock && said.push(knock.name))
      const [a, b] = [visitor('a'), visitor('b')]
      const answers = [questions.mayComeIn(a), questions.mayComeIn(b)]
      b.goes()
      a.goes()
      expect(await Promise.all(answers)).toStrictEqual(['no', 'no'])
      expect(said).toStrictEqual(['a'])
    })

    await it('nobody answers: that is no No, and is not held against them', async () => {
      const questions = new DoorQuestions(() => {}, 1)
      for (let i = 0; i < 4; i++) expect(await questions.mayComeIn(visitor('a', '10.0.0.2'))).toBe('silent')
      let asks = 0
      const later = new DoorQuestions(() => asks++, 1)
      for (let i = 0; i < 4; i++) await later.mayComeIn(visitor('a', '10.0.0.2'))
      // Asked and taken away again, each time.
      expect(asks).toBe(8)
    })

    await it('after three times No a device is not asked about again, another one is', async () => {
      const said: Array<string | null> = []
      const questions = new DoorQuestions((knock) => {
        if (knock) said.push(knock.name)
        // Pressed twice, it is one No all the same.
        knock?.answer(false)
        knock?.answer(false)
      })
      // Another name does not help.
      for (const name of ['a', 'b', 'c', 'd', 'e']) await questions.mayComeIn(visitor(name, '10.0.0.2'))
      await questions.mayComeIn(visitor('Ben', '10.0.0.3'))
      expect(said).toStrictEqual(['a', 'b', 'c', 'Ben'])
    })

    await it('a Yes forgets the times before', async () => {
      const answers = [false, false, true, false, false, true]
      const questions = new DoorQuestions((knock) => knock?.answer(answers.shift() ?? false))
      const came: string[] = []
      for (let i = 0; i < 6; i++) came.push(await questions.mayComeIn(visitor('a', '10.0.0.2')))
      expect(came).toStrictEqual(['no', 'no', 'yes', 'no', 'no', 'yes'])
    })

    await it('a device that knocks and runs is not asked about for ever', async () => {
      let asks = 0
      const questions = new DoorQuestions((knock) => {
        if (knock) asks++
      })
      for (let i = 0; i < 30; i++) {
        const one = visitor('a', '10.0.0.2')
        const answer = questions.mayComeIn(one)
        one.goes()
        await answer
      }
      expect(asks).toBe(10)
    })
  })

  await describe('a door of another kind than the relay', async () => {
    await it('leads to the same line', async () => {
      const door = ownDoor()
      const guests: DeviceLine[] = []
      const room = await hostDevices({ ...door.line, door: door.open, onDevice: (line) => guests.push(line) })
      const line = await joinDevice(` ${room.code.toUpperCase()} `, { ...door.line, door: door.to('10.0.0.2') })
      await until(() => guests.length === 1)
      const heard: string[] = []
      guests[0].events.on('message', ({ kind }) => heard.push(kind))
      line.send({ kind: 'hello there' })
      await until(() => heard.length === 1)
      expect(heard).toStrictEqual(['hello there'])
      room.close()
      expect(door.rooms.size).toBe(0)
      // Who is in stays.
      expect(line.isOpen).toBe(true)
      await line.leave()
    })

    await it('says what is wrong with it, or that nobody is there', async () => {
      const door = ownDoor()
      const host = (error: Error) =>
        problemOf(hostDevices({ ...door.line, door: () => Promise.reject(error), onDevice: () => {} }))
      expect(await host(new Error('no port'))).toBe('failed')
      expect(await host(new JoinError('busy'))).toBe('busy')
      expect(await problemOf(joinDevice('abc', { ...door.line, door: door.to('10.0.0.2') }))).toBe('not-found')
    })

    await it('is taken off the lists while the person builds, and stands there again after it', async () => {
      const door = ownDoor()
      const rests: boolean[] = []
      const open: typeof door.open = async (...to) => ({ ...(await door.open(...to)), rest: (is) => rests.push(is) })
      const room = await hostDevices({ ...door.line, door: open, onDevice: () => {} })
      room.rest(true)
      room.rest(false)
      expect(rests).toStrictEqual([true, false])
      room.close()
    })

    await it('lets only a few of one device try at the same time', async () => {
      const door = ownDoor()
      const failed: JoinProblem[] = []
      const room = await hostDevices({
        ...door.line,
        connectTimeoutMs: 40,
        door: door.open,
        onDevice: () => {},
        onFailed: ({ problem }) => failed.push(problem),
      })
      const on = door.rooms.get(room.code)
      const codes: Array<number | undefined> = []
      const silent = (): SignallingTransport => ({
        send: () => {},
        onMessage: () => {},
        close: (code) => codes.push(code),
      })
      const turnedAway = () => codes.filter((code) => code === LINE_BUSY_CODE).length
      for (let i = 0; i < 5; i++) on?.onPeerConnected(silent(), '10.0.0.2')
      expect(turnedAway()).toBe(2)
      for (let i = 0; i < 12; i++) on?.onPeerConnected(silent(), `10.0.1.${i}`)
      expect(turnedAway()).toBe(9)
      // Those who said nothing are gone, and there is room again.
      await until(() => failed.length === 8)
      on?.onPeerConnected(silent(), '10.0.0.2')
      expect(turnedAway()).toBe(9)
      await until(() => failed.length === 9)
      room.close()
    })
  })
}
