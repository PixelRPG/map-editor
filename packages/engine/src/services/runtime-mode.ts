import type { Scene } from 'excalibur'
import {
  CameraFocusComponent,
  EditorModeComponent,
  PausedComponent,
  RuntimeModeComponent,
} from '../components/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { setCollisionActive } from './collision-mode.ts'
import { finishStroke } from './open-stroke.ts'

/**
 * The editor ⇄ runtime mode markers on a scene's session-singleton.
 *
 * Exactly one of {@link EditorModeComponent} / {@link RuntimeModeComponent}
 * is attached at a time; systems branch on which one they find. Two
 * code paths flip them — the play/stop toggle and the mid-play teleport
 * that carries the play state onto a freshly built scene — so the swap
 * lives here rather than being written out twice (a half-swap leaves a
 * scene in both modes, and every system then disagrees about which one
 * it is in).
 */

/** Whether `scene` is in runtime (play) mode. */
export function isRuntimeModeActive(scene: Scene): boolean {
  return SessionState.get(scene, RuntimeModeComponent) !== null
}

/** Swap the mode markers on `scene` so exactly one of them is present. */
export function applyRuntimeMode(scene: Scene, active: boolean): void {
  finishStroke(scene)
  // Collision follows the run: the one place that ties the two together.
  // "Edit while the game runs" would decouple them here.
  setCollisionActive(scene, active)
  // A run neither ends nor begins paused.
  SessionState.unset(scene, PausedComponent)
  if (active) {
    // A run starts with the camera on the hero. Restart leaves and re-enters
    // within one tick, so `PlayerSystem` never sees the run end in between.
    SessionState.unset(scene, CameraFocusComponent)
    SessionState.unset(scene, EditorModeComponent)
    SessionState.set(scene, new RuntimeModeComponent())
    return
  }
  SessionState.unset(scene, RuntimeModeComponent)
  SessionState.set(scene, new EditorModeComponent())
}
