import type { GameProjectData } from '@pixelrpg/engine'
import { STAGE_KEYS, type StageKey } from '@pixelrpg/engine/stage'

import { oneNamed } from './game-names.ts'
import { Refusal } from './tool.ts'

/** One thing somebody does who plays, as they wrote it and as it is meant. */
export type Deed = { readonly line: string } & (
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
  '"talk Granny", "take Lost spoon" and "use Oven" go to it and do what one does there; "go village" takes the door ' +
  'to that map; "choose 2" or "choose Yes" answers a question or takes a row of a page, by its place or, before that, by its name, "leave" leaves it; ' +
  '"hit Pea" hits until they are gone; "walk 12,7"; "wait 5" lets seconds go by; "look" shows what is around the ' +
  `hero; "press use" is one key: ${STAGE_KEYS.join(', ')}. What is carried is thrown with "press use" and put down with ` +
  '"press hit".'

/** All of these go to a thing and do what a tap on it would do. */
const USES = ['talk', 'take', 'use', 'open', 'read']
const VERBS = ['go', ...USES, 'choose', 'leave', 'hit', 'walk', 'wait', 'look', 'press']
const LONGEST_WAIT_S = 60

/** Refuses what no game could do before anything is played. */
export function deedAsked(text: unknown, number: number, { maps }: Pick<GameProjectData, 'maps'>): Deed {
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
