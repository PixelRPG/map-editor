import { type SpriteSetReference, spriteSetCollisionRefs } from '@pixelrpg/engine'
import { GdkSpriteSetResource, sheetGridOf, terrainLabel, type TilesetChipDescriptor } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { coverOfDrawn } from '../../services/drawn-cover.ts'
import { spriteSetLabel } from '../../services/figures.ts'
import { isOwnDrawings } from '../../services/own-drawings.ts'
import { isOwnPieces } from '../../services/piece-on-sheet.ts'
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
    const sheet = set.imageTexture?.texture ?? null
    chips.push({
      id,
      name: spriteSetLabel(id, engineSet.data),
      sheet,
      cover: coverOfDrawn(id, set.data),
      grid: sheet ? sheetGridOf(set.data, sheet.get_width(), sheet.get_height()) : undefined,
      pictures: searchedPictures(set),
      collision: spriteSetCollisionRefs(set.data.sprites),
      sprites: set.spriteSheet?.sprites,
      tile: (cell) => set.spriteSheet?.sprites[cell]?.createPaintable() ?? null,
      grounds: set.data.terrains?.map((terrain) => ({
        id: terrain.id,
        name: terrainLabel(terrain.name ?? terrain.id),
      })),
    })
  }
  return { sheets, chips: withDrawnFirst(chips) }
}

/**
 * What somebody drew comes first, all of it as one chip: that the small pictures are in one file and the large ones in
 * others is no matter of whoever looks for their tree.
 */
export function withDrawnFirst(chips: readonly TilesetChipDescriptor[]): TilesetChipDescriptor[] {
  const small = chips.filter(({ id }) => isOwnDrawings(id))
  const large = chips.filter(({ id }) => isOwnPieces(id))
  const drawn = [...small, ...large]
  // A name somebody gave the small ones is that of all.
  const chip = small[0]?.name ?? _('Own drawings')
  return [...drawn.map((one) => ({ ...one, chip })), ...chips.filter((one) => !drawn.includes(one))]
}
