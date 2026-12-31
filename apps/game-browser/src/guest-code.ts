import { RETURN_MS } from '@pixelrpg/engine/line'

import type { Waiting } from './guest-visit.ts'

/** As it stands behind the address: somebody scanned it, or typed all of it. */
const CODE = /^\/([A-Za-z0-9]{8})$/

type Place = Pick<Location, 'pathname'>
type Past = Pick<History, 'state' | 'replaceState'>
type Shelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const PLACE_KEY = 'pixelrpg.place'

/** What a page needs to come in, and to come back. */
export interface GuestPass {
  readonly code: string | null
  /** Theirs is a place that waits. */
  readonly ticket: string | null
  /** By the clock on the wall: when they were last known to be in the run. */
  readonly seenAt: number | null
  /** They have a place and go back to it by themselves: this page was loaded anew for the game. */
  readonly waiting: Waiting | null
}

/** What another tab of this browser can come back with when this one is closed. */
interface ShelvedPlace {
  readonly code: string
  readonly ticket: string
  readonly seenAt: number
  /** The page that has the place. */
  readonly page: string
}

/** Whether the place of `pass` is still kept for them, as far as this page can know. */
export function isPlaceKept({ seenAt }: Pick<GuestPass, 'seenAt'>, now = Date.now()): boolean {
  return seenAt !== null && now - seenAt < RETURN_MS
}

/**
 * Keeps what brings somebody back to their place: in the past of the tab, for
 * when it is loaded anew, and on `shelf`, for when it is closed and another one
 * opened. Whoever has the ticket has the place, so it is never shown, logged or
 * put into an address, and what is on the shelf is worth nothing after {@link RETURN_MS}.
 */
export class GuestPassKeeper {
  constructor(
    private readonly history: Past,
    /** `undefined`: the browser keeps nothing. Then the place ends with the tab. */
    private readonly shelf: Shelf | undefined,
    /** Another one each time a page is loaded. */
    private readonly page = String(Math.random()),
  ) {}

  /**
   * What this page was opened with. The code lets people in, so it goes out of
   * the address, where others see it and the browser would keep it. The page
   * itself still knows it when it is loaded once more.
   */
  take({ pathname }: Place, now = Date.now()): GuestPass {
    const inAddress = CODE.exec(pathname)?.[1]?.toLowerCase() ?? null
    const own = passIn(this.history.state)
    const code = inAddress ?? own.code
    // A ticket is good at the door it is from.
    const pass = own.ticket !== null && own.code === code ? own : { ...NOTHING, code, ...this.placeAt(code, now) }
    this.history.replaceState(pass, '', '/')
    return pass
  }

  /**
   * They are in the run. To be called now and then, for a page never hears for sure that it
   * ends: a phone just takes it away, and Firefox keeps nothing that is said while it is loaded anew.
   */
  seen(now = Date.now()): void {
    this.history.replaceState({ ...this.own, seenAt: now }, '', '/')
    const place = this.shelved
    if (place?.page === this.page) this.putOnShelf({ ...place, seenAt: now })
  }

  /** `ticket` is what they come back with from now on. `null` = nothing waits for them any more. */
  keep(ticket: string | null, code: string | null, now = Date.now()): void {
    this.history.replaceState({ ...NOTHING, code, ticket, seenAt: ticket === null ? null : now }, '', '/')
    if (ticket !== null && code !== null) this.putOnShelf({ code, ticket, seenAt: now, page: this.page })
    else if (this.shelved?.page === this.page) this.putOnShelf(null)
  }

  /** The page is loaded anew in a moment, and goes back in by itself then. */
  keepWaiting(waiting: Waiting): void {
    this.history.replaceState({ ...this.own, waiting }, '', '/')
  }

  /** They go back to their place on this page. One that is still open somewhere is to let it be. */
  takeOver(): void {
    const place = this.shelved
    if (place && place.ticket === this.own.ticket) this.putOnShelf({ ...place, page: this.page })
  }

  /** Whether another page of this browser has their place by now. */
  get isElsewhere(): boolean {
    const place = this.shelved
    return place !== null && place.ticket === this.own.ticket && place.page !== this.page
  }

  private get own(): GuestPass {
    return passIn(this.history.state)
  }

  /** `code`: at that door only. */
  private placeAt(code: string | null, now: number): Pick<GuestPass, 'code' | 'ticket' | 'seenAt'> | null {
    const place = this.shelved
    if (!place) return null
    if (!isPlaceKept(place, now)) {
      this.putOnShelf(null)
      return null
    }
    const { code: door, ticket, seenAt } = place
    return code === null || code === door ? { code: door, ticket, seenAt } : null
  }

  private get shelved(): ShelvedPlace | null {
    try {
      return placeIn(JSON.parse(this.shelf?.getItem(PLACE_KEY) ?? 'null'))
    } catch {
      return null
    }
  }

  private putOnShelf(place: ShelvedPlace | null): void {
    try {
      if (place) this.shelf?.setItem(PLACE_KEY, JSON.stringify(place))
      else this.shelf?.removeItem(PLACE_KEY)
    } catch {
      // Then the place ends with the tab.
    }
  }
}

const NOTHING = { ticket: null, seenAt: null, waiting: null } as const

function passIn(state: unknown): GuestPass {
  const { code, ticket, seenAt, waiting } = (state ?? {}) as Partial<Record<keyof GuestPass, unknown>>
  const { name, who, isBuilding } = (waiting ?? {}) as Partial<Record<keyof Waiting, unknown>>
  return {
    code: textOf(code),
    ticket: textOf(ticket),
    seenAt: typeof seenAt === 'number' ? seenAt : null,
    waiting: typeof name === 'string' ? { name, who: textOf(who), isBuilding: isBuilding === true } : null,
  }
}

function placeIn(value: unknown): ShelvedPlace | null {
  const { code, ticket, seenAt, page } = (value ?? {}) as Partial<Record<keyof ShelvedPlace, unknown>>
  const isWhole = typeof code === 'string' && typeof ticket === 'string' && typeof seenAt === 'number'
  return isWhole ? { code, ticket, seenAt, page: textOf(page) ?? '' } : null
}

const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null)
