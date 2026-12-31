import { Component } from 'excalibur'

/**
 * On a thing that was thrown and is still in the air. It is on the tile where it lands from the
 * moment of the throw, so nobody walks in there and no save is wrong; only nobody can lift it yet.
 * On the device that leads.
 */
export class FliesComponent extends Component {
  constructor(public leftMs: number) {
    super()
  }
}
