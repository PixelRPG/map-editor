import type { DeviceLine } from './device-line.ts'

/** How long the seat of somebody who got lost is kept: a device that sleeps for a moment or changes the network, or an app that is started again by a child. */
export const RETURN_MS = 180_000

/** Who sits where, as the host sees it. */
export interface GuestSeat {
  /** From 1 on, the same for the whole visit. */
  readonly seat: number
  /** `false`: the line broke, and the seat is kept for them. */
  readonly isHere: boolean
}

/** A seat with the ticket for it, to keep it over the end of an app. Whoever has the ticket has the seat: never show or log it. */
export interface KeptSeat {
  readonly seat: number
  readonly ticket: string
}

/** What the host says to a guest at the door. The ticket is for coming back to the same seat. */
export type Admission =
  | { ticket: string; seat: number; isBack: boolean }
  | { refused: 'full' | 'not-found' | 'turned-away' | 'not-answered' | 'too-late' | 'is-building' }

/** What a seat needs to know of a line. */
type SeatLine = Pick<DeviceLine, 'events' | 'replace'>

interface Taken {
  seat: number
  ticket: string
  line: SeatLine | null
  timer: ReturnType<typeof setTimeout> | null
}

/**
 * The seats for guests at a host. A guest is let in, or not, in the one moment
 * its hello is read, so it does not matter how many come at once.
 *
 * Whoever got lost comes back with the ticket the host gave them. Without it
 * nobody is taken for anybody: a name or a device can be claimed by others.
 */
export class GuestSeats {
  private taken: Taken[] = []
  private isClosed = false

  constructor(
    private readonly count: number,
    private readonly returnMs = RETURN_MS,
    private readonly onChange: (seats: readonly GuestSeat[]) => void = () => {},
    /** Of the door before this one: they are waited for as if their line had just broken. */
    kept: readonly KeptSeat[] = [],
  ) {
    for (const { seat, ticket } of kept.slice(0, count)) {
      const place: Taken = { seat, ticket, line: null, timer: null }
      this.taken.push(place)
      this.awaySince(place)
    }
  }

  get list(): readonly GuestSeat[] {
    return this.taken.map(({ seat, line }) => ({ seat, isHere: line !== null })).sort((a, b) => a.seat - b.seat)
  }

  /** Everybody's, also of those who are away. */
  get tickets(): readonly KeptSeat[] {
    return this.taken.map(({ seat, ticket }) => ({ seat, ticket }))
  }

  /** Whether this ticket brings somebody back. */
  knows(ticket: unknown): boolean {
    return this.taken.some((one) => one.ticket === ticket)
  }

  /** Whether somebody new would get a seat. */
  get hasRoom(): boolean {
    return !this.isClosed && (this.taken.length < this.count || this.taken.some(({ line }) => line === null))
  }

  admit(line: SeatLine, ticket: unknown): Admission {
    if (this.isClosed) return { refused: 'not-found' }
    const own = this.taken.find((one) => one.ticket === ticket)
    const place = own ?? this.newPlace()
    if (!place) return { refused: 'full' }
    const before = place.line
    this.sitDown(place, line)
    // They are back before we noticed that they were gone.
    before?.replace()
    this.onChange(this.list)
    return { ticket: place.ticket, seat: place.seat, isBack: own !== undefined }
  }

  /** Nobody waits any longer for whoever got lost from this seat; their ticket is worth nothing now. Whoever is there stays. */
  giveUp(seat: number): void {
    const place = this.taken.find((one) => one.seat === seat && one.line === null)
    if (place) this.free(place)
  }

  /** Nobody comes in any more, so no seat is kept. Who is in stays. */
  close(): void {
    this.isClosed = true
    for (const place of this.taken.filter(({ line }) => line === null)) this.free(place)
  }

  private sitDown(place: Taken, line: SeatLine): void {
    if (place.timer !== null) clearTimeout(place.timer)
    place.timer = null
    place.line = line
    line.events.on('ended', ({ by }) => {
      if (place.line !== line) return
      place.line = null
      const mayReturn = !this.isClosed && (by === 'lost' || by === 'slow')
      if (!mayReturn) return this.free(place)
      this.awaySince(place)
      this.onChange(this.list)
    })
  }

  /** Behind all the others, so that the first who is away has been so for longest. */
  private awaySince(place: Taken): void {
    this.taken = [...this.taken.filter((one) => one !== place), place]
    place.timer = setTimeout(() => this.free(place), this.returnMs)
  }

  private free(place: Taken): void {
    this.remove(place)
    this.onChange(this.list)
  }

  private remove(place: Taken): void {
    if (place.timer !== null) clearTimeout(place.timer)
    this.taken = this.taken.filter((one) => one !== place)
  }

  /** A seat nobody has, else the one that has been kept longest for nothing: whoever is there goes first. */
  private newPlace(): Taken | null {
    if (this.taken.length >= this.count) {
      const kept = this.taken.find(({ line }) => line === null)
      if (!kept) return null
      this.remove(kept)
    }
    const used = this.taken.map(({ seat }) => seat)
    const seat = Array.from({ length: this.count }, (_, at) => at + 1).find((one) => !used.includes(one)) ?? 1
    const place: Taken = { seat, ticket: newTicket(), line: null, timer: null }
    this.taken.push(place)
    return place
  }
}

/** 128 random bits, so that nobody guesses the ticket of somebody else. */
function newTicket(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
