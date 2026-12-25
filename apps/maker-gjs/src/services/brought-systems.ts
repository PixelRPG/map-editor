/** The game's parts, as {@link BroughtSystems} reads and switches them. */
export interface SwitchedParts {
  isOn(id: string): boolean
  set(id: string, on: boolean): void
  /** Whether anything in the project needs the part. */
  isUsed(id: string): boolean
}

/**
 * Parts of the game that came along with an action ("Comes along" needs
 * Friends). They go again with the last thing that needs them, whether that was
 * deleted or taken back, and come back with it. As soon as somebody switches
 * one by hand, it is theirs.
 */
export class BroughtSystems {
  /** By id: whether it is on by us now, and whether something was seen that needs it. */
  private readonly brought = new Map<string, { on: boolean; seen: boolean }>()

  constructor(private readonly parts: SwitchedParts) {}

  bring(id: string): void {
    this.brought.set(id, { on: true, seen: this.parts.isUsed(id) })
  }

  /** Something in the project changed. */
  refresh(): void {
    for (const [id, state] of [...this.brought]) {
      if (this.parts.isOn(id) !== state.on) {
        this.brought.delete(id)
        continue
      }
      const isUsed = this.parts.isUsed(id)
      state.seen ||= isUsed
      // An action in a form that is not stored yet needs it, and nobody can see that from here.
      if (!state.seen || isUsed === state.on) continue
      state.on = isUsed
      this.parts.set(id, isUsed)
    }
  }

  /** Another project. */
  clear(): void {
    this.brought.clear()
  }
}
