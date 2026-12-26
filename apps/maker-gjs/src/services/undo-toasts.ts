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
  /** The same, down to the one thing whose page is open. */
  thing(): string
  later(ms: number, then: () => void): void
}

/** How long the Undo of a delete can be pressed at least: after the delete, and after leaving its page. */
export const STAYS_MS = 10_000

/** By then the page of what was deleted has given way to the one behind it. */
const PAGE_CHOSEN_MS = 1000

/** How long an Undo is offered. */
export enum UndoLife {
  /** As long as its toast lasts by itself. */
  Toast,
  /** The same, but no longer than the page it belongs to is open. */
  Page,
  /** That of a delete: as long as the page is open, and a while after. Its toast must have no time of its own. */
  Kept,
  /** The same, for what was taken out of the thing that is open: it goes and comes with the page of that one. */
  KeptByThing,
}

interface Entry<T> extends UndoOffer {
  readonly life: UndoLife
  readonly was: unknown
  toast: T | null
  readonly show: () => T
  /** The page it belongs to; `null` while that is not open yet, `undefined` for one that belongs to none. */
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
 * The Undo of a delete is {@link UndoLife.Kept}: as long as the page it was deleted on is open.
 * Whoever leaves that page can still press it for {@link STAYS_MS}, and finds it
 * again on the way back.
 */
export class UndoToasts<T extends OfferedToast> {
  private readonly open = new Set<Entry<T>>()

  constructor(private readonly place: UndoPlace = { page: () => '', thing: () => '', later: () => {} }) {}

  /** Offer `offer` in the toast `show` puts up; that calls `press` for its button. */
  offer(offer: UndoOffer, show: (press: () => void) => T, life = UndoLife.Toast): T {
    const press = () => {
      if (!this.open.has(entry)) return
      const stands = entry.left() === entry.was
      // A toast button does not close its toast.
      this.withdraw(entry)
      if (stands) entry.undo()
    }
    const entry: Entry<T> = {
      life,
      undo: () => offer.undo(),
      left: () => offer.left(),
      was: offer.left(),
      toast: null,
      show: () => show(press),
    }
    this.open.add(entry)
    if (life !== UndoLife.Toast) this.belongToPage(entry)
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
    for (const entry of [...this.open]) {
      if (entry.page == null) continue
      const isLeft = entry.page !== this.pageOf(entry)
      if (isLeft && entry.life === UndoLife.Page) this.withdraw(entry)
      else if (isLeft) this.leave(entry)
      else {
        entry.leaving = undefined
        entry.toast ??= entry.show()
      }
    }
  }

  /** Take `toast` off the screen; its offer comes back with its page. */
  putAway(toast: T): void {
    for (const entry of this.open) if (entry.toast === toast) this.hide(entry)
  }

  private hide(entry: Entry<T>): void {
    const { toast } = entry
    // Before it is dismissed: `closed` would forget the offer with it.
    entry.toast = null
    toast?.dismiss()
  }

  private leave(entry: Entry<T>): void {
    if (entry.leaving) return
    const leaving = {}
    entry.leaving = leaving
    this.place.later(STAYS_MS, () => {
      if (entry.leaving === leaving && this.open.has(entry)) this.hide(entry)
    })
  }

  private pageOf({ life }: Entry<T>): string {
    return life === UndoLife.Kept ? this.place.page() : this.place.thing()
  }

  private belongToPage(entry: Entry<T>): void {
    // Its thing is still there, and so is its page.
    if (entry.life === UndoLife.KeptByThing) {
      entry.page = this.pageOf(entry)
      return
    }
    entry.page = null
    this.place.later(PAGE_CHOSEN_MS, () => {
      entry.page = this.pageOf(entry)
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
