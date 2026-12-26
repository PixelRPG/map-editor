import type Adw from '@girs/adw-1'
import { type ComponentRefOptions, type ItemChoice, itemPickerRow } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { type GameSwitch, NEW_SWITCH, switchValue } from '../../services/openers.ts'

/** Everything that can open a gate or a door. */
export interface Openers {
  readonly items: readonly ItemChoice[]
  /** `null` where no switch can open it. */
  readonly switches?: readonly GameSwitch[] | null
  readonly pictureSheet?: ComponentRefOptions['pictureSheet']
}

/**
 * "What opens it?": a new key, an item of the game, one of its switches or a
 * new one. `onPick` gets the id of the item, `''` for a new key, or what
 * `switchFlagOf` reads.
 */
export function openerRow(
  { items, switches = [], pictureSheet }: Openers,
  current: string,
  onPick: (value: string) => void,
): Adw.ActionRow {
  const heading = _('Switches')
  const choices = [
    ...items,
    ...(switches ?? []).map(({ flag, name, picture }) => ({ value: switchValue(flag), label: name, picture, heading })),
    ...(switches ? [{ value: NEW_SWITCH, label: _('A new switch'), heading }] : []),
  ]
  return itemPickerRow({ items: choices, pictureSheet }, current, _('What opens it?'), onPick, _('A new key'))
}
