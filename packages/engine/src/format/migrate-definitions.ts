import { characterToEntity, type LegacyObjectDefinition, objectDefinitionToEntity } from '../entity/convert.ts'
import type {
  CharacterAnimation,
  CharacterDefinition,
  ComponentData,
  GameProjectData,
  MapData,
  ObjectPlacement,
} from '../types/data/index.ts'
import { migrateAnimationFrames } from './migrate-animations.ts'

/**
 * Games from before the component lists: things had a `kind` and fields of
 * their own (`objectLibrary`), and the cast was a list beside them
 * (`characters`). Read here, so nothing else has to know.
 */
interface OldProject {
  objectLibrary?: LegacyObjectDefinition[]
  characters?: CharacterDefinition[]
}

type OldOverrides = Partial<LegacyObjectDefinition> & ObjectPlacement['overrides']

/** Under a symbol: the movements of the old cast, until its sheets are loaded and take them. */
const CAST_ANIMATIONS = Symbol('cast animations')
type Holder = { [CAST_ANIMATIONS]?: ReadonlyMap<string, CharacterAnimation[]> }

/** The movements each sheet gets from the old cast, by the id of the sheet. */
export function castAnimationsOf(data: GameProjectData): ReadonlyMap<string, CharacterAnimation[]> {
  return (data as Holder)[CAST_ANIMATIONS] ?? new Map()
}

/** Bring the library and the cast of a freshly parsed project up to the current shape, in place. */
export function migrateProjectDefinitions(data: GameProjectData): GameProjectData {
  const old = data as OldProject
  if (Array.isArray(old.objectLibrary)) {
    data.entityLibrary = [
      ...(data.entityLibrary ?? []),
      ...old.objectLibrary.map((def) => objectDefinitionToEntity(def)),
    ]
    delete old.objectLibrary
  }
  if (Array.isArray(old.characters)) {
    takeCast(data, old.characters)
    delete old.characters
  }
  return data
}

function takeCast(data: GameProjectData, characters: readonly CharacterDefinition[]): void {
  const player = characters.find(({ isPlayer }) => isPlayer)
  if (player) data.playerActorId ??= player.id
  const known = new Set(data.entityLibrary?.map(({ id }) => id))
  const cast = characters.filter(({ id }) => !known.has(id))
  data.entityLibrary = [...(data.entityLibrary ?? []), ...cast.map(characterToEntity)]
  const bySheet = new Map<string, CharacterAnimation[]>()
  // The hero first: a sheet has each movement once.
  for (const { spriteSetId, animations } of [...characters].sort(
    (a, b) => Number(!!b.isPlayer) - Number(!!a.isPlayer),
  )) {
    const taken = bySheet.get(spriteSetId) ?? []
    const more = (animations ?? []).map(migrateAnimationFrames).filter(({ id }) => !taken.some((one) => one.id === id))
    if (more.length > 0) bySheet.set(spriteSetId, [...taken, ...more])
  }
  if (bySheet.size > 0) (data as Holder)[CAST_ANIMATIONS] = bySheet
}

/** Bring the things of a freshly parsed map up to the current shape, in place. */
export function migrateMapDefinitions(data: MapData): MapData {
  if (!Array.isArray(data.objectPlacements)) return data
  for (const placement of data.objectPlacements) {
    if (isOldDefinition(placement?.inline)) placement.inline = objectDefinitionToEntity(placement.inline)
    if (placement?.overrides) placement.overrides = migrateOverrides(placement.overrides)
  }
  return data
}

function isOldDefinition(def: unknown): def is LegacyObjectDefinition {
  const { kind, components } = (def ?? {}) as { kind?: unknown; components?: unknown }
  return typeof kind === 'string' && components === undefined
}

function migrateOverrides(overrides: OldOverrides): ObjectPlacement['overrides'] {
  const { sprite, trigger, blocking, properties, editorData: _gone, ...rest } = overrides
  if (!sprite && !trigger && blocking === undefined && !properties) return overrides
  const def = { id: '', name: '', kind: kindOf(properties), sprite, trigger, blocking, properties }
  const components: ComponentData[] = [...objectDefinitionToEntity(def).components]
  // What the library makes solid stays so unless the placement says otherwise.
  if (blocking === false) components.push({ type: 'collision', blocking: false })
  return { ...rest, ...(components.length > 0 ? { components } : {}) }
}

/** An old placement changed the fields of a thing without repeating its kind. */
function kindOf(properties: Record<string, unknown> = {}): LegacyObjectDefinition['kind'] {
  if ('targetMapId' in properties) return 'teleport'
  if ('itemId' in properties) return 'item'
  if ('spawnId' in properties) return 'spawn-point'
  if ('dialogueId' in properties || 'route' in properties) return 'npc'
  return 'custom'
}
