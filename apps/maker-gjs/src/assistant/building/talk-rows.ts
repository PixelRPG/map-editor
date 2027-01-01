import {
  type ActionData,
  BLOCK_MAX_DEPTH,
  blockBodies,
  type Condition,
  type LocalizedText,
  resolveText,
} from '@pixelrpg/engine'

import { follows } from '../../services/condition-follows.ts'
import { Faults, isRecord, refuse } from './faults.ts'
import { NO_ID } from './step-kin.ts'
import { areWords, readSteps, type Telling, writeSteps } from './step-words.ts'
import { readWhen, writeWhen } from './when.ts'

/** One row of a talk, as somebody writes it. */
export type Row = Readonly<Record<string, unknown>>

interface ReadRow {
  readonly steps: readonly ActionData[]
  readonly condition?: Condition
  readonly isOnce: boolean
}

/**
 * What somebody says, as rows read from above: the first whose `when` is so is
 * said. One with `once` comes the first time only, and it goes on with those
 * below. The engine has questions within questions for the same.
 */
export function readRows(value: unknown, at: string, telling: Telling): ActionData[] {
  const isList = Array.isArray(value) && !value.every((one) => areWords(one, telling))
  const list = isList ? value : [value]
  return readPlacedRows(
    list.map((row, i) => ({ row, at: isList ? `${at}[${i}]` : at })),
    telling,
  )
}

/** A row, and its place in the call. */
export interface PlacedRow {
  readonly row: unknown
  readonly at: string
}

/** {@link readRows} for rows that come from several places. */
export function readPlacedRows(list: readonly PlacedRow[], telling: Telling): ActionData[] {
  const faults = new Faults()
  const rows: ReadRow[] = []
  list.forEach(({ row: entry, at: where }) => {
    const row = faults.try(() => readRow(entry, where, telling))
    const last = rows.at(-1)
    faults.try(() => {
      if (last && !last.isOnce && !last.condition) {
        refuse(where, 'nobody ever hears this: the row above has no "when", so it is always the one')
      }
      if (row?.isOnce && last && !last.isOnce) refuse(where, 'rows with "once" stand above those with "when"')
    })
    rows.push(row ?? { steps: [], condition: NEVER, isOnce: false })
  })
  faults.end()
  telling.names.draft.notes.push(...neverHeard(rows, list))
  const first = rows.filter(({ isOnce }) => isOnce).flatMap(({ steps }) => steps)
  const others = rows.filter(({ isOnce }) => !isOnce)
  const nested = [...first, ...inEachOther(others)]
  return depthOf(nested) > BLOCK_MAX_DEPTH ? [...first, ...oneAfterTheOther(others)] : nested
}

/** The rows that one above them always comes before, for it asks for the same or for less. */
function neverHeard(rows: readonly ReadRow[], list: readonly PlacedRow[]): string[] {
  return rows.flatMap(({ condition: below }, i) => {
    const first = below ? rows.slice(0, i).findIndex(({ condition }) => condition && follows(condition, below)) : -1
    return first < 0
      ? []
      : [`Nobody ever hears ${list[i].at}: whenever it is so, ${list[first].at} is so as well and comes first.`]
  })
}

/** Stands for a row that was refused, so the ones below it are still looked at. */
const NEVER: Condition = { type: 'any', of: [] }

function readRow(entry: unknown, at: string, telling: Telling): ReadRow {
  if (!isRecord(entry)) return { steps: readSteps(entry, at, telling), isOnce: false }
  const { when, ...rest } = entry
  const isOnce = rest.once === true
  if (when === undefined || when === null) return { steps: readSteps(rest, at, telling), isOnce }
  if (isOnce) refuse(at, 'a row has "when" or "once". For both, write "do": [{"once": true, …}, …] beside the "when"')
  const faults = new Faults()
  const condition = faults.try(() => readWhen(when, `${at}.when`, telling.names))
  const steps = faults.try(() => readSteps(rest, at, telling))
  faults.end()
  return { steps: steps ?? [], condition, isOnce }
}

const asIf = (condition: Condition, then: readonly ActionData[], otherwise: readonly ActionData[]): ActionData => ({
  id: NO_ID,
  type: 'if',
  condition,
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
  then: [...then],
  ...(otherwise.length > 0 ? { otherwise: [...otherwise] } : {}),
})

const endsWithStop = (steps: readonly ActionData[]) => steps.at(-1)?.type === 'stop' && !steps.at(-1)?.once

/** Each row in the "if not" of the one above. A row that stops needs none: what is below comes after it. */
function inEachOther(rows: readonly ReadRow[]): readonly ActionData[] {
  return rows.reduceRight<readonly ActionData[]>((below, { steps, condition }) => {
    if (!condition) return steps
    return endsWithStop(steps) ? [asIf(condition, steps, [])].concat(below) : [asIf(condition, steps, below)]
  }, [])
}

/** The same for more rows than fit in each other. */
function oneAfterTheOther(rows: readonly ReadRow[]): ActionData[] {
  const stop: ActionData = { id: NO_ID, type: 'stop' }
  return rows.flatMap(({ steps, condition }) =>
    condition ? [asIf(condition, endsWithStop(steps) ? steps : [...steps, { ...stop }], [])] : steps,
  )
}

const depthOf = (list: readonly ActionData[]): number =>
  Math.max(0, ...list.flatMap((step) => blockBodies(step).map((body) => 1 + depthOf(body))))

/** The rows {@link readRows} makes `list` of. */
export function writeRows(list: readonly ActionData[], telling: Telling): Row[] {
  const from = list.findIndex(({ once }) => !once)
  const first = list.slice(0, from === -1 ? list.length : from)
  return [...onceRows(first, telling), ...rowsBelow(list.slice(first.length), telling)]
}

function rowsBelow(list: readonly ActionData[], telling: Telling): Row[] {
  const [step, ...after] = list
  if (!step) return []
  const isRow = step.type === 'if' && step.then.length > 0 && !step.once
  const isStopped = isRow && endsWithStop(step.then) && step.otherwise === undefined
  if (!isRow || (after.length > 0 && !isStopped) || (endsWithStop(step.then) && !isStopped)) {
    return [writeSteps(list, telling)]
  }
  const row = { when: writeWhen(step.condition, telling.names), ...writeSteps(step.then, telling) }
  return [row, ...rowsBelow(isStopped ? after : (step.otherwise ?? []), telling)]
}

/** A row with `once` for all in it; in a list under `do` each would be told on its own. */
function onceRows(list: readonly ActionData[], telling: Telling): Row[] {
  if (list.length === 0) return []
  const said = writeSteps(list, telling)
  const isSplit = Array.isArray(said.do) && !('if' in said) && !('repeat' in said)
  return isSplit ? (said.do as Row[]) : [said]
}

/**
 * `rows` with only some of them changed: `{"2": {…}}` is instead of row 2,
 * `null` takes it out, and `"before 0"` puts one or several above it.
 */
export function withRowsChanged(rows: readonly Row[], value: Row, at: string): PlacedRow[] {
  for (const key of Object.keys(value)) {
    const [, before, number] = /^(before )?(\d+)$/.exec(key) ?? refuse(`${at}.${key}`, HOW_TO_CHANGE)
    if (Number(number) < rows.length + (before ? 1 : 0)) continue
    refuse(
      `${at}.${key}`,
      `there is no such row. ${rows.length > 0 ? `The last one is ${rows.length - 1}` : 'There are none yet'}`,
    )
  }
  const written = (key: string): PlacedRow[] => {
    const one = value[key] ?? []
    const isList = Array.isArray(one)
    return (isList ? one : [one]).map((row, i) => ({ row, at: `${at}.${key}${isList ? `[${i}]` : ''}` }))
  }
  return [...rows, undefined].flatMap((row, i) => [
    ...written(`before ${i}`),
    ...(row === undefined ? [] : String(i) in value ? written(String(i)) : [{ row, at: `${at}, row ${i} as it is` }]),
  ])
}

/** So much of a row is enough to know it by. */
const MOST_SAID = 40

/** The first words of a row, also those under `do`. */
export function saidIn({ say, ask, do: steps }: Row): LocalizedText | undefined {
  const [words] = [say ?? ask].flat()
  if (words !== undefined || !Array.isArray(steps)) return words as LocalizedText | undefined
  return steps
    .filter(isRecord)
    .map(saidIn)
    .find((one) => one !== undefined)
}

/** The rows by the numbers they have now: `0 {"has":"flour"} "Flour!" · 1 "Good morning!"`. */
export const rowsInShort = (rows: readonly Row[]): string =>
  rows
    .map(({ when, once, ...rest }, i) => {
      const words = saidIn(rest)
      const said = JSON.stringify(words === undefined ? rest : resolveText(words, 'en', 'en'))
      const start = said.length > MOST_SAID ? `${said.slice(0, MOST_SAID)}…` : said
      return [i, ...(once ? ['once'] : []), ...(when === undefined ? [] : [JSON.stringify(when)]), start].join(' ')
    })
    .join(' · ')

const HOW_TO_CHANGE = 'expected the number of a row, "2", or "before 2" for a new one above it'

/** Whether a talk is given as single rows to change, and not as the whole of it. */
export const areSomeRows = (value: unknown): value is Row =>
  isRecord(value) && Object.keys(value).length > 0 && Object.keys(value).every((key) => /\d$/.test(key))
