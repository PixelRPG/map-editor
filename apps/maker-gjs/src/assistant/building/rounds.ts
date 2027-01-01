import {
  type ComponentData,
  type EntityDefinition,
  getComponentData,
  initialSaveRecord,
  isOnMap,
  isThere,
  isTileOpen,
  missedStops,
  type NpcWaypoint,
  resolvePlacementDefinition,
  roundStops,
  walksRound,
  withRoundStops,
} from '@pixelrpg/engine'

import { withChoice } from '../../services/behaviour-choice.ts'
import type { Asked } from '../asked.ts'
import { eachOf, refuse, shown } from './faults.ts'
import { isSolid } from './in-the-way.ts'
import { type Place, placesAsked } from './places.ts'
import type { Trait } from './traits.ts'
import { type Meant, putBack, placeToSend, whereIs } from './whom.ts'
import type { Work } from './work.ts'

/** A round somebody is to walk, where it was asked for. */
export interface RoundAsked {
  readonly entityId: string
  readonly name: string
  readonly stops: readonly NpcWaypoint[]
  readonly asked: Asked
}

type Somebody = Required<Meant>

/** Whoever walks one stops at two tiles at least: at one they would stand. */
const FEWEST = 2

export const round: Trait<EntityDefinition> = {
  about:
    'the tiles they walk to, one after the other and from the last to the first again, [[6, 10], [9, 10]], on the map they stand on; in the place of "moves", which ends it',
  make(entity, asked, { names }) {
    if (asked.has('moves')) asked.refuse('round', 'and "moves" say two things: send one of them')
    const { id: entityId, name } = entity
    names.draft.rounds.push({ entityId, name, stops: stopsAsked(asked), asked })
    return walking(entity)
  },
}

/** `entity` with a round as what it does, and no stops yet. */
const walking = (entity: EntityDefinition): EntityDefinition =>
  withChoice(entity, getComponentData(entity, 'hostile') ? 'patrol' : 'route')

/** `made` of `entity`, which walks the round `entity` walked. */
export function stillWalking(made: EntityDefinition, entity: EntityDefinition): EntityDefinition {
  if (!walksRound(entity.components)) return made
  const stops = roundStops(entity.components)
  const walker = walking(made)
  return stops.length > 0 ? { ...walker, components: withRoundStops(walker.components, stops) } : walker
}

/** `entity` without the stops of a round. */
export const withoutStops = (entity: EntityDefinition): EntityDefinition => ({
  ...entity,
  components: entity.components.map((one): ComponentData => {
    if (one.type !== 'npc-route') return one
    const { waypoints: _stops, ...rest } = one
    return rest
  }),
})

function stopsAsked(asked: Asked): NpcWaypoint[] {
  const at = asked.nameOf('round')
  const stops = eachOf(asked.list('round') ?? [], (stop, i) => {
    const [tileX, tileY, ...more] = Array.isArray(stop) ? stop : []
    return Number.isInteger(tileX) && Number.isInteger(tileY) && more.length === 0
      ? { tileX, tileY }
      : refuse(`${at}[${i}]`, `expected [column, row], not ${shown(stop)}`)
  })
  const tiles = new Set(stops.map(({ tileX, tileY }) => `${tileX},${tileY}`))
  if (tiles.size < FEWEST) refuse(at, 'takes two tiles or more. "moves": "still" is for who stands')
  return stops
}

/**
 * Gives the stops to those who stand on a map, as the maker does, for they are
 * tiles of it. Last of all in a call: by then every wall and rock of it is there.
 */
export function layRounds(work: Work): void {
  eachOf(work.names.draft.rounds, (one) => {
    const who = whoWalks(one, work)
    refuseMissed(one, who, work)
    putBack(who, { ...who.entity, components: withRoundStops(who.entity.components, one.stops) }, work.names)
  })
}

function whoWalks({ entityId, name, asked }: RoundAsked, { names }: Work): Somebody {
  const { maps, data } = names.draft
  const all = maps.flatMap((map) =>
    (map.objectPlacements ?? []).flatMap((placement): Somebody[] => {
      const entity = resolvePlacementDefinition(placement, data.entityLibrary ?? [])
      return entity?.id === entityId ? [{ entity, there: { map, placement } }] : []
    }),
  )
  const places = asked.has('at') ? placesAsked(asked.value('at'), asked.nameOf('at'), names) : []
  const isAt = ({ there: { map, placement } }: Somebody, { map: on, x, y }: Place) =>
    map === on && placement.tileX === x && placement.tileY === y
  const said = all.filter((one) => places.some((place) => isAt(one, place)))
  const [who, ...others] = said.length > 0 ? said : all
  const at = asked.nameOf('round')
  if (!who) return refuse(at, `is walked on a map, and ${name} is on none. "at" says where`)
  if (others.length === 0) return who
  const where = [who, ...others].map(({ there }) => whereIs(there)).join(' · ')
  return refuse(
    at,
    `is for one of them, and ${name} stands at ${where}. Give each its own: {"change": "${name}", "at": ${placeToSend(who.there)}, "round": […]}`,
  )
}

/** Refuses a stop nobody gets to, by the same rule as the app shows it on the map. */
function refuseMissed({ stops, name, asked }: RoundAsked, { there }: Somebody, { names, ground }: Work): void {
  const { map, placement } = there
  const resource = ground.get(map.id)
  if (!resource) return
  const { entityLibrary = [], flags } = names.draft.data
  const beginning = initialSaveRecord(flags)
  const solid = new Map(
    (map.objectPlacements ?? []).flatMap((other) => {
      const thing = other.id === placement.id ? null : resolvePlacementDefinition(other, entityLibrary)
      const stays = thing && isSolid(thing) && !walksRound(thing.components) && isThere(other, thing, beginning)
      return stays ? [[`${other.tileX},${other.tileY}`, thing.name] as const] : []
    }),
  )
  const whyNot = (x: number, y: number): string | null => {
    if (!isOnMap(resource, x, y)) return 'not on the map'
    const thing = solid.get(`${x},${y}`)
    if (thing !== undefined) return `where "${thing}" is`
    return isTileOpen(resource, x, y, false, placement) ? null : 'a wall'
  }
  const missed = missedStops(placement, stops, (x, y) => whyNot(x, y) === null)
  eachOf([...missed], (i) => {
    const { tileX, tileY } = stops[i]
    const why = whyNot(tileX, tileY)
    refuse(
      `${asked.nameOf('round')}[${i}]`,
      why
        ? `${tileX},${tileY} on ${map.id} is ${why}`
        : `${name} does not get to ${tileX},${tileY} on ${map.id}: they go straight from tile to tile and around nothing. Say the corners of the way as well`,
    )
  })
}

/** Takes the stops from somebody who came from another map: they are tiles of that one. */
export function leaveRoundBehind(there: Somebody['there'], from: string, { names }: Work): void {
  const { data, notes } = names.draft
  const entity = resolvePlacementDefinition(there.placement, data.entityLibrary ?? [])
  if (!entity || roundStops(entity.components).length === 0) return
  putBack({ entity, there }, withoutStops(entity), names)
  if (walksRound(entity.components)) {
    notes.push(`The round of ${entity.name} was on ${from}. "change" with "round" gives a new one.`)
  }
}

/** `walks a round 6,10 > 9,10`, for whoever does. */
export function roundWords({ components }: EntityDefinition): string[] {
  if (!walksRound(components)) return []
  const stops = roundStops(components).map(({ tileX, tileY }) => `${tileX},${tileY}`)
  return [stops.length > 0 ? `walks a round ${stops.join(' > ')}` : 'is to walk a round and has none yet']
}
