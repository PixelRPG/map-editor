import { Component } from 'excalibur'

/**
 * "The run camera looks at this tile instead of at the hero", on the
 * session singleton. `PlayCameraStrategy` reads it every frame: while it is
 * there for the map on screen the follow yields, and in the frame it is
 * removed the follow is back.
 *
 * ```ts
 * SessionState.set(scene, new CameraFocusComponent(mapId, 12, 4, 400))
 * SessionState.unset(scene, CameraFocusComponent)
 * ```
 *
 * Setting a second focus replaces the first and eases on from wherever the
 * camera is by then.
 *
 * Runtime only: it has no `ComponentSpec`, so it is never written to a map,
 * to the save record or over the wire (the same rule as
 * `ControlLockComponent`). Who releases it, and when, is listed in
 * `docs/concepts/runtime-modes.md` § Who writes the camera.
 */
export class CameraFocusComponent extends Component {
  /** Time since the camera took this focus; only advanced while the ease runs. */
  public elapsedMs = 0
  /** Where the camera stood when it took this focus; `null` until it has. */
  public fromX: number | null = null
  public fromY: number | null = null

  /**
   * @param mapId the map the tile is on; a scene showing another map ignores the focus
   * @param easeMs how long the camera takes to get there; 0 = a jump
   */
  constructor(
    public readonly mapId: string,
    public readonly tileX: number,
    public readonly tileY: number,
    public readonly easeMs: number = 0,
  ) {
    super()
  }
}
