import { describe, expect, it } from '@gjsify/unit'

import { until } from '../until.test-data.ts'
import { type DeviceLine, type HostDevicesOptions, hostDevices, joinDevice, type LineMessage } from './device-line.ts'
import { type FakeDataChannel, FakeRTCPeerConnection, wireChannelDelivery } from './in-memory-transport.ts'
import { JoinError, type JoinProblem } from './join-error.ts'
import type { LineSocket, LineSocketFactory } from './relay-line.ts'
import { LINE_BUSY_CODE, NO_ROOM_CODE, OTHER_LEFT_CODE, TOO_MANY_TRIES_CODE } from './close-codes.ts'
import { CHANNEL_AWARENESS, CHANNEL_OP, type RTCPeerConnectionFactory } from './types.ts'

type Listener = (event: { data?: unknown; code?: number }) => void

/** A relay without a network, that seats and turns away as the real one does (`apps/signalling-server`). */
function relay() {
  const rooms = new Map<string, { host?: FakeSocket; joiner?: FakeSocket }>()
  const dialled: string[] = []
  const state = { isUp: true, hasEnough: false }

  class FakeSocket implements LineSocket {
    private readonly listeners = new Map<string, Listener[]>()
    private readonly room: string
    private readonly role: 'host' | 'joiner'
    private isOpen = false

    constructor(url: string) {
      dialled.push(url)
      const { pathname, searchParams } = new URL(url)
      this.room = pathname
      this.role = searchParams.get('role') as 'host' | 'joiner'
      setTimeout(() => this.arrive(), 0)
    }

    addEventListener(type: string, listener: (event: never) => void): void {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener as Listener])
    }

    private tell(type: string, event: { data?: unknown; code?: number } = {}): void {
      for (const listener of this.listeners.get(type) ?? []) listener(event)
    }

    private arrive(): void {
      if (!state.isUp) {
        this.tell('error')
        this.tell('close', { code: 1006 })
        return
      }
      this.isOpen = true
      this.tell('open')
      const room = rooms.get(this.room)
      if (state.hasEnough) this.hangUp(TOO_MANY_TRIES_CODE)
      else if (this.role === 'joiner' && !room) this.hangUp(NO_ROOM_CODE)
      else if (room?.[this.role]) this.hangUp(this.role === 'host' ? 1008 : LINE_BUSY_CODE)
      else rooms.set(this.room, { ...room, [this.role]: this })
    }

    /** The end of the relay closes. */
    hangUp(code: number): void {
      if (!this.isOpen) return
      this.isOpen = false
      this.leave()
      queueMicrotask(() => this.tell('close', { code }))
    }

    private leave(): void {
      const room = rooms.get(this.room)
      if (room?.[this.role] !== this) return
      const other = room[this.role === 'host' ? 'joiner' : 'host']
      rooms.delete(this.room)
      other?.hangUp(OTHER_LEFT_CODE)
    }

    send(data: string): void {
      const room = rooms.get(this.room)
      if (!this.isOpen || room?.[this.role] !== this) return
      const other = room[this.role === 'host' ? 'joiner' : 'host']
      queueMicrotask(() => other?.tell('message', { data }))
    }

    close(code = 1000): void {
      this.hangUp(code)
    }
  }
  const all = () => [...rooms.values()].flatMap(({ host, joiner }) => [host, joiner])
  return {
    rooms,
    dialled,
    state,
    socketFactory: FakeSocket as LineSocketFactory,
    /** It goes down, or loses everybody. */
    drop: () => {
      for (const socket of all()) socket?.hangUp(1006)
    },
  }
}

/** Two ends that find each other by the offer, as real ones do. */
function devices(): { rtcFactory: RTCPeerConnectionFactory; ends: LinkedPeer[] } {
  const ends: LinkedPeer[] = []
  class Peer extends LinkedPeer {
    constructor(config?: RTCConfiguration) {
      super(config, ends)
    }
  }
  return { rtcFactory: Peer as unknown as RTCPeerConnectionFactory, ends }
}

class LinkedPeer extends FakeRTCPeerConnection {
  private readonly id: string

  constructor(
    config: RTCConfiguration | undefined,
    private readonly ends: LinkedPeer[],
  ) {
    super(config)
    this.id = String(ends.length)
    ends.push(this)
  }

  override async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: this.id }
  }

  override async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: this.id }
  }

  override async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
    await super.setRemoteDescription(description)
    if (description.type !== 'answer') return
    const other = this.ends[Number(description.sdp)]
    for (const ours of [...this.channels]) {
      const theirs = other.simulateIncomingChannel(ours.label)
      wireChannelDelivery(ours, theirs)
      closeTogether(ours, theirs)
      ours.open()
      theirs.open()
    }
  }

  channel(label: string): FakeDataChannel {
    const found = this.channels.find((channel) => channel.label === label)
    if (!found) throw new Error(`no channel ${label}`)
    return found
  }
}

function closeTogether(...ends: [FakeDataChannel, FakeDataChannel]): void {
  for (const [end, other] of [ends, [...ends].reverse()]) {
    const close = end.close.bind(end)
    end.close = () => {
      if (end.readyState === 'closed') return
      close()
      queueMicrotask(() => other.close())
    }
  }
}

function heard(line: DeviceLine) {
  const sure: LineMessage[] = []
  const fast: LineMessage[] = []
  const ends: string[] = []
  line.events.on('message', (message) => sure.push(message))
  line.events.on('fast-message', (message) => fast.push(message))
  line.events.on('ended', ({ by }) => ends.push(by))
  return { sure, fast, ends }
}

const problemOf = async (joining: Promise<unknown>): Promise<JoinProblem | null> => {
  try {
    await joining
    return null
  } catch (error) {
    if (error instanceof JoinError) return error.problem
    throw error
  }
}

async function meet(over: Partial<HostDevicesOptions> = {}) {
  const net = relay()
  const { rtcFactory, ends } = devices()
  const opts = {
    relayUrl: 'ws://relay.test/',
    session: 'play' as const,
    socketFactory: net.socketFactory,
    rtcFactory,
    connectTimeoutMs: 2_000,
  }
  const guests: DeviceLine[] = []
  const failed: JoinProblem[] = []
  const reachable: boolean[] = []
  const room = await hostDevices({
    ...opts,
    onDevice: (line) => guests.push(line),
    onFailed: ({ problem }) => failed.push(problem),
    onReachable: (is) => reachable.push(is),
    ...over,
  })
  await until(() => net.rooms.size === 1)
  return { net, ends, opts, guests, failed, reachable, room, join: () => joinDevice(room.code, opts) }
}

export default async () => {
  await describe('the line between two devices', async () => {
    await it('is found by the code, and carries messages both ways over both channels', async () => {
      const { room, join, guests } = await meet()
      const guest = await join()
      await until(() => guests.length === 1)
      const [host] = guests
      const [atHost, atGuest] = [heard(host), heard(guest)]

      guest.send({ kind: 'input', payload: { x: 1 } })
      host.send({ kind: 'state', payload: [1, 2] })
      guest.sendFast({ kind: 'cursor' })
      host.sendFast({ kind: 'where', payload: 3 })
      await until(() => atHost.sure.length + atHost.fast.length + atGuest.sure.length + atGuest.fast.length === 4)

      expect(atHost.sure).toStrictEqual([{ kind: 'input', payload: { x: 1 } }])
      expect(atGuest.sure).toStrictEqual([{ kind: 'state', payload: [1, 2] }])
      expect(atHost.fast).toStrictEqual([{ kind: 'cursor', payload: undefined }])
      expect(atGuest.fast).toStrictEqual([{ kind: 'where', payload: 3 }])
      room.close()
      await guest.leave()
    })

    await it('takes a code as a person types it', async () => {
      const { net, room, opts } = await meet({ code: 'abcd2345' })
      const guest = await joinDevice(' Abcd2345 ', opts)
      expect(net.dialled.at(-1)).toBe('ws://relay.test/room/abcd2345?role=joiner')
      room.close()
      await guest.leave()
    })

    await it('brings the goodbye after everything that was said before it', async () => {
      const { room, join, guests } = await meet()
      const guest = await join()
      await until(() => guests.length === 1)
      const [atHost, atGuest] = [heard(guests[0]), heard(guest)]
      guest.send({ kind: 'last' })
      await guest.leave()
      await until(() => atHost.ends.length === 1)
      expect([atHost.sure.map(({ kind }) => kind), atHost.ends, atGuest.ends]).toStrictEqual([
        ['last'],
        ['peer'],
        ['me'],
      ])
      guest.send({ kind: 'too late' })
      expect(guest.isOpen).toBe(false)
      room.close()
    })

    await it('tells a line that broke from a goodbye', async () => {
      const { ends, room, join, guests } = await meet()
      await join()
      await until(() => guests.length === 1)
      const atHost = heard(guests[0])
      ends[1].channel(CHANNEL_OP).close()
      await until(() => atHost.ends.length === 1)
      expect(atHost.ends).toStrictEqual(['lost'])
      room.close()
    })

    await it('opens the room for the next one when a line is over', async () => {
      const { net, room, join, guests } = await meet()
      await (await join()).leave()
      await until(() => net.rooms.size === 1)
      const second = await join()
      await until(() => guests.length === 2)
      expect(second.isOpen).toBe(true)
      room.close()
      await second.leave()
      expect(net.rooms.size).toBe(0)
    })

    await it('opens the room again when the relay loses it, and says so when it stays away', async () => {
      const { net, reachable, room, join } = await meet()
      net.state.isUp = false
      net.drop()
      await until(() => reachable.length === 1)
      net.state.isUp = true
      await until(() => reachable.length === 2)
      expect(reachable).toStrictEqual([false, true])
      const guest = await join()
      room.close()
      await guest.leave()
    })
  })

  await describe('why a line did not come about', async () => {
    await it('there is no such room', async () => {
      const { room, opts } = await meet()
      expect(await problemOf(joinDevice('nobody22', opts))).toBe('not-found')
      room.close()
    })

    await it('the room is full', async () => {
      const { room, join } = await meet()
      const first = await join()
      expect(await problemOf(join())).toBe('full')
      expect(first.isOpen).toBe(true)
      room.close()
      await first.leave()
    })

    await it('the relay cannot be reached, for a guest and for a host', async () => {
      const { net, room, opts, join } = await meet()
      room.close()
      net.state.isUp = false
      expect(await problemOf(join())).toBe('no-relay')
      expect(await problemOf(hostDevices({ ...opts, onDevice: () => {} }))).toBe('no-relay')
    })

    await it('this browser knows no such lines, and the relay is not asked', async () => {
      const { net, room, opts } = await meet()
      const without = { ...opts, rtcFactory: undefined }
      const asked = net.dialled.length
      const scope = globalThis as { RTCPeerConnection?: unknown }
      const own = scope.RTCPeerConnection
      scope.RTCPeerConnection = undefined
      try {
        expect(await problemOf(joinDevice(room.code, without))).toBe('unsupported')
        expect(await problemOf(hostDevices({ ...without, onDevice: () => {} }))).toBe('unsupported')
      } finally {
        scope.RTCPeerConnection = own
      }
      expect(net.dialled).toHaveLength(asked)
      room.close()
    })

    await it('the relay has enough of us', async () => {
      const { net, room, join } = await meet()
      net.state.hasEnough = true
      expect(await problemOf(join())).toBe('too-many-tries')
      room.close()
    })

    await it('the host does not answer', async () => {
      const { net, opts } = await meet()
      // A room whose host has hung itself up over something else.
      new net.socketFactory('ws://relay.test/room/deaf2222?role=host')
      await until(() => net.rooms.size === 2)
      expect(await problemOf(joinDevice('deaf2222', { ...opts, connectTimeoutMs: 50 }))).toBe('no-answer')
    })

    await it('one builds and the other plays, whichever of them it is', async () => {
      const plays = await meet()
      expect(await problemOf(joinDevice(plays.room.code, { ...plays.opts, session: 'edit' }))).toBe('other-kind')
      await until(() => plays.failed.length === 1)
      const edits = await meet({ session: 'edit' })
      expect(await problemOf(edits.join())).toBe('other-kind')
      await until(() => edits.failed.length === 1)
      expect([plays.failed, edits.failed]).toStrictEqual([['other-kind'], ['other-kind']])
      plays.room.close()
      edits.room.close()
    })
  })

  await describe('what comes over the line is not trusted', async () => {
    const linked = async () => {
      const rig = await meet()
      const guest = await rig.join()
      await until(() => rig.guests.length === 1)
      return { ...rig, guest, atHost: heard(rig.guests[0]), hostEnd: rig.ends[0] }
    }

    await it('passes over what is no message, and what claims to be of the line', async () => {
      const { hostEnd, atHost, room, guest } = await linked()
      const channel = hostEnd.channel(CHANNEL_OP)
      for (const junk of ['{', null, 7, [], {}, { kind: 5 }, { kind: '' }, { kind: 'x'.repeat(65) }, { kind: '__own' }])
        channel.deliver(junk)
      hostEnd.channel(CHANNEL_AWARENESS).deliver({ kind: '__session/end' })
      channel.deliver({ kind: 'fine' })
      expect(atHost.sure).toStrictEqual([{ kind: 'fine', payload: undefined }])
      expect([atHost.fast.length, atHost.ends.length]).toStrictEqual([0, 0])
      room.close()
      await guest.leave()
    })

    await it('ends a line that says too much at once', async () => {
      const { hostEnd, atHost, room } = await linked()
      for (let i = 0; i < 2_000 && atHost.ends.length === 0; i++) hostEnd.channel(CHANNEL_OP).deliver({ kind: 'again' })
      expect(atHost.ends).toStrictEqual(['too-much'])
      expect(atHost.sure.length < 1_000).toBe(true)
      room.close()
    })

    await it('drops what is too much on the fast channel, and the line goes on', async () => {
      const { hostEnd, atHost, room, guest } = await linked()
      for (let i = 0; i < 2_000; i++) hostEnd.channel(CHANNEL_AWARENESS).deliver({ kind: 'again' })
      expect(atHost.fast.length < 1_000).toBe(true)
      expect(atHost.ends).toHaveLength(0)
      room.close()
      await guest.leave()
    })

    await it('refuses a word of our own that would be lost', async () => {
      const { guest, room } = await linked()
      expect(() => guest.send({ kind: '__session/end' })).toThrow()
      expect(() => guest.sendFast({ kind: 'big', payload: 'x'.repeat(20_000) })).toThrow()
      room.close()
      await guest.leave()
    })

    await it('sends nothing fast while the last ones still wait', async () => {
      const { ends, guest, atHost, room } = await linked()
      ends[1].channel(CHANNEL_AWARENESS).bufferedAmount = 100_000
      guest.sendFast({ kind: 'late' })
      ends[1].channel(CHANNEL_AWARENESS).bufferedAmount = 0
      guest.sendFast({ kind: 'now' })
      await until(() => atHost.fast.length > 0)
      expect(atHost.fast.map(({ kind }) => kind)).toStrictEqual(['now'])
      room.close()
      await guest.leave()
    })
  })
}
