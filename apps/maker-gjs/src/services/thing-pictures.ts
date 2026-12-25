import type { ComponentData, EntityDefinition, GameProjectData, MapData } from '@pixelrpg/engine'

import { behaviourOf, offersBehaviour } from './behaviour-choice.ts'
import { figureFor } from './figures.ts'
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

/**
 * `entries` without the pictures the project's own copy of a sheet lacks. A game
 * keeps the sheet it was made with, so a picture drawn into the sheet later is
 * an empty cell there, and what is drawn with it cannot be seen.
 */
export function withoutBlankPictures<T extends PackFiles>(
  entries: readonly T[],
  isBlank: (packId: string, spriteId: number) => boolean,
): T[] {
  return entries.map((entry) => {
    const { id, pictures } = entry.pack
    const drawn = Object.entries(pictures).filter(([, ids]) => !ids.some((sprite) => sprite && isBlank(id, sprite)))
    return { ...entry, pack: { ...entry.pack, pictures: Object.fromEntries(drawn) } }
  })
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

const isEnemy = ({ components }: EntityDefinition) => components.some(({ type }) => type === 'hostile')

/** Who is looked for: the template a new one of them is made from. */
export type UnseenKind = 'enemy' | 'npc'

function unseen(project: Pick<GameProjectData, 'entityLibrary'> | null, kind: UnseenKind): EntityDefinition[] {
  // A teleport or a trigger shows its marker on purpose: only those who are somebody count.
  const is = kind === 'enemy' ? isEnemy : (entity: EntityDefinition) => !isEnemy(entity) && offersBehaviour(entity)
  return (project?.entityLibrary ?? []).filter((entity) => is(entity) && entity.components.some(isBareVisual))
}

/** The enemies nobody can see: they are there and hurt, without a picture. */
export const unseenEnemies = (project: Pick<GameProjectData, 'entityLibrary'> | null) => unseen(project, 'enemy')

/** The people nobody can see, made before a person could be given a figure. */
export const unseenPeople = (project: Pick<GameProjectData, 'entityLibrary'> | null) => unseen(project, 'npc')

function painted(entity: EntityDefinition, { spriteSetId, ids }: ThingPicture): EntityDefinition {
  const paint = (c: ComponentData) => (isBareVisual(c) ? { ...c, spriteSetId, spriteId: ids[0] } : c)
  return { ...entity, components: entity.components.map(paint) }
}

/**
 * Give everybody of a kind who has no picture the one a new one gets: for a
 * person the figure that suits what they do. Answers the way back, or `null`
 * when no sheet could be brought.
 */
export async function givePictures(
  store: PictureStore,
  entries: readonly PackFiles[],
  kind: UnseenKind,
): Promise<UndoOffer | null> {
  const data = store.data
  if (!data) return null
  const figureOf = (entity: EntityDefinition) => (kind === 'npc' ? figureFor(behaviourOf(entity)) : undefined)
  const brought: BroughtPack[] = []
  for (const figure of new Set(unseen(data, kind).map(figureOf))) {
    const entry = packToBring(entries, data, kind, figure)
    const pack = entry && (await bringPack(store, entry))
    if (store.data !== data) return null
    if (pack) brought.push(pack)
  }
  const packs = entries.map(({ pack }) => pack)
  const changes = unseen(data, kind).flatMap((before) => {
    const picture = thingPicture(packs, data, kind, figureOf(before))
    return picture ? [{ before, after: painted(before, picture) }] : []
  })
  if (changes.length === 0) return null
  for (const { after } of changes) store.upsertEntity(after, 'game')
  const now = (id: string) => data.entityLibrary?.find((entity) => entity.id === id)
  return {
    left: () => store.data === data && JSON.stringify(changes.map(({ before }) => now(before.id))),
    undo() {
      if (store.data !== data) return
      for (const { before, after } of changes) {
        // One that somebody changed meanwhile is theirs now.
        if (JSON.stringify(now(before.id)) === JSON.stringify(after)) store.upsertEntity(before, 'game', after)
      }
      for (const pack of brought) pack.undo()
    },
  }
}
