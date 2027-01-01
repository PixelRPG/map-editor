import type { Scene } from 'excalibur'
import { BuilderAwayComponent } from '../components/builder-away.component.ts'
import { NothingBeginsComponent } from '../components/nothing-begins.component.ts'
import { WorldHeldComponent } from '../components/world-held.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { heroesIn } from './heroes.ts'
import { isBuiltInRun, isWorldAlive } from './runtime-mode.ts'
import { seatsOf } from './seats.ts'

/** Whether somebody plays along from another device. */
export function areFriendsIn(engine: object): boolean {
  return seatsOf(engine).some(({ source }) => source.kind === 'line')
}

/** Whether somebody builds in the run on `scene` and nobody else is in it: every edit is theirs to make. */
export function isBuiltAlone(scene: Scene): boolean {
  return isBuiltInRun(scene) && !areFriendsIn(scene.engine)
}

/**
 * Whether `scene` is built in a run and has no hero: what goes on without one goes on, the
 * rounds, what grows and the day. No list begins or goes on, for nobody is there to read it.
 */
export function isNobodyThere(scene: Scene): boolean {
  if (!isBuiltInRun(scene) || heroesIn(scene).length > 0) return false
  return SessionState.get(scene, BuilderAwayComponent)?.isOver !== true
}

/** Whether no list may begin on `scene` now. */
export function doesNothingBegin(scene: Scene): boolean {
  return isNobodyThere(scene) || SessionState.get(scene, NothingBeginsComponent) !== null
}

/** Whether whoever builds holds the world of `scene`. */
export function isWorldHeld(scene: Scene): boolean {
  return SessionState.get(scene, WorldHeldComponent) !== null
}

/** Hold the world of `scene` while somebody builds alone in it, or let it go on. Answers whether it is held now. */
export function holdWorld(scene: Scene, isHeld: boolean): boolean {
  if (isHeld && isBuiltAlone(scene)) {
    if (!isWorldHeld(scene)) SessionState.set(scene, new WorldHeldComponent())
  } else SessionState.unset(scene, WorldHeldComponent)
  return isWorldHeld(scene)
}

/** Whether what moves by itself moves on `scene`: its world is alive, and nobody holds it. */
export function doesWorldMove(scene: Scene): boolean {
  return isWorldAlive(scene) && !isWorldHeld(scene)
}
