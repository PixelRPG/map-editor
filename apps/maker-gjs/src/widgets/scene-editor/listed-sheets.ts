import { type SpriteSetReference, spriteSetCollisionRefs } from '@pixelrpg/engine'
import {
  GdkSpriteSetResource,
  type SheetBeside,
  sheetGridOf,
  terrainLabel,
  type TilesetChipDescriptor,
} from '@pixelrpg/gjs'

import { coverOfDrawn } from '../../services/drawn-cover.ts'
import { drawnFirst, isDrawnSheet, nameOfDrawn } from '../../services/drawn-sheets.ts'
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
      ...sheetBeside(id, set),
      name: spriteSetLabel(id, engineSet.data),
      cover: coverOfDrawn(id, set.data),
      tile: (cell) => set.spriteSheet?.sprites[cell]?.createPaintable() ?? null,
      grounds: set.data.terrains?.map((terrain) => ({
        id: terrain.id,
        name: terrainLabel(terrain.name ?? terrain.id),
      })),
    })
  }
  return { sheets, chips: withDrawnFirst(chips) }
}

/** A sheet as it is drawn above or below another one. */
export function sheetBeside(id: string, set: GdkSpriteSetResource): SheetBeside {
  const sheet = set.imageTexture?.texture ?? null
  return {
    id,
    name: spriteSetLabel(id, set.data),
    sheet,
    grid: sheet ? sheetGridOf(set.data, sheet.get_width(), sheet.get_height()) : undefined,
    pictures: searchedPictures(set),
    collision: spriteSetCollisionRefs(set.data.sprites),
    sprites: set.spriteSheet?.sprites,
  }
}

/** What somebody drew comes first, all of it as one chip. */
export function withDrawnFirst(chips: readonly TilesetChipDescriptor[]): TilesetChipDescriptor[] {
  const chip = nameOfDrawn(chips, ({ name }) => name)
  return drawnFirst(chips).map((one) => (isDrawnSheet(one) ? { ...one, chip } : one))
}
