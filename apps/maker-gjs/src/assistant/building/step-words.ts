import {
  ACTION_TYPES,
  AS_THE_MAP,
  type ActionData,
  ASK_MAX_OPTIONS,
  ASK_MIN_OPTIONS,
  isActionData,
  isFacing,
  isMapMood,
  listedLocales,
  type LocalizedText,
  MAP_MOODS,
  nameText,
  REPEAT_MAX_TIMES,
  sameJsonValue,
  unknownActionTypes,
} from '@pixelrpg/engine'

import { Asked } from '../asked.ts'
import { eachOf, isRecord, refuse, shown } from './faults.ts'
import type { Names } from './names.ts'
import { NO_ID } from './step-kin.ts'
import { readWhen, writeWhen } from './when.ts'

/** Whose steps they are. */
export interface Telling {
  readonly names: Names
  /** Who says what is said unless the row names somebody; absent = nobody, as on a sign. */
  readonly speaker?: LocalizedText
}

interface Written extends Telling {
  readonly asked: Asked
  /** The field, and its place in the call. */
  readonly key: string
  readonly at: string
}

type Said = Record<string, unknown>
type StepOf<T extends ActionData['type']> = Extract<ActionData, { type: T }>

/** One word: the steps of the engine it stands for, and how such a step is said with it. */
interface StepWord {
  /** Fields that belong to it. */
  readonly beside?: readonly string[]
  read(value: unknown, written: Written): ActionData[]
  /** `undefined` for a step this word cannot say. */
  write(step: ActionData, telling: Telling): Said | undefined
}

/** `"flour"`, `["flour", "milk"]` or `{"flour": 2}`. Only what is counted can become less. */
export function amountsOf(value: unknown, at: string, isCounted = false): (readonly [name: unknown, amount: number])[] {
  if (Array.isArray(value)) return value.map((name) => [name, 1])
  if (!isRecord(value)) return [[value, 1]]
  return Object.entries(value).map(([name, amount]) =>
    typeof amount === 'number' && Number.isInteger(amount) && amount !== 0 && (isCounted || amount > 0)
      ? [name, amount]
      : refuse(`${at}.${name}`, `expected how many, not ${shown(amount)}`),
  )
}

const amountSaid = (name: string, amount: number) => (amount === 1 ? name : { [name]: amount })

const ofItems = (word: string, type: 'give-item' | 'take-item'): StepWord => ({
  read: (value, { names, at }) =>
    eachOf(amountsOf(value, at), ([name, qty]) => ({ id: NO_ID, type, itemId: names.get('item', name, at), qty })),
  write: (step, { names }) =>
    step.type === type && step.itemId !== ''
      ? { [word]: amountSaid(names.nameOf('item', step.itemId), step.qty ?? 1) }
      : undefined,
})

/** A step that says all with its name: `"save": true`. */
const plain = (word: string, step: ActionData): StepWord => ({
  read: (value, { at }) => (value === true ? [{ ...step }] : refuse(at, `expected true, not ${shown(value)}`)),
  write: (one) => (sameJsonValue({ ...one, id: NO_ID }, step) ? { [word]: true } : undefined),
})

const ofNumber = <T extends ActionData['type']>(
  word: string,
  type: T,
  [least, most]: readonly [number, number],
  field: keyof StepOf<T> & string,
): StepWord => ({
  read: (_value, { asked }) => [
    { id: NO_ID, type, [field]: asked.numberFrom(word, least, most) } as unknown as ActionData,
  ],
  write: (step) => {
    const value = Number((step as unknown as Said)[field])
    const canBeRead = Number.isInteger(value) && value >= least && value <= most
    return step.type === type && canBeRead ? { [word]: value } : undefined
  },
})

const COMES_ALONG: StepOf<'friend-join'> = { id: NO_ID, type: 'friend-join', target: 'this' }
const HELPS = 'helps'

/** Every word, in the order help lists them. */
const WORDS: Readonly<Record<string, StepWord>> = {
  say: {
    read: (value, { names, speaker, at }) =>
      eachOf(Array.isArray(value) ? value : [value], (text, i) => ({
        id: NO_ID,
        type: 'show-text',
        text: names.draft.words(text, Array.isArray(value) ? `${at}[${i}]` : at),
        ...(speaker === undefined ? {} : { speaker }),
      })),
    write: (step, telling) =>
      step.type === 'show-text' ? { ...whoSaid(step.speaker, telling), say: step.text } : undefined,
  },
  ask: { beside: ['answers'], read: readAsk, write: writeAsk },
  take: ofItems('take', 'take-item'),
  give: ofItems('give', 'give-item'),
  gold: ofNumber('gold', 'change-gold', [-9999, 9999], 'amount'),
  set: {
    read: (value, { names, at }) => {
      const pairs: (readonly [name: unknown, to: unknown])[] = isRecord(value)
        ? Object.entries(value)
        : (Array.isArray(value) ? value : [value]).map((name) => [name, true])
      return eachOf(pairs, ([name, to]) =>
        typeof to === 'boolean' || typeof to === 'number' || typeof to === 'string'
          ? { id: NO_ID, type: 'set-flag', flag: names.memory(name, at, to), value: to }
          : refuse(`${at}.${name}`, `expected true, false, a number or a word, not ${shown(to)}`),
      )
    },
    write: (step, { names }) => {
      if (step.type !== 'set-flag' || step.flag === '') return undefined
      const memory = names.nameOf('memory', step.flag)
      return { set: step.value === true ? memory : { [memory]: step.value } }
    },
  },
  count: {
    read: (value, { names, at }) =>
      eachOf(amountsOf(value, at, true), ([name, amount]) => ({
        id: NO_ID,
        type: 'change-counter',
        flag: names.memory(name, at, 0),
        amount,
      })),
    write: (step, { names }) =>
      step.type === 'change-counter' && step.flag !== '' && step.amount !== 0
        ? { count: amountSaid(names.nameOf('memory', step.flag), step.amount) }
        : undefined,
  },
  heal: {
    read: (value, { asked }) => [
      { id: NO_ID, type: 'heal', amount: value === 'full' ? value : asked.numberFrom('heal', 1, 999) },
    ],
    write: (step) => (step.type === 'heal' ? { heal: step.amount } : undefined),
  },
  sound: {
    read: (value, { names, at }) => [{ id: NO_ID, type: 'play-sfx', sound: names.get('sound', value, at) }],
    write: (step, { names }) =>
      step.type === 'play-sfx' && step.sound !== '' ? { sound: names.nameOf('sound', step.sound) } : undefined,
  },
  music: {
    read: (value, { names, at }) => {
      const to = value === false ? 'silence' : value === AS_THE_MAP ? AS_THE_MAP : 'sound'
      const sound = to === 'sound' ? { soundId: names.get('music', value, at) } : {}
      return [{ id: NO_ID, type: 'change-music', to, ...sound }]
    },
    write: (step, { names }) => {
      if (step.type !== 'change-music') return undefined
      const { to, soundId } = step
      if (to !== 'sound') return soundId === undefined ? { music: to === 'silence' ? false : to } : undefined
      const name = soundId ? names.nameOf('music', soundId) : AS_THE_MAP
      return name === AS_THE_MAP ? undefined : { music: name }
    },
  },
  mood: {
    read: (value, { at }) =>
      value === AS_THE_MAP || isMapMood(value)
        ? [{ id: NO_ID, type: 'change-mood', mood: value }]
        : refuse(at, `expected one of ${[...MAP_MOODS, AS_THE_MAP].join(', ')}, not ${shown(value)}`),
    write: (step) =>
      step.type === 'change-mood' && (step.mood === AS_THE_MAP || isMapMood(step.mood))
        ? { mood: step.mood }
        : undefined,
  },
  wait: ofNumber('wait', 'wait', [1, 60_000], 'ms'),
  go: { read: readGo, write: writeGo },
  run: {
    read: (value, { names, at }) => [{ id: NO_ID, type: 'call-routine', routineId: names.get('scene', value, at) }],
    write: (step, { names }) =>
      step.type === 'call-routine' && step.routineId !== ''
        ? { run: names.nameOf('scene', step.routineId) }
        : undefined,
  },
  leave: plain('leave', { id: NO_ID, type: 'go-away', target: 'this' }),
  comes_along: {
    read: (value, { names, at }) => {
      if (value !== true && value !== HELPS) {
        return refuse(
          at,
          `expected true, or "${HELPS}" for a friend who also fights, not ${shown(value)}. "goes_home" ends it`,
        )
      }
      if (value === HELPS) names.draft.hasNewHelper = true
      return [{ ...COMES_ALONG, ...(value === HELPS && { helps: true }) }]
    },
    write: (step) => {
      if (sameJsonValue({ ...step, id: NO_ID }, COMES_ALONG)) return { comes_along: true }
      return sameJsonValue({ ...step, id: NO_ID }, { ...COMES_ALONG, helps: true }) ? { comes_along: HELPS } : undefined
    },
  },
  goes_home: {
    read: (value, { names, at }) => {
      const who = value === true ? {} : { target: 'person' as const, entityId: names.get('person', value, at) }
      return [{ id: NO_ID, type: 'friend-leave', ...who }]
    },
    write: (step, { names }) => {
      if (step.type !== 'friend-leave') return undefined
      if (step.target === undefined) return { goes_home: true }
      return step.target === 'person' && step.entityId
        ? { goes_home: names.nameOf('person', step.entityId) }
        : undefined
    },
  },
  save: plain('save', { id: NO_ID, type: 'save-game' }),
  end: {
    read: (value, { names, at }) => [
      { id: NO_ID, type: 'end-game', ...(value === true ? {} : { text: names.draft.words(value, at) }) },
    ],
    write: (step) => (step.type === 'end-game' ? { end: step.text ?? true } : undefined),
  },
  stop: plain('stop', { id: NO_ID, type: 'stop' }),
  if: { beside: ['do', 'else'], read: readIf, write: writeIf },
  repeat: {
    beside: ['do'],
    read: (_value, written) => [
      {
        id: NO_ID,
        type: 'repeat',
        times: written.asked.numberFrom('repeat', 0, REPEAT_MAX_TIMES),
        actions: listIn('do', written),
      },
    ],
    write: (step, telling) =>
      step.type === 'repeat' ? { repeat: step.times, do: writeList(step.actions, telling) } : undefined,
  },
  do: { read: (_value, written) => listIn('do', written), write: () => undefined },
  step: {
    read: (value, { at }) => {
      const step = isRecord(value) ? { ...value, id: NO_ID } : null
      // A file may hold a step of a newer app. Somebody who writes one here has made it up.
      const [strange] = step ? unknownActionTypes([step]) : []
      if (strange !== undefined) refuse(at, `there is no type "${strange}". There are: ${ACTION_TYPES.join(', ')}`)
      return isActionData(step) ? [step] : refuse(at, `is no step of the engine: ${shown(value)}`)
    },
    write: ({ id: _id, once: _once, ...step }) => ({ step }),
  },
}

/** The words of a step, for help. */
export const STEP_WORDS: readonly string[] = Object.keys(WORDS)

/** Fields that say something only beside one of these words. */
const BELONGS: Readonly<Record<string, readonly string[]>> = {
  answers: ['ask'],
  else: ['if'],
  who: ['say', 'ask', 'do', 'if', 'repeat'],
}
const FIELDS = [...STEP_WORDS, 'answers', 'else', 'who', 'once']

function whoSaid(speaker: LocalizedText | undefined, { names, speaker: usual }: Telling): Said {
  if (sameJsonValue(speaker, usual)) return {}
  if (speaker === undefined) return { who: '' }
  const person = names.draft.data.entityLibrary?.find((one) => {
    const isTheirName = sameJsonValue(nameText(one, names.draft.languages), speaker)
    return isTheirName && sameJsonValue(speakerNamed(one.name, '', names), speaker)
  })
  if (person) return { who: person.name }
  // Words that would be taken for the name of somebody are written out.
  const isMisread = typeof speaker === 'string' && !sameJsonValue(speakerNamed(speaker, '', names), speaker)
  return { who: isMisread ? { [names.draft.languages.plain]: speaker } : speaker }
}

/** Somebody of the game by name, else the words themselves. */
function speakerNamed(value: unknown, at: string, names: Names): LocalizedText {
  const id = names.find('person', value)
  return id === undefined ? names.draft.words(value, at) : names.calledOf(id)
}

function readAsk(value: unknown, { asked, at, ...telling }: Written): ActionData[] {
  const answers = asked.list('answers') ?? asked.refuse('answers', 'is missing')
  if (answers.length < ASK_MIN_OPTIONS || answers.length > ASK_MAX_OPTIONS) {
    asked.refuse('answers', `has to be ${ASK_MIN_OPTIONS} to ${ASK_MAX_OPTIONS} answers, not ${answers.length}`)
  }
  let cancel = {}
  const options = eachOf(answers, (entry, i) => {
    const where = `${asked.nameOf('answers')}[${i}]`
    const row = isRecord(entry) && !areWords(entry, telling) ? entry : { answer: entry }
    const { answer, escape: isEscape = false, ...rest } = row
    // Answers get their ids later, so until then the one of Escape is known by its place.
    if (isEscape === true) cancel = { cancelOptionId: String(i) }
    const label = telling.names.draft.words(answer, `${where}.answer`)
    return { id: NO_ID, label, actions: Object.keys(rest).length > 0 ? readSteps(rest, where, telling) : [] }
  })
  return [{ id: NO_ID, type: 'ask', prompt: telling.names.draft.words(value, at), options, ...cancel }]
}

function writeAsk(step: ActionData, telling: Telling): Said | undefined {
  if (step.type !== 'ask') return undefined
  const answers = step.options.map(({ id, label, actions }) => ({
    answer: label,
    ...writeSteps(actions, telling),
    ...(id === step.cancelOptionId ? { escape: true } : {}),
  }))
  return { ask: step.prompt, answers }
}

function readGo(value: unknown, { names, at }: Written): ActionData[] {
  const [map, targetTileX, targetTileY, facing] = Array.isArray(value) ? value : []
  if (!Number.isInteger(targetTileX) || !Number.isInteger(targetTileY)) {
    return refuse(at, `expected ["map", column, row], and up, down, left or right behind it, not ${shown(value)}`)
  }
  if (facing !== undefined && !isFacing(facing))
    return refuse(at, `expected up, down, left or right, not ${shown(facing)}`)
  const targetMapId = names.get('map', map, at)
  return [{ id: NO_ID, type: 'teleport', targetMapId, targetTileX, targetTileY, ...(facing ? { facing } : {}) }]
}

function writeGo(step: ActionData, { names }: Telling): Said | undefined {
  if (step.type !== 'teleport' || step.targetMapId === '') return undefined
  const { targetMapId, targetTileX, targetTileY, facing } = step
  return { go: [names.nameOf('map', targetMapId), targetTileX, targetTileY, ...(facing ? [facing] : [])] }
}

function readIf(value: unknown, written: Written): ActionData[] {
  const condition = readWhen(value, written.at, written.names)
  const otherwise = written.asked.has('else') ? { otherwise: listIn('else', written) } : {}
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
  return [{ id: NO_ID, type: 'if', condition, then: listIn('do', written), ...otherwise }]
}

function writeIf(step: ActionData, telling: Telling): Said | undefined {
  if (step.type !== 'if') return undefined
  const { condition, then, otherwise = [] } = step
  const rest = otherwise.length > 0 ? { else: writeList(otherwise, telling) } : {}
  return { if: writeWhen(condition, telling.names), do: writeList(then, telling), ...rest }
}

/** The steps under `do` or `else`: a list, or a single one. */
function listIn(key: string, { asked, names, speaker }: Written): ActionData[] {
  const value = asked.value(key) ?? asked.refuse(key, 'is missing')
  const at = asked.nameOf(key)
  if (!Array.isArray(value)) return readSteps(value, at, { names, speaker })
  return eachOf(value, (entry, i) => readSteps(entry, `${at}[${i}]`, { names, speaker })).flat()
}

/** Whether `value` is what somebody says and no row: `"Good morning!"`, `{"en": "…", "de": "…"}` or a list. */
export function areWords(value: unknown, { names }: Telling): boolean {
  if (!isRecord(value)) return true
  const [keys, languages] = [Object.keys(value), listedLocales(names.draft.languages)]
  return keys.some((key) => languages.includes(key)) && !keys.some((key) => FIELDS.includes(key))
}

/** What one row does, in the order it is written: `{"say": "Flour!", "take": "flour", "give": "bread"}`. */
export function readSteps(value: unknown, at: string, telling: Telling): ActionData[] {
  const asked = new Asked(areWords(value, telling) ? { say: value } : value, FIELDS, at)
  const written = asked.written()
  const isInBlock = (key: string) => key === 'do' && (asked.has('if') || asked.has('repeat'))
  const words = written.filter((key) => key in WORDS && !isInBlock(key))
  if (words.length === 0) return refuse(at, `nothing happens here. It takes one or more of ${STEP_WORDS.join(', ')}`)
  const lost = written.find((key) => BELONGS[key]?.every((word) => !asked.has(word)))
  if (lost) return asked.refuse(lost, `stands only beside ${BELONGS[lost].map((word) => `"${word}"`).join(' or ')}`)
  const who = asked.value('who')
  const named = asked.has('who')
    ? { speaker: who === '' ? undefined : speakerNamed(who, asked.nameOf('who'), telling.names) }
    : {}
  const steps = eachOf(words, (key) =>
    WORDS[key].read(asked.value(key), { ...telling, ...named, asked, key, at: asked.nameOf(key) }),
  ).flat()
  return asked.flag('once') ? steps.map((step) => ({ ...step, once: true })) : steps
}

function writeStep({ once, ...step }: ActionData, telling: Telling): Said {
  const said = Object.values(WORDS)
    .map((word) => word.write(step as ActionData, telling))
    .find((one) => one !== undefined)
  return { ...(once ? { once } : {}), ...said }
}

/** `list` as rows of steps, in as few as say the same. */
function writeList(list: readonly ActionData[], telling: Telling): Said[] {
  const rows: Said[] = []
  for (const step of list) {
    const said = writeStep(step, telling)
    const last = rows.at(-1)
    if (last && fitsInto(last, said)) rows[rows.length - 1] = joined(last, said)
    else rows.push(said)
  }
  return rows
}

/** `list` as the fields of one row, with `do` where a word would come twice. */
export function writeSteps(list: readonly ActionData[], telling: Telling): Said {
  const rows = writeList(list, telling)
  return rows.length > 1 ? { do: rows } : (rows[0] ?? {})
}

const isBlock = (row: Said) => 'if' in row || 'repeat' in row

/** Whether `next` can be said in the row before it: each word once, in its order, and one speaker in a row. */
function fitsInto(row: Said, next: Said): boolean {
  if (row.once !== next.once || isBlock(row) || isBlock(next)) return false
  if ('say' in next && 'say' in row) return Object.keys(row).at(-1) === 'say' && sameJsonValue(row.who, next.who)
  const speaks = 'say' in next || 'ask' in next
  if (speaks && !sameJsonValue(row.who, next.who)) return false
  return Object.keys(next).every((key) => key === 'once' || key === 'who' || !(key in row))
}

function joined(row: Said, next: Said): Said {
  if (!('say' in next && 'say' in row)) return { ...row, ...next }
  return { ...row, say: [...(Array.isArray(row.say) ? row.say : [row.say]), next.say] }
}
