import type { KindOf, TagsOf } from './carried-things.ts'
import { PictureKind, pictureKind } from './loose-picture.ts'
import { searchedPicture } from './starter-names.ts'

type Sheets = Parameters<typeof searchedPicture>[0]

/** The words the pictures of a game are found by. */
export const tagsIn =
  (game: Sheets): TagsOf =>
  (picture) =>
    searchedPicture(game, picture)?.tags ?? []

/** What the pictures of a game are by themselves. */
export const kindsIn =
  (game: Sheets): KindOf =>
  (picture) => {
    const sheet = game?.spriteSets.get(picture.spriteSetId)?.data
    return sheet ? pictureKind(sheet, picture.spriteId, tagsIn(game)(picture)) : PictureKind.Alone
  }
