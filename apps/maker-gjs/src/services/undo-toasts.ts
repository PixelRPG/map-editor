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

/** How long the Undo of a delete can be pressed at least: after the delete, and after leaving its page. */
export const STAYS_MS = 10_000

/** By then the page of what was deleted has given way to the one behind it. */
const PAGE_CHOSEN_MS = 1000

interface Entry<T> extends UndoOffer {
  readonly was: unknown
  toast: T | null
  readonly show: () => T
  /** The page it stays with; `null` while it stays anyway, `undefined` for a toast with a time of its own. */
  page?: string | null
  /** Its page was left, and this is the way out it is on; another one when somebody came back in between. */
  leaving?: object
}

/**
 * The one rule for an Undo in a toast: it takes back what the toast names, or
 * the toast is gone. An offer stands while {@link UndoOffer.left} reads as it
 * did right after the change. Once somebody changed that very thing, or took
 * the change back another way, its Undo would destroy the newer work.
 *
 * The Undo of a delete `stays`: as long as the page it was deleted on is open.
 * Whoever leaves that page can still press it for {@link STAYS_MS}, and finds it
 * again on the way back. Such a toast must have no time of its own.
 */
export class UndoToasts<T extends OfferedToast> {
  private readonly open = new Set<Entry<T>>()

  constructor(private readonly place: UndoPlace = { page: () => '', later: () => {} }) {}

  /** Offer `offer` in the toast `show` puts up; that calls `press` for its button. */
  offer(offer: UndoOffer, show: (press: () => void) => T, stays = false): T {
    const press = () => {
      if (!this.open.has(entry)) return
      const stands = entry.left() === entry.was
      // A toast button does not close its toast.
      this.withdraw(entry)
      if (stands) entry.undo()
    }
    const entry: Entry<T> = {
      undo: () => offer.undo(),
      left: () => offer.left(),
      was: offer.left(),
      toast: null,
      show: () => show(press),
    }
    this.open.add(entry)
    if (stays) this.stayWithPage(entry)
    const toast = entry.show()
    entry.toast = toast
    return toast
  }

  /** Something changed: take away the toasts whose Undo no longer fits. */
  refresh(): void {
    for (const entry of [...this.open]) if (entry.left() !== entry.was) this.withdraw(entry)
  }

  /** Somebody opened another page: what stays with the one before goes in a while, and comes back with it. */
  moved(): void {
    const page = this.place.page()
    for (const entry of this.open) {
      if (entry.page == null) continue
      if (entry.page !== page) this.leave(entry)
      else {
        entry.leaving = undefined
        entry.toast ??= entry.show()
      }
    }
  }

  private leave(entry: Entry<T>): void {
    if (entry.leaving) return
    const leaving = {}
    entry.leaving = leaving
    this.place.later(STAYS_MS, () => {
      if (entry.leaving !== leaving || !this.open.has(entry)) return
      const toast = entry.toast
      // Before it is dismissed: `closed` would forget the offer with it.
      entry.toast = null
      toast?.dismiss()
    })
  }

  private stayWithPage(entry: Entry<T>): void {
    entry.page = null
    this.place.later(PAGE_CHOSEN_MS, () => {
      entry.page = this.place.page()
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
