import { Component } from 'excalibur'

/**
 * On an enemy that something was thrown at: until `untilMs` of the fight's clock it stands still and
 * hurts nobody. On the device that leads; the stars themselves are drawn by `SeenStarsSystem`.
 */
export class SeesStarsComponent extends Component {
  constructor(public untilMs: number) {
    super()
  }
}
