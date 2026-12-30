import { Component } from 'excalibur'
import { type AskData, newAskData } from '../services/ask-state.ts'

/**
 * The question that is open right now — data on the session singleton,
 * written only by `AskSystem`. Of an open
 * question only what is asked crosses the line, not the row somebody is on.
 */
export class AskStateComponent extends Component implements AskData {
  public highlight: number
  public read: number | null
  /** `AskLayout.hidesBox` of the rows on the screen. */
  public hidesBox = false
  public confirmWasHeld: boolean
  public cancelWasHeld: boolean
  public menuWas: number | null
  public readonly count: number
  public readonly cancelIndex: number | null

  constructor(
    public readonly ids: readonly string[],
    public readonly labels: readonly string[],
    cancelId: string | undefined,
    /** Which question it is, for whoever answers it; 0 = one without a number. */
    public readonly number = 0,
  ) {
    super()
    const index = cancelId === undefined ? -1 : ids.indexOf(cancelId)
    const fresh = newAskData(ids.length, index < 0 ? null : index)
    this.count = fresh.count
    this.cancelIndex = fresh.cancelIndex
    this.highlight = fresh.highlight
    this.read = fresh.read
    this.confirmWasHeld = fresh.confirmWasHeld
    this.cancelWasHeld = fresh.cancelWasHeld
    this.menuWas = fresh.menuWas
  }
}
