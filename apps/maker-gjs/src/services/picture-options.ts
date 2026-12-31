import { type ComponentRefOptions, firstSpriteId, loadPictureSheet, mapPicture } from '@pixelrpg/gjs'

import { presentOwnPicture } from '../widgets/tiles/tiles-dialogs.ts'
import { drawPicture } from './draw-picture.ts'
import { figurePoints } from './figure-points.ts'
import { pictureSizes } from './picture-sizes.ts'
import type { ProjectStore } from './project-store.ts'
import { searchedPictures } from './starter-names.ts'

type PictureOptions = Required<
  Pick<
    ComponentRefOptions,
    | 'pictureSheet'
    | 'searchedPictures'
    | 'pictureSizes'
    | 'figurePoints'
    | 'importPicture'
    | 'drawPicture'
    | 'mapPicture'
  >
>

/** What every page that asks "what does it look like" needs of the project's pictures. */
export function pictureOptions(store: ProjectStore): PictureOptions {
  const pictureSheet = (id: string) => loadPictureSheet(store.resource?.spriteSets.get(id))
  const sizes = pictureSizes(store)
  return {
    pictureSheet,
    searchedPictures,
    pictureSizes: sizes,
    figurePoints: figurePoints(store, pictureSheet),
    mapPicture: (mapId) => mapPicture(store.resource, mapId),
    drawPicture: (parent, onDrawn) => void drawPicture(store, parent, onDrawn),
    importPicture(parent, onImported) {
      const data = store.data
      const add = async (result: Parameters<ProjectStore['importSpriteSet']>[0]) => {
        // Only the picture: whoever it is for is there already, and nobody new is made of it.
        const added = await store.importSpriteSet(result, { isShown: true })
        const sheet = added && (await pictureSheet(added.id))
        if (sheet && store.data === data)
          onImported({ spriteSetId: added.id, spriteId: firstSpriteId(sheet.data) }, sheet)
      }
      presentOwnPicture(parent, (result) => void add(result), sizes)
    },
  }
}
