import { Component, type Graphic } from 'excalibur'
import type { SunkAnimation } from '../services/sunk-animation.ts'
import type { CharacterAnimationRole, Facing, SheetPoints } from '../types/data/index.ts'

/** What a figure can show while it walks and after it. */
export interface FigurePictures {
  /** Per role, holes already filled with what the sheet has for the same direction. */
  readonly byRole: Partial<Record<CharacterAnimationRole, Graphic>>
  /** The picture the author gave it. */
  readonly authored: Graphic
  /** The authored picture is one of its own, like somebody asleep: it comes back whenever the figure stands. */
  readonly hasPose: boolean
}

/** What of a figure is the same however it stands. */
export interface FigureSheet {
  readonly sheetId: string
  /** What somebody put right on the sheet (`services/set-points.ts`). */
  readonly points: SheetPoints | undefined
  /** The way the picture looks that the author gave it; `null` for one that is of no side. */
  readonly authoredFacing: Facing | null
}

/**
 * Which way a placed figure looks and whether its feet move, on somebody who
 * has walked or turned in this run (`services/figure-picture.ts`), or who
 * holds or wears something. The hero
 * has {@link PlayerActorComponent} instead.
 *
 * Runtime only. A figure that gets another picture gets a new one of these.
 */
export class FigureComponent extends Component {
  /** `null` until it first looked anywhere: until then it shows the authored picture. */
  public facing: Facing | null = null
  public moving = false
  /** How deep the picture shown now is in water: `GroundEffectComponent.sunkPx` as of the last look. */
  public sunkPx = 0
  /** Its pictures cut for one depth; made the first time it stands that deep. */
  public readonly sunk = new Map<Graphic, SunkAnimation>()

  /** @param pictures `null` for a figure whose sheet has no pictures to walk with. */
  constructor(
    public readonly pictures: FigurePictures | null,
    public readonly sheet: FigureSheet | null = null,
  ) {
    super()
  }
}
