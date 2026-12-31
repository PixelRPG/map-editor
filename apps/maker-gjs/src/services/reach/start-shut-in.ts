import { findArrivals } from '@pixelrpg/engine'

import type { CheckupLink, CheckupRow } from '../game-checkup.model.ts'
import type { UsagePlace } from '../usage-owner.model.ts'
import { whatHelps } from './can-be-finished.ts'
import type { EndFinding } from './end-finding.ts'
import { cellOf, type ReachThing, type ReachWorld } from './reach-world.ts'
import { walk } from './walk.ts'

/** What is wrong with the place where the game begins. */
export type StartAnswer =
  /** It is a wall all over. `isForEver`: with nothing free beside it either. */
  | { readonly why: 'wall'; readonly start: UsagePlace; readonly isForEver: boolean }
  /** Something is in the way of every one of `ways`: the doors away from there, or all there is where no door is. */
  | {
      readonly why: 'shut-in'
      readonly mapId: string
      /** The start flag; `null` where the game has none. */
      readonly start: UsagePlace | null
      readonly isOfDoors: boolean
      readonly ways: readonly UsagePlace[]
    }

/**
 * Whether the hero gets anywhere from where the game begins; `null` when they
 * do, and whenever that is not certain. What a gate or somebody waits for is no
 * fault of the start: only what stays in the way with all of it in the bag is.
 */
export function* startShutIn(world: ReachWorld): Generator<void, StartAnswer | null> {
  if (world.hasPartsOff) return null
  const { startMapId: mapId, things } = world
  const here = things.filter(({ place }) => place.mapId === mapId)
  const flag = here.find(({ base }) => base.some(({ type }) => type === 'spawn-point'))
  const plain = yield* walk(world, { goesOn: true })
  const goesOn = plain.ended || plain.maps.size > 1

  const [doors, all] = [doorsAway(world, here), here.filter(isForTheHero)]
  const ways = doors.length > 0 ? doors : all
  if (!goesOn && ways.length > 0 && !ways.some((way) => plain.met.has(way))) {
    const { furthest } = yield* whatHelps(
      world,
      plain,
      // Not whether the game ends: what the hero is only told to have can end it, and they are shut in all the same.
      ({ maps, met }) => maps.size > 1 || ways.some((way) => met.has(way)),
      true,
    )
    const start = flag?.place ?? null
    const isOfDoors = doors.length > 0
    if (furthest) return { why: 'shut-in', mapId, start, isOfDoors, ways: ways.map(({ place }) => place) }
  }

  const map = world.maps.get(mapId)
  if (!flag || !map || !map.walls[cellOf(map.data, flag.tileX, flag.tileY)]) return null
  const reached = plain.maps.get(mapId)?.reduce((count, cell) => count + cell, 0) ?? 0
  return { why: 'wall', start: flag.place, isForEver: !goesOn && reached <= 1 }
}

/** What takes the hero from there to another map of the game. */
function doorsAway({ project, maps, startMapId }: ReachWorld, here: readonly ReachThing[]): ReachThing[] {
  const data = [...maps.values()].map((map) => map.data)
  const away = new Set(
    findArrivals({ entityLibrary: project.entityLibrary }, data).flatMap(({ mapId, from }) =>
      from?.mapId === startMapId && mapId !== startMapId && maps.has(mapId) ? [from.placementId] : [],
    ),
  )
  return here.filter(({ place, startsAlone }) => !startsAlone && away.has(place.placementId ?? ''))
}

/** Whether the hero can do something with it by going there. */
function isForTheHero({ base, states, startsAlone }: ReachThing): boolean {
  const parts = [...base, ...states.flatMap(({ components }) => components)]
  return !startsAlone && parts.some(({ type, on }) => type === 'item' || (type === 'trigger' && on !== 'none'))
}

export type StartFact =
  | { readonly kind: 'starts-in-wall'; readonly mapName: string; readonly isForEver: boolean }
  | { readonly kind: 'start-shut-in'; readonly mapName: string; readonly isOfDoors: boolean }

/** `answer`, unless every way it names has a row of its own by now: `told` are the places of those. */
export function startToTell(
  answer: StartAnswer | null | undefined,
  told: readonly { readonly mapId: string; readonly placementId: string }[],
): StartAnswer | null {
  if (answer?.why !== 'shut-in') return answer ?? null
  const isTold = ({ mapId, placementId }: UsagePlace) =>
    told.some((one) => one.mapId === mapId && one.placementId === placementId)
  return answer.ways.every(isTold) ? null : answer
}

/** What is left to say of the end beside the start: that the hero does not get there, or to what it waits for, is the same news. */
export function endBeside(start: StartAnswer | null, end: EndFinding | null | undefined): EndFinding | null {
  const fact = end?.row?.fact
  const isSame =
    start?.why === 'shut-in' &&
    fact?.kind === 'no-end' &&
    (fact.why === 'wall' || fact.why === 'door' || (fact.why === 'waits' && fact.giver === 'apart'))
  return isSame ? { shut: end?.shut } : (end ?? null)
}

/** The Checkup's row for it. */
export function startRow(answer: StartAnswer, mapNameOf: (id: string) => string): CheckupRow {
  const { start } = answer
  const mapId = answer.why === 'wall' ? (answer.start.mapId ?? '') : answer.mapId
  const mapName = mapNameOf(mapId)
  const link: CheckupLink = start?.placementId
    ? { action: 'win.focus-placement', target: [mapId, start.placementId] }
    : { action: 'win.open-scene-by-id', target: mapId }
  if (answer.why === 'shut-in') {
    const fact = { kind: 'start-shut-in', mapName, isOfDoors: answer.isOfDoors } as const
    return { id: 'start-shut-in', fact, severity: 'problem', link }
  }
  const { isForEver } = answer
  const severity = isForEver ? 'problem' : 'hint'
  return { id: 'starts-in-wall', fact: { kind: 'starts-in-wall', mapName, isForEver }, severity, link }
}
