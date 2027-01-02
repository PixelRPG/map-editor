// Pure model behind the "Picture" row: which picture a component shows and
// what one pick changes. GTK- and gettext-free so it can be specced.

import type { ComponentData, ComponentSpec } from '@pixelrpg/engine'

import {
  isWholeWord,
  matchOf,
  meantWords,
  type SearchedText,
  searchedText,
  type TypedWords,
  typedWords,
} from '../../utils/find-words.ts'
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

/** What somebody types, or the words they may have meant ({@link meantOf}). */
export type Typed = string | TypedWords

/**
 * Whether each word of `wanted` starts a word of `text`, or is one where `whole`.
 * Found as in the search of the whole game (`find-words.ts`): never in the middle
 * of a word, and "Brücke" also by "Bruecke" and "Brucke".
 */
export function hasWord(text: string, wanted: Typed, whole = false): boolean {
  return fits(searchedText(text), typeof wanted === 'string' ? typedWords(wanted) : wanted, whole)
}

/** {@link hasWord} for a text and words that are asked for again and again. */
export function fits(text: SearchedText, wanted: TypedWords, whole: boolean): boolean {
  const match = matchOf(text, wanted)
  return match !== null && (!whole || isWholeWord(match))
}

/**
 * The cells whose picture is called like `typed`, by its name, its tags or what
 * `wordsOf` says for one of them. A word begun finds something too, but not beside the
 * whole word: "Tür" is a door, and not everything that is "türkis".
 */
export function cellsCalled(set: PictureSetData, typed: Typed, wordsOf: (tag: string) => string): Set<number> {
  const called = cellsNamed(set, typed, wordsOf, true)
  return called.size > 0 ? called : cellsNamed(set, typed, wordsOf, false)
}

function cellsNamed(set: PictureSetData, typed: Typed, wordsOf: (tag: string) => string, whole: boolean): Set<number> {
  const wanted = typeof typed === 'string' ? typedWords(typed) : typed
  const isIn = (text: string) => fits(searchedText(text), wanted, whole)
  // A sheet has thousands of pictures, but only so many different words.
  const isCalled = once((text) => isIn(text) || isIn(wordsOf(text)))
  const hits = set.sprites.filter(({ name, tags }) => (name ? isCalled(name) : false) || tags?.some(isCalled))
  return new Set(hits.map(({ row, col }) => row * set.columns + col))
}

/** `answer`, which is asked once for each text only. */
export function once<T>(answer: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>()
  return (text) => {
    const before = known.get(text)
    if (before !== undefined || known.has(text)) return before as T
    const now = answer(text)
    known.set(text, now)
    return now
  }
}

/** Whether a picture of `set` is called just `typed`, and not only something that begins like it. */
export function isCalledJust(set: PictureSetData, typed: Typed, wordsOf: (tag: string) => string): boolean {
  return cellsNamed(set, typed, wordsOf, true).size > 0
}

/** A set of pictures to choose from. */
export interface PictureSetChoice {
  readonly value: string
  readonly label: string
  /** The sets with the same one are one entry of the list, called so. */
  readonly group?: string
}

/** One picture: a cell of a set, and the place of that set among all of them. */
export interface PictureCell {
  readonly at: number
  readonly cell: number
}

/** The entries of the list of sets, each with the places of its sets. */
export function entriesOf(sets: readonly PictureSetChoice[]): readonly { name: string; sets: readonly number[] }[] {
  const heads = sets.filter(({ group }, at) => !group || sets.findIndex((one) => one.group === group) === at)
  const places = [...sets.keys()]
  return heads.map((head) => ({
    name: head.group ?? head.label,
    sets: places.filter((at) => sets[at] === head || (head.group && sets[at].group === head.group)),
  }))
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
export function cellsFound(sheet: SearchedSheet, typed: Typed, wordsOf: (tag: string) => string): Set<number> {
  const { id, label, data } = sheet
  const cells = cellsCalled(data, typed, wordsOf)
  if (cells.size > 0 || !(hasWord(label, typed) || hasWord(wordsOf(id), typed))) return cells
  return new Set(data.sprites.map(({ row, col }) => row * data.columns + col))
}

/** A slip in `typed`, which found nothing in `sheets` and `grounds`: what was meant, or `null`. */
export function meantOf(
  typed: string,
  sheets: readonly SearchedSheet[],
  grounds: readonly { readonly id: string; readonly name: string }[],
  wordsOf: (tag: string) => string,
): TypedWords | null {
  const tags = new Set(sheets.flatMap(({ data }) => data.sprites.flatMap((sprite) => sprite.tags ?? [])))
  const names = new Set(sheets.flatMap(({ data }) => data.sprites.flatMap(({ name }) => name ?? [])))
  const texts = new Set([
    ...[...names, ...tags].flatMap((text) => [text, wordsOf(text)]),
    ...[...sheets.map(({ id, label }) => ({ id, name: label })), ...grounds].flatMap(({ id, name }) => [
      name,
      wordsOf(id),
    ]),
  ])
  return meantWords(typedWords(typed), [...texts].map(searchedText))
}

/**
 * The ground brushes called like `typed`, by the same rule as the pictures.
 * `pictures` are those they are shown with: "Türkise Matte" is not above the doors
 * for whoever types "Tür".
 */
export function groundsCalled<T extends { readonly id: string; readonly name: string }>(
  grounds: readonly T[],
  typed: Typed,
  wordsOf: (tag: string) => string,
  pictures?: PictureSetData,
): T[] {
  const called = (whole: boolean) =>
    grounds.filter(({ id, name }) => hasWord(name, typed, whole) || hasWord(wordsOf(id), typed, whole))
  const exact = called(true)
  if (exact.length > 0 || (pictures && isCalledJust(pictures, typed, wordsOf))) return exact
  return called(false)
}
