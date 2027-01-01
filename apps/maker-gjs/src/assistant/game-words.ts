import {
  type EntityDefinition,
  effectiveGameSystems,
  effectiveLanguages,
  findArrivals,
  type GameProjectData,
  heroOfPlayer,
  ITEM_SLOTS,
  playersOf,
  startFlags,
} from '@pixelrpg/engine'
import { ThingRole } from '@pixelrpg/engine/stage'

import { conditionWords } from './condition-words.ts'
import { byThemselves } from './by-themselves.ts'
import { endWords } from './end-words.ts'
import { type GameFacts, mapCalled, type ThingThere, thingsThere } from './game-facts.ts'
import { called } from './game-names.ts'
import { airWords } from './building/map-air.ts'
import { ROLES } from './place-words.ts'

/** Whom one meets or can take. What is only looked at or happens by itself is counted. */
const TOLD_ROLES: readonly ThingRole[] = [
  ThingRole.Talks,
  ThingRole.Shop,
  ThingRole.Inn,
  ThingRole.Enemy,
  ThingRole.Item,
]
const isTold = ({ role }: ThingThere) => TOLD_ROLES.includes(role)

/** The whole game on one page: how much there is of all, and each map with where it leads and who is there. */
export function gameWords(facts: GameFacts, startMapId: string | null): string {
  const { data } = facts
  const counts = [
    [data.maps, 'maps'],
    [data.entityLibrary, 'people and things in the library'],
    [data.tasks, 'tasks'],
    [data.items, 'items'],
    [data.flags, 'flags'],
    [data.routines, 'routines'],
  ] as const
  const { default: first, others } = effectiveLanguages(data.languages)
  return [
    `${called(data)}: ${counts.map(([list, name]) => `${list?.length ?? 0} ${name}`).join(', ')}.`,
    `Languages: ${[first, ...others].join(', ')}, the first one is what shows where a word is missing.`,
    `${whoPlays(data)} The game begins on ${startWords(facts, startMapId)}. ${endWords(facts)}`,
    `Switched on: ${effectiveGameSystems(data)
      .map(({ id }) => id)
      .join(', ')}.`,
    'Maps, columns x rows:',
    ...mapLines(facts, startMapId),
  ].join('\n')
}

/** Who plays, and with whom: `Who plays: 1 hero (Child), 2 like the first. For 1 to 2 players.` */
function whoPlays(data: GameProjectData): string {
  const most = playersOf(data)
  const heroes = Array.from({ length: most }, (_, i) => {
    const id = heroOfPlayer(data, i + 1)
    const figure = data.entityLibrary?.find((one) => one.id === id)
    const words = figure ? called(figure) : i === 0 ? 'nobody was chosen' : 'like the first'
    return most === 1 ? words : `${i + 1} ${words}`
  })
  return `Who plays: ${heroes.join(', ')}. For ${most === 1 ? 'one player' : `1 to ${most} players`}.`
}

function startWords(facts: GameFacts, mapId: string | null): string {
  if (!mapId) return 'no map'
  const map = facts.maps.find(({ id }) => id === mapId)
  const [flag] = startFlags(map, facts.data.entityLibrary ?? [])
  const at = flag
    ? `at ${flag.tileX},${flag.tileY}`
    : 'where a door leads in or near its middle: nobody put a start there'
  return `${mapCalled(facts, mapId)} ${at}`
}

function mapLines(facts: GameFacts, startMapId: string | null): string[] {
  const { data, maps } = facts
  const arrivals = findArrivals(data, maps)
  const things = Map.groupBy(thingsThere(facts), ({ map }) => map.id)
  const ways = Map.groupBy(arrivals, ({ from }) => from?.mapId)
  const entered = new Set(arrivals.filter(({ from, mapId }) => from?.mapId !== mapId).map(({ mapId }) => mapId))
  return data.maps.map(({ id }) => {
    const map = maps.find((one) => one.id === id)
    if (!map) return `- ${mapCalled(facts, id)}: its file cannot be read`
    const to = [...new Set(ways.get(id)?.map(({ mapId }) => mapId))].filter((other) => other !== id)
    const there = things.get(id) ?? []
    const [always, atTimes] = [there.filter(({ when }) => !when), there.filter(({ when }) => when)]
    return [
      `- ${mapCalled(facts, id)}, ${map.columns}x${map.rows}, leads to ${to.join(', ') || 'no other map'}`,
      ...airWords(map, facts),
      ...(entered.has(id) || id === startMapId ? [] : ['NOTHING LEADS THERE']),
      ...namesTold('there', always.filter(isTold)),
      ...namesTold('at times', atTimes.filter(isTold)),
      `${there.filter((thing) => !isTold(thing)).length} others`,
    ].join('; ')
  })
}

function namesTold(title: string, things: readonly ThingThere[]): string[] {
  const names = [...Map.groupBy(things, ({ name }) => name)].map(([name, { length }]) =>
    length > 1 ? `${name} (${length})` : name,
  )
  return names.length > 0 ? [`${title}: ${names.join(', ')}`] : []
}

/** Who and what is where, and when: of one map all, of the whole game whom one meets and what one can take. */
export function thingWords(facts: GameFacts, mapId: string | null): string {
  const things = thingsThere(facts).filter((thing) => (mapId === null ? isTold(thing) : thing.map.id === mapId))
  const alike = Map.groupBy(things, ({ definition, name, role, when }) =>
    JSON.stringify([
      name,
      role,
      carryingWords(definition),
      outfitWords(definition),
      ownWayWords(definition, facts.data),
      when ? conditionWords(when) : null,
    ]),
  )
  const lines = [...alike.values()].map((some) => {
    const [{ definition, name, role, when }] = some
    const isOne = some.every((thing) => thing.definition.id === definition.id)
    const at = [...Map.groupBy(some, ({ map }) => map.id)].map(
      ([map, there]) => `${map} ${there.map(({ x, y }) => `${x},${y}`).join(' ')}`,
    )
    return `${isOne ? called({ id: definition.id, name }) : name}, ${ROLES[role]}${carryingWords(definition)}${outfitWords(definition)}${ownWayWords(definition, facts.data)}: ${at.join('; ')}${when ? `. Only while ${conditionWords(when)}` : ''}`
  })
  const title =
    mapId === null
      ? 'Whom one meets and what one can take, in the whole game. "of" with a map tells all of it.'
      : `All that was put on ${mapCalled(facts, mapId)}.`
  return [`${title} Places are column,row.`, ...lines].join('\n')
}

/** What they do by themselves, and what is left of them. */
const ownWayWords = (definition: EntityDefinition, data: GameProjectData) =>
  byThemselves(definition, data)
    .map((way) => `, ${way}`)
    .join('')

/** What one sees on them. */
function outfitWords({ components }: EntityDefinition): string {
  const outfit = components.find(({ type }) => type === 'outfit')
  const worn = ITEM_SLOTS.flatMap((slot) => (outfit?.[slot] ? [`${outfit[slot]} (${slot})`] : []))
  return worn.length > 0 ? `, seen with ${worn.join(', ')}` : ''
}

/** What a throw does to it, what lies there then, and what stays where it was lifted. */
function carryingWords({ components }: EntityDefinition): string {
  const carried = components.find(({ type }) => type === 'carriable')
  if (!carried) return ''
  const breaks = `, breaks when thrown${carried.dropItemId ? ` with ${carried.dropItemId} in it` : ''}`
  const leaves = LEFT_BEHIND[String(carried.leaves)] ?? ''
  return `${carried.breaks === true ? breaks : ''}${leaves}`
}

const LEFT_BEHIND: Readonly<Record<string, string>> = {
  hole: ', leaves a hole where it stood',
  picture: ', leaves a picture where it stood',
}
