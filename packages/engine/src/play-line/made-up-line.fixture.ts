/** Two devices without a network: a line that is late, loses and disorders, by a clock the test moves. */

import { dice } from '../dice.test-data.ts'
import { LineEvents } from '../sync/line-events.ts'
import type { DeviceLineEvents, LineMessage } from '../sync/device-line.ts'
import type { PlayLine } from './long-messages.ts'

export { dice }

export interface Weather {
  /** One way, in ms. */
  readonly delayMs?: number
  /** Up to so much more, another one for each message. */
  readonly jitterMs?: number
  /** The share of the fast messages that never comes. */
  readonly loss?: number
  /** That share of the sure messages gets lost on its way, too: it is sent again and comes a way there and back later, and all behind it wait for it. */
  readonly losesSure?: boolean
  /** So much fits through each way, sure and fast behind one another. Absent = everything at once. */
  readonly kbitPerSecond?: number
  readonly seed?: number
}

interface OnTheWay {
  readonly atMs: number
  readonly to: 'host' | 'guest'
  readonly tell: () => void
}

export function madeUpLine(
  now: () => number,
  { delayMs = 0, jitterMs = 0, loss = 0, losesSure = false, kbitPerSecond, seed = 1 }: Weather = {},
) {
  const roll = dice(seed)
  const sent = { messages: 0, fast: 0, bytes: 0, fastBytes: 0, longest: 0 }
  let isCut = false
  let asleep: OnTheWay['to'] | null = null
  let underWay: OnTheWay[] = []
  const end = (who: OnTheWay['to']) => {
    const events = new LineEvents<DeviceLineEvents>()
    return { who, events, lastMs: 0, freeMs: 0 }
  }
  const [host, guest] = [end('host'), end('guest')]

  /** How long until the last of it has left. */
  const leavesIn = (to: typeof host, length: number) => {
    if (kbitPerSecond === undefined) return 0
    to.freeMs = Math.max(to.freeMs, now()) + (length * 8) / kbitPerSecond
    return to.freeMs - now()
  }

  const lineTo = (from: typeof host, to: typeof host): PlayLine => ({
    events: from.events,
    // The sure channel keeps its order, and what waits for a line that is gone comes when it is back.
    send(message) {
      const text = JSON.stringify(message)
      sent.messages++
      sent.bytes += text.length
      sent.longest = Math.max(sent.longest, text.length)
      let atMs = now() + leavesIn(to, text.length) + delayMs + roll() * jitterMs
      while (losesSure && roll() < loss) atMs += 2 * delayMs + roll() * jitterMs
      to.lastMs = Math.max(to.lastMs, atMs)
      underWay.push({
        atMs: to.lastMs,
        to: to.who,
        tell: () => to.events.emit('message', JSON.parse(text) as LineMessage),
      })
    },
    sendFast(message) {
      const text = JSON.stringify(message)
      sent.fast++
      sent.fastBytes += text.length
      const leaves = leavesIn(to, text.length)
      if (isCut || roll() < loss) return
      const atMs = now() + leaves + delayMs + roll() * jitterMs
      underWay.push({ atMs, to: to.who, tell: () => to.events.emit('fast-message', JSON.parse(text) as LineMessage) })
    },
  })

  return {
    host: lineTo(host, guest),
    guest: lineTo(guest, host),
    sent,
    /** Hand over what is due. Call it whenever the clock was moved. */
    deliver(): void {
      if (isCut) return
      const due = underWay.filter(({ atMs, to }) => atMs <= now() && to !== asleep)
      underWay = underWay.filter((one) => !due.includes(one))
      // As they were sent, where two come in the same moment.
      for (const { tell } of due.sort((a, b) => a.atMs - b.atMs)) tell()
    },
    /** That device stands still and reads nothing: what comes waits for it. */
    sleep(who: OnTheWay['to'] | null): void {
      asleep = who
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
