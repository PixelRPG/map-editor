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
import type { Telling } from './step-words.ts'
import {
  areSomeRows,
  readPlacedRows,
  readRows,
  type Row,
  rowsInShort,
  saidIn,
  withRowsChanged,
  writeRows,
} from './talk-rows.ts'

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

/** The rows in which somebody or something speaks, in short; `''` where it says nothing. */
export const wordsOf = (entity: WithTalk, names: Names): string =>
  rowsInShort(talkOf(entity, names).filter((row) => saidIn(row) !== undefined))

/** The steps of `value`: rows for all of it, only some rows of what `old` says, or `false` for nothing. */
export function stepsFrom(old: readonly ActionData[], value: unknown, at: string, telling: Telling): ActionData[] {
  if (value === false) return []
  if (!areSomeRows(value)) return withStepIds(readRows(value, at, telling), old)
  const read = readPlacedRows(withRowsChanged(writeRows(old, telling), value, at), telling)
  // The next call counts them anew.
  telling.names.draft.notes.push(`The rows of ${at} are now: ${rowsInShort(writeRows(read, telling))}.`)
  return withStepIds(read, old)
}

/** `entity` with another talk, see {@link stepsFrom}. */
export function withTalk<T extends WithTalk>(entity: T, value: unknown, at: string, names: Names): T {
  const actions = stepsFrom(stepsOf(entity), value, at, { names, ...speakerOf(entity, names) })
  const others = entity.components.filter(({ type }) => type !== 'dialogue' && type !== 'actions')
  const hasTrigger = others.some(({ type }) => type === 'trigger')
  const trigger = hasTrigger ? [] : [{ type: 'trigger', on: 'action-button' }]
  return { ...entity, components: [...others, ...trigger, { type: 'actions', actions }] }
}
