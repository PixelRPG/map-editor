import { Component } from 'excalibur'

/** Somebody or something that was just hit and blinks. Runtime only. */
export class HitBlinkComponent extends Component {
  constructor(public startedAtMs: number) {
    super()
  }
}
