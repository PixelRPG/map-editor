// Pure model behind the cards "Change the music" and "Change the mood". GTK- and gettext-free so it can be specced.

import { type ActionData, AS_THE_MAP, isMapMood, type MusicChange } from '@pixelrpg/engine'
import { FRIENDS, needsFriends } from './friend.model.ts'
import { ATMOSPHERE } from './mood-picker.model.ts'

/** The game system that plays music in a run. */
export const AUDIO = 'audio'

export type ChangeMusicAction = Extract<ActionData, { type: 'change-music' }>
export type ChangeMoodAction = Extract<ActionData, { type: 'change-mood' }>

/** `action` asking for something else; the picked sound goes with its kind. */
export function setMusicChange(action: ChangeMusicAction, to: MusicChange): ChangeMusicAction {
  if (action.to === to) return action
  const { soundId: _, ...rest } = action
  return to === 'sound' ? { ...rest, to, soundId: '' } : { ...rest, to }
}

/** The game system without which a step of this type does nothing, if there is one to say so about. */
export function systemNeededBy(type: ActionData['type']): string | null {
  if (needsFriends(type)) return FRIENDS
  if (type === 'change-music') return AUDIO
  return type === 'change-mood' ? ATMOSPHERE : null
}

/** What of it a game has switched off, by the names the options give it. */
export interface SystemsOff {
  readonly friendsOff?: boolean
  readonly soundOff?: boolean
  readonly moodsOff?: boolean
}

export function isSystemOff(id: string | null, off: SystemsOff): boolean {
  if (id === FRIENDS) return off.friendsOff === true
  if (id === AUDIO) return off.soundOff === true
  return id === ATMOSPHERE && off.moodsOff === true
}

/** Whether a run passes the step over, as far as `sounds`, the bank of the game, can say. */
export function changesNothing(
  action: ChangeMusicAction | ChangeMoodAction,
  sounds: ReadonlyArray<{ readonly value: string }> | undefined,
): boolean {
  if (action.type === 'change-mood') return action.mood !== AS_THE_MAP && !isMapMood(action.mood)
  if (action.to !== 'sound') return false
  return !action.soundId || (sounds !== undefined && !sounds.some(({ value }) => value === action.soundId))
}
