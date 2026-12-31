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
import { type Row, writeRows } from './talk-rows.ts'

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
