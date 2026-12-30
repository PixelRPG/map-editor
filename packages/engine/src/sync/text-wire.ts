import type { FrameSocket } from './signalling-line.ts'

/** So many frames wait for somebody who listens: a hello, and what is said right behind it. */
const MAX_WAITING = 256

/**
 * One end of a socket that carries a whole line (`SocketSession`), and not only
 * the way to one, as a `SignallingLine` does. Its owner hands every text frame
 * to {@link frame} and the end of the socket to {@link cut}.
 *
 * Keeps what arrives while nobody listens: the door reads the first frame, and
 * whoever is behind it the rest.
 */
export class TextWire {
  private hears: ((text: string) => void) | null = null
  private hearsCut: ((code: number) => void) | null = null
  private readonly waiting: string[] = []
  private cutWith: number | null = null
  private isClosed = false

  constructor(private readonly socket: FrameSocket) {}

  /** A text frame came. */
  frame(text: string): void {
    if (this.isClosed) return
    if (this.hears) this.hears(text)
    else if (this.waiting.length < MAX_WAITING) this.waiting.push(text)
  }

  /** The socket is closed. After our own {@link close} nobody hears of it. */
  cut(code: number): void {
    if (this.isClosed) return
    this.isClosed = true
    this.cutWith = code
    this.hearsCut?.(code)
  }

  /** `null`: keep what comes for whoever listens next. */
  onText(hears: ((text: string) => void) | null): void {
    this.hears = hears
    while (this.hears && this.waiting.length > 0) this.hears(this.waiting.shift() as string)
  }

  /** At once when it is cut already. */
  onCut(hears: (code: number) => void): void {
    this.hearsCut = hears
    if (this.cutWith !== null) hears(this.cutWith)
  }

  send(text: string): void {
    if (this.isClosed) return
    try {
      this.socket.send(text)
    } catch {
      /* closed; its event ends this */
    }
  }

  close(code = 1000): void {
    if (this.isClosed) return
    this.isClosed = true
    try {
      this.socket.close(code, '')
    } catch {
      /* closed already */
    }
  }
}
