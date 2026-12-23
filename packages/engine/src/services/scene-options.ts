import type { Scene } from 'excalibur'
import type { PausePage } from '../game-systems/game-system-spec.ts'
import type { ProjectLanguages } from '../types/data/LocalizedText.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import type { OptionsInput } from './options-menu.ts'
import { playerOptions } from './player-options.ts'
import { touchInUse } from './scene-touch.ts'

/** What a game has that an option could change. */
export interface GameWithOptions {
  readonly languages?: ProjectLanguages
  readonly sounds?: readonly SoundEntry[]
  /** The pages its game systems fill. */
  readonly pages?: readonly PausePage[]
}

/** What the options of `game` are drawn from, on the device it is played on now. */
export function sceneOptions(scene: Scene, { languages, sounds = [], pages }: GameWithOptions): OptionsInput {
  return {
    options: playerOptions(scene.engine),
    languages,
    sounds: new Set(pages?.includes('sound') ? sounds.map(({ kind }) => kind) : []),
    touch: touchInUse(scene.engine),
  }
}
