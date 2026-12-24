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

interface Entry<T> extends UndoOffer {
  readonly was: unknown
  toast: T | null
}

/**
 * The one rule for an Undo in a toast: it takes back what the toast names, or
 * the toast is gone. An offer stands while {@link UndoOffer.left} reads as it
 * did right after the change. Once somebody changed that very thing, or took
 * the change back another way, its Undo would destroy the newer work.
 */
export class UndoToasts<T extends OfferedToast> {
  private readonly open = new Set<Entry<T>>()

  /** Offer `offer` in the toast `show` puts up; that calls `press` for its button. */
  offer(offer: UndoOffer, show: (press: () => void) => T): T {
    const entry: Entry<T> = { undo: () => offer.undo(), left: () => offer.left(), was: offer.left(), toast: null }
    this.open.add(entry)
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
