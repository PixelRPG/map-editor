// Pure model behind the "Somebody goes away" card. GTK- and gettext-free so it can be specced.

import type { ActionData, GoAwayTarget } from '@pixelrpg/engine'

export type GoAwayAction = Extract<ActionData, { type: 'go-away' }>

/** `action` sending somebody else away; the picked thing goes with its kind. */
export function setAwayTarget(action: GoAwayAction, target: GoAwayTarget): GoAwayAction {
  if (action.target === target) return action
  const { targetPlacementId: _, ...rest } = action
  return target === 'placement' ? { ...rest, target, targetPlacementId: '' } : { ...rest, target }
}
