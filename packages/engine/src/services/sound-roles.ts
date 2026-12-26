import type { GameProjectData } from '../types/data/GameProjectData.ts'
import { DEFAULT_FOOTSTEP_SOUND } from './footstep-sound.ts'
import { HIT_SOUND } from './hit-sound.ts'

/**
 * What a whole game sounds like where no thing of its own says it. Kept in the
 * settings of the `audio` system (`gameSystems.audio.config[role]`), so a
 * change is sent and undone like any other setting.
 *
 * `hit`: somebody is hit; `step`: a step on the ground; `door`: the hero goes
 * to another place; `words`: a text window opens.
 */
export const SOUND_ROLES = ['hit', 'step', 'door', 'words'] as const

export type SoundRole = (typeof SOUND_ROLES)[number]

/** What is heard while nobody chose; `''` is nothing. */
export const DEFAULT_ROLE_SOUNDS: Readonly<Record<SoundRole, string>> = {
  hit: HIT_SOUND,
  step: DEFAULT_FOOTSTEP_SOUND,
  door: '',
  words: '',
}

/** The bank id for `role` in the settings of `audio`; `''` = nothing, which can be chosen too. */
export function roleSound(config: Readonly<Record<string, unknown>> | undefined, role: SoundRole): string {
  const chosen = config && Object.hasOwn(config, role) ? config[role] : undefined
  return typeof chosen === 'string' ? chosen : DEFAULT_ROLE_SOUNDS[role]
}

/** {@link roleSound} of a project. */
export function projectRoleSound(project: Pick<GameProjectData, 'gameSystems'>, role: SoundRole): string {
  return roleSound(project.gameSystems?.audio?.config, role)
}
