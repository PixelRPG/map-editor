// Pure model behind the "Comes along" card. GTK- and gettext-free so it can be specced.

import type { ActionData, FriendTarget, GoodbyeTarget } from '@pixelrpg/engine'

/** The game system that `friend-join` and `friend-leave` need. */
export const FRIENDS = 'companion'

export type FriendJoinAction = Extract<ActionData, { type: 'friend-join' }>

export type FriendLeaveAction = Extract<ActionData, { type: 'friend-leave' }>

/** Whether `type` does nothing while friends are switched off. */
export function needsFriends(type: ActionData['type']): boolean {
  return type === 'friend-join' || type === 'friend-leave'
}

/** `action` bringing somebody else along; the picked thing goes with its kind. */
export function setFriendTarget(action: FriendJoinAction, target: FriendTarget): FriendJoinAction {
  if (action.target === target) return action
  const { targetPlacementId: _, ...rest } = action
  return target === 'placement' ? { ...rest, target, targetPlacementId: '' } : { ...rest, target }
}

/** `action` with or without help in a fight. "No" is what a step without the choice means. */
export function setHelps(action: FriendJoinAction, helps: boolean): FriendJoinAction {
  const { helps: _, ...rest } = action
  return helps ? { ...rest, helps } : rest
}

/** `action` as a goodbye to somebody else; `all` is everybody, who is named by nothing. */
export function setGoodbyeTarget(action: FriendLeaveAction, target: GoodbyeTarget | 'all'): FriendLeaveAction {
  if ((action.target ?? 'all') === target) return action
  const { target: _target, entityId: _entityId, ...rest } = action
  if (target === 'all') return rest
  return target === 'person' ? { ...rest, target, entityId: '' } : { ...rest, target }
}
