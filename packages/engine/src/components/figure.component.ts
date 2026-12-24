import { Component, type Graphic } from 'excalibur'
import type { CharacterAnimationRole, Facing } from '../types/data/index.ts'

/** What a figure can show while it walks and after it. */
export interface FigurePictures {
  /** Per role, holes already filled with what the sheet has for the same direction. */
  readonly byRole: Partial<Record<CharacterAnimationRole, Graphic>>
  /** The picture the author gave it. */
  readonly authored: Graphic
  /** The authored picture is one of its own, like somebody asleep: it comes back whenever the figure stands. */
  readonly hasPose: boolean
}

/**
 * Which way a placed figure looks and whether its feet move, on somebody who
 * has walked or turned in this run (`services/figure-picture.ts`). The hero
 * has {@link PlayerActorComponent} instead.
 *
 * Runtime only. A figure that gets another picture gets a new one of these.
 */
export class FigureComponent extends Component {
  /** `null` until it first looked anywhere: until then it shows the authored picture. */
  public facing: Facing | null = null
  public moving = false

  /** @param pictures `null` for a figure whose sheet has no pictures to walk with. */
  constructor(public readonly pictures: FigurePictures | null) {
    super()
  }
}
