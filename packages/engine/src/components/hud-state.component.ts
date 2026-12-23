import { Component } from 'excalibur'

/** Filled out of total, as the hearts show it. */
export interface HudPips {
  readonly filled: number
  readonly total: number
}

/** What a slot shows: pips, a counter's number or a prompt's line. */
export type HudSlotValue = HudPips | number | string

/**
 * What the HUD slots show now, on the session singleton. Written through
 * `setHudSlot` by the game system that declares the slot, read by `HudSystem`,
 * which alone clears `dirty`.
 */
export class HudStateComponent extends Component {
  /** By `HudSlotSpec.id`. A slot without a value is not on screen. */
  public readonly values = new Map<string, HudSlotValue>()
  /** Slots whose value changed since they were last drawn. */
  public readonly dirty = new Set<string>()
}
