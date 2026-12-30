/** Two devices without a network: a line that is late, loses and disorders, by a clock the test moves. */

import { LineEvents } from '../sync/line-events.ts'
import type { DeviceLineEvents, LineMessage } from '../sync/device-line.ts'
import type { PlayLine } from './long-messages.ts'

export interface Weather {
  /** One way, in ms. */
  readonly delayMs?: number
  /** Up to so much more, another one for each message. */
  readonly jitterMs?: number
  /** The share of the fast messages that never comes. */
  readonly loss?: number
  readonly seed?: number
}

/** The same numbers for the same seed. */
export function dice(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let bits = Math.imul(state ^ (state >>> 15), state | 1)
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61)
    return ((bits ^ (bits >>> 14)) >>> 0) / 2 ** 32
  }
}

interface OnTheWay {
  readonly atMs: number
  readonly tell: () => void
}

export function madeUpLine(now: () => number, { delayMs = 0, jitterMs = 0, loss = 0, seed = 1 }: Weather = {}) {
  const roll = dice(seed)
  const sent = { messages: 0, fast: 0, bytes: 0, fastBytes: 0, longest: 0 }
  let isCut = false
  let underWay: OnTheWay[] = []
  const end = () => {
    const events = new LineEvents<DeviceLineEvents>()
    return { events, lastMs: 0 }
  }
  const [host, guest] = [end(), end()]

  const lineTo = (from: typeof host, to: typeof host): PlayLine => ({
    events: from.events,
    // The sure channel keeps its order, and what waits for a line that is gone comes when it is back.
    send(message) {
      const text = JSON.stringify(message)
      sent.messages++
      sent.bytes += text.length
      sent.longest = Math.max(sent.longest, text.length)
      to.lastMs = Math.max(to.lastMs, now() + delayMs + roll() * jitterMs)
      underWay.push({ atMs: to.lastMs, tell: () => to.events.emit('message', JSON.parse(text) as LineMessage) })
    },
    sendFast(message) {
      const text = JSON.stringify(message)
      sent.fast++
      sent.fastBytes += text.length
      if (isCut || roll() < loss) return
      const atMs = now() + delayMs + roll() * jitterMs
      underWay.push({ atMs, tell: () => to.events.emit('fast-message', JSON.parse(text) as LineMessage) })
    },
  })

  return {
    host: lineTo(host, guest),
    guest: lineTo(guest, host),
    sent,
    /** Hand over what is due. Call it whenever the clock was moved. */
    deliver(): void {
      if (isCut) return
      const due = underWay.filter(({ atMs }) => atMs <= now())
      underWay = underWay.filter((one) => !due.includes(one))
      // As they were sent, where two come in the same moment.
      for (const { tell } of due.sort((a, b) => a.atMs - b.atMs)) tell()
    },
    get isCut(): boolean {
      return isCut
    },
    /** The network is gone, or back again. */
    cut(cut: boolean): void {
      isCut = cut
    },
    hangUp(): void {
      isCut = true
      underWay = []
      for (const { events } of [host, guest]) events.emit('ended', { by: 'lost' as never })
    },
  }
}
