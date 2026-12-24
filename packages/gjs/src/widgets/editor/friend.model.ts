// Pure model behind the "Comes along" card. GTK- and gettext-free so it can be specced.

import type { ActionData, FriendTarget } from '@pixelrpg/engine'

/** The game system that `friend-join` and `friend-leave` need. */
export const FRIENDS = 'companion'

export type FriendJoinAction = Extract<ActionData, { type: 'friend-join' }>

/** Whether `type` does nothing while friends are switched off. */
export function needsFriends(type: ActionData['type']): boolean {
  return type === 'friend-join' || type === 'friend-leave'
}

/** `action` bringing somebody else along; the picked thing goes with its kind. */
export function setFriendTarget(action: FriendJoinAction, target: FriendTarget): FriendJoinAction {
  if (action.target === target) return action
  const { id, type } = action
  return target === 'placement' ? { id, type, target, targetPlacementId: '' } : { id, type, target }
}
