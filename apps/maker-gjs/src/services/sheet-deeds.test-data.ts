/** What people do to a sheet in the specs where two of them do it at once. GJS only. */
import { CollisionPreset } from '@pixelrpg/engine'
import { dice } from '@pixelrpg/engine/dice'

import { type Person, picture } from './random-game.test-data.ts'

export type Deed = (person: Person, sheet: string) => void

export const deletes: Deed = ({ store }, sheet) => void store.deleteSpriteSet(sheet)

export const renames: Deed = ({ store }, sheet) => store.sheets.renameSpriteSet(sheet, 'New name')

export const makesWall: Deed = ({ store }, sheet) => void store.sheets.setTileCollision(sheet, 1, CollisionPreset.Wall)

export const addsPicture: Deed = ({ store }, sheet) =>
  void store.sheets.addPictures(sheet, [{ id: 0, png: picture(dice(7), 16) }], () => {})

export const draws: Deed = ({ store }, sheet) =>
  void store.pictures.change({ spriteSetId: sheet, spriteId: 1 }, { cells: [[0, 0, '#d2504f']] })

export const has = (store: Person['store'], sheet: string) => !!store.data?.spriteSets.some(({ id }) => id === sheet)

export const putsOnMap: Deed = ({ store }, sheet) => void store.mapSheets.put('cave', sheet)
