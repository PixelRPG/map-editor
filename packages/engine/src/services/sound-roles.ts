import type { GameProjectData } from '../types/data/GameProjectData.ts'
import { DEFAULT_FOOTSTEP_SOUND } from './footstep-sound.ts'
import { HIT_SOUND } from './hit-sound.ts'
import type { PlaySoundOptions } from './audio-service.ts'

/**
 * What a whole game sounds like where no thing of its own says it. Kept in the
 * settings of the `audio` system (`gameSystems.audio.config[role]`), so a
 * change is sent and undone like any other setting.
 *
 * `hit`: somebody is hit; `step`: a step on the ground; `door`: the hero goes
 * to another place; `words`: a text window opens; {@link CARRYING_SOUND_ROLES}: a hero
 * lifts a thing and throws it, it breaks, and an enemy sees stars.
 */
export const CARRYING_SOUND_ROLES = ['lift', 'throw', 'break', 'stars'] as const
export const SOUND_ROLES = ['hit', 'step', 'door', 'words', ...CARRYING_SOUND_ROLES] as const

export type SoundRole = (typeof SOUND_ROLES)[number]

/** What is heard while nobody chose; `''` is nothing. */
export const DEFAULT_ROLE_SOUNDS: Readonly<Record<SoundRole, string>> = {
  hit: HIT_SOUND,
  step: DEFAULT_FOOTSTEP_SOUND,
  door: '',
  words: '',
  lift: DEFAULT_FOOTSTEP_SOUND,
  throw: DEFAULT_FOOTSTEP_SOUND,
  break: 'bump',
  stars: HIT_SOUND,
}

/** A shipped sound that stands in for another one. */
export interface StandIn {
  readonly bend: PlaySoundOptions
  /** Its name says something else than what happens, so it has no caption. */
  readonly isUnnamed?: boolean
}

/**
 * How the shipped sounds are bent where they stand in for one the bank does not have: a rustle for
 * a thing that is lifted, a quicker one for a throw, and stars lighter than a hit that hurts. A
 * sound somebody chose is played as it is.
 */
export const STAND_INS: Readonly<Partial<Record<SoundRole, StandIn>>> = {
  lift: { bend: { pitch: -400, volume: 0.7 }, isUnnamed: true },
  throw: { bend: { pitch: 700, volume: 0.7 }, isUnnamed: true },
  break: { bend: { volume: 0.8 } },
  stars: { bend: { pitch: 700, volume: 0.5 } },
}

/** The bank id for `role` in the settings of `audio`; `''` = nothing, which can be chosen too. */
export function roleSound(config: Readonly<Record<string, unknown>> | undefined, role: SoundRole): string {
  return isChosen(config, role) ? config[role] : DEFAULT_ROLE_SOUNDS[role]
}

/** Whether somebody chose what `role` sounds like. */
export function isChosen<Role extends SoundRole>(
  config: Readonly<Record<string, unknown>> | undefined,
  role: Role,
): config is Readonly<Record<Role, string>> {
  return config !== undefined && Object.hasOwn(config, role) && typeof config[role] === 'string'
}

/** What a game can be heard doing: carrying only where it is switched on. */
export function soundRolesOf({ gameSystems }: Pick<GameProjectData, 'gameSystems'>): readonly SoundRole[] {
  const carrying: readonly SoundRole[] = CARRYING_SOUND_ROLES
  return gameSystems?.carrying?.enabled ? SOUND_ROLES : SOUND_ROLES.filter((role) => !carrying.includes(role))
}

/** {@link roleSound} of a project. */
export function projectRoleSound(project: Pick<GameProjectData, 'gameSystems'>, role: SoundRole): string {
  return roleSound(project.gameSystems?.audio?.config, role)
}
