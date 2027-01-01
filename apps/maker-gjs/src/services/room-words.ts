import { type GameProjectResource, pieceOfSprite, type SpriteRef } from '@pixelrpg/engine'
import { wordOfTile } from '@pixelrpg/gjs'
import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _ } from 'gettext'

import { searchedPictures } from './starter-names.ts'

/** More names than this are a list nobody reads at the edge of a house. */
const MOST_NAMES = 3

/** What `gone` are called, each once, in their order. A tree has the word of whichever of its tiles has one. */
export function namesOfPictures(
  game: Pick<GameProjectResource, 'spriteSets'> | null,
  gone: readonly SpriteRef[],
): string[] {
  const names = gone.flatMap(({ spriteSetId, spriteId }) => {
    const set = game?.spriteSets.get(spriteSetId)
    if (!set?.data) return []
    const { sprites, columns, pieces } = searchedPictures(set)
    const word = (id: number) => wordOfTile(sprites.find((one) => one.id === id) ?? {})
    const own = word(spriteId)
    const piece = own === null && pieceOfSprite({ columns, pieces }, spriteId)?.piece
    if (!piece) return own ?? []
    const ids = Array.from(
      { length: piece.columns * piece.rows },
      (_all, i) => (piece.row + Math.floor(i / piece.columns)) * columns + piece.col + (i % piece.columns),
    )
    return ids.map(word).find((one) => one !== null) ?? []
  })
  return [...new Set(names)]
}

/** What makes room for a house, from the longest sentence to the shortest: the first that fits is shown. */
export function roomWords(names: readonly string[]): string[] {
  const most = Math.min(MOST_NAMES, names.length)
  return Array.from({ length: most }, (_all, i) => {
    const shown = names.slice(0, most - i).join(', ')
    const more = names.length - (most - i)
    return more > 0
      ? // Translators: on the map, over a house that is dragged. First names like "Tree, Fence, Bench", then how many others.
        fillPlaceholders(_('Makes room: %1$s and %2$s more'), shown, more)
      : // Translators: on the map, over a house that is dragged. %s is one name or a few, like "Tree, Fence".
        fillPlaceholders(_('Makes room: %s'), shown)
  })
}
