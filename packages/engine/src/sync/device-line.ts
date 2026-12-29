import type { InboundLimits } from './inbound-limit.ts'
import { type EndedBy, endedByOf, JoinError, joinProblemOf } from './join-error.ts'
import { LineEvents } from './line-events.ts'
import { connectPeer } from './peer-connect.ts'
import { PeerSession } from './peer-session.ts'
import { connectRelay, openRelayRoom, type RelayAddress } from './relay-line.ts'
import { generateRoomId } from './room-code.ts'
import { SESSION_END_KIND, SESSION_PROTOCOL_PREFIX } from './session-protocol.ts'
import {
  OTHER_KIND,
  type PeerRole,
  type RTCPeerConnectionFactory,
  type SessionKind,
  type SignallingTransport,
  TOO_MUCH,
} from './types.ts'
import { CollabTimeoutError, withTimeout } from './with-timeout.ts'

/** The first word of both sides. Two apps with another number do not understand each other. */
const HELLO_KIND = '__session/hello'
export const LINE_VERSION = 1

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
  /** The other side's hello, or that it never comes. */
  private readonly hello: Promise<void>
  private greet: (problem: JoinError | null) => void = () => {}
  private endedBy: LineEndedBy | null = null
  private isLeaving = false

  private constructor(private readonly peer: PeerSession) {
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

  /** Resolves once both have said hello; rejects with a {@link JoinError} and has closed everything then. */
  static async open(role: PeerRole, signalling: SignallingTransport, opts: DeviceLineOptions): Promise<DeviceLine> {
    const { connectTimeoutMs, ...rest } = opts
    const peer = new PeerSession({
      ...rest,
      role,
      signalling,
      inbound: PLAY_LIMITS,
      maxBacklogBytes: MAX_BACKLOG_BYTES,
    })
    const line = new DeviceLine(peer)
    try {
      await connectPeer(peer, connectTimeoutMs)
      peer.sendOp({ kind: HELLO_KIND, payload: { version: LINE_VERSION } })
      await withTimeout('hello of the other device', connectTimeoutMs ?? 5_000, line.hello)
      return line
    } catch (err) {
      const problem = problemOf(err, peer.failure)
      peer.close(problem === 'other-kind' ? OTHER_KIND : 'join-failed')
      throw err instanceof JoinError ? err : new JoinError(problem, peer.failure ?? err)
    }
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
    // They hang up when they have read it.
    setTimeout(() => this.peer.close('ended'), GOODBYE_MS)
    return this.whenEnded()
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
    if ((payload as { version?: unknown } | null | undefined)?.version !== LINE_VERSION) {
      this.greet(new JoinError('other-version'))
      return
    }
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

export interface JoinDeviceOptions extends DeviceLineOptions, Omit<RelayAddress, 'roomId'> {
  relayTimeoutMs?: number
}

/** Join whoever has a room under this code at the relay. Rejects with a {@link JoinError} that says why not. */
export async function joinDevice(code: string, opts: JoinDeviceOptions): Promise<DeviceLine> {
  checkSupport(opts)
  const { relayUrl, socketFactory, relayTimeoutMs, ...line } = opts
  // Rooms are named in small letters only; a phone starts a field with a capital by itself.
  const roomId = code.trim().toLowerCase()
  const signalling = await connectRelay({ relayUrl, socketFactory, roomId, role: 'joiner' }, relayTimeoutMs).catch(
    (err: unknown) => {
      throw new JoinError('no-relay', err)
    },
  )
  return DeviceLine.open('joiner', signalling, line)
}

export interface HostDevicesOptions extends JoinDeviceOptions {
  /** The code of before, for those who have it already. */
  code?: string
  /** Somebody is in. One at a time: the next one can come when this line is over. */
  onDevice: (line: DeviceLine) => void
  /** Somebody knocked, and it did not work. The room stays open. */
  onFailed?: (error: JoinError) => void
  /** Whether somebody could come in now: the relay went out of reach, or is back. */
  onReachable?: (reachable: boolean) => void
}

export interface DeviceRoom {
  readonly code: string
  /** Nobody can come in any more; a line that is open stays open. */
  close(): void
}

/** Open a room for other devices. Rejects with a {@link JoinError} when the relay cannot be reached. */
export async function hostDevices(opts: HostDevicesOptions): Promise<DeviceRoom> {
  checkSupport(opts)
  const { relayUrl, socketFactory, relayTimeoutMs, code, onDevice, onFailed, onReachable, ...line } = opts
  const roomId = code ?? generateRoomId()
  const letIn = async (signalling: SignallingTransport) => {
    try {
      onDevice(await DeviceLine.open('host', signalling, line))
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
  return { code: roomId, close: () => room.close() }
}
