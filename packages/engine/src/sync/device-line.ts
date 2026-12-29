import { type Admission, type GuestSeat, GuestSeats } from './guest-seats.ts'
import type { InboundLimits } from './inbound-limit.ts'
import { type EndedBy, endedByOf, JoinError, type JoinProblem, joinProblemOf } from './join-error.ts'
import { LineEvents } from './line-events.ts'
import { connectPeer } from './peer-connect.ts'
import { PeerSession } from './peer-session.ts'
import { connectRelay, openRelayRoom, type RelayAddress } from './relay-line.ts'
import { generateRoomId } from './room-code.ts'
import { SESSION_END_KIND, SESSION_PROTOCOL_PREFIX } from './session-protocol.ts'
import {
  OTHER_KIND,
  type RTCPeerConnectionFactory,
  type SessionKind,
  type SignallingTransport,
  TOO_MUCH,
} from './types.ts'
import { CollabTimeoutError, withTimeout } from './with-timeout.ts'

/** The first word of both sides: the guest's, and then the host's answer to it. Two apps with another number do not understand each other. */
const HELLO_KIND = '__session/hello'
/** The reason a line is closed with when the same guest came back on a new one. */
const REPLACED = 'replaced'
export const LINE_VERSION = 2

/** Sixty steps a second of a device that plays, with as much again to spare, and room for a state now and then. */
const PLAY_LIMITS: InboundLimits = {
  messageLength: 256 * 1024,
  messagesPerSecond: 240,
  charactersPerSecond: 1024 * 1024,
}
/** More than this waits for them and gets no less: they are not there in any way that counts. */
const MAX_BACKLOG_BYTES = 1024 * 1024
/** With this much on the way the next fast message would only come late. */
const MAX_FAST_WAITING_BYTES = 16 * 1024
/** The fast channel has no parts, and what is longer than a packet is lost as soon as one piece of it is. */
const MAX_FAST_LENGTH = 16 * 1024
const MAX_KIND_LENGTH = 64
/** How long the line stays open for the goodbye. */
const GOODBYE_MS = 500

/** Anything one side tells the other. Kinds that begin with `__` belong to the line itself. */
export interface LineMessage {
  kind: string
  payload?: unknown
}

export interface DeviceLineOptions {
  session: SessionKind
  /** How long the handshake may take, `PEER_CONNECT_TIMEOUT_MS` when nothing is said. */
  connectTimeoutMs?: number
  /** None when nothing is said: enough within one network, and nobody else hears of the two. */
  iceServers?: readonly RTCIceServer[]
  /** Defaults to `globalThis.RTCPeerConnection`. */
  rtcFactory?: RTCPeerConnectionFactory
}

/** We ended it, they sent more than was agreed, or as in {@link EndedBy}. */
export type LineEndedBy = 'me' | EndedBy | 'too-much'

export interface DeviceLineEvents {
  /** Arrives for sure and in order. What is in it is their word and has to be checked. */
  message: LineMessage
  /** May be lost, and may be overtaken by a later one. Else as `message`. */
  'fast-message': LineMessage
  /** They are out of reach (`true`) or there again; the line stays open meanwhile. */
  'link-changed': { reconnecting: boolean }
  ended: { by: LineEndedBy }
}

/**
 * The line between two devices: messages both ways over a sure and a fast
 * channel, a goodbye, and a word when the other one is gone. Knows nothing of
 * what is said on it. Made by {@link joinDevice} and {@link hostDevices}, when
 * both sides have said hello.
 *
 * Take the listeners on in the moment the line is there; nothing is kept back.
 */
export class DeviceLine {
  readonly events = new LineEvents<DeviceLineEvents>()
  private isGreeted = false
  private ownTicket: string | null = null
  /** The other side's hello, or that it never comes. */
  private readonly hello: Promise<void>
  private greet: (problem: JoinError | null) => void = () => {}
  private endedBy: LineEndedBy | null = null
  private isLeaving = false

  private constructor(
    private readonly peer: PeerSession,
    /** The host's: whether the guest who says hello comes in. */
    private readonly admit?: (line: DeviceLine, ticket: unknown) => Admission,
  ) {
    this.hello = new Promise((resolve, reject) => {
      this.greet = (problem) => (problem ? reject(problem) : resolve())
    })
    // Whoever waits for it hears it; one that failed before is no unhandled fault.
    this.hello.catch(() => {})
    peer.events.on('op-received', ({ op }) => this.receive(op))
    peer.events.on('awareness-received', ({ data }) => {
      const message = this.isGreeted && !this.isLeaving ? readMessage(data) : null
      if (message) this.events.emit('fast-message', message)
    })
    peer.events.on('link-changed', (change) => this.events.emit('link-changed', change))
    peer.events.on('closed', ({ reason }) => {
      this.end(this.isLeaving ? 'me' : reason === TOO_MUCH ? 'too-much' : endedByOf(reason))
    })
  }

  /** Resolves once the host has let the guest in; rejects with a {@link JoinError} and has closed everything then. */
  static async open(signalling: SignallingTransport, as: LineEnd, opts: DeviceLineOptions): Promise<DeviceLine> {
    const { connectTimeoutMs, ...rest } = opts
    const peer = new PeerSession({
      ...rest,
      role: as.role,
      signalling,
      inbound: PLAY_LIMITS,
      maxBacklogBytes: MAX_BACKLOG_BYTES,
    })
    const line = new DeviceLine(peer, as.role === 'host' ? as.admit : undefined)
    try {
      await connectPeer(peer, connectTimeoutMs)
      if (as.role === 'joiner') line.sayHello({ ticket: as.ticket })
      await withTimeout('hello of the other device', connectTimeoutMs ?? 5_000, line.hello)
      return line
    } catch (err) {
      const problem = problemOf(err, peer.failure)
      // One we turned away has to read why first.
      if (!line.isLeaving) peer.close(problem === 'other-kind' ? OTHER_KIND : 'join-failed')
      throw err instanceof JoinError ? err : new JoinError(problem, peer.failure ?? err)
    }
  }

  /** For the guest: brings them back to the same seat when the line broke. The host's own is no use to anybody. */
  get ticket(): string | null {
    return this.ownTicket
  }

  /** The same guest is here on another line. */
  replace(): void {
    this.peer.close(REPLACED)
  }

  get isOpen(): boolean {
    return !this.isLeaving && this.endedBy === null
  }

  /** Whether they are out of reach right now, though the line is open. */
  get isReconnecting(): boolean {
    return this.peer.isReconnecting()
  }

  /** Over the sure channel. Nothing happens when the line is over. */
  send(message: LineMessage): void {
    checkOwn(message)
    if (this.isOpen) this.peer.sendOp(message)
  }

  /** Over the fast channel, for what the next one makes worthless. Left out when too much is on its way already. */
  sendFast(message: LineMessage): void {
    checkOwn(message)
    if (JSON.stringify(message).length > MAX_FAST_LENGTH) throw new RangeError(`too long to be fast: ${message.kind}`)
    if (this.isOpen && this.peer.fastBacklog <= MAX_FAST_WAITING_BYTES) this.peer.sendAwareness(message)
  }

  /** Say goodbye, behind everything that was sent. Resolves once the line is closed. */
  leave(): Promise<void> {
    if (!this.isOpen) return this.whenEnded()
    this.isLeaving = true
    this.peer.sendOp({ kind: SESSION_END_KIND, payload: {} })
    this.closeSoon()
    return this.whenEnded()
  }

  /** They hang up when they have read our last word. */
  private closeSoon(): void {
    setTimeout(() => this.peer.close('ended'), GOODBYE_MS)
  }

  private sayHello(words: { ticket?: string; refused?: string }): void {
    this.peer.sendOp({ kind: HELLO_KIND, payload: { version: LINE_VERSION, ...words } })
  }

  private whenEnded(): Promise<void> {
    if (this.endedBy !== null) return Promise.resolve()
    return new Promise((resolve) => {
      this.events.on('ended', () => resolve())
    })
  }

  private receive(op: unknown): void {
    if (this.isLeaving) return
    const message = readMessage(op, SESSION_PROTOCOL_PREFIX)
    if (!message) return
    if (message.kind === HELLO_KIND) this.greeted(message.payload)
    else if (message.kind === SESSION_END_KIND) this.peer.close('ended')
    else if (this.isGreeted && !message.kind.startsWith(OWN_PREFIX)) this.events.emit('message', message)
  }

  private greeted(payload: unknown): void {
    if (this.isGreeted) return
    const { version, ticket, refused } = (payload ?? {}) as { version?: unknown; ticket?: unknown; refused?: unknown }
    const isOther = version !== LINE_VERSION
    const answer = this.admit && !isOther ? this.admit(this, ticket) : null
    // Also to one we do not understand: from the number they see why.
    if (this.admit) this.sayHello(answer && 'ticket' in answer ? { ticket: answer.ticket } : (answer ?? {}))
    const problem = isOther ? 'other-version' : refusalIn(answer ? answer : { refused })
    if (problem) {
      if (this.admit) {
        this.isLeaving = true
        this.closeSoon()
      }
      this.greet(new JoinError(problem))
      return
    }
    if (!this.admit && typeof ticket === 'string') this.ownTicket = ticket
    this.isGreeted = true
    this.greet(null)
  }

  private end(by: LineEndedBy): void {
    if (this.endedBy !== null) return
    this.endedBy = by
    this.greet(new JoinError('no-answer'))
    this.events.emit('ended', { by })
  }
}

/** Which end of the line we are: the guest may have a ticket, the host decides. */
type LineEnd =
  | { role: 'joiner'; ticket?: string }
  | { role: 'host'; admit: (line: DeviceLine, ticket: unknown) => Admission }

/** Why we do not come in, by the host's answer; `null` when we do. */
function refusalIn(answer: Admission | { refused: unknown }): JoinProblem | null {
  if (!('refused' in answer) || answer.refused === undefined) return null
  return answer.refused === 'full' || answer.refused === 'not-found' ? answer.refused : 'failed'
}

const OWN_PREFIX = '__'

/** A message as it has to be, `null` for anything else. Of the line's own kinds only those with `own` in front. */
function readMessage(data: unknown, own?: string): LineMessage | null {
  if (!data || typeof data !== 'object') return null
  const { kind, payload } = data as { kind?: unknown; payload?: unknown }
  if (typeof kind !== 'string' || kind.length === 0 || kind.length > MAX_KIND_LENGTH) return null
  if (kind.startsWith(OWN_PREFIX) && !(own && kind.startsWith(own))) return null
  return { kind, payload }
}

function checkOwn({ kind }: LineMessage): void {
  if (!kind || kind.length > MAX_KIND_LENGTH || kind.startsWith(OWN_PREFIX)) {
    throw new RangeError(`not a kind of a message: "${kind}"`)
  }
}

function problemOf(err: unknown, failure: Error | null) {
  if (err instanceof JoinError) return err.problem
  if (failure) return joinProblemOf(failure)
  // They hung up without a reason, or said nothing in time.
  return err instanceof CollabTimeoutError ? 'no-answer' : 'failed'
}

/** Said before the relay is asked: a room nobody can come into helps no one. */
function checkSupport({ rtcFactory }: DeviceLineOptions): void {
  if (!rtcFactory && !(globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection) {
    throw new JoinError('unsupported')
  }
}

export interface LineToRelayOptions extends DeviceLineOptions, Omit<RelayAddress, 'roomId'> {
  relayTimeoutMs?: number
}

export interface JoinDeviceOptions extends LineToRelayOptions {
  /** From the line of before ({@link DeviceLine.ticket}), to get the same seat again. */
  ticket?: string
}

/** Join whoever has a room under this code at the relay. Rejects with a {@link JoinError} that says why not. */
export async function joinDevice(code: string, opts: JoinDeviceOptions): Promise<DeviceLine> {
  checkSupport(opts)
  const { relayUrl, socketFactory, relayTimeoutMs, ticket, ...line } = opts
  // Rooms are named in small letters only; a phone starts a field with a capital by itself.
  const roomId = code.trim().toLowerCase()
  const signalling = await connectRelay({ relayUrl, socketFactory, roomId }, relayTimeoutMs).catch((err: unknown) => {
    throw new JoinError('no-relay', err)
  })
  return DeviceLine.open(signalling, { role: 'joiner', ticket }, line)
}

/** More than play together, and fewer than the relay has seats for: the next one has to come in far enough to hear `full`. */
const MAX_GUESTS = 6

export interface HostDevicesOptions extends LineToRelayOptions {
  /** The code of before, for those who have it already. */
  code?: string
  /** So many at the same time, one when nothing is said. */
  guests?: number
  /** How long the seat of somebody who got lost is kept for them, when nobody else wants it. */
  returnMs?: number
  /** Somebody is in. `isBack`: the one who had this seat before, on a new line. */
  onDevice: (line: DeviceLine, guest: { seat: number; isBack: boolean }) => void
  /** Who is in has changed. */
  onGuests?: (guests: readonly GuestSeat[]) => void
  /** Somebody came to the door and did not get in. The room stays open. */
  onFailed?: (error: JoinError) => void
  /** Whether somebody could come in now: the relay went out of reach, or is back. */
  onReachable?: (reachable: boolean) => void
}

export interface DeviceRoom {
  readonly code: string
  readonly guests: readonly GuestSeat[]
  /** Nobody new can come in any more; lines that are open stay open. */
  close(): void
}

/** Open a room for other devices. Rejects with a {@link JoinError} when the relay cannot be reached. */
export async function hostDevices(opts: HostDevicesOptions): Promise<DeviceRoom> {
  checkSupport(opts)
  const { relayUrl, socketFactory, relayTimeoutMs, code, guests = 1, returnMs, ...rest } = opts
  const { onDevice, onGuests, onFailed, onReachable, ...line } = rest
  if (!Number.isInteger(guests) || guests < 1 || guests > MAX_GUESTS) throw new RangeError(`not for ${guests} guests`)
  const roomId = code ?? generateRoomId()
  const seats = new GuestSeats(guests, returnMs, onGuests)
  const letIn = async (signalling: SignallingTransport) => {
    let guest = { seat: 0, isBack: false }
    const admit = (one: DeviceLine, ticket: unknown) => {
      const answer = seats.admit(one, ticket)
      if ('seat' in answer) guest = { seat: answer.seat, isBack: answer.isBack }
      return answer
    }
    try {
      onDevice(await DeviceLine.open(signalling, { role: 'host', admit }, line), guest)
    } catch (err) {
      if (!(err instanceof JoinError)) throw err
      onFailed?.(err)
    }
  }
  const room = await openRelayRoom(
    { relayUrl, socketFactory, roomId, onReachable, onPeerConnected: (signalling) => void letIn(signalling) },
    relayTimeoutMs,
  ).catch((err: unknown) => {
    throw new JoinError('no-relay', err)
  })
  return {
    code: roomId,
    get guests() {
      return seats.list
    },
    close() {
      seats.close()
      room.close()
    },
  }
}
