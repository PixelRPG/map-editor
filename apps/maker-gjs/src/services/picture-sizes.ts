import { isLargePicture, isSizedSheet, loadPictureSheet, type PictureSizes, standingFigure } from '@pixelrpg/gjs'
import { listCharacterViewModels } from './cast-controller-view-model.ts'
import type { ProjectStore } from './project-store.ts'

/** How large the project's pictures stand, for the pages that ask it. */
export function pictureSizes(store: ProjectStore): PictureSizes {
  const sheetOf = (id: string) => store.resource?.spriteSets.get(id)
  const heroSheetId = () => listCharacterViewModels(store.data).find(({ isPlayer }) => isPlayer)?.spriteSetId
  const hero = async () => standingFigure(await loadPictureSheet(sheetOf(heroSheetId() ?? '')))
  return {
    hero,
    choose: (id, worldHeight) => void store.sheets.setWorldHeight(id, worldHeight),
    async read(id) {
      const data = sheetOf(id)?.data
      if (!data || !isSizedSheet(data)) return null
      const sprite = (await loadPictureSheet(sheetOf(id)))?.getSprite(data.sprites[0]?.id ?? 0)
      if (!sprite?.sourceTexture) return null
      const { x, y, width, height } = sprite
      return {
        texture: sprite.sourceTexture,
        area: { x, y, width, height },
        worldHeight: data.worldHeight ?? height,
        ...(isLargePicture(width, height) ? {} : { drawnHeight: height }),
        // Nobody is as large as they are themselves.
        hero: id === heroSheetId() ? null : await hero(),
      }
    },
  }
}
