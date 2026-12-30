import { Component, type Graphic } from 'excalibur'

/** What can be fixed to a figure, from back to front. */
export const FIGURE_LAYERS = ['body', 'head', 'held', 'carried', 'hands'] as const
export type FigureLayerKey = (typeof FIGURE_LAYERS)[number]

/** A picture fixed to a figure. */
export interface FigureLayer {
  readonly picture: Graphic
  /** From where `x` and `y` count: the middle of the figure's picture, its hand, or the top of its head (`figurePoints`). */
  readonly at: 'middle' | 'hand' | 'head'
  /** The way from there to the middle of `picture`, in px of the map. */
  readonly x: number
  readonly y: number
  /** In radians, clockwise. */
  readonly turn?: number
  readonly isMirrored?: boolean
  /** Drawn behind the figure, as what is in the hand of somebody who looks away from the viewer. */
  readonly isBehind?: boolean
}

/** Where the whole picture of a figure is, from where it stands, with all that is fixed to it. The feet stay. */
export interface FigureMove {
  readonly x: number
  readonly y: number
  /** In radians, clockwise. */
  readonly turn?: number
}

/**
 * What is drawn with a figure beside its own picture, and how all of it is moved. Written with
 * `setFigureLayer` and `moveFigure`, drawn by `FigureLayersSystem`. Runtime only: each device
 * works it out for itself.
 */
export class FigureLayersComponent extends Component {
  public readonly layers: Partial<Record<FigureLayerKey, FigureLayer>> = {}
  public move: FigureMove | null = null
}
