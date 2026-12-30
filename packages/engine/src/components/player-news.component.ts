import { Component } from 'excalibur'
import type { PlayerNews } from '../services/play-along-menu.ts'

/** Who came, went, lost their gamepad or gave things away, until the players were told, on the session singleton. Runtime only and never saved. */
export class PlayerNewsComponent extends Component {
  constructor(
    /** Told one after the other. */
    public news: PlayerNews[] = [],
    /** How long the first one has been there to read. */
    public shownMs = 0,
  ) {
    super()
  }
}
