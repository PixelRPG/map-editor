// Pure model behind the "Picture" row: which picture a component shows and
// what one pick changes. GTK- and gettext-free so it can be specced.

import type { ComponentData, ComponentSpec } from '@pixelrpg/engine'

import type { SheetSpan } from './tile-sheet.geometry.ts'

/** The fields of a sprite set this reads; structurally a part of `SpriteSetData`. */
export interface PictureSetData {
  readonly columns: number
  readonly sprites: ReadonlyArray<{
    readonly id: number
    readonly col: number
    readonly row: number
    readonly name?: string
    readonly tags?: readonly string[]
  }>
  /** The pictures that are more than one cell large. */
  readonly pieces?: ReadonlyArray<SheetSpan>
  readonly animations?: ReadonlyArray<PictureAnimation>
  readonly characterAnimations?: ReadonlyArray<PictureAnimation>
}

interface PictureAnimation {
  readonly id: string
  readonly frames: ReadonlyArray<{ readonly spriteId: number }>
}

/** One picture: a sprite of a set. */
export interface Picture {
  readonly spriteSetId: string
  readonly spriteId: number
}

/** The field naming the set, where the component has a set and a sprite number to fill together. */
export function pictureFieldOf(spec: Pick<ComponentSpec, 'fields'>): string | null {
  if (!spec.fields.some((f) => f.key === 'spriteId')) return null
  return spec.fields.find((f) => f.input === 'sprite-ref' || f.input === 'appearance-ref')?.key ?? null
}

/** The first frame of the set's animation, in the order the engine looks them up. */
function firstFrameOf(set: PictureSetData, animationId: unknown): number | null {
  if (typeof animationId !== 'string') return null
  const animation =
    set.animations?.find((a) => a.id === animationId) ?? set.characterAnimations?.find((a) => a.id === animationId)
  return animation?.frames[0]?.spriteId ?? null
}

/** The sprite on screen: an animation of the set wins over the number, as in the game. */
export function shownSpriteId(data: ComponentData, set: PictureSetData): number {
  return firstFrameOf(set, data.animationId) ?? (typeof data.spriteId === 'number' ? data.spriteId : 0)
}

/**
 * The component after `pick`, or `null` when it already shows that picture.
 * An `animationId` stays only where it starts with the picked sprite;
 * otherwise the game would go on drawing the animation instead of the pick.
 */
export function withPicture(
  data: ComponentData,
  setKey: string,
  pick: Picture,
  set: PictureSetData,
): ComponentData | null {
  if (data[setKey] === pick.spriteSetId && shownSpriteId(data, set) === pick.spriteId) return null
  const next: ComponentData = { ...data, [setKey]: pick.spriteSetId, spriteId: pick.spriteId }
  if (firstFrameOf(set, data.animationId) !== pick.spriteId) delete next.animationId
  return next
}

/** The sprite in a cell of the sheet (row by row), or `null` where the set defines none. */
export function spriteIdAtCell(set: PictureSetData, cell: number): number | null {
  return set.sprites.find((s) => s.row * set.columns + s.col === cell)?.id ?? null
}

/** The cell a sprite sits in, or `null` for a number the set does not have. */
export function cellOfSprite(set: PictureSetData, spriteId: number): number | null {
  const sprite = set.sprites.find((s) => s.id === spriteId)
  return sprite ? sprite.row * set.columns + sprite.col : null
}

/**
 * Whether each word of `wanted` starts a word of `text`, or is one where `whole`.
 * Never in the middle of a word: "Ei" would find every "Stein".
 */
export function hasWord(text: string, wanted: string, whole = false): boolean {
  const wordsIn = (value: string) =>
    value
      .toLocaleLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
  const words = wordsIn(text)
  const typed = wordsIn(wanted)
  return typed.length > 0 && typed.every((one) => words.some((word) => (whole ? word === one : word.startsWith(one))))
}

/**
 * The cells whose picture is called like `typed`, by its name, its tags or what
 * `wordsOf` says for a tag. A word begun finds something too, but not beside the
 * whole word: "Tür" is a door, and not everything that is "türkis".
 */
export function cellsCalled(set: PictureSetData, typed: string, wordsOf: (tag: string) => string): Set<number> {
  const cells = (whole: boolean) => {
    const isIn = (text: string) => hasWord(text, typed, whole)
    const known = new Map<string, boolean>()
    const isTag = (tag: string) => {
      const hit = known.get(tag) ?? (isIn(tag) || isIn(wordsOf(tag)))
      known.set(tag, hit)
      return hit
    }
    const hits = set.sprites.filter(({ name = '', tags = [] }) => isIn(name) || tags.some(isTag))
    return new Set(hits.map(({ row, col }) => row * set.columns + col))
  }
  const called = cells(true)
  return called.size > 0 ? called : cells(false)
}

/** A sheet somebody searches: what it is called, and its pictures. */
export interface SearchedSheet {
  readonly id: string
  readonly label: string
  readonly data: PictureSetData
}

/**
 * The cells of `sheet` that `typed` finds: the pictures called so, or all of
 * them where only the sheet itself is. A figure has a sheet of its own, whose
 * pictures have no tags: its id and its name say who it is.
 */
export function cellsFound(sheet: SearchedSheet, typed: string, wordsOf: (tag: string) => string): Set<number> {
  const { id, label, data } = sheet
  const cells = cellsCalled(data, typed, wordsOf)
  if (cells.size > 0 || !(hasWord(label, typed) || hasWord(wordsOf(id), typed))) return cells
  return new Set(data.sprites.map(({ row, col }) => row * data.columns + col))
}

/** The ground brushes called like `typed`, by the same rule as the pictures. */
export function groundsCalled<T extends { readonly id: string; readonly name: string }>(
  grounds: readonly T[],
  typed: string,
  wordsOf: (tag: string) => string,
): T[] {
  const called = (whole: boolean) =>
    grounds.filter(({ id, name }) => hasWord(name, typed, whole) || hasWord(wordsOf(id), typed, whole))
  const exact = called(true)
  return exact.length > 0 ? exact : called(false)
}
