import {
  type ComponentData,
  type EntityDefinition,
  isPerson,
  type ObjectPlacement,
  resolvePlacementDefinition,
  resolveText,
  sameJsonValue,
  type LocalizedText,
} from '@pixelrpg/engine'

import { placesOf } from '../../services/placed-things.ts'
import type { GameFacts } from '../game-facts.ts'
import type { Difference, PlaceChange, RecordChange } from './difference.ts'

/** The fields of a call that a component belongs to, where they have one. */
const FIELD_OF: Readonly<Record<string, string>> = {
  visual: 'looks',
  'npc-route': 'moves',
  dialogue: 'talk',
  actions: 'talk',
  presence: 'only_while',
}

/** What a call did, by name and place: `New: Baker (person) at village 6,9`. */
export function differenceWords(
  before: GameFacts,
  after: GameFacts,
  { records, places, systems }: Difference,
): string[] {
  const all = [
    ...records.map((change) => recordTold(change, after)),
    ...places.map((change) => placeTold(change, before, after)),
  ]
  const titled = (['New', 'Changed', 'Gone'] as const).flatMap((title) => {
    const told = [...new Set(all.filter((one) => one?.title === title).map((one) => one?.words))]
    return told.length > 0 ? [`${title}: ${told.join(' · ')}.`] : []
  })
  const on = Object.entries(systems?.after ?? {}).filter(
    ([id, { enabled }]) => enabled && !systems?.before?.[id]?.enabled,
  )
  return [...titled, ...(on.length > 0 ? [`Switched on for it: ${on.map(([id]) => id).join(', ')}.`] : [])]
}

interface Told {
  readonly title: 'New' | 'Changed' | 'Gone'
  readonly words: string
}

const titleOf = ({ before, after }: { readonly before: unknown; readonly after: unknown }): Told['title'] =>
  before ? (after ? 'Changed' : 'Gone') : 'New'

const KINDS = { flags: 'the game remembers', items: 'item', tasks: 'task', routines: 'scene' } as const

function recordTold(change: RecordChange, after: GameFacts): Told {
  const title = titleOf(change)
  if (change.list !== 'entityLibrary') {
    const entry = (change.after ?? change.before) as { name?: LocalizedText; title?: LocalizedText }
    return { title, words: `${KINDS[change.list]} "${resolveText(entry.name ?? entry.title, 'en', 'en')}"` }
  }
  const entity = (change.after ?? change.before) as EntityDefinition
  const kind = isPerson(entity) ? 'person' : 'thing'
  if (change.before && change.after) {
    return { title, words: `${entity.name} (${kind}): ${fieldsChanged(change.before, change.after).join(', ')}` }
  }
  const at = placesOf(entity.id, after.maps).map(({ mapId, placement }) => `${mapId} ${tileOf(placement)}`)
  const where = title === 'Gone' ? '' : at.length > 0 ? ` at ${at.join(' and ')}` : ', on no map yet'
  return { title, words: `${entity.name} (${kind})${where}` }
}

/** `null` for a place that comes or goes with whoever stands there: it was told with them. */
function placeTold({ mapId, before: was, after: is }: PlaceChange, before: GameFacts, after: GameFacts): Told | null {
  const [old, now] = [was && definitionOf(was, before), is && definitionOf(is, after)]
  const name = (now ?? old)?.name ?? 'something'
  const title = titleOf({ before: was, after: is })
  if (!was || !is) {
    const { defId } = (is ?? was) as ObjectPlacement
    const isTold = [before, after].some(({ data }) => defId && !data.entityLibrary?.some(({ id }) => id === defId))
    return isTold ? null : { title, words: `${name} at ${mapId} ${tileOf((is ?? was) as ObjectPlacement)}` }
  }
  const moved = tileOf(was) === tileOf(is) ? [] : [`from ${tileOf(was)}`]
  const fields = old && now ? fieldsChanged(old, now) : []
  return { title, words: `${name} at ${mapId} ${tileOf(is)}: ${[...moved, ...fields].join(', ')}` }
}

const tileOf = ({ tileX, tileY }: ObjectPlacement) => `${tileX},${tileY}`
const definitionOf = (placement: ObjectPlacement, { data }: GameFacts) =>
  resolvePlacementDefinition(placement, data.entityLibrary ?? [])

function fieldsChanged(before: EntityDefinition, after: EntityDefinition): string[] {
  const of = ({ components }: EntityDefinition, type: string): ComponentData | undefined =>
    components.find((one) => one.type === type)
  const types = new Set([...before.components, ...after.components].map(({ type }) => type))
  const isRenamed = before.name !== after.name || !sameJsonValue(before.names, after.names)
  const changed = [...types].filter((type) => !sameJsonValue(of(before, type), of(after, type)))
  return [...new Set([...(isRenamed ? ['name'] : []), ...changed.map((type) => FIELD_OF[type] ?? type)])]
}
