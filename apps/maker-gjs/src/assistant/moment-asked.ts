import type { FlagValue, GameProjectData } from '@pixelrpg/engine'
import type { Moment } from '@pixelrpg/engine/stage'

import type { Asked } from './asked.ts'
import { oneNamed } from './game-names.ts'

/** The fields of a call that say at which moment of the story one looks. */
export const MOMENT_KEYS = ['map', 'at', 'flags', 'has', 'gold', 'players'] as const

export const MOMENT_INPUT = {
  map: { type: 'string', description: 'Its id or its name. Without it the one the game begins on.' },
  at: { type: 'array', description: 'Where the hero stands, [column, row]. Without it where they come in.' },
  flags: {
    type: 'object',
    description: 'What has come true by then: {"cake-begun":true}. All else is as in a new game.',
  },
  has: { type: 'object', description: 'What is in the bag: {"flour":1}.' },
  gold: { type: 'integer' },
  players: { type: 'integer', description: 'How many play. 1 without it.' },
}

/** Nothing said at all is a new game and no moment: its beginning may be played on its own. */
export function momentAsked(asked: Asked, game: Pick<GameProjectData, 'maps' | 'flags' | 'items'>): Moment {
  const map = asked.text('map')
  const at = asked.list('at')
  if (at && !(at.length === 2 && at.every((one) => Number.isInteger(one))))
    asked.refuse('at', 'has to be [column, row]')
  const flags = Object.entries(asked.record('flags') ?? {}).map(([name, value]) => {
    if (!isFlagValue(value)) asked.refuse(`flags.${name}`, 'has to be true, false, a number or a text')
    return [oneNamed('flag', game.flags, name).id, value]
  })
  const bag = Object.entries(asked.record('has') ?? {}).map(([name, count]) => {
    if (!Number.isInteger(count) || Number(count) < 1) asked.refuse(`has.${name}`, 'has to be how many, from 1 on')
    return [oneNamed('item', game.items, name).id, count]
  })
  const gold = asked.number('gold')
  return {
    ...(map === undefined ? {} : { map: oneNamed('map', game.maps, map).id }),
    ...(at ? { at: { x: Number(at[0]), y: Number(at[1]) } } : {}),
    ...(flags.length > 0 ? { flags: Object.fromEntries(flags) as Record<string, FlagValue> } : {}),
    ...(bag.length > 0 ? { bag: Object.fromEntries(bag) as Record<string, number> } : {}),
    ...(gold === undefined ? {} : { gold }),
  }
}

const isFlagValue = (value: unknown): value is FlagValue => ['boolean', 'number', 'string'].includes(typeof value)
