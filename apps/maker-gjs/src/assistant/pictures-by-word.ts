import { type Picture, withNumbersBelow } from '@pixelrpg/drawing'
import { isSpriteRefSolid, pieceOfSprite } from '@pixelrpg/engine'
import { namesInPiece } from '@pixelrpg/engine/stage'

import { inGroups, type Sprite } from './picture-names.ts'
import { together } from './looks.ts'
import { type Answer, type Pictures, Refusal } from './tool.ts'
import { cellOf, type SheetOfGame } from './workbench.ts'

/** So many pictures of one sheet are shown; the text has all of them. */
const MOST_SHOWN = 96
/** As many words are named to whoever asked for one there is not. */
const MOST_WORDS = 60
/** How wide a tile and a row of them are for a model that wants small pictures, and for one that takes all. */
const SIZES = { small: { tile: 32, widest: 512 }, full: { tile: 48, widest: 1024 } } as const

interface Found {
  readonly sheet: SheetOfGame
  readonly sprites: readonly Sprite[]
}

/** The pictures on `sheets` with one of `words` in their name or among their words, and which of them are in the way. */
export function picturesByWord(sheets: readonly SheetOfGame[], words: readonly string[], how: Pictures): Answer {
  // The steps of a figure have no words, and nobody puts them on a map.
  const all = sheets.filter(({ data }) => data.kind !== 'character')
  const found = all
    .map((sheet): Found => ({ sheet, sprites: spritesWith(sheet, words) }))
    .filter(({ sprites }) => sprites.length > 0)
  const asked = words.map((word) => `"${word}"`).join(' or ')
  if (found.length === 0) throw new Refusal(`No picture has the word ${asked}. ${wordsThere(all)}`)
  const count = found.reduce((sum, { sprites }) => sum + sprites.length, 0)
  const isCut = found.some(({ sprites }) => sprites.length > MOST_SHOWN)
  const text = [
    `With the word ${asked}: ${count} ${count === 1 ? 'picture' : 'pictures'}.`,
    ...found.map(foundWords),
    ...(isCut ? [`Of each sheet the first ${MOST_SHOWN} are shown.`] : []),
  ]
  return { text: text.join('\n'), pictures: how === 'none' ? [] : together(found.map(shownIn(how)), how) }
}

const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(' ')} `

/** `table` is in "Long table" and not in "tablecloth". */
function spritesWith({ data }: SheetOfGame, words: readonly string[]): Sprite[] {
  const wanted = words.map(plain)
  const isMeant = (text = '') => wanted.some((word) => plain(text).includes(word))
  return data.sprites.filter((sprite) => {
    if ([sprite.name, ...(sprite.tags ?? [])].some(isMeant)) return true
    // The name of a large picture may be on one of its tiles only.
    const piece = pieceOfSprite(data, sprite.id)?.piece
    return piece !== undefined && isMeant(namesInPiece(data.sprites, piece).name)
  })
}

/** `hall: in the way Long table 12-15; not in the way rug 41.` */
function foundWords({ sheet: { id }, sprites }: Found): string {
  const [solid, free] = [sprites.filter(isInTheWay), sprites.filter((sprite) => !isInTheWay(sprite))]
  const told = [
    ...(solid.length > 0 ? [`in the way ${inGroups(solid).join(', ')}`] : []),
    ...(free.length > 0 ? [`not in the way ${inGroups(free).join(', ')}`] : []),
  ]
  return `${id}: ${told.join('; ')}.`
}

const isInTheWay = (sprite: Sprite) => isSpriteRefSolid(sprite)

const shownIn =
  (how: Exclude<Pictures, 'none'>) =>
  ({ sheet, sprites }: Found): Picture => {
    const { tile, widest } = SIZES[how]
    const pictures = sprites
      .slice(0, MOST_SHOWN)
      .map((sprite) => ({ picture: cellOf(sheet, sprite.id), number: sprite.id, isFramed: isInTheWay(sprite) }))
    return withNumbersBelow(pictures, { scale: Math.max(1, Math.floor(tile / sheet.data.spriteWidth)), widest })
  }

/** The words of the sheets, those of the most pictures first. */
function wordsThere(sheets: readonly SheetOfGame[]): string {
  const all = sheets.flatMap(({ data }) => data.sprites.flatMap(({ tags = [] }) => tags))
  const often = [...Map.groupBy(all, (word) => word)].toSorted(([, one], [, other]) => other.length - one.length)
  if (often.length === 0) return 'The sheets have no words for their pictures.'
  const more = often.length > MOST_WORDS ? ' and more' : ''
  return `The sheets have: ${often
    .slice(0, MOST_WORDS)
    .map(([word]) => word)
    .join(', ')}${more}. Names count as well.`
}
