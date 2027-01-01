import {
  type ActionData,
  type Command,
  definitionTexts,
  type EntityDefinition,
  type FirstStepsMark,
  type GameProjectData,
  type MapData,
  N_,
  type ObjectPlacement,
  type ObjectPlacementPayload,
  type PaintCellsPayload,
  rawBlockBodies,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

/** The first tasks in the order the card shows them. They can be done in any order. */
export const FIRST_STEPS = ['read-sign', 'own-text', 'paint', 'chest', 'open-chest'] as const
export type FirstStepId = (typeof FIRST_STEPS)[number]

/** What the card asks for. It has one line of 304 px beside the open panel of a phone on its side, so short. */
export const FIRST_STEP_TASKS: Readonly<Record<FirstStepId, string>> = {
  'read-sign': N_('Play and read the sign'),
  'own-text': N_('Write your own sign'),
  paint: N_('Paint on the ground'),
  chest: N_('Place a chest with a gift'),
  'open-chest': N_('Play and open the chest'),
}

/** What one person has done in one copy of a project. */
export interface FirstStepsProgress {
  readonly done: readonly FirstStepId[]
  /** The sign's texts when this copy was first opened: "your own words" are words not among them. */
  readonly signTexts: readonly string[]
  /** Placement ids of the chests this person put on the map. */
  readonly chests: readonly string[]
  /** The card is folded to its pill. */
  readonly folded: boolean
}

function isMark(value: unknown): value is FirstStepsMark {
  if (typeof value !== 'object' || value === null) return false
  const mark = value as Partial<FirstStepsMark>
  return typeof mark.mapId === 'string' && typeof mark.signId === 'string'
}

/** The project's mark while the map and the sign it names are there, otherwise `null`. */
export function firstStepsMark(
  data: GameProjectData | null | undefined,
  mapOf: (mapId: string) => MapData | undefined,
): FirstStepsMark | null {
  const mark: unknown = data?.editorData?.firstSteps
  if (!isMark(mark)) return null
  return definitionOn(mapOf(mark.mapId), mark.signId, data?.entityLibrary ?? []) ? mark : null
}

/** What stands on the map under `placementId`, with its own changes merged in. */
export function definitionOn(
  map: MapData | undefined,
  placementId: string,
  library: readonly EntityDefinition[],
): EntityDefinition | null {
  const placement = map?.objectPlacements?.find(({ id }) => id === placementId)
  return placement ? resolvePlacementDefinition(placement, library) : null
}

/** Every text the thing can say, in every language. */
export function textsOn(definition: EntityDefinition | null): string[] {
  if (!definition) return []
  return definitionTexts(definition).flatMap((text) => (typeof text === 'string' ? [text] : Object.values(text ?? {})))
}

/** Whether `texts` say something `before` did not. Taking words away is not enough. */
export function saysSomethingNew(texts: readonly string[], before: readonly string[]): boolean {
  return texts.some((text) => text.trim() !== '' && !before.includes(text))
}

export function isPaint(command: Pick<Command, 'kind' | 'payload'>): boolean {
  if (command.kind === 'tile.paint' || command.kind === 'tile.fill') return true
  if (command.kind !== 'tile.cells') return false
  const { verb } = (command.payload as PaintCellsPayload).label ?? {}
  // Whoever moves a house paints nothing new.
  return verb !== 'erase' && verb !== 'move'
}

/** What `command` did to a thing on the map; no `before` = it put a new one there. */
export function placementChange(
  command: Pick<Command, 'kind' | 'payload'>,
): { before?: ObjectPlacement; after: ObjectPlacement } | null {
  if (command.kind !== 'object.place') return null
  const { placement, replaced } = command.payload as ObjectPlacementPayload
  return { before: replaced, after: placement }
}

export function isChest(definition: EntityDefinition | null): boolean {
  return definition?.editorData?.template === 'chest'
}

function actionsOf(definition: EntityDefinition | null): ActionData[] {
  const walk = (list: unknown): ActionData[] =>
    Array.isArray(list) ? list.flatMap((action) => [action, ...rawBlockBodies(action).flatMap(walk)]) : []
  return (definition?.components ?? []).flatMap((component) =>
    component.type === 'actions' ? walk((component as { actions?: unknown }).actions) : [],
  )
}

/** Whether opening the chest gives an item the project has. */
export function hasItemInside(definition: EntityDefinition | null, data: GameProjectData | null | undefined): boolean {
  return actionsOf(definition).some(
    (action) => action?.type === 'give-item' && (data?.items ?? []).some(({ id }) => id === action.itemId),
  )
}

/** Whether `flag` is the one the chest remembers by that it was opened. */
export function isOwnFlag(definition: EntityDefinition | null, flag: string): boolean {
  return actionsOf(definition).some((action) => action?.type === 'set-flag' && action.flag === flag)
}
