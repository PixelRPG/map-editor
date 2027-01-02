import type { Scene } from 'excalibur'

import { areFriendsIn } from '../services/building-alone.ts'
import { isWorldAlive } from '../services/runtime-mode.ts'
import { EDITS } from './game-words.ts'

/**
 * Whether an edit of the project of this `kind` (`__project/…`) counts at once for everybody who plays on `scene`. While
 * friends play, the rest waits for the next run, see `EDITS`. Edits of a map never wait.
 */
export function mayChangeProjectNow(scene: Scene, kind: string): boolean {
  return !isWorldAlive(scene) || !areFriendsIn(scene.engine) || Object.hasOwn(EDITS, kind)
}
