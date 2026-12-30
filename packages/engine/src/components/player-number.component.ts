import { Component } from 'excalibur'

/**
 * On a hero in a scene that looks on: the number their player goes by where the
 * run is led, and their name if they gave one there. The seats of this device say nothing about it. Runtime and local:
 * never saved, and it crosses with who is there.
 */
export class PlayerNumberComponent extends Component {
  constructor(
    public number: number,
    public name?: string,
  ) {
    super()
  }
}
