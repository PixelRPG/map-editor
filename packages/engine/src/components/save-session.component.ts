import { Component } from 'excalibur'

/**
 * What saving has to remember during a run, on the session singleton.
 * `SaveSystem` sets a new one when a run begins; `ProjectLoader.loadMap`
 * hands it on to the next map.
 */
export class SaveSessionComponent extends Component {
  /** How long the player has played. `MapScene.update` counts it, and a pause does not count. */
  public playTimeMs = 0
  /** The game wants to save by itself as soon as nothing holds it up. */
  public autosaveDue = false
  /** A door was entered: an autosave waits for the other side. */
  public leaving = false
}
