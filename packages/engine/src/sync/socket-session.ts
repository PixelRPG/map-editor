import { formatErrorMessage } from '../utils/format-error.ts'
import { DisconnectGrace } from './disconnect-grace.ts'
import { InboundLimit, type InboundLimits } from './inbound-limit.ts'
import { LineEvents } from './line-events.ts'
import type { LineSession } from './line-session.ts'
import { PeerPulse } from './peer-pulse.ts'
import { SendBacklog } from './send-backlog.ts'
import type { TextWire } from './text-wire.ts'
import {
  type PeerRole,
  type PeerSessionEventMap,
  type PeerSessionState,
  SignallingClosedError,
  TOO_MUCH,
  TOO_SLOW,
} from './types.ts'

/** The first letter of a frame says what it is; the rest is JSON, a number or a reason. */
const WORD = {
  /** Host: come in. Until then the guest does not know whether there is anybody. */
  welcome: 'w',
  sure: 's',
  fast: 'f',
  pulse: 'p',
  /** So many characters came here in all. */
  taken: 't',
  bye: 'b',
} as const

/** Said again after so many characters, long before the sender minds what is under way. */
const TELL_AFTER = 4096
const PULSE_MS = 1_000
/** Looks at what waits, one with every beat. */
const BACKLOG_LOOKS = 15
/** A socket to somebody who is out of reach stays open for minutes. WebRTC finds that out after about 26 s. */
const GONE_MS = 20_000
const MAX_REASON_LENGTH = 64

export interface SocketSessionOptions {
  role: PeerRole
  wire: TextWire
  inbound: InboundLimits
  /** The same as at `PeerSession`. */
  maxBacklogBytes: number
  pulseMs?: number
  /** How long the other side may be silent once it is said to be, before the line is over. */
  goneMs?: number
}

/**
 * A line over one socket. A page that an app serves to a browser speaks to
 * that app and to nobody else, so it needs none of what WebRTC does to find a
 * way; and not every browser has WebRTC on a page without `https`.
 *
 * Everything comes in order here, the fast messages as well, so a lost packet
 * holds up what is behind it. No socket says on both sides how much is still
 * under way. So each side tells what it took, and nothing fast is sent into a
 * line that does not move.
 */
export class SocketSession implements LineSession {
  readonly events = new LineEvents<PeerSessionEventMap>()
  private state: PeerSessionState = 'idle'
  private error: Error | null = null
  private isQuiet = false
  private sent = 0
  private takenByThem = 0
  private came = 0
  private told = 0
  private readonly wire: TextWire
  private readonly inbound: InboundLimit
  private readonly backlog: SendBacklog
  private readonly pulse: PeerPulse
  private readonly gone: DisconnectGrace

  constructor(private readonly opts: SocketSessionOptions) {
    this.wire = opts.wire
    this.inbound = new InboundLimit(opts.inbound)
    this.gone = new DisconnectGrace(opts.goneMs ?? GONE_MS, () => this.close('peer-gone'))
    this.backlog = new SendBacklog({
      maxBytes: opts.maxBacklogBytes,
      looks: BACKLOG_LOOKS,
      onStuck: () => this.close(TOO_SLOW),
    })
    this.pulse = new PeerPulse({
      beatMs: opts.pulseMs ?? PULSE_MS,
      send: () => this.beat(),
      onQuiet: (isQuiet) => this.quiet(isQuiet),
      onGone: () => this.close('peer-gone'),
    })
  }

  async connect(): Promise<void> {
    if (this.state !== 'idle') return
    this.become('negotiating')
    // What waits at the wire is heard within these calls.
    this.wire.onText((text) => this.receive(text))
    this.wire.onCut((code) => this.cut(code))
    if (this.opts.role !== 'host' || this.isClosed) return
    this.wire.send(WORD.welcome)
    this.open()
  }

  get fastBacklog(): number {
    return this.sent - this.takenByThem
  }

  get failure(): Error | null {
    return this.error
  }

  getState(): PeerSessionState {
    return this.state
  }

  isReconnecting(): boolean {
    return this.isQuiet
  }

  sendOp(op: unknown): void {
    this.say(WORD.sure, op)
  }

  sendAwareness(data: unknown): void {
    this.say(WORD.fast, data)
  }

  close(reason = 'closed'): void {
    if (this.isClosed) return
    this.pulse.stop()
    this.gone.cancel()
    this.isQuiet = false
    this.wire.send(`${WORD.bye}${reason}`)
    this.wire.close()
    this.become('closed')
    this.events.emit('closed', { reason })
  }

  private get isClosed(): boolean {
    return this.state === 'closed'
  }

  private open(): void {
    if (this.state !== 'negotiating') return
    this.become('connected')
    this.pulse.start()
  }

  private say(word: string, content: unknown): void {
    if (this.state !== 'connected') return
    const json = JSON.stringify(content)
    this.sent += json.length
    this.wire.send(`${word}${json}`)
  }

  private receive(text: string): void {
    if (this.isClosed) return
    this.pulse.heard()
    const [word, rest] = [text.charAt(0), text.slice(1)]
    const isSure = word === WORD.sure
    if (!this.inbound.lets(text.length)) {
      // What is fast may be lost, but a gap in the rest would go unnoticed.
      if (word !== WORD.fast) this.close(TOO_MUCH)
      else this.took(rest.length)
    } else if (isSure || word === WORD.fast) {
      this.took(rest.length)
      this.deliver(isSure, rest)
    } else if (word === WORD.taken) this.theyTook(Number(rest))
    else if (word === WORD.bye) this.close(rest.slice(0, MAX_REASON_LENGTH) || 'peer-bye')
    else if (word === WORD.welcome && this.opts.role === 'joiner') this.open()
  }

  private deliver(isSure: boolean, json: string): void {
    if (this.state !== 'connected') return
    let content: unknown
    try {
      content = JSON.parse(json)
    } catch (error) {
      this.events.emit('error', { error: new Error(`SocketSession: no JSON: ${formatErrorMessage(error)}`) })
      return
    }
    if (isSure) this.events.emit('op-received', { op: content })
    else this.events.emit('awareness-received', { data: content })
  }

  private took(length: number): void {
    this.came += length
    if (this.came - this.told >= TELL_AFTER) this.tellTaken()
  }

  private tellTaken(): void {
    this.told = this.came
    this.wire.send(`${WORD.taken}${this.came}`)
  }

  /** Their word: it never goes back, and nobody took what was not sent. */
  private theyTook(count: number): void {
    if (Number.isSafeInteger(count) && count > this.takenByThem && count <= this.sent) this.takenByThem = count
  }

  private beat(): void {
    this.wire.send(WORD.pulse)
    if (this.told !== this.came) this.tellTaken()
    this.backlog.look(this.fastBacklog)
  }

  private quiet(isQuiet: boolean): void {
    this.isQuiet = isQuiet
    if (isQuiet) this.gone.schedule()
    else this.gone.cancel()
    this.events.emit('link-changed', { reconnecting: isQuiet })
  }

  private cut(code: number): void {
    if (this.isClosed) return
    if (this.state !== 'connected') {
      this.error = new SignallingClosedError(code)
      this.become('error')
    }
    this.close('peer-gone')
  }

  private become(state: PeerSessionState): void {
    this.state = state
    this.events.emit('state-changed', { state })
  }
}
