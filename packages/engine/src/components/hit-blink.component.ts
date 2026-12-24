import { Component } from 'excalibur'

/** An enemy that was just hit and blinks. Runtime only. */
export class HitBlinkComponent extends Component {
  constructor(public startedAtMs: number) {
    super()
  }
}
