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
 * Three questions about a scene, and the two markers on its session-singleton
 * that answer them. Whoever wants to know one of them asks here, by its name,
 * and never for a marker: the markers are how it is written down, and the
 * three answers will not always follow from each other as they do today.
 *
 * | Question | Asked by | Answer today |
 * |---|---|---|
 * | {@link isWorldAlive} | what the game decides and shows: enemies, lists, the record, the things in their form of a run | `RuntimeModeComponent` |
 * | {@link isPlayedHere} | what is for the hands, eyes and ears of a player at this device: keys, hearts, camera, sound, menus | the world is alive and the tools are not here |
 * | {@link areToolsHere} | what the editor draws and hears: selection, the edge of the map, a tap that paints | `EditorModeComponent` |
 *
 * Play and Stop turn the first and the third together. Both markers are there
 * for somebody who builds while friends play on ({@link isBuiltInRun}).
 * `scripts/check-run-questions.mjs` keeps every other file from naming a marker. See `docs/concepts/runtime-modes.md` § The three questions.
 */

type Unsubscribe = () => void

/** Whether the world of `scene` is alive: enemies walk, lists run, the record is written. */
export function isWorldAlive(scene: Scene): boolean {
  return SessionState.get(scene, RuntimeModeComponent) !== null
}

/** Whether the tools are on `scene`: a tap paints, a thing can be selected, the editor draws its marks. */
export function areToolsHere(scene: Scene): boolean {
  return SessionState.get(scene, EditorModeComponent) !== null
}

/**
 * Whether somebody plays `scene` at this device, or looks on at it: keys,
 * hearts, camera and sound are the game's. Somebody who builds does not play.
 */
export function isPlayedHere(scene: Scene): boolean {
  return isWorldAlive(scene) && !areToolsHere(scene)
}

/**
 * Whether somebody builds on `scene` while its world is alive: friends play
 * on in it, and whoever is here has the tools and no hero.
 */
export function isBuiltInRun(scene: Scene): boolean {
  return isWorldAlive(scene) && areToolsHere(scene)
}

/**
 * Hear the world of `scene` begin and end: once at once, with how it is, and
 * then with every turn. A restart ends and begins within one tick, and both are heard.
 */
export function whenWorldTurns(scene: Scene, hear: (isAlive: boolean) => void): Unsubscribe {
  return SessionState.subscribe(scene, RuntimeModeComponent, (mode) => hear(mode !== null))
}

/** Hear the tools come and go on `scene`: once at once, and then with every turn. */
export function whenToolsTurn(scene: Scene, hear: (areHere: boolean) => void): Unsubscribe {
  return SessionState.subscribe(scene, EditorModeComponent, (mode) => hear(mode !== null))
}

/**
 * Hear playing at this device begin and end on `scene`: once at once, and then
 * whenever the world turns, as well as when the tools change the answer.
 */
export function whenPlayTurns(scene: Scene, hear: (isPlayed: boolean) => void): Unsubscribe {
  let last: boolean | null = null
  const tell = () => {
    last = isPlayedHere(scene)
    hear(last)
  }
  const stops = [
    SessionState.subscribe(scene, RuntimeModeComponent, tell),
    // The tools alone change it only for somebody who builds in a world that is alive.
    SessionState.subscribe(scene, EditorModeComponent, () => {
      if (isPlayedHere(scene) !== last) tell()
    }),
  ]
  return () => {
    for (const stop of stops) stop()
  }
}

/** Hear building in a run begin and end on `scene` ({@link isBuiltInRun}): once at once, and then when the answer is another. */
export function whenBuildingInRunTurns(scene: Scene, hear: (isBuilt: boolean) => void): Unsubscribe {
  let last: boolean | null = null
  const tell = () => {
    const now = isBuiltInRun(scene)
    if (now === last) return
    last = now
    hear(now)
  }
  const stops = [
    SessionState.subscribe(scene, RuntimeModeComponent, tell),
    SessionState.subscribe(scene, EditorModeComponent, tell),
  ]
  return () => {
    for (const stop of stops) stop()
  }
}

/**
 * The world of `scene` begins or ends. Walls follow it: tile collision is
 * built only while it is alive. It neither ends nor begins paused, and no
 * scene leads the camera across it.
 */
export function setWorldAlive(scene: Scene, alive: boolean): void {
  setCollisionActive(scene, alive)
  SessionState.unset(scene, PausedComponent)
  // A scene leads the camera no longer than its run: the next one starts on the hero.
  SessionState.unset(scene, CameraFocusComponent)
  if (alive) SessionState.set(scene, new RuntimeModeComponent())
  else SessionState.unset(scene, RuntimeModeComponent)
}

/** The tools come to `scene` or go. A stroke that is being drawn becomes a step first. */
export function setToolsHere(scene: Scene, here: boolean): void {
  finishStroke(scene)
  if (here) SessionState.set(scene, new EditorModeComponent())
  else SessionState.unset(scene, EditorModeComponent)
}

/**
 * For specs: Play (`true`) and Stop as one person at one device presses them.
 * The tools go before the world begins and come after it has ended, so at no
 * moment somebody both plays and builds. The engine makes the two calls itself.
 */
export function applyRuntimeMode(scene: Scene, active: boolean): void {
  if (active) setToolsHere(scene, false)
  setWorldAlive(scene, active)
  if (!active) setToolsHere(scene, true)
}
