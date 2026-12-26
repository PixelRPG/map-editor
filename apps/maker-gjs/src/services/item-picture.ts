import type { EntityDefinition, GameProjectData, ItemDefinition } from '@pixelrpg/engine'

import { thingPicture } from './new-thing.ts'
import type { StarterPack } from './starter-packs.ts'

type Picture = NonNullable<ItemDefinition['icon']>

interface ItemPictureContext {
  readonly project: Pick<GameProjectData, 'spriteSets' | 'items'>
  readonly packs: readonly StarterPack[]
}

const partOf = (entity: EntityDefinition, type: string) =>
  entity.components.find((component) => component.type === type)

const isSame = (a: Picture, b: Picture | undefined): boolean =>
  a.spriteSetId === b?.spriteSetId && a.spriteId === b.spriteId

/** The picture `entity` is drawn with, or `null` without one. */
function pictureOf(entity: EntityDefinition): Picture | null {
  const visual = partOf(entity, 'visual')
  return visual ? { spriteSetId: String(visual.spriteSetId ?? ''), spriteId: Number(visual.spriteId ?? 0) } : null
}

export function hasSameLook(a: EntityDefinition, b: EntityDefinition): boolean {
  const [one, other] = [pictureOf(a), pictureOf(b)]
  return one === other || (one !== null && other !== null && isSame(one, other))
}

/** Whether nobody chose this picture: it is blank, or the one every new item thing starts with. */
const isFirstPicture = (picture: Picture, packs: readonly StarterPack[]): boolean =>
  picture.spriteSetId === '' ||
  packs.some(({ id, pictures }) => id === picture.spriteSetId && pictures.item?.[0] === picture.spriteId)

/**
 * `entity`, a thing to pick up, drawn as `next` instead of `last`, the item it
 * gave until now. A picture somebody chose stays, and so does the first one
 * while the item has none.
 */
function wearing(
  entity: EntityDefinition,
  last: ItemDefinition | undefined,
  next: ItemDefinition | undefined,
  { project, packs }: ItemPictureContext,
): EntityDefinition {
  const now = pictureOf(entity)
  if (!now || partOf(entity, 'visual')?.animationId) return entity
  const isLast = isSame(now, last?.icon)
  if (!isLast && !isFirstPicture(now, packs)) return entity
  const first = isLast ? thingPicture(packs, project, 'item') : null
  const picture = next?.icon ?? (first && { spriteSetId: first.spriteSetId, spriteId: first.ids[0] })
  if (!picture || isSame(now, picture)) return entity
  const components = entity.components.map((c) => (c.type === 'visual' ? { ...c, ...picture } : c))
  return { ...entity, components }
}

/** `edited` with the picture of its item, when the edit from `before` chose another item and left the picture alone. */
export function withChosenItemPicture(
  before: EntityDefinition,
  edited: EntityDefinition,
  context: ItemPictureContext,
): EntityDefinition {
  const last = partOf(before, 'item')?.itemId
  const next = partOf(edited, 'item')?.itemId
  const picture = pictureOf(before)
  if (!next || next === last || !picture || !isSame(picture, pictureOf(edited) ?? undefined)) return edited
  const itemOf = (id: unknown) => context.project.items?.find((item) => item.id === id)
  return wearing(edited, itemOf(last), itemOf(next), context)
}

/** The things of `library` that give `item` and have to change their picture, now that it looks different from `previous`. */
export function followItemPicture(
  library: readonly EntityDefinition[],
  previous: ItemDefinition,
  item: ItemDefinition,
  context: ItemPictureContext,
): EntityDefinition[] {
  return library.flatMap((entity) => {
    if (partOf(entity, 'item')?.itemId !== item.id) return []
    const next = wearing(entity, previous, item, context)
    return next === entity ? [] : [next]
  })
}

/**
 * The item that `edited` gives, with the new picture of the thing: one picture
 * for one thing. `null` when there is nothing to change: somebody chose another
 * picture for the bag, or another thing gives the same item and still looks as before.
 */
export function itemLikeThing(
  before: EntityDefinition,
  edited: EntityDefinition,
  library: readonly EntityDefinition[],
  { project, packs }: ItemPictureContext,
): ItemDefinition | null {
  const itemId = partOf(edited, 'item')?.itemId
  if (!itemId || itemId !== partOf(before, 'item')?.itemId) return null
  const [last, next] = [pictureOf(before), pictureOf(edited)]
  const item = project.items?.find(({ id }) => id === itemId)
  if (!item || !next?.spriteSetId || (last && isSame(last, next))) return null
  if (item.icon && !isFirstPicture(item.icon, packs) && !(last && isSame(last, item.icon))) return null
  if (library.some((entity) => entity.id !== edited.id && partOf(entity, 'item')?.itemId === itemId)) return null
  return { ...item, icon: next }
}
