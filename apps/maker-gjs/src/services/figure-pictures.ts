import {
  CARRY_ANIMATIONS,
  type CharacterAnimation,
  type GameProjectData,
  type MapData,
  pngSize,
  REQUIRED_ROLES,
  sameJsonValue,
  type SpriteSetData,
} from '@pixelrpg/engine'
import type { NewPicture } from '@pixelrpg/gjs'

import {
  applyAnimationEdit,
  changedAnimations,
  renumbered,
  restoreAnimations,
  withAnimations,
} from './cast-controller-animations.ts'
import type { PictureEdits } from './picture-edits.ts'
import type { SheetEdits } from './sheet-edits.ts'
import { pictureUsers } from './sheet-users.ts'

/**
 * More pictures for a figure that is in the game, with the animations that show
 * them: one step for the page of the figure and for an assistant. New pictures go
 * behind those that are there, which keep their numbers and places.
 */

/** What one step made of the animations of a figure, and the pictures that came with it. */
export interface FigureStep {
  readonly spriteSetId: string
  /** Those that changed, as they were. */
  readonly before: readonly CharacterAnimation[]
  readonly after: readonly CharacterAnimation[]
  /** The numbers of the new pictures. */
  readonly added: readonly number[]
}

/** The step that led from `before` to `after`, the whole lists. */
export function figureStep(
  spriteSetId: string,
  before: readonly CharacterAnimation[],
  after: readonly CharacterAnimation[],
  added: readonly number[] = [],
): FigureStep {
  const ids = changedAnimations(before, after)
  const changed = (all: readonly CharacterAnimation[]) => all.filter(({ id }) => ids.has(id))
  return { spriteSetId, before: changed(before), after: changed(after), added }
}

const namesOf = ({ before, after }: Pick<FigureStep, 'before' | 'after'>) =>
  new Set([...before, ...after].map(({ id }) => id))

/** The animations a step was about, as they are now. */
export function stepNow({ animations }: { readonly animations: readonly CharacterAnimation[] }, step: FigureStep) {
  const names = namesOf(step)
  return animations.filter(({ id }) => names.has(id))
}

/** Puts back what a step changed, and takes its pictures off the sheet. What others did beside it stays. */
export function takeStepBack(sheets: Pick<SheetEdits, 'takeOutPictures'>, step: FigureStep): boolean {
  const { spriteSetId, before, added } = step
  return sheets.takeOutPictures(spriteSetId, added, (draft) =>
    applyAnimationEdit(draft, (now) => restoreAnimations(now, before, namesOf(step))),
  )
}

// --- For an assistant, who asks from outside ---------------------------------

/** New pictures for a figure. In `animations` a number is that of one of them, and one of the sheet where none has it. */
export interface FigurePictures {
  readonly spriteSetId: string
  readonly animations: readonly CharacterAnimation[]
  readonly pictures: readonly NewPicture[]
}

/** {@link FigureStep} with what the new pictures looked like, to see later whether somebody drew on them. */
export interface KeptStep extends FigureStep {
  readonly looks: readonly string[]
}

/** Why nothing was changed. */
export type FigureProblem =
  | { readonly kind: 'no-figure' | 'size' | 'not-stored' | 'gone' }
  /** These animations have pictures already. */
  | { readonly kind: 'there'; readonly names: readonly string[] }
  /** These were changed since. */
  | { readonly kind: 'changed'; readonly names: readonly string[] }
  /** The game needs the pictures: animations of the figure, or whoever else shows them. */
  | { readonly kind: 'used'; readonly by: readonly string[] }

/** What the open game has to have for it. */
export interface FigureStore {
  readonly resource: { readonly spriteSets: ReadonlyMap<string, { readonly data?: SpriteSetData | null }> } | null
  readonly data: GameProjectData | null
  mapDatas(): readonly MapData[]
  readonly sheets: Pick<SheetEdits, 'addPictures' | 'takeOutPictures'>
  readonly pictures: Pick<PictureEdits, 'read'>
}

/** The animations the game shows by itself; any other name nobody would ever see. */
export const SHOWN_ANIMATIONS: readonly string[] = [...REQUIRED_ROLES, ...CARRY_ANIMATIONS]

/** So many pictures go in at once: three for each side of all there is, and more than anybody draws. */
const MOST_PICTURES = 64

const figureOf = (store: FigureStore, id: string): SpriteSetData | null => {
  const data = store.resource?.spriteSets.get(id)?.data
  return data?.kind === 'character' ? data : null
}

/** Those of `names` the figure has pictures for. */
export function animationsThere({ characterAnimations = [] }: SpriteSetData, names: readonly string[]): string[] {
  return names.filter((name) => characterAnimations.some(({ id, frames }) => id === name && frames.length > 0))
}

/** Gives a figure pictures it has not yet. What is there is never changed. */
export async function addToFigure(
  store: FigureStore,
  { spriteSetId, animations, pictures }: FigurePictures,
): Promise<KeptStep | FigureProblem> {
  const sheet = figureOf(store, spriteSetId)
  if (!sheet) return { kind: 'no-figure' }
  const names = animationsThere(
    sheet,
    animations.map(({ id }) => id),
  )
  if (names.length > 0) return { kind: 'there', names }
  if (!isWhole(sheet, { animations, pictures })) return { kind: 'size' }
  const before = sheet.characterAnimations ?? []
  const added = await store.sheets.addPictures(spriteSetId, pictures, (draft, ids) =>
    applyAnimationEdit(draft, (now) =>
      withAnimations(
        now,
        animations.map((one) => renumbered(one, ids)),
      ),
    ),
  )
  if (!added) return { kind: 'not-stored' }
  const after = figureOf(store, spriteSetId)?.characterAnimations ?? []
  const step = figureStep(spriteSetId, before, after, added)
  return { ...step, looks: added.map((id) => lookOf(store, spriteSetId, id)) }
}

/** Whether every picture is as large as those of the sheet, and every name and number means something. */
function isWhole(
  { spriteWidth, spriteHeight, sprites }: SpriteSetData,
  { animations, pictures }: Omit<FigurePictures, 'spriteSetId'>,
): boolean {
  const known = new Set([...sprites, ...pictures].map(({ id }) => id))
  const isMeant = ({ id, frames }: CharacterAnimation) =>
    SHOWN_ANIMATIONS.includes(id) && frames.length > 0 && frames.every(({ spriteId }) => known.has(spriteId))
  const isFitting = ({ png }: NewPicture) => {
    const size = pngSize(png)
    return size?.width === spriteWidth && size.height === spriteHeight
  }
  const isSome = pictures.length > 0 && pictures.length <= MOST_PICTURES && animations.length > 0
  const areApart = new Set(pictures.map(({ id }) => id)).size === pictures.length
  return isSome && areApart && animations.every(isMeant) && pictures.every(isFitting)
}

/** Takes such a step back, unless the same was changed or is needed by now. */
export function takeFromFigure(store: FigureStore, step: KeptStep): FigureProblem | null {
  const { spriteSetId, after, added, looks } = step
  const sheet = figureOf(store, spriteSetId)
  const { characterAnimations: animations = [], sprites } = sheet ?? { sprites: [] }
  const now = stepNow({ animations }, step)
  if (!sheet || (now.length === 0 && !added.some((id) => sprites.some((sprite) => sprite.id === id)))) {
    return { kind: 'gone' }
  }
  const isDrawnOn = ({ frames }: CharacterAnimation) =>
    frames.some(({ spriteId }) => {
      const at = added.indexOf(spriteId)
      return at >= 0 && lookOf(store, spriteSetId, spriteId) !== looks[at]
    })
  const changed = after.filter((one) => {
    const own = now.find(({ id }) => id === one.id)
    return !own || !sameJsonValue(own, one) || isDrawnOn(one)
  })
  // Whoever cleared all of them has done most of it already.
  if (now.length > 0 && changed.length > 0) return { kind: 'changed', names: changed.map(({ id }) => id) }
  const by = usersOf(store, sheet, step)
  if (by.length > 0) return { kind: 'used', by }
  return takeStepBack(store.sheets, step) ? null : { kind: 'not-stored' }
}

/** Who shows a picture of the step besides its own animations. That the hero looks like the figure is no such use. */
function usersOf(store: FigureStore, sheet: SpriteSetData, step: FigureStep): string[] {
  const names = namesOf(step)
  const others = [...(sheet.characterAnimations ?? []).filter(({ id }) => !names.has(id)), ...(sheet.animations ?? [])]
  const showing = others.filter(({ frames }) => frames.some(({ spriteId }) => step.added.includes(spriteId)))
  const users = pictureUsers(
    { spriteSetId: step.spriteSetId, ids: step.added, animations: [...names] },
    store.data ?? {},
    store.mapDatas(),
  )
  return [...new Set([...showing.map(({ id }) => id), ...Object.values(users).flat()])]
}

/**
 * What is drawn in a picture, in short. Counted from the middle of its lower
 * edge: there it stays when a wider picture on the sheet gives each more room.
 */
function lookOf(store: FigureStore, spriteSetId: string, spriteId: number): string {
  const picture = store.pictures.read({ spriteSetId, spriteId })
  if (!picture) return ''
  const { data, width, height, stride = width * 4 } = picture
  let mark = 0x811c9dc5
  const add = (value: number) => {
    mark = Math.imul(mark ^ (value & 0xffff), 0x01000193) >>> 0
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * stride + x * 4
      if (data[at + 3] === 0) continue
      for (const value of [2 * x - width, height - y, ...data.subarray(at, at + 4)]) add(value)
    }
  }
  return mark.toString(16)
}
