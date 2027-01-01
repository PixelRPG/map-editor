import {
  type EntityDefinition,
  getComponentData,
  resolvePlacementDefinition,
  type RoutineDefinition,
} from '@pixelrpg/engine'

import { Draft } from './building/draft.ts'
import { isEnemy } from './building/fighting.ts'
import { Names } from './building/names.ts'
import { placeAsked } from './building/places.ts'
import { writeStates } from './building/states.ts'
import { talkOf } from './building/talk.ts'
import { type Row, writeRows } from './building/talk-rows.ts'
import { isAnybodyCalled, nameAndPlace, whoIsMeant } from './building/whom.ts'
import type { GameFacts } from './game-facts.ts'
import { called } from './game-names.ts'

/** What somebody or something says and does, row by row; of the whole game how many rows each has. */
export function talkWords(facts: GameFacts, of?: string): string {
  const names = new Names(new Draft(facts))
  if (of === undefined) return everyTalk(facts, names)
  const scene = facts.data.routines?.find(({ id, name }) => id === of || name === of)
  if (scene) return [`The scene ${called(scene)}; "run" plays it:`, ...numbered(sceneRows(scene, names))].join('\n')
  const said = isAnybodyCalled(of, names) ? null : nameAndPlace(of)
  const name = said?.name ?? of
  const place = said?.map === undefined ? null : placeAsked([said.map, said.x, said.y], 'of', names)
  const item = facts.data.items?.find(({ id }) => id === names.find('item', of))
  if (item?.use && !isAnybodyCalled(name, names)) {
    return [`What ${called(item)} does when it is used:`, ...numbered(writeRows(item.use.actions, { names }))].join(
      '\n',
    )
  }
  const { entity } = whoIsMeant(name, place, 'of', names)
  const rows = talkOf(entity, names)
  const states = writeStates(entity, names).map((row) => JSON.stringify(row))
  return [
    rows.length > 0
      ? `What ${isEnemy(entity) ? `happens when ${called(entity)} is beaten` : `${called(entity)} says and does`}, row by row:`
      : `${called(entity)} says nothing.`,
    ...numbered(rows),
    ...(states.length > 0
      ? ['Another way while something is so, its "while"; the first that is so counts:', ...states]
      : []),
  ].join('\n')
}

const numbered = (rows: readonly Row[]) => rows.map((row, i) => `${i} ${JSON.stringify(row)}`)
const sceneRows = ({ actions }: RoutineDefinition, names: Names) => writeRows(actions, { names })

function everyTalk({ data, maps }: GameFacts, names: Names): string {
  const library = data.entityLibrary ?? []
  const hasTalk = ({ components }: Pick<EntityDefinition, 'components'>) =>
    ['actions', 'dialogue'].some((type) => getComponentData({ components }, type))
  const told = (name: string, entity: EntityDefinition) => {
    const { length } = talkOf(entity, names)
    return length > 1 ? `${name} (${length})` : name
  }
  const isOnly = ({ name }: EntityDefinition) => library.filter((other) => other.name === name).length === 1
  const known = library.filter(hasTalk).map((entity) => told(isOnly(entity) ? entity.name : entity.id, entity))
  const placed = maps.flatMap((map) => {
    const own = (map.objectPlacements ?? []).flatMap((placement) => {
      const says = hasTalk(placement.inline ?? { components: placement.overrides?.components ?? [] })
      const entity = says ? resolvePlacementDefinition(placement, library) : null
      return entity ? [{ name: entity.name, tile: told(`${placement.tileX},${placement.tileY}`, entity) }] : []
    })
    const byName = [...Map.groupBy(own, ({ name }) => name)]
    const things = byName.map(([name, those]) => `${name} ${those.map(({ tile }) => tile).join(' ')}`)
    return things.length > 0 ? [`- ${map.id}: ${things.join(' · ')}`] : []
  })
  return [
    'Who says or does something, (2) in two rows. "of" with one of them, "Granny" or "Pot at village 3,4", tells the rows.',
    `Everywhere the same: ${known.join(' · ') || 'nobody'}.`,
    placed.length > 0 ? 'Only where it stands:' : 'Only where it stands: nothing.',
    ...placed,
    `Scenes: ${(data.routines ?? []).map(({ id, name }) => name || id).join(' · ') || 'none'}.`,
  ].join('\n')
}
