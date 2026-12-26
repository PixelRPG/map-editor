/**
 * What opens a gate or a door, as the pickers of the maker hold it: an item of
 * the game, or a switch. A switch is a thing made from its template; what it
 * sets for the whole game is what the gate asks for.
 */

import type { ActionData, EntityDefinition, FlagData, SpriteRef } from '@pixelrpg/engine'
import { SWITCH_TEMPLATE_ID } from './entity-templates.ts'

/** No item can be called this: an id has no colon. */
const MARK = 'switch:'

/** Stands for a switch that is made along with the gate. */
export const NEW_SWITCH = MARK

/** The switch that sets `flag`, among the ids of items. */
export const switchValue = (flag: string): string => `${MARK}${flag}`

/** The flag of the switch `value` stands for, `''` for a new one; `null` = it is an item. */
export function switchFlagOf(value: string): string | null {
  return value.startsWith(MARK) ? value.slice(MARK.length) : null
}

/** A switch of the library. */
export interface GameSwitch {
  readonly thingId: string
  readonly name: string
  /** What it sets when it is pressed. */
  readonly flag: string
  readonly picture?: SpriteRef
}

/** What `entity` sets when it is pressed, or `null` when it is no switch (any more). */
export function flagOfSwitch({
  editorData,
  components,
}: Pick<EntityDefinition, 'components' | 'editorData'>): string | null {
  if (editorData?.template !== SWITCH_TEMPLATE_ID) return null
  const list = (components.find(({ type }) => type === 'actions')?.actions ?? []) as ActionData[]
  const press = list.find((step) => step.type === 'set-flag')
  return press?.type === 'set-flag' && press.flag !== '' && press.value === true ? press.flag : null
}

/** The switches there are. One that remembers only for its own place opens nothing elsewhere. */
export function switchesIn(library: readonly EntityDefinition[], flags: readonly FlagData[]): GameSwitch[] {
  const ofTheGame = new Set(flags.filter(({ scope }) => scope === 'game').map(({ id }) => id))
  return library.flatMap((entity) => {
    const flag = flagOfSwitch(entity)
    if (flag === null || !ofTheGame.has(flag)) return []
    const look = entity.components.find(({ type }) => type === 'visual')
    const { spriteSetId, spriteId } = (look ?? {}) as Partial<SpriteRef>
    const picture = spriteSetId && spriteId !== undefined ? { spriteSetId, spriteId } : undefined
    return [{ thingId: entity.id, name: entity.name, flag, ...(picture && { picture }) }]
  })
}
