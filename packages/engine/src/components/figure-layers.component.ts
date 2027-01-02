import { type Actor, Component, type Graphic } from 'excalibur'

/** What can be fixed to a figure, from back to front. */
export const FIGURE_LAYERS = ['shadow', 'body', 'charm', 'head', 'held', 'carried', 'hands', 'stars'] as const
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
  /**
   * What is drawn of it with the picture `figure` shows at that moment, where it goes along with each
   * step. Asked while drawing: a figure turns to its next step only then. `picture` is how it stands.
   */
  readonly ofStep?: (figure: Actor) => StepPicture | null
}

/** One picture of a layer that goes along with the steps, and how far down its middle is. */
export interface StepPicture {
  readonly picture: Graphic
  readonly y: number
}

/** Where the whole picture of a figure is, from where it stands, with all that is fixed to it. The feet stay. */
export interface FigureMove {
  readonly x: number
  readonly y: number
  /** In radians, clockwise. */
  readonly turn?: number
  /** It was thrown, and is not where it stands: in the air or in the water. */
  readonly isThrown?: boolean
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
