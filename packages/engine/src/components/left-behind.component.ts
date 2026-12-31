import { Component } from 'excalibur'

/** What is seen where a thing was taken away, by the name of that thing (`LeftBehindSystem`). Nothing remembers it: it follows from where the thing is. */
export class LeftBehindComponent extends Component {
  constructor(public readonly placementId: string) {
    super()
  }
}
