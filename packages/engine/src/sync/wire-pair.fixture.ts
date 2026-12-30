import { TextWire } from './text-wire.ts'

/** What becomes of what one end sends. */
interface Way {
  /** Nothing arrives, and nobody is told: as with a phone that is asleep. */
  isDead: boolean
  readonly frames: string[]
}

/** Both ends of a socket without a network. Everything arrives in order, a moment later. */
export function wirePair() {
  const [toHost, toGuest]: Way[] = [
    { isDead: false, frames: [] },
    { isDead: false, frames: [] },
  ]
  const end = (way: Way, other: () => TextWire) =>
    new TextWire({
      send(text) {
        way.frames.push(text)
        if (!way.isDead) queueMicrotask(() => other().frame(text))
      },
      close(code) {
        if (!way.isDead) queueMicrotask(() => other().cut(code))
      },
    })
  const guest: TextWire = end(toHost, () => host)
  const host: TextWire = end(toGuest, () => guest)
  return {
    guest,
    host,
    toHost,
    toGuest,
    fallSilent() {
      toHost.isDead = true
      toGuest.isDead = true
    },
    /** The network takes the socket away from both. */
    tear() {
      guest.cut(1006)
      host.cut(1006)
    },
  }
}
