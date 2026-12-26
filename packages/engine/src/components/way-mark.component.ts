import { Component, type Entity } from 'excalibur'
import type { WayMarkPicture } from '../services/way-mark.ts'

/** The mark on the ground where a tap leads the hero, or the cross where it does not. Runtime only. */
export class WayMarkComponent extends Component {
  /** The picture that is drawn; `null` before the first. */
  public shown: WayMarkPicture | null = null
  public ageMs = 0

  constructor(
    public readonly says: 'here' | 'no',
    /** The thing it goes along with; `null` = it lies on the ground. */
    public readonly on: Entity | null = null,
  ) {
    super()
  }
}
