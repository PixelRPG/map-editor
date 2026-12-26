// Which picture fits a new item by its name. GTK- and gettext-free so it can be specced.

import { hasWord, type Picture, type PictureSetData } from './picture-picker.model.ts'

/**
 * What the tags of the starter's sheets show that one can pick up and carry.
 * The rest is ground, houses and furniture: nobody wants a wall for an item
 * called "Wall paint".
 */
const CARRIED = new Set(
  (
    'axe banner berries book bottle bowl candle clock coin cup egg fish flower food fruit gem gold ink key lamp letter ' +
    'logs meat mirror mushroom net pan plate potato rock sack scroll skull star teapot torch'
  ).split(' '),
)

type SpriteOf = PictureSetData['sprites'][number]

/**
 * The picture for something called `name`, or `null` where no picture is called
 * so. Only whole words count. The whole name goes first ("Blue gem"), then its
 * words from the left ("Letter to Granny" is a letter). A tag nobody has
 * `wordsOf` for is one somebody made up, and fits whatever it is on.
 */
export function pictureForName(
  sets: ReadonlyArray<{ readonly id: string; readonly data: PictureSetData }>,
  name: string,
  wordsOf: (tag: string) => string,
): Picture | null {
  const kindOf = (tag: string) => tag.split('-')[0]
  const isUsable = (tag: string) => CARRIED.has(kindOf(tag)) || !wordsOf(tag)
  const whole = (tag: string) => hasWord(`${tag} ${wordsOf(tag)}`, name, true)
  // Without the colour: a "Red sock" is not every red thing.
  const oneOf = (word: string) => (tag: string) => hasWord(`${kindOf(tag)} ${wordsOf(kindOf(tag))}`, word, true)
  const first = (fits: (tag: string) => boolean, isCalled: (sprite: SpriteOf) => boolean): Picture | null => {
    let best: (Picture & { readonly tags: number }) | null = null
    for (const { id, data } of sets) {
      for (const sprite of data.sprites) {
        const tags = sprite.tags ?? []
        if (!isCalled(sprite) && !tags.some((tag) => isUsable(tag) && fits(tag))) continue
        // The fewer words a picture has, the less there is on it besides.
        if (!best || tags.length < best.tags) best = { spriteSetId: id, spriteId: sprite.id, tags: tags.length }
      }
    }
    return best && { spriteSetId: best.spriteSetId, spriteId: best.spriteId }
  }
  const words = name.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2)
  const byWhole = first(whole, (sprite) => hasWord(sprite.name ?? '', name, true))
  return byWhole ?? words.reduce<Picture | null>((found, word) => found ?? first(oneOf(word), () => false), null)
}
