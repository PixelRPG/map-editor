import { Component } from 'excalibur'

/**
 * How much of the hero another system leaves to be seen, 0 to 1.
 * `HeroOpacitySystem` puts it on the picture; it alone writes that. Runtime only.
 */
export class OpacityFactorComponent extends Component {
  constructor(public factor: number) {
    super()
  }
}
