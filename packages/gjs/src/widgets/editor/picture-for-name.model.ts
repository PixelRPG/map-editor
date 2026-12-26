// Which picture fits a new item by its name. GTK- and gettext-free so it can be specced.

import { type SearchedText, searchedText, type TypedWords, typedWords } from '../../utils/find-words.ts'
import { fits, once, type Picture, type PictureSetData } from './picture-picker.model.ts'

/**
 * What the tags of the starter's sheets show that one can pick up and carry.
 * The rest is ground, houses and furniture: nobody wants a wall for an item
 * called "Wall paint".
 */
const CARRIED = new Set(
  (
    'axe banner berries book bottle bowl candle clock coin cup egg fish flower food fruit gem gold ink key lamp letter ' +
    'logs meat mirror mushroom net pan plate potato rock sack scroll skull star sword teapot torch'
  ).split(' '),
)

const kindOf = (tag: string) => tag.split('-')[0]

type SpriteOf = PictureSetData['sprites'][number]

/** A picture that fits. The fewer tags it has, the less there is on it besides. */
interface Best extends Picture {
  readonly tags: number
  /** Which one it is of all: of two that are as good, the first. */
  readonly place: number
}

const better = (a: Best | null, b: Best): Best =>
  a && (a.tags < b.tags || (a.tags === b.tags && a.place < b.place)) ? a : b

/**
 * The best picture of each tag and of each name. A sheet has
 * thousands of pictures and a hundred different tags: only those are compared with a name.
 */
function bestPictures(sets: ReadonlyArray<{ readonly id: string; readonly data: PictureSetData }>) {
  const byTag = new Map<string, Best>()
  const byName = new Map<string, Best>()
  let place = 0
  for (const { id, data } of sets) {
    for (const { id: spriteId, name, tags = [] } of data.sprites) {
      const picture = { spriteSetId: id, spriteId, tags: tags.length, place: place++ }
      for (const tag of tags) byTag.set(tag, better(byTag.get(tag) ?? null, picture))
      if (name) byName.set(name, better(byName.get(name) ?? null, picture))
    }
  }
  return { byTag, byName }
}

/**
 * The picture for something called `name`, or `null` where no picture is called
 * so. The whole name goes first ("Blue gem"), then its words from the left
 * ("Letter to Granny" is a letter), and last what such a word ends with. A tag nobody has
 * `wordsOf` for is one somebody made up, and fits whatever it is on.
 */
export function pictureForName(
  sets: ReadonlyArray<{ readonly id: string; readonly data: PictureSetData }>,
  name: string,
  wordsOf: (tag: string) => string,
): Picture | null {
  const { byTag, byName } = bestPictures(sets)
  const usable = [...byTag].filter(([tag]) => CARRIED.has(kindOf(tag)) || !wordsOf(tag))
  const textOf = once((tag) => searchedText(`${tag} ${wordsOf(tag)}`))
  const best = (called: readonly Best[]): Picture | null => {
    const found = called.reduce<Best | null>(better, null)
    return found && { spriteSetId: found.spriteSetId, spriteId: found.spriteId }
  }
  const tagged = (isIt: (tag: string) => boolean) => usable.filter(([tag]) => isIt(tag)).map(([, picture]) => picture)

  const whole = typedWords(name)
  const named = [...byName].filter(([text]) => fits(searchedText(text), whole, true)).map(([, picture]) => picture)
  const byWhole = best([...tagged((tag) => fits(textOf(tag), whole, true)), ...named])
  if (byWhole) return byWhole

  const words = name.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2)
  // Without the colour: a "Red sock" is not every red thing.
  const byWord = (isIt: (text: SearchedText) => boolean) => best(tagged((tag) => isIt(textOf(kindOf(tag)))))
  const isOne = (word: TypedWords) => (text: SearchedText) => fits(text, word, true)
  // "Goldschlüssel" is a key. The end says what it is; the shortest words end too many others.
  const isEndOf = (word: string) => (text: SearchedText) =>
    text.some((spellings) => spellings.some((end) => end.length >= 4 && word.endsWith(end)))
  const firstOf = (tests: ReadonlyArray<(text: SearchedText) => boolean>) =>
    tests.reduce<Picture | null>((found, isIt) => found ?? byWord(isIt), null)
  return (
    firstOf(words.map((word) => isOne(typedWords(word)))) ?? firstOf(words.map((word) => isEndOf(word.toLowerCase())))
  )
}

/** Who the picture is for: something, or somebody who walks and looks around. */
export type PictureFor = 'thing' | 'somebody'

interface StartOptions {
  /** The set of the picture there is now. */
  readonly own: string
  readonly isFor: PictureFor
  /** The set the last picture was taken from. */
  readonly last: string | null
}

const isCarried = ({ tags = [] }: SpriteOf) => tags.some((tag) => CARRIED.has(kindOf(tag)))

/**
 * Which of `sets` the pictures open with: the one of the picture there is. For
 * something without one the set with the most things to carry, for somebody
 * the first figure. Else the last one used, and never a figure for a thing
 * where there is anything else.
 */
export function startSetOf(
  sets: ReadonlyArray<{ readonly id: string; readonly data: PictureSetData | null }>,
  { own, isFor, last }: StartOptions,
): number {
  const at = sets.findIndex(({ id }) => id === own)
  if (at >= 0) return at
  const isFigure = ({ data }: (typeof sets)[number]) => (data?.characterAnimations?.length ?? 0) > 0
  const carried = sets.map(({ data }) => (isFor === 'thing' ? (data?.sprites.filter(isCarried).length ?? 0) : 0))
  const most = Math.max(0, ...carried)
  if (most > 0) return carried.indexOf(most)
  const fits = (set: (typeof sets)[number]) => isFigure(set) === (isFor === 'somebody')
  const used = sets.findIndex((set) => set.id === last && fits(set))
  return Math.max(0, used >= 0 ? used : sets.findIndex(fits))
}

/** What such a thing stands in or grows on: then the picture is of that. A banner hangs on a wall. */
const HELD_BY = new Set(
  'banner bush cart chair crate cupboard drawers kitchen shelf stall stump table throne tree water'.split(' '),
)

/** The pictures of `set` that show nothing but something to carry: one of every kind, then the second ones. */
export function carriedSprites(set: PictureSetData): SpriteOf[] {
  const isPart = ({ col, row }: SpriteOf) =>
    set.pieces?.some((it) => col >= it.col && col < it.col + it.columns && row >= it.row && row < it.row + it.rows)
  const seen = new Map<string, number>()
  return set.sprites
    .filter((sprite) => isCarried(sprite) && !sprite.tags?.some((tag) => HELD_BY.has(kindOf(tag))) && !isPart(sprite))
    .map((sprite) => {
      const kind = sprite.tags?.map(kindOf).find((it) => CARRIED.has(it)) ?? ''
      const before = seen.get(kind) ?? 0
      seen.set(kind, before + 1)
      return { sprite, before }
    })
    .toSorted((a, b) => a.before - b.before)
    .map(({ sprite }) => sprite)
}

/** How far around a picture the others count as beside it. */
const BESIDE = 4

/** The cell of `set` with the most kinds of things to carry around it, `null` where it has none: thirty banners are one kind. */
export function carriedCellOf(set: PictureSetData): number | null {
  const things = set.sprites.filter(isCarried)
  const kindsBeside = ({ col, row }: SpriteOf) => {
    const near = things.filter((it) => Math.abs(it.col - col) <= BESIDE && Math.abs(it.row - row) <= BESIDE)
    return new Set(near.flatMap(({ tags = [] }) => tags.map(kindOf).filter((kind) => CARRIED.has(kind)))).size
  }
  const counts = things.map(kindsBeside)
  const best = things[counts.indexOf(Math.max(...counts))]
  return best ? best.row * set.columns + best.col : null
}
