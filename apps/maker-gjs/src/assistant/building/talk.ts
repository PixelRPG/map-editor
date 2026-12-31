import {
  type ActionData,
  type ComponentData,
  type EntityDefinition,
  getComponentData,
  isPerson,
  type LocalizedText,
  nameText,
} from '@pixelrpg/engine'

import type { Names } from './names.ts'
import { withStepIds } from './step-ids.ts'
import { areSomeRows, readPlacedRows, readRows, type Row, withRowsChanged, writeRows } from './talk-rows.ts'

type WithTalk = Pick<EntityDefinition, 'name' | 'names' | 'components' | 'editorData'>

/** What happens when somebody talks to it or presses it: the lines it says, and then its list of steps. */
function stepsOf({ components }: WithTalk): ActionData[] {
  const dialogue = getComponentData<ComponentData & { lines?: LocalizedText[]; speaker?: LocalizedText }>(
    { components },
    'dialogue',
  )
  const { lines = [], speaker } = dialogue ?? {}
  const isWritten = (text: LocalizedText) =>
    (typeof text === 'string' ? [text] : Object.values(text)).some((one) => one.trim())
  const said = lines
    .filter(isWritten)
    .map((text, i): ActionData => ({ id: `line-${i + 1}`, type: 'show-text', text, ...(speaker ? { speaker } : {}) }))
  return [...said, ...((getComponentData({ components }, 'actions')?.actions ?? []) as ActionData[])]
}

/** Who speaks where a row names nobody: a person for themself, and nobody for a thing. */
const speakerOf = (entity: WithTalk, names: Names) =>
  isPerson(entity) ? { speaker: nameText(entity, names.draft.languages) } : {}

/** The talk of somebody as the rows a call takes. */
export const talkOf = (entity: WithTalk, names: Names): Row[] =>
  writeRows(stepsOf(entity), { names, ...speakerOf(entity, names) })

/** `entity` with another talk: all of it, or only some of its rows. */
export function withTalk<T extends WithTalk>(entity: T, value: unknown, at: string, names: Names): T {
  const old = stepsOf(entity)
  const telling = { names, ...speakerOf(entity, names) }
  const read = areSomeRows(value)
    ? readPlacedRows(withRowsChanged(talkOf(entity, names), value, at), telling)
    : readRows(value, at, telling)
  const actions = withStepIds(read, old)
  const others = entity.components.filter(({ type }) => type !== 'dialogue' && type !== 'actions')
  const hasTrigger = others.some(({ type }) => type === 'trigger')
  const trigger = hasTrigger ? [] : [{ type: 'trigger', on: 'action-button' }]
  return { ...entity, components: [...others, ...trigger, { type: 'actions', actions }] }
}
