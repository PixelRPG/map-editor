import { Component, type Entity } from 'excalibur'
import type { SkinIcon } from '../services/skin-sheet.ts'

/** Filled out of total, as the hearts show it. */
export interface HudPips {
  readonly filled: number
  readonly total: number
  /** The faint half of a blink: whoever they belong to was hit, and cannot see it on their hero. */
  readonly isFaint?: true
}

/** The pips of one of several players, by the number they go by. */
export interface HudPipRow extends HudPips {
  readonly number: number
  /** They sit out, and come back with so many pips. `filled` says how many of these are there by now, in quarters. */
  readonly rests?: number
}

/** The pips of all who play, in the order they are drawn. */
export interface HudPipRows {
  readonly rows: readonly HudPipRow[]
}

/** A counter's number that is one player's, by the number they go by. */
export interface HudPlayerCount {
  readonly count: number
  readonly player: number
}

/** Words with an icon of their own, as a `line` shows them. */
export interface HudLine {
  readonly icon?: SkinIcon
  readonly text: string
  /** Whom it is for, by the numbers they go by; absent = for whoever reads it. */
  readonly players?: readonly number[]
}

/** The words of a prompt with more to say than one word: where several play, a line for each who has words of their own. */
export interface HudLines {
  readonly lines: readonly Required<Pick<HudLine, 'text' | 'players'>>[]
  /** Another icon than that of the slot. */
  readonly icon?: SkinIcon
}

/** What a slot shows: pips, a counter's number, a prompt's word or lines, or a line. */
export type HudSlotValue = HudPips | HudPipRows | HudPlayerCount | HudLine | HudLines | number | string

/** The same words for the same value: to compare two, and to find the picture of one. */
export function hudValueKey(value: HudSlotValue): string {
  if (typeof value !== 'object') return `${typeof value}|${value}`
  if ('text' in value) return `line|${value.icon}|${value.players?.join('+') ?? ''}|${value.text}`
  if ('lines' in value)
    return `lines${value.icon ?? ''}|${value.lines.map(({ text, players }) => `${players.join('+')}:${text}`).join('|')}`
  if ('count' in value) return `count|${value.player}|${value.count}`
  if ('rows' in value)
    return `rows|${value.rows.map((row) => `${row.number}:${row.filled}/${row.total}${row.isFaint ? 'f' : ''}${row.rests === undefined ? '' : `z${row.rests}`}`).join('|')}`
  return `pips|${value.filled}/${value.total}${value.isFaint ? 'f' : ''}`
}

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
