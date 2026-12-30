import type { Knock } from '../sync/door-questions.ts'

export interface BrowserWay {
  readonly address: string
  /** The same with the code, for the camera of a phone: rows from the top, `#` for a dark field. */
  readonly square?: readonly string[]
}

export interface DoorOpen {
  readonly at: 'open'
  readonly code: string
  /** Devices nearby see the game without the code. `null` = no app can come in, only a browser. */
  readonly isListed: boolean | null
  /** For whoever has no app: what they open in a browser, or why that leads nowhere. Absent where the host knows no such way. */
  readonly browser?: BrowserWay | { readonly lacks: 'no-home' | 'failed' }
}

/** How the door for other devices stands. */
export type DoorNow =
  | { readonly at: 'opening' }
  | DoorOpen
  /** `why`: the host's sentence, in the language of the player. */
  | { readonly at: 'failed'; readonly why: string }

/** What an engine knows of the way to other devices. The way itself is the host's: a network, a relay. */
interface Way {
  /** Opens the door, or tries again. */
  readonly open: () => void
  readonly now: DoorNow | null
  /** Somebody is there, and a person has to say whether they come in. */
  readonly knock: Knock | null
}

/** Per engine, like the seats: the door stays open while the maps change. */
const ways = new WeakMap<object, Way>()

/** The host can let other devices in: from now on a game for several offers it. `null` = no more. */
export function offerOtherDevices(engine: object, open: (() => void) | null): void {
  if (open) ways.set(engine, { open, now: null, knock: null })
  else ways.delete(engine)
}

/** `null` where the host knows no way to another device. */
export function otherDevicesOf(engine: object): Way | null {
  return ways.get(engine) ?? null
}

/** Whoever waits for somebody reads how the door stands. */
export function noteDoor(engine: object, now: DoorNow | null): void {
  const way = ways.get(engine)
  if (way) ways.set(engine, { ...way, now })
}

/** Ask the people here about somebody; `null` = the question is over, however it ended. */
export function noteKnock(engine: object, knock: Knock | null): void {
  const way = ways.get(engine)
  if (way) ways.set(engine, { ...way, knock })
}
