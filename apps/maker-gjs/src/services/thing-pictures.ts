import type { ComponentData, EntityDefinition, GameProjectData, MapData } from '@pixelrpg/engine'

import { type ThingPicture, thingPicture } from './new-thing.ts'
import type { ProjectStore } from './project-store.ts'
import type { StarterPackEntry } from './starter-pack-catalog.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * The sheet a new thing's picture is on, brought into a project that lacks it.
 *
 * Every project can make an enemy or a chest, but only the ones made from a
 * current template hold the sheets those are drawn on, and a thing without a
 * picture is not to be seen in a run. So the sheet comes along with the thing,
 * inside the same tap, and goes again with its Undo.
 */

export type PictureStore = Pick<
  ProjectStore,
  'data' | 'mapDatas' | 'addStarterPack' | 'deleteSpriteSet' | 'credits' | 'setCredits' | 'upsertEntity'
>

type PackFiles = Pick<StarterPackEntry, 'pack' | 'descriptorPath'>

export interface BroughtPack {
  readonly name: string
  /** Take the sheet out again. `false` when it stays, because something is drawn with it by now. */
  undo(): boolean
}

/**
 * The pack to bring for a new `templateId`; `null` when the project has a
 * picture for it, or no pack does. A chosen `figure` is brought even when
 * another picture would do.
 */
export function packToBring<T extends PackFiles>(
  entries: readonly T[],
  project: Pick<GameProjectData, 'spriteSets'>,
  templateId: string,
  figure?: string,
): T | null {
  const chosen = entries.find(({ pack }) => pack.id === figure && pack.pictures[templateId])
  if (chosen) return project.spriteSets.some(({ id }) => id === figure) ? null : chosen
  const packs = entries.map(({ pack }) => pack)
  if (thingPicture(packs, project, templateId)) return null
  return entries.find(({ pack }) => pack.pictures[templateId]) ?? null
}

/** Copy the pack into the project. `null` when that failed. */
export async function bringPack(store: PictureStore, { pack, descriptorPath }: PackFiles): Promise<BroughtPack | null> {
  const data = store.data
  if (!data) return null
  const credited = new Set(store.credits().map(({ id }) => id))
  const added = await store.addStarterPack(pack, descriptorPath, null, { quiet: true }).catch(() => null)
  if (!added) return null
  return {
    name: pack.name,
    undo() {
      if (store.data !== data) return true
      if (isDrawnWith(added.spriteSetId, data, store.mapDatas())) return false
      store.deleteSpriteSet(added.spriteSetId)
      if (!credited.has(pack.credit.id)) store.setCredits(store.credits().filter(({ id }) => id !== pack.credit.id))
      return true
    },
  }
}

/** Whether anything in the project shows a picture of the sheet, or a map paints with it. */
function isDrawnWith(id: string, project: GameProjectData, maps: readonly MapData[]): boolean {
  const { spriteSets: _own, ...rest } = project
  return maps.some((map) => map.spriteSets?.some((ref) => ref.id === id)) || names(rest, id) || names(maps, id)
}

function names(value: unknown, id: string): boolean {
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(([key, inner]) => (key === 'spriteSetId' ? inner === id : names(inner, id)))
}

const isBareVisual = (component: ComponentData) => component.type === 'visual' && !component.spriteSetId

/** The enemies nobody can see: they are there and hurt, without a picture. */
export function unseenEnemies(project: Pick<GameProjectData, 'entityLibrary'> | null): EntityDefinition[] {
  return (project?.entityLibrary ?? []).filter(
    ({ components }) => components.some(({ type }) => type === 'hostile') && components.some(isBareVisual),
  )
}

function painted(entity: EntityDefinition, { spriteSetId, ids }: ThingPicture): EntityDefinition {
  const paint = (c: ComponentData) => (isBareVisual(c) ? { ...c, spriteSetId, spriteId: ids[0] } : c)
  return { ...entity, components: entity.components.map(paint) }
}

/**
 * Give every enemy without a picture the one a new enemy gets. Answers the way
 * back, or `null` when the sheet could not be brought.
 */
export async function giveEnemiesPictures(
  store: PictureStore,
  entries: readonly PackFiles[],
): Promise<UndoOffer | null> {
  const data = store.data
  if (!data) return null
  const entry = packToBring(entries, data, 'enemy')
  const brought = entry && (await bringPack(store, entry))
  if (store.data !== data) return null
  const packs = entries.map(({ pack }) => pack)
  const picture = thingPicture(packs, data, 'enemy')
  if (!picture) return null
  const changes = unseenEnemies(data).map((before) => ({ before, after: painted(before, picture) }))
  for (const { after } of changes) store.upsertEntity(after, 'game')
  const now = (id: string) => data.entityLibrary?.find((entity) => entity.id === id)
  return {
    left: () => store.data === data && JSON.stringify(changes.map(({ before }) => now(before.id))),
    undo() {
      if (store.data !== data) return
      for (const { before, after } of changes) {
        // One that somebody changed meanwhile is theirs now.
        if (JSON.stringify(now(before.id)) === JSON.stringify(after)) store.upsertEntity(before, 'game')
      }
      brought?.undo()
    },
  }
}
