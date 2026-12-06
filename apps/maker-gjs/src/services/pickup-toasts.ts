/**
 * One toast per pickup. A gear pickup that equips itself is announced by
 * two engine events (`item-picked-up`, then `equipment-changed` with
 * `auto`) in the same turn, and "You got it" followed by "You are holding
 * it" would be two toasts for one thing. Pickups wait one idle turn, so
 * the second event can still say "and you are holding it".
 */
export class PickupToasts {
  private pending: Array<{ itemId: string; qty: number }> = []
  private held = new Set<string>()

  constructor(
    private readonly _show: (itemId: string, qty: number, held: boolean) => void,
    /** Runs `flush` after the current event chain has finished. */
    private readonly _defer: (flush: () => void) => void,
  ) {}

  picked(itemId: string, qty: number): void {
    this.pending.push({ itemId, qty })
    if (this.pending.length === 1) this._defer(() => this.flush())
  }

  /** `itemId` equipped itself as part of a pickup. */
  heldNow(itemId: string): void {
    this.held.add(itemId)
  }

  private flush(): void {
    const pending = this.pending
    const held = this.held
    this.pending = []
    this.held = new Set()
    for (const { itemId, qty } of pending) this._show(itemId, qty, held.has(itemId))
  }
}
