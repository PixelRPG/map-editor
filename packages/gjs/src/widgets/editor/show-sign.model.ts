// Pure model behind the card "Show something over a head". GTK- and gettext-free so it can be specced.

import { type ActionData, type HeadSign, isHeadSign, type SignTarget } from '@pixelrpg/engine'
import type { Picture } from './picture-picker.model.ts'

export type ShowSignAction = Extract<ActionData, { type: 'show-sign' }>

/** `action` over another kind of head; the picked thing goes with its kind. */
export function setSignTarget(action: ShowSignAction, target: SignTarget): ShowSignAction {
  if (action.target === target) return action
  const { targetPlacementId: _thing, ...rest } = action
  return target === 'placement' ? { ...rest, target, targetPlacementId: '' } : { ...rest, target }
}

/** `action` with another sign. The picture goes with `own`, or its sheet would count as used. */
export function setSign(action: ShowSignAction, sign: HeadSign): ShowSignAction {
  if (action.sign === sign) return action
  const { spriteSetId: _set, spriteId: _sprite, ...rest } = action
  return { ...rest, sign }
}

export const setSignPicture = (action: ShowSignAction, { spriteSetId, spriteId }: Picture): ShowSignAction => ({
  ...action,
  sign: 'own',
  spriteSetId,
  spriteId,
})

/** Whether a run shows nothing: no picture is picked, or a newer version wrote the sign. */
export const showsNoSign = ({ sign, spriteSetId }: ShowSignAction): boolean =>
  !isHeadSign(sign) || (sign === 'own' && !spriteSetId)
