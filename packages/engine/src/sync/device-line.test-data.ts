import { until } from '../until.test-data.ts'
import { LINE_BUSY_CODE, NO_ROOM_CODE, OTHER_LEFT_CODE, TOO_MANY_TRIES_CODE } from './close-codes.ts'
import { type DeviceLine, type HostDevicesOptions, hostDevices, joinDevice, type LineMessage } from './device-line.ts'
import { type FakeDataChannel, FakeRTCPeerConnection, wireChannelDelivery } from './in-memory-transport.ts'
import { JoinError, type JoinProblem } from './join-error.ts'
import type { LineSocket, LineSocketFactory } from './relay-line.ts'
import { readHostWord, RELAY_SEATS, type RelayWord } from './relay-protocol.ts'
import type { RTCPeerConnectionFactory } from './types.ts'

type Listener = (event: { data?: unknown; code?: number }) => void
type FakeRoom = { host: FakeRelaySocket; guests: Map<number, FakeRelaySocket>; count: number }

/** The end of a device at the fake relay. */
export interface FakeRelaySocket extends LineSocket {
  /** The relay closes, or the way to it breaks. */
  hangUp(code: number): void
  tell(type: string, event?: { data?: unknown; code?: number }): void
}

/** A relay without a network, that seats and turns away as the real one does (`apps/signalling-server`). */
export function relay() {
  const rooms = new Map<string, FakeRoom>()
  const dialled: string[] = []
  const guests: FakeRelaySocket[] = []
  const state = { isUp: true, hasEnough: false }

  class FakeSocket implements FakeRelaySocket {
    private readonly listeners = new Map<string, Listener[]>()
    private readonly name: string
    private readonly isHost: boolean
    private room: FakeRoom | null = null
    private number = 0
    private isOpen = false

    constructor(url: string) {
      dialled.push(url)
      const { pathname, searchParams } = new URL(url)
      this.name = pathname
      this.isHost = searchParams.get('role') === 'host'
      if (!this.isHost) guests.push(this)
      setTimeout(() => this.arrive(), 0)
    }

    addEventListener(type: string, listener: (event: never) => void): void {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener as Listener])
    }

    tell(type: string, event: { data?: unknown; code?: number } = {}): void {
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
      const room = rooms.get(this.name)
      if (state.hasEnough) this.hangUp(TOO_MANY_TRIES_CODE)
      else if (this.isHost) this.openRoom(room)
      else if (!room) this.hangUp(NO_ROOM_CODE)
      else if (room.guests.size >= RELAY_SEATS) this.hangUp(LINE_BUSY_CODE)
      else this.enter(room)
    }

    private openRoom(taken?: FakeRoom): void {
      if (taken) {
        this.hangUp(1008)
        return
      }
      this.room = { host: this, guests: new Map(), count: 0 }
      rooms.set(this.name, this.room)
    }

    private enter(room: FakeRoom): void {
      this.room = room
      this.number = ++room.count
      room.guests.set(this.number, this)
      this.tellHost({ guest: this.number, event: 'came' })
    }

    private tellHost(word: RelayWord): void {
      const host = this.room?.host
      queueMicrotask(() => host?.tell('message', { data: JSON.stringify(word) }))
    }

    hangUp(code: number): void {
      if (!this.isOpen) return
      this.isOpen = false
      this.leave()
      queueMicrotask(() => this.tell('close', { code }))
    }

    private leave(): void {
      if (!this.room) return
      if (!this.isHost) {
        if (this.room.guests.delete(this.number)) this.tellHost({ guest: this.number, event: 'gone' })
        return
      }
      rooms.delete(this.name)
      for (const guest of [...this.room.guests.values()]) guest.hangUp(OTHER_LEFT_CODE)
    }

    send(data: string): void {
      if (!this.isOpen || !this.room) return
      if (this.isHost) this.sendAsHost(this.room, data)
      else this.tellHost({ guest: this.number, message: JSON.parse(data) })
    }

    private sendAsHost(room: FakeRoom, data: string): void {
      const word = readHostWord(data)
      if (!word || 'type' in word) return
      const guest = room.guests.get(word.guest)
      if ('message' in word) queueMicrotask(() => guest?.tell('message', { data: JSON.stringify(word.message) }))
      else guest?.hangUp(word.close)
    }

    close(code = 1000): void {
      this.hangUp(code)
    }
  }
  return {
    rooms,
    dialled,
    /** Every guest that ever dialled, in that order. */
    guests,
    state,
    socketFactory: FakeSocket as LineSocketFactory,
    /** It goes down, or loses everybody. */
    drop: () => {
      for (const { host } of [...rooms.values()]) host.hangUp(1006)
    },
  }
}

/** Two ends that find each other by the offer, as real ones do. */
export function devices(): {
  rtcFactory: RTCPeerConnectionFactory
  ends: LinkedPeer[]
  onWire: { change: (frame: string) => string }
} {
  const ends: LinkedPeer[] = []
  /** What becomes of each frame on its way. */
  const onWire = { change: (frame: string) => frame }
  class Peer extends LinkedPeer {
    constructor(config?: RTCConfiguration) {
      super(config, ends, onWire)
    }
  }
  return { rtcFactory: Peer as unknown as RTCPeerConnectionFactory, ends, onWire }
}

/** As long as a real one takes at least, so that the handshakes of several run into each other. */
const aMoment = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

export class LinkedPeer extends FakeRTCPeerConnection {
  private readonly id: string
  /** The one that calls is the host's. */
  isHost = false

  constructor(
    config: RTCConfiguration | undefined,
    private readonly ends: LinkedPeer[],
    private readonly onWire: { change: (frame: string) => string },
  ) {
    super(config)
    this.id = String(ends.length)
    ends.push(this)
  }

  override async createOffer(): Promise<RTCSessionDescriptionInit> {
    this.isHost = true
    await aMoment()
    return { type: 'offer', sdp: this.id }
  }

  override async createAnswer(): Promise<RTCSessionDescriptionInit> {
    await aMoment()
    return { type: 'answer', sdp: this.id }
  }

  override async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
    await super.setRemoteDescription(description)
    if (description.type !== 'answer') return
    const other = this.ends[Number(description.sdp)]
    for (const ours of [...this.channels]) {
      const theirs = other.simulateIncomingChannel(ours.label)
      wireChannelDelivery(ours, theirs)
      for (const end of [ours, theirs]) {
        const send = end.send.bind(end)
        end.send = (frame) => send(this.onWire.change(frame))
      }
      closeTogether(ours, theirs)
      ours.open()
      theirs.open()
    }
  }

  /** The device is gone from one moment to the next, or asleep: it says nothing more and hears nothing. */
  fallSilent(): void {
    for (const channel of this.channels) {
      channel.onmessage = null
      channel.send = () => {}
      channel.close = () => {}
    }
  }

  channel(label: string): FakeDataChannel {
    const found = this.channels.find((channel) => channel.label === label)
    if (!found) throw new Error(`no channel ${label}`)
    return found
  }
}

/** The latest guest's. */
export function guestEnd(ends: readonly LinkedPeer[]): LinkedPeer {
  const found = ends.findLast(({ isHost }) => !isHost)
  if (!found) throw new Error('no guest')
  return found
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

export function heard(line: DeviceLine) {
  const sure: LineMessage[] = []
  const fast: LineMessage[] = []
  const ends: string[] = []
  line.events.on('message', (message) => sure.push(message))
  line.events.on('fast-message', (message) => fast.push(message))
  line.events.on('ended', ({ by }) => ends.push(by))
  return { sure, fast, ends }
}

export const problemOf = async (joining: Promise<unknown>): Promise<JoinProblem | null> => {
  try {
    await joining
    return null
  } catch (error) {
    if (error instanceof JoinError) return error.problem
    throw error
  }
}

export async function meet(over: Partial<HostDevicesOptions> = {}) {
  const net = relay()
  const { rtcFactory, ends, onWire } = devices()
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
  return { net, ends, onWire, opts, guests, failed, reachable, room, join: () => joinDevice(room.code, opts) }
}
