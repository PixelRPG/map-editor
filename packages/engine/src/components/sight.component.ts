import { Component } from 'excalibur'

/**
 * How far somebody sees the hero, in tiles. Set by whatever makes a thing come
 * after them (an enemy that chases), so that the search for a place to begin
 * and the ring in the editor need to know nothing about combat.
 */
export class SightComponent extends Component {
  constructor(public readonly tiles: number) {
    super()
  }
}
