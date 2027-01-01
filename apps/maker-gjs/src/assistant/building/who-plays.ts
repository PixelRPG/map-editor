import {
  applyMoreHeroesSet,
  applyPlayerSet,
  type EntityDefinition,
  GAME_UI,
  type GameProjectData,
  heroOfPlayer,
  isCharacterEntity,
  MAX_SEATS,
  playersOf,
  withGameSystemConfig,
} from '@pixelrpg/engine'

import type { Asked } from '../asked.ts'
import type { Later } from './difference.ts'
import { eachOf, refuse, shown } from './faults.ts'
import type { Names } from './names.ts'
import { readyToPlay } from './ready-to-play.ts'

/** What the game itself takes beside a new name. */
export const GAME_FIELDS = {
  players: `of the game: how many can play together, 1 to ${MAX_SEATS}`,
  heroes: 'of the game: who one plays, by number: {"1": "Anna", "2": "Ben", "3": null}; null looks like the first',
}

const PLAYERS = Array.from({ length: MAX_SEATS }, (_, i) => i + 1)

/** Who a player is, by the id of a figure. `null` looks like the first, and of the first that nobody was chosen. */
export interface HeroChange {
  readonly player: number
  readonly before: string | null
  readonly after: string | null
}

export function heroesBetween(before: GameProjectData, after: GameProjectData): HeroChange[] {
  return PLAYERS.map((player) => ({
    player,
    before: heroOfPlayer(before, player),
    after: heroOfPlayer(after, player),
  })).filter((change) => change.before !== change.after)
}

/** Says how many can play, as the row of the Game page does: one is the default, which is not written down. */
export function setPlayers(asked: Asked, data: GameProjectData): void {
  const most = asked.numberFrom('players', 1, MAX_SEATS)
  if (most === playersOf(data)) return
  data.gameSystems = withGameSystemConfig(data.gameSystems, GAME_UI, 'players', most > 1 ? most : undefined)
}

/** Says who `player` is, on a copy of the game. */
export function setHero(data: GameProjectData, player: number, entityId: string | null): void {
  if (player === 1) applyPlayerSet(data, entityId)
  else applyMoreHeroesSet(data, { player, entityId })
}

/** Makes `player` who they were before the change, unless somebody else was chosen since. */
export function heroTakenBack(data: GameProjectData, { player, before, after }: HeroChange, later: Later): void {
  const now = heroOfPlayer(data, player)
  if (now === before) return
  if (now === after) setHero(data, player, before)
  else later(player === 1 ? 'who the hero is' : `who player ${player} is`)
}

/**
 * Says who the players are, each ready to be played as the hero `was`. Somebody
 * new in the same call has a name by then.
 */
export function setHeroes(asked: Asked, names: Names, was: EntityDefinition | undefined): void {
  const { data } = names.draft
  eachOf(Object.entries(asked.record('heroes') ?? {}), ([number, value]) => {
    const at = `${asked.nameOf('heroes')}.${number}`
    const player = PLAYERS.find((one) => String(one) === number)
    if (player === undefined) return refuse(at, `expected the number of a player, 1 to ${MAX_SEATS}`)
    if (player === 1 && value === null) return refuse(at, 'somebody has to be the first; null is for the others')
    const entityId = value === null ? null : figureCalled(value, at, names)
    if (entityId !== null && player > playersOf(data)) {
      return refuse(at, `this game is for ${howMany(data)}. Say "players": ${player} as well`)
    }
    setHero(data, player, entityId)
    data.entityLibrary = data.entityLibrary?.map((one) => (one.id === entityId ? readyToPlay(one, was) : one))
  })
}

/** One of those the Game page offers. */
function figureCalled(name: unknown, at: string, names: Names): string {
  if (typeof name !== 'string') return refuse(at, `expected the name of a person, or null, not ${shown(name)}`)
  if (!names.isCalled('person', name) && names.isCalled('thing', name)) {
    return refuse(at, `"${name}" is a thing, and one can only play a person`)
  }
  const id = names.get('person', name, at)
  const entity = names.draft.data.entityLibrary?.find((one) => one.id === id)
  return entity && isCharacterEntity(entity)
    ? id
    : refuse(at, `"${name}" is not among the characters of the game, so nobody can play them`)
}

/** `one`, or `1 to 3`: for how many a game is. */
export function howMany(data: GameProjectData): string {
  const most = playersOf(data)
  return most === 1 ? 'one' : `1 to ${most}`
}

/** What changed of both, for the answer. */
export function whoPlaysTold(before: GameProjectData, after: GameProjectData): string[] {
  const nameOf = (id: string) => after.entityLibrary?.find((one) => one.id === id)?.name ?? id
  return [
    ...(playersOf(before) === playersOf(after) ? [] : [`the game is for ${howMany(after)} now`]),
    ...heroesBetween(before, after).map(({ player, after: id }) =>
      player === 1
        ? `the hero is ${id ? nameOf(id) : 'nobody'} now`
        : `player ${player} ${id ? `is ${nameOf(id)}` : 'looks like the hero'}`,
    ),
  ]
}
