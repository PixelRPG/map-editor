import { Component, type Entity } from 'excalibur'
import type { SkinIcon } from '../services/skin-sheet.ts'

/** Filled out of total, as the hearts show it. */
export interface HudPips {
  readonly filled: number
  readonly total: number
}

/** Words with an icon of their own, as a `line` shows them. */
export interface HudLine {
  readonly icon?: SkinIcon
  readonly text: string
}

/** What a slot shows: pips, a counter's number, a prompt's word or a line. */
export type HudSlotValue = HudPips | HudLine | number | string

/**
 * What the HUD slots show now, on the session singleton. Written through
 * `setHudSlot` by the game system that declares the slot, read by `HudSystem`,
 * which alone clears `dirty`.
 */
export class HudStateComponent extends Component {
  /** By `HudSlotSpec.id`. A slot without a value is not on screen. */
  public readonly values = new Map<string, HudSlotValue>()
  /** By slot id, who and what on the map its value speaks of. The slot keeps off them. */
  public readonly about = new Map<string, readonly Entity[]>()
  /** Slots whose value changed since they were last drawn. */
  public readonly dirty = new Set<string>()
}
