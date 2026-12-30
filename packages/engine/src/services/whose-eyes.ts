import type { Actor, Scene } from 'excalibur'
import { LedBodyComponent } from '../components/led-body.component.ts'
import { LooksOnComponent } from '../components/looks-on.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { whose } from './hero-arrival.ts'
import { heroesIn, sitsOut } from './heroes.ts'
import { isSeatedOverLine } from './seats.ts'
import { whoLeadsOn } from './sitting-out.ts'

/**
 * Two questions that have one answer as long as a run is led and played at the
 * same device, and two where somebody only looks on.
 *
 * The id a system was built with is that of whoever sits here. On a device that looks on it may
 * be the same word as the leader's own, because every device calls its first
 * player the same, so it must not be taken for one of the heroes there.
 */

/**
 * Whose hero the picture follows: camera, hearts, purse, news, mood and music.
 * `null` = nobody's yet.
 */
export function whoseEyes(scene: Scene, localPlayerId: string): string | null {
  const looking = SessionState.get(scene, LooksOnComponent)
  return looking ? (looking.plays ?? looking.watches) : localPlayerId
}

/** Whom the hands at this device play. `null` = nobody: whoever is here only watches. */
export function whoPlaysHere(scene: Scene, localPlayerId: string): string | null {
  const looking = SessionState.get(scene, LooksOnComponent)
  return looking ? looking.plays : localPlayerId
}

/**
 * The heroes played at this device. They share its one picture, so they alone are
 * filmed together, held at its edge and brought along. A hero another device leads
 * or one whose player sits at another device has a picture of their own there and may go where they like. Empty where
 * somebody only watches; the camera then follows {@link whoseEyes}.
 */
export function heroesPlayedHere(scene: Scene): Actor[] {
  return heroesIn(scene).filter(
    (hero) => hero.isActive && !hero.has(LedBodyComponent) && !isSeatedOverLine(scene.engine, whose(hero)),
  )
}

/**
 * Whom the picture of this device shows: of {@link heroesPlayedHere} those on their
 * feet. When all of them sit out it goes on with whoever they come back beside.
 */
export function heroesInPicture(scene: Scene): Actor[] {
  const here = heroesPlayedHere(scene)
  const standing = here.filter((hero) => !sitsOut(hero))
  if (standing.length > 0 || here.length === 0) return standing
  const first = whoLeadsOn(scene)
  return first ? [first] : []
}

/** Whether nobody at this device plays, so that it needs no hints and no buttons. */
export function onlyWatches(scene: Scene): boolean {
  return SessionState.get(scene, LooksOnComponent)?.plays === null
}
