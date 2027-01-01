import type { SpriteSetReference } from '@pixelrpg/engine'
import { GdkSpriteSetResource, terrainLabel, type TilesetChipDescriptor } from '@pixelrpg/gjs'

import { spriteSetLabel } from '../../services/figures.ts'
import type { LoadedProject } from '../../services/project-loader.ts'
import { searchedPictures } from '../../services/starter-names.ts'
import type { ListedSheet } from './ready-made-shelf.ts'

/** The sheets `refs` that can be read, and their chips for the Brush page. */
export async function listedSheets(
  refs: readonly Pick<SpriteSetReference, 'id'>[],
  resource: LoadedProject['resource'],
): Promise<{ readonly sheets: readonly ListedSheet[]; readonly chips: readonly TilesetChipDescriptor[] }> {
  const sheets: ListedSheet[] = []
  const chips: TilesetChipDescriptor[] = []
  for (const { id } of refs) {
    const engineSet = await resource.getSpriteSet(id).catch(() => null)
    const set = engineSet && (await GdkSpriteSetResource.fromEngineResource(engineSet).catch(() => null))
    if (!set) continue
    sheets.push({ id, set })
    chips.push({
      id,
      name: spriteSetLabel(id, engineSet.data),
      sheet: set.imageTexture?.texture ?? null,
      pictures: searchedPictures(set),
      tile: (cell) => set.spriteSheet?.sprites[cell]?.createPaintable() ?? null,
      grounds: set.data.terrains?.map((terrain) => ({
        id: terrain.id,
        name: terrainLabel(terrain.name ?? terrain.id),
      })),
    })
  }
  return { sheets, chips }
}
