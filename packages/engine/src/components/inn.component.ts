import { Component } from 'excalibur'
import type { LocalizedText } from '../types/data/LocalizedText.ts'

/** A place to rest: pay `price` gold, get all hit points back. Pure data, read by `EconomySystem`. */
export class InnComponent extends Component {
  constructor(
    public price: number,
    public line?: LocalizedText,
  ) {
    super()
  }
}
