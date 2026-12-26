/** Last tick's buttons, kept by whoever owns the rows. */
export interface MenuPressMemory {
  confirmWasHeld: boolean
  cancelWasHeld: boolean
  /** The menu direction (-1, 0, 1). `null` before the first tick: what is held then moves nothing. */
  menuWas: number | null
}

/** What the devices said this tick. */
export interface MenuPressInput {
  /** -1 up, 1 down, 0 neither. */
  readonly menuY: number
  readonly confirmHeld: boolean
  readonly cancelHeld: boolean
}

export interface MenuPresses {
  /** Rows to move by; one per press, however long it is held. */
  readonly move: number
  readonly confirm: boolean
  readonly cancel: boolean
}

/** What was pressed since the last tick, for the answers of a question and the rows of a menu alike. */
export function menuPresses(memory: MenuPressMemory, input: MenuPressInput): MenuPresses {
  const direction = Math.sign(input.menuY)
  const presses = {
    move: memory.menuWas === null || direction === memory.menuWas ? 0 : direction,
    confirm: input.confirmHeld && !memory.confirmWasHeld,
    cancel: input.cancelHeld && !memory.cancelWasHeld,
  }
  memory.menuWas = direction
  memory.confirmWasHeld = input.confirmHeld
  memory.cancelWasHeld = input.cancelHeld
  return presses
}

/** `row` moved by `move`, around the ends. */
export function wrapRow(row: number, move: number, count: number): number {
  return count > 0 ? (row + move + count) % count : 0
}
