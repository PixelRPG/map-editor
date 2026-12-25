/** A change that a toast names, and the way back from it. */
export interface UndoOffer {
  undo(): void
  /**
   * What the change left behind, read anew each time: a value that compares
   * with `===`, so objects as JSON. Read only what `undo` would write over.
   */
  left(): unknown
}

/** The part of a toast this needs. */
export interface OfferedToast {
  dismiss(): void
}

/** Where somebody is, and how to come back to a toast later. */
export interface UndoPlace {
  /** The page that is open now, as any name of it. */
  page(): string
  later(ms: number, then: () => void): void
}

/** How long the Undo of a delete can be pressed at least, on whatever page. */
export const STAYS_MS = 10_000

/** By then the page of what was deleted has given way to the one behind it. */
const PAGE_CHOSEN_MS = 1000

interface Entry<T> extends UndoOffer {
  readonly was: unknown
  toast: T | null
  /** The page it stays with; `null` while it stays anyway, `undefined` for a toast with a time of its own. */
  page?: string | null
}

/**
 * The one rule for an Undo in a toast: it takes back what the toast names, or
 * the toast is gone. An offer stands while {@link UndoOffer.left} reads as it
 * did right after the change. Once somebody changed that very thing, or took
 * the change back another way, its Undo would destroy the newer work.
 *
 * The Undo of a delete `stays`: as long as the page it was deleted on is open,
 * and {@link STAYS_MS} at least. Such a toast must have no time of its own.
 */
export class UndoToasts<T extends OfferedToast> {
  private readonly open = new Set<Entry<T>>()

  constructor(private readonly place: UndoPlace = { page: () => '', later: () => {} }) {}

  /** Offer `offer` in the toast `show` puts up; that calls `press` for its button. */
  offer(offer: UndoOffer, show: (press: () => void) => T, stays = false): T {
    const entry: Entry<T> = { undo: () => offer.undo(), left: () => offer.left(), was: offer.left(), toast: null }
    this.open.add(entry)
    if (stays) this.stayWithPage(entry)
    entry.toast = show(() => {
      if (!this.open.has(entry)) return
      const stands = entry.left() === entry.was
      // A toast button does not close its toast.
      this.withdraw(entry)
      if (stands) entry.undo()
    })
    return entry.toast
  }

  /** Something changed: take away the toasts whose Undo no longer fits. */
  refresh(): void {
    for (const entry of [...this.open]) if (entry.left() !== entry.was) this.withdraw(entry)
  }

  /** Somebody opened another page: take away what stayed long enough with the one before. */
  moved(): void {
    const page = this.place.page()
    for (const entry of [...this.open]) if (entry.page != null && entry.page !== page) this.withdraw(entry)
  }

  private stayWithPage(entry: Entry<T>): void {
    let page = ''
    entry.page = null
    this.place.later(PAGE_CHOSEN_MS, () => {
      page = this.place.page()
    })
    this.place.later(STAYS_MS, () => {
      entry.page = page
      if (this.open.has(entry)) this.moved()
    })
  }

  /** Another project: no Undo may reach into it. */
  clear(): void {
    for (const entry of [...this.open]) this.withdraw(entry)
  }

  /** The toast went by itself. */
  closed(toast: T): void {
    for (const entry of this.open) if (entry.toast === toast) this.open.delete(entry)
  }

  private withdraw(entry: Entry<T>): void {
    this.open.delete(entry)
    entry.toast?.dismiss()
  }
}
