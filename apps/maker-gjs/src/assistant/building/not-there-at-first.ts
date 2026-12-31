import {
  type Condition,
  type ConditionLeaf,
  type GameProjectData,
  initialSaveRecord,
  isThere,
  presenceCondition,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import { conditionWords } from '../condition-words.ts'
import type { GameFacts } from '../game-facts.ts'
import type { Difference } from './difference.ts'

/** So many are told; who made more knows by then what to do. */
const TOLD = 4

/**
 * Of what a call put on a map, whom the letters and the picture of the answer do
 * not have, for they show the game as it begins: a line for each with when it is
 * there, and the call that shows it where one can be made of the condition.
 */
export function notThereAtFirst(
  { data, maps }: GameFacts,
  { places, maps: made }: Pick<Difference, 'places' | 'maps'>,
): string[] {
  const beginning = initialSaveRecord(data.flags)
  // What stands on a map of the same call came with the map.
  const onNewMaps = made.flatMap(({ id: mapId, after }) =>
    (after?.data.objectPlacements ?? []).map((one) => ({ mapId, after: one })),
  )
  const later = [...places, ...onNewMaps].flatMap(({ mapId, after }) => {
    const isStill = after && maps.some(({ id }) => id === mapId)
    const thing = isStill && resolvePlacementDefinition(after, data.entityLibrary ?? [])
    const when = thing && presenceCondition(thing.components)
    if (!thing || !when || isThere(after, thing, beginning)) return []
    return [{ mapId, when, name: thing.name, tile: `${after.tileX},${after.tileY}` }]
  })
  const alike = [...Map.groupBy(later, ({ mapId, name, when }) => JSON.stringify([mapId, name, when])).values()]
  const lines = alike.slice(0, TOLD).map((some) => {
    const [{ mapId, name, when }] = some
    const moment = momentOf(when, data.flags)
    const look = moment ? ` To see it: look_at_place ${JSON.stringify({ map: mapId, ...moment })}` : ''
    const tiles = some.map(({ tile }) => tile).join(' ')
    return `Not there as the game begins, so not shown: ${name} at ${mapId} ${tiles}, only while ${conditionWords(when)}.${look}`
  })
  return alike.length > TOLD ? [...lines, `And ${alike.length - TOLD} more that are not there yet.`] : lines
}

/**
 * The fields of `look_at_place` for a moment at which `when` is so, `null` where
 * they cannot say it, as for what each thing remembers for itself.
 */
export function momentOf(
  when: Condition,
  flags: GameProjectData['flags'] = [],
): Readonly<Record<string, unknown>> | null {
  const isOwn = (flag: string) => flags.some(({ id, scope }) => id === flag && scope === 'thing')
  const isGroup = 'of' in when
  if (isGroup && when.type === 'not') return null
  const leaves = isGroup ? (when.type === 'any' ? when.of.slice(0, 1) : when.of) : [when]
  const moment: { flags?: Record<string, unknown>; has?: Record<string, number>; gold?: number } = {}
  for (const leaf of leaves as readonly ConditionLeaf[]) {
    if (!('type' in leaf) || leaf.type === 'flag-is') {
      if (isOwn(leaf.flag)) return null
      moment.flags = { ...moment.flags, [leaf.flag]: leaf.equals ?? true }
    } else if (leaf.type === 'has-item') moment.has = { ...moment.has, [leaf.itemId]: leaf.qty ?? 1 }
    else if (leaf.type === 'has-gold' && leaf.equals !== false) moment.gold = Math.max(moment.gold ?? 0, leaf.amount)
    else return null
  }
  return leaves.length > 0 ? moment : null
}
