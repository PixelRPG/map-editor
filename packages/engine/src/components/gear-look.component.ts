import { Component } from 'excalibur'
import type { Facing } from '../types/data/index.ts'
import type { FigureLayer, FigureLayerKey } from './figure-layers.component.ts'

/** One piece of gear as it is seen now, and for which look of the figure it was laid out. */
export interface ShownGear {
  readonly itemId: string
  readonly facing: Facing
  /** The height of the figure's picture, in px. */
  readonly figureHeight: number
  readonly sheetId: string | null
  /** It showed a picture of its own, like somebody asleep. */
  readonly isPosed: boolean
  readonly layer: FigureLayer
}

/** What is seen of the gear of somebody, by the layer it is on. Runtime only: each device works it out from the record. */
export class GearLookComponent extends Component {
  public readonly shown: Partial<Record<FigureLayerKey, ShownGear>> = {}
}
