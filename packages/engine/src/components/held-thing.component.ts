import { Component } from 'excalibur'
import type { Facing } from '../types/data/index.ts'
import type { FigureLayer } from './figure-layers.component.ts'

/** What is seen in the hand of a hero, and for which look of theirs it was laid out. Runtime only: each device works it out from the record. */
export class HeldThingComponent extends Component {
  constructor(
    public readonly itemId: string,
    public readonly facing: Facing,
    /** The height of the figure's picture, in px. */
    public readonly figureHeight: number,
    public readonly layer: FigureLayer,
  ) {
    super()
  }
}
