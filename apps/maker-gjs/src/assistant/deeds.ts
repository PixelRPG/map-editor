import type { GameProjectData } from '@pixelrpg/engine'
import { STAGE_KEYS, type StageKey } from '@pixelrpg/engine/stage'

import { Asked } from './asked.ts'
import { oneNamed } from './game-names.ts'
import { Refusal } from './tool.ts'

/** One thing somebody does who plays, as they wrote it and as it is meant. */
export type Deed = DeedWords & {
  /** The number of the player who does it; `null` where nobody is named. */
  readonly who: number | null
}

type DeedWords = { readonly line: string } & (
  | { readonly verb: 'go'; readonly map: string }
  | { readonly verb: 'use' | 'hit'; readonly what: string }
  | { readonly verb: 'walk'; readonly x: number; readonly y: number }
  | { readonly verb: 'choose'; readonly answer: string }
  | { readonly verb: 'press'; readonly key: StageKey }
  | { readonly verb: 'wait'; readonly seconds: number }
  | { readonly verb: 'leave' | 'look' }
)

/** For the description of the tool: every way to write one. */
export const DEED_WORDS =
  '"talk Granny", "take Lost spoon" and "use Pot at 7,10" go to it and do what one does there; "go village" takes the door ' +
  'to that map; "choose 2" or "choose Yes" answers a question or takes a row of a page, by its place or, before that, by its name, "leave" leaves it; ' +
  '"hit Pea" hits until they are gone; "walk 12,7"; "wait 5" lets seconds go by; "look" shows what is around the ' +
  `hero; "press use" is one key: ${STAGE_KEYS.join(', ')}. What is carried is thrown with "press use" and put down with ` +
  '"press hit".'

/** All of these go to a thing and do what a tap on it would do. */
const USES = ['talk', 'take', 'use', 'open', 'read']
const VERBS = ['go', ...USES, 'choose', 'leave', 'hit', 'walk', 'wait', 'look', 'press']
const LONGEST_WAIT_S = 60

/** One of a list: a line, or for one of several who play `{"who": 2, "go": "kitchen"}`. */
export function deedAsked(step: unknown, number: number, game: Pick<GameProjectData, 'maps'>, players: number): Deed {
  if (typeof step !== 'object' || step === null || Array.isArray(step)) {
    return { ...wordsAsked(step, number, game), who: null }
  }
  const asked = new Asked(step, ['who', ...VERBS], `do ${number}`)
  if (players === 1 && asked.has('who')) asked.refuse('who', 'names one of several, and one plays: say "players": 2')
  const who = asked.has('who') ? asked.numberFrom('who', 1, players) : null
  const [verb, ...more] = asked.written().filter((key) => key !== 'who')
  if (!verb) return asked.refuse('go', 'or another deed is missing, as {"who":2,"go":"kitchen"}')
  if (more.length > 0) asked.refuse(more[0], `comes after "${verb}": one deed each, so take two of them`)
  const what = asked.value(verb)
  // `true` stands for the words that need no more, and a tile may be a list.
  const line = what === true ? verb : `${verb} ${Array.isArray(what) ? what.join(',') : what}`.trim()
  return { ...wordsAsked(line, number, game), who }
}

/** Refuses what no game could do before anything is played. */
function wordsAsked(text: unknown, number: number, { maps }: Pick<GameProjectData, 'maps'>): DeedWords {
  const refuse = (why: string): never => {
    throw new Refusal(`do ${number} (${JSON.stringify(text)}) ${why}.`)
  }
  if (typeof text !== 'string') return refuse('has to be a text, as "talk Granny"')
  const line = text.trim()
  const [, word = '', rest = ''] = /^(\S+)\s*(.*)$/.exec(line) ?? []
  const verb = word.toLowerCase()
  if (!VERBS.includes(verb)) return refuse(`begins with no word I know. There are: ${VERBS.join(', ')}`)
  if (verb === 'leave' || verb === 'look') return { line, verb }
  if (!rest) return refuse('does not say what or where')
  if (USES.includes(verb)) return { line, verb: 'use', what: rest }
  if (verb === 'hit') return { line, verb, what: rest }
  if (verb === 'choose') return { line, verb, answer: rest }
  if (verb === 'go') return { line, verb, map: oneNamed('map', maps, rest.replace(/^to /, '')).id }
  if (verb === 'press') {
    const key = STAGE_KEYS.find((one) => one === rest.toLowerCase())
    return key ? { line, verb, key } : refuse(`names no key. There are: ${STAGE_KEYS.join(', ')}`)
  }
  if (verb === 'wait') {
    const seconds = Number(rest.replace(/ ?s(econds?)?$/, ''))
    return seconds > 0 && seconds <= LONGEST_WAIT_S
      ? { line, verb, seconds }
      : refuse(`has to be seconds, up to ${LONGEST_WAIT_S}`)
  }
  const [, x, y] = /^(?:to )?(-?\d+)[, ]+(-?\d+)$/.exec(rest) ?? []
  return x === undefined
    ? refuse('has to be a tile, as "walk 12,7". To somebody one goes with "talk", to another map with "go"')
    : { line, verb: 'walk', x: Number(x), y: Number(y) }
}
