import { Component } from 'excalibur'

/**
 * What {@link PlayerSystem} remembers of the whole scene, on the session
 * singleton: the edge between editor and run, and whose the camera is. What is
 * true of one hero only is on that hero, {@link PlayerActorComponent}.
 */
export class PlayerSessionComponent extends Component {
  /** Previous-tick runtime-mode flag — drives editor↔runtime transition detection. */
  public wasInRuntime = false
  /** Whether the camera follows the hero of the player at this device. */
  public cameraLocked = false
}
