import { formatErrorMessage } from '../utils/format-error.ts'
import { LINE_BUSY_CODE } from './close-codes.ts'
import type { SignallingMessage, SignallingTransport } from './types.ts'

/** An offer with all its candidates has a few KB. What is longer is none. */
const MAX_FRAME_LENGTH = 64 * 1024
/** So many frames wait for somebody who listens. Two apps that meet send some dozens. */
const MAX_WAITING = 256

/** What is left of a socket, whatever kind it is, once its events are taken care of. */
export interface FrameSocket {
  send(frame: string): void
  close(code: number, reason: string): void
}

/**
 * The signalling messages on a socket. Its owner hands every text frame to
 * {@link frame} and the end of the socket to {@link cut}.
 *
 * Buffers what arrives before {@link onMessage}: the host sends its offer in
 * the moment the socket is open, often before the guest has built the
 * `PeerSession` that listens. Dropped there, the guest waited for ever.
 */
export class SignallingLine implements SignallingTransport {
  private inboundHandler: ((message: SignallingMessage) => void) | null = null
  private closeHandler: ((code: number) => void) | null = null
  private readonly pending: SignallingMessage[] = []
  private closed = false
  /** The code the other end closed with. */
  private cutWith: number | null = null

  constructor(
    private readonly socket: FrameSocket,
    /** For the log of a hand test. */
    private readonly trace: (message: string) => void = () => {},
  ) {}

  /** A text frame came. */
  frame(text: string): void {
    const message = readMessage(text)
    if (typeof message === 'string') {
      this.trace(message)
    } else if (this.inboundHandler) {
      this.trace(`→ deliver to handler (type=${message.type})`)
      this.inboundHandler(message)
    } else if (this.pending.length < MAX_WAITING) {
      this.trace(`→ buffer (handler not wired yet, type=${message.type})`)
      this.pending.push(message)
    }
  }

  /** The socket is closed. After our own {@link close} nobody hears of it. */
  cut(code: number): void {
    if (this.closed) return
    this.closed = true
    this.cutWith = code
    this.closeHandler?.(code)
  }

  send(message: SignallingMessage): void {
    if (this.closed) {
      this.trace(`send(${message.type}) called after close — dropped`)
      return
    }
    try {
      const json = JSON.stringify(message)
      this.trace(`send (type=${message.type}, len=${json.length})`)
      this.socket.send(json)
    } catch (err) {
      this.trace(`send(${message.type}) THREW: ${formatErrorMessage(err)}`)
    }
  }

  onMessage(handler: (message: SignallingMessage) => void): void {
    this.trace(`onMessage handler installed (draining ${this.pending.length} buffered)`)
    this.inboundHandler = handler
    for (const message of this.pending.splice(0)) handler(message)
  }

  onClose(handler: (code: number) => void): void {
    this.closeHandler = handler
    // The host may have hung up before anybody listened.
    const code = this.cutWith
    if (code !== null) queueMicrotask(() => handler(code))
  }

  close(code = 1000): void {
    if (this.closed) return
    this.closed = true
    this.trace(`close(${code}) called`)
    try {
      this.socket.close(code, code === LINE_BUSY_CODE ? 'host-busy' : 'closed-by-host')
    } catch {
      /* already closed */
    }
  }
}

/** The message in a frame, or why it is none. */
function readMessage(text: string): SignallingMessage | string {
  if (text.length > MAX_FRAME_LENGTH) return `dropped a frame of ${text.length} characters`
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return `dropped malformed JSON frame: ${formatErrorMessage(err)}`
  }
  return isSignallingMessage(parsed)
    ? parsed
    : `dropped non-signalling frame: type=${(parsed as { type?: unknown } | null)?.type}`
}

function isSignallingMessage(value: unknown): value is SignallingMessage {
  if (!value || typeof value !== 'object') return false
  const t = (value as { type?: unknown }).type
  return t === 'sdp' || t === 'ice-candidate' || t === 'bye'
}
