import { DoorQuestions, type Knock, type KnockAnswer, LONGEST_WAIT_MS } from './door-questions.ts'
import { type DoorTo, doorAtRelay, doorToRelay, type LineWay, type OpenDoor, type RelayWay } from './doors.ts'
import { type Admission, type GuestSeat, GuestSeats, type KeptSeat } from './guest-seats.ts'
import type { InboundLimits } from './inbound-limit.ts'
import { LINE_BUSY_CODE } from './close-codes.ts'
import { type EndedBy, endedByOf, JoinError, type JoinProblem, joinProblemOf } from './join-error.ts'
import { LineEvents } from './line-events.ts'
import type { LineSession } from './line-session.ts'
import { checkLineSupport } from './line-support.ts'
import { connectPeer } from './peer-connect.ts'
import { PeerSession } from './peer-session.ts'
import { generateRoomId } from './room-code.ts'
import { SESSION_END_KIND, SESSION_PROTOCOL_PREFIX } from './session-protocol.ts'
import { SocketSession } from './socket-session.ts'
import { TextWire } from './text-wire.ts'
import { OTHER_KIND, type RTCPeerConnectionFactory, type SessionKind, TOO_MUCH } from './types.ts'
import { plainName } from '../utils/plain-name.ts'
import { CollabTimeoutError, withTimeout } from './with-timeout.ts'

/** The first word of both sides: the guest's, and then the host's answer to it. Two apps with another number do not understand each other. */
const HELLO_KIND = '__session/hello'
/** The host's word to a guest about whom a person is asked: the answer to the hello takes a while. */
const WAIT_KIND = '__session/wait'
/** The reason a line is closed with when the same guest came back on a new one. */
const REPLACED = 'replaced'
/** The same at the guest's end, who looks for another way to the host. */
const DROPPED = 'dropped'
export const LINE_VERSION = 12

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
/**
 * The same for the word why somebody does not come in. They hang up when they
 * have read it. A lost packet is sent again only after a second or more.
 */
const REFUSAL_MS = 4_000

/** Anything one side tells the other. Kinds that begin with `__` belong to the line itself. */
export interface LineMessage {
  kind: string
  payload?: unknown
}

export interface DeviceLineOptions {
  session: SessionKind
  /** What the person at this device is called. The host says it only to those who are in. */
  name?: string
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
 * What they say first is kept until somebody listens for a `message`: they may
 * speak as soon as they are let in, and whoever waits for {@link joinDevice} or
 * {@link hostDevices} has the line only a moment later. Of the rest nothing is
 * kept, so take the listeners on in the moment the line is there.
 */
export class DeviceLine {
  readonly events = new LineEvents<DeviceLineEvents>()
  private isGreeted = false
  private isAsked = false
  private ownTicket: string | null = null
  private theirName: string | null = null
  /** The other side's hello, or that it never comes. */
  private readonly hello: Promise<void>
  private greet: (problem: JoinError | null) => void = () => {}
  /** Somebody is asked about it, so the hello takes as long as a person does. */
  private readonly question: Promise<void>
  private askedNow: () => void = () => {}
  private endedBy: LineEndedBy | null = null
  private isLeaving = false

  private constructor(
    private readonly peer: LineSession,
    private readonly as: LineEnd,
    private readonly name?: string,
  ) {
    this.question = new Promise((resolve) => {
      this.askedNow = resolve
    })
    this.hello = new Promise((resolve, reject) => {
      this.greet = (problem) => (problem ? reject(problem) : resolve())
    })
    // Whoever waits for it hears it; one that failed before is no unhandled fault.
    this.hello.catch(() => {})
    this.events.hold('message')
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
  static async open(way: LineWay, as: LineEnd, opts: DeviceLineOptions): Promise<DeviceLine> {
    const { connectTimeoutMs, name, ...rest } = opts
    const limits = { role: as.role, inbound: PLAY_LIMITS, maxBacklogBytes: MAX_BACKLOG_BYTES }
    const peer: LineSession =
      way instanceof TextWire
        ? new SocketSession({ ...limits, wire: way })
        : new PeerSession({ ...rest, ...limits, signalling: way })
    const line = new DeviceLine(peer, as, name)
    const signal = as.role === 'joiner' ? as.signal : undefined
    const callOff = () => peer.close('ended')
    signal?.addEventListener('abort', callOff)
    try {
      await connectPeer(peer, connectTimeoutMs)
      if (as.role === 'joiner') line.sayHello({ ticket: as.ticket, onlyBack: as.onlyBack, name })
      await line.greeting(connectTimeoutMs ?? 5_000)
      if (signal?.aborted) throw new JoinError('failed')
      return line
    } catch (err) {
      const problem = problemOf(err, peer.failure)
      // One we turned away has to read why first.
      if (!line.isLeaving) peer.close(problem === 'other-kind' ? OTHER_KIND : 'join-failed')
      throw err instanceof JoinError ? err : new JoinError(problem, peer.failure ?? err)
    } finally {
      signal?.removeEventListener('abort', callOff)
    }
  }

  /** For the guest: brings them back to the same seat when the line broke. The host's own is no use to anybody. */
  get ticket(): string | null {
    return this.ownTicket
  }

  /** What the person at the other end is called, fit to be shown; `null` when they do not say. */
  get otherName(): string | null {
    return this.theirName
  }

  /** The same guest is here on another line. */
  replace(): void {
    this.peer.close(REPLACED)
  }

  /** For the guest: nothing comes over this line any more. Without a goodbye, so the host keeps the seat. */
  drop(): void {
    this.peer.close(DROPPED)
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
  private closeSoon(ms = GOODBYE_MS): void {
    setTimeout(() => this.peer.close('ended'), ms)
  }

  /** The other device answers in `ms`, or says that a person has to. */
  private async greeting(ms: number): Promise<void> {
    await withTimeout('hello of the other device', ms, Promise.race([this.hello, this.question]))
    await withTimeout('answer of the other person', LONGEST_WAIT_MS + ms, this.hello)
  }

  private sayHello(words: { ticket?: string; onlyBack?: boolean; refused?: string; name?: string }): void {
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
    else if (message.kind === WAIT_KIND) this.toldToWait()
    else if (message.kind === SESSION_END_KIND) this.peer.close('ended')
    else if (this.isGreeted && !message.kind.startsWith(OWN_PREFIX)) this.events.emit('message', message)
  }

  private toldToWait(): void {
    if (this.as.role === 'host' || this.isGreeted || this.isAsked) return
    this.isAsked = true
    this.askedNow()
    this.as.onWaiting?.()
  }

  private greeted(payload: unknown): void {
    if (this.isGreeted || (this.as.role === 'host' && this.isAsked)) return
    const { version, ticket, onlyBack, refused, name } = (payload ?? {}) as Record<string, unknown>
    this.theirName = plainName(name)
    if (version !== LINE_VERSION) {
      // Also to one we do not understand: from the number they see why.
      if (this.as.role === 'host') this.sayHello({})
      this.turnedAway('other-version')
    } else if (this.as.role === 'host')
      this.hostGreeted(this.as.admit(this, { ticket, onlyBack: onlyBack === true, name: this.theirName }))
    else {
      const problem = refusalIn({ refused })
      if (problem) this.turnedAway(problem, this.theirName)
      else this.comeIn(typeof ticket === 'string' ? ticket : null)
    }
  }

  private hostGreeted(answer: Admission | Promise<Admission>): void {
    if (answer instanceof Promise) {
      this.isAsked = true
      this.peer.sendOp({ kind: WAIT_KIND })
      this.askedNow()
      void answer.then((later) => this.hostGreeted(later))
      return
    }
    if (!this.isOpen) return
    if ('refused' in answer) {
      // Whoever only typed the code knows no name yet, and is told who builds.
      const name = answer.refused === 'is-building' ? this.name : undefined
      this.sayHello({ refused: answer.refused, name })
      this.turnedAway(answer.refused)
    } else {
      this.sayHello({ ticket: answer.ticket, name: this.name })
      this.comeIn(null)
    }
  }

  private comeIn(ticket: string | null): void {
    this.ownTicket = ticket
    this.isGreeted = true
    this.greet(null)
  }

  private turnedAway(problem: JoinProblem, by: string | null = null): void {
    if (this.as.role === 'host') {
      this.isLeaving = true
      this.closeSoon(REFUSAL_MS)
    }
    this.greet(new JoinError(problem, undefined, by))
  }

  private end(by: LineEndedBy): void {
    if (this.endedBy !== null) return
    this.endedBy = by
    this.greet(new JoinError('no-answer'))
    // The goodbye comes after everything that was said before it.
    this.events.release('message')
    this.events.emit('ended', { by })
  }
}

/** Which end of the line we are: the guest may have a ticket, the host decides. */
type LineEnd =
  | { role: 'joiner'; ticket?: string; onlyBack?: boolean; onWaiting?: () => void; signal?: AbortSignal }
  | { role: 'host'; admit: (line: DeviceLine, guest: Hello) => Admission | Promise<Admission> }

/** What a guest says of themselves. The ticket is their word and may be anything. */
interface Hello {
  ticket: unknown
  /** They come back by themselves, and nobody shall be asked when it is too late for that. */
  onlyBack: boolean
  name: string | null
}

/** What a host may answer to one who does not come in. */
const REFUSALS: readonly unknown[] = [
  'full',
  'not-found',
  'turned-away',
  'not-answered',
  'too-late',
  'is-building',
] satisfies JoinProblem[]

/** What they hear about whom nobody said Yes or No. */
const REFUSAL_OF: Partial<Record<KnockAnswer, 'not-answered' | 'is-building'>> = {
  silent: 'not-answered',
  later: 'is-building',
}

/** Why we do not come in, by the host's answer; `null` when we do. */
function refusalIn({ refused }: { refused: unknown }): JoinProblem | null {
  if (refused === undefined) return null
  return REFUSALS.includes(refused) ? (refused as JoinProblem) : 'failed'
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
function checkSupport({ rtcFactory, door }: DeviceLineOptions & { door?: DoorTo | OpenDoor }): void {
  if (!rtcFactory && !door?.isWholeLine) checkLineSupport()
}

/** Over a door of one's own, or else over the relay at `relayUrl`. */
type Over<Door> = { door: Door } | (RelayWay & { door?: undefined })

export type JoinDeviceOptions = DeviceLineOptions &
  Over<DoorTo> & {
    /** From the line of before ({@link DeviceLine.ticket}), to get the same seat again. */
    ticket?: string
    /** Come in with that ticket or not at all (`too-late`): nobody there is asked about us. */
    onlyBack?: boolean
    /** A person at the host is asked about us now. */
    onWaiting?: () => void
    /** Calls it off, at any time until the line is there. The question at the host goes away with it. */
    signal?: AbortSignal
  }

/** What of `opts` is about the line itself, whatever the way to it is. */
const lineOf = ({ session, name, connectTimeoutMs, iceServers, rtcFactory }: DeviceLineOptions): DeviceLineOptions => ({
  session,
  name,
  connectTimeoutMs,
  iceServers,
  rtcFactory,
})

/** Join whoever has a room under this code. Rejects with a {@link JoinError} that says why not. */
export async function joinDevice(code: string, opts: JoinDeviceOptions): Promise<DeviceLine> {
  checkSupport(opts)
  const { ticket, onlyBack, onWaiting, signal } = opts
  // Rooms are named in small letters only; a phone starts a field with a capital by itself.
  const roomId = code.trim().toLowerCase()
  const way = await (opts.door ?? doorToRelay(opts as RelayWay))(roomId).catch((err: unknown) => {
    if (err instanceof JoinError) throw err
    // At a door in the network there is nobody else who could know more.
    throw new JoinError(opts.door ? 'not-found' : 'no-relay', err)
  })
  if (signal?.aborted) {
    way.close()
    throw new JoinError('failed')
  }
  return DeviceLine.open(way, { role: 'joiner', ticket, onlyBack, onWaiting, signal }, lineOf(opts))
}

/** More than play together, and fewer than the relay has seats for: the next one has to come in far enough to hear `full`. */
const MAX_GUESTS = 6
/** So many can be on their way in, with a connection each that costs memory, and so many of them from one device. */
const MAX_COMING = 8
const MAX_COMING_FROM_ONE = 3

export type HostDevicesOptions = DeviceLineOptions &
  Over<OpenDoor> & {
    /** The code of before, for those who have it already. */
    code?: string
    /** So many at the same time, one when nothing is said. */
    guests?: number
    /** The seats of a door before this one, with the same `code`: whoever has a ticket for one comes back to it. */
    kept?: readonly KeptSeat[]
    /** How long the seat of somebody who got lost is kept for them, when nobody else wants it. */
    returnMs?: number
    /** How long the person has for a question, `ANSWER_MS` when nothing is said. */
    answerMs?: number
    /**
     * Ask the person at this device about everybody who is new; `null`: the
     * question is over, however it ended. Who comes back with a ticket had
     * their Yes. Without this everybody who has the code comes in.
     */
    onKnock?: (knock: Knock | null) => void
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
  /** For another door after this one, see `HostDevicesOptions.kept`. */
  readonly tickets: readonly KeptSeat[]
  /** Wait no longer for whoever got lost from this seat. */
  giveUp(seat: number): void
  /** Between two runs: whoever is in stays, whoever got lost comes back, and anybody new is told `is-building`. */
  rest(isResting: boolean): void
  /** Nobody new can come in any more; lines that are open stay open. */
  close(): void
}

/** Open a room for other devices. Rejects with a {@link JoinError} when the door does not open. */
export async function hostDevices(opts: HostDevicesOptions): Promise<DeviceRoom> {
  checkSupport(opts)
  const { code, kept, guests = 1, returnMs, answerMs, onKnock, onDevice, onGuests, onFailed, onReachable } = opts
  if (!Number.isInteger(guests) || guests < 1 || guests > MAX_GUESTS) throw new RangeError(`not for ${guests} guests`)
  const roomId = code ?? generateRoomId()
  const seats = new GuestSeats(guests, returnMs, onGuests, kept)
  const questions = onKnock ? new DoorQuestions(onKnock, answerMs) : null
  const coming: Array<string | undefined> = []
  let isResting = false
  const letIn = async (way: LineWay, from?: string) => {
    let guest = { seat: 0, isBack: false }
    const sit = (line: DeviceLine, ticket: unknown) => {
      const answer = seats.admit(line, ticket)
      if ('seat' in answer) guest = { seat: answer.seat, isBack: answer.isBack }
      return answer
    }
    const admit = (line: DeviceLine, { ticket, onlyBack, name }: Hello): Admission | Promise<Admission> => {
      if (onlyBack && !seats.knows(ticket)) return { refused: 'too-late' }
      if (isResting && !seats.knows(ticket)) return { refused: 'is-building' }
      // Nobody is asked about one who comes back, or for whom there is no room anyway.
      if (!questions || seats.knows(ticket) || !seats.hasRoom) return sit(line, ticket)
      return questions.mayComeIn({ name, from, events: line.events }).then((answer): Admission => {
        if (answer === 'yes' && line.isOpen) return sit(line, ticket)
        return { refused: REFUSAL_OF[answer] ?? 'turned-away' }
      })
    }
    coming.push(from)
    try {
      onDevice(await DeviceLine.open(way, { role: 'host', admit }, lineOf(opts)), guest)
    } catch (err) {
      if (!(err instanceof JoinError)) throw err
      onFailed?.(err)
    } finally {
      coming.splice(coming.indexOf(from), 1)
    }
  }
  const onPeerConnected = (way: LineWay, from?: string) => {
    const same = from === undefined ? 0 : coming.filter((one) => one === from).length
    if (coming.length >= MAX_COMING || same >= MAX_COMING_FROM_ONE) way.close(LINE_BUSY_CODE)
    else void letIn(way, from)
  }
  const door = await (opts.door ?? doorAtRelay(opts as RelayWay))(roomId, { onPeerConnected, onReachable }).catch(
    (err: unknown) => {
      seats.close()
      throw err instanceof JoinError ? err : new JoinError(opts.door ? 'failed' : 'no-relay', err)
    },
  )
  return {
    code: roomId,
    get guests() {
      return seats.list
    },
    get tickets() {
      return seats.tickets
    },
    giveUp: (seat) => seats.giveUp(seat),
    rest(now) {
      isResting = now
      if (now) questions?.close('later')
      door.rest?.(now)
    },
    close() {
      seats.close()
      questions?.close()
      door.close()
    },
  }
}
