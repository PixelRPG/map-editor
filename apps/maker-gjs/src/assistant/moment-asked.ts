import { type FlagValue, type GameProjectData, MAX_SEATS, playersOf } from '@pixelrpg/engine'
import type { Moment } from '@pixelrpg/engine/stage'

import type { Asked } from './asked.ts'
import { howMany } from './building/who-plays.ts'
import { oneNamed } from './game-names.ts'
import type { KeptMoment } from './moments.ts'
import type { Workbench } from './workbench.ts'

/** The fields of a call that say at which moment of the story one looks. */
export const MOMENT_KEYS = ['from', 'map', 'at', 'flags', 'has', 'gold', 'players'] as const

export const MOMENT_INPUT = {
  from: { type: 'string', description: 'A moment a play ended with, "m3". It says all of the others.' },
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

/**
 * Where a run begins: a moment that was kept, or one that is described.
 * `beside` are the fields that may stand beside `from`.
 */
export function startAsked(
  asked: Asked,
  { moments, store }: Workbench,
  beside: readonly (typeof MOMENT_KEYS)[number][] = ['players'],
): Moment | KeptMoment {
  const from = asked.text('from')
  if (from === undefined) return momentAsked(asked, store.data)
  const others = MOMENT_KEYS.filter((key) => key !== 'from' && !beside.includes(key) && asked.has(key))
  if (others.length > 0) asked.refuse('from', `says all of a moment: leave out ${others.join(', ')}`)
  return moments.find(from)
}

/** How many play: as many as are asked for, else as many as did at the moment one goes on from. */
export function playersAsked(asked: Asked, start: Moment | KeptMoment, game: GameProjectData): number {
  const players = asked.number('players') ?? ('record' in start ? start.players : undefined) ?? 1
  if (players >= 1 && players <= playersOf(game)) return players
  const isEver = players >= 1 && players <= MAX_SEATS
  const mend = isEver
    ? `In build {"change":"game","players":${players}} changes that`
    : `No game is for more than ${MAX_SEATS}`
  return asked.refuse('players', `cannot be ${players}: this game is for ${howMany(game)}. ${mend}`)
}

/** Nothing said at all is a new game and no moment: its beginning may be played on its own. */
function momentAsked(asked: Asked, game: Pick<GameProjectData, 'maps' | 'flags' | 'items'>): Moment {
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
    ...placeAsked(asked, game),
    ...(flags.length > 0 ? { flags: Object.fromEntries(flags) as Record<string, FlagValue> } : {}),
    ...(bag.length > 0 ? { bag: Object.fromEntries(bag) as Record<string, number> } : {}),
    ...(gold === undefined ? {} : { gold }),
  }
}

/** The map and the tile that were named. */
export function placeAsked(asked: Asked, { maps }: Pick<GameProjectData, 'maps'>): Pick<Moment, 'map' | 'at'> {
  const map = asked.text('map')
  const at = asked.list('at')
  if (at && !(at.length === 2 && at.every((one) => Number.isInteger(one))))
    asked.refuse('at', 'has to be [column, row]')
  return {
    ...(map === undefined ? {} : { map: oneNamed('map', maps, map).id }),
    ...(at ? { at: { x: Number(at[0]), y: Number(at[1]) } } : {}),
  }
}

const isFlagValue = (value: unknown): value is FlagValue => ['boolean', 'number', 'string'].includes(typeof value)
