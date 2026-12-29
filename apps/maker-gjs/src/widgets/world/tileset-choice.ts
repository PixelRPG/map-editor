import type Gdk from '@girs/gdk-4.0'
import { floorSpriteIdOf, type SpriteSetData } from '@pixelrpg/engine'
import { GdkSprite, type GdkSpriteSetResource, terrainLabel } from '@pixelrpg/gjs'

import { spriteSetLabel } from '../../services/figures.ts'
import { floorCandidates, floorName } from '../../services/project-store-maps.ts'
import { loadTilesetPacks, sheetOfPack, type StarterPackEntry } from '../../services/starter-pack-catalog.ts'
import { cellOfPicture } from '../../services/starter-packs.ts'

/** A tileset the Tiles row of "New map" offers, with the pictures its Floor row shows. */
export interface TilesetChoice {
  id: string
  name: string
  /** One tile standing for the whole set. */
  preview: Gdk.Paintable | null
  /** `name` is `null` for a tile nobody gave one. */
  floors: readonly { spriteId: number; name: string | null; paintable: Gdk.Paintable }[]
  /** The floor chosen to begin with: the ground the set declares, else Empty. */
  ground?: number
}

/** A sheet of the game as a choice. */
export function choiceOfSheet(id: string, sheet: GdkSpriteSetResource): TilesetChoice {
  return choiceOf(id, sheet.data, (spriteId) => sheet.getSprite(spriteId)?.createPaintable() ?? null)
}

/** The packs the game does not have yet, `spriteSetIds` being its own. Nothing is copied before a map is made with one. */
export function choicesOfPacks(spriteSetIds: ReadonlySet<string>): TilesetChoice[] {
  return loadTilesetPacks()
    .filter(({ pack }) => !spriteSetIds.has(pack.id))
    .flatMap(choiceOfPack)
}

function choiceOfPack(entry: StarterPackEntry): TilesetChoice[] {
  const { pack, preview } = entry
  const sheet = sheetOfPack(entry)
  if (!sheet || !preview) return []
  const paint = (spriteId: number) => {
    const cell = cellOfPicture(sheet, spriteId)
    return cell ? GdkSprite.fromSubTexture(preview, cell.x, cell.y, cell.width, cell.height).createPaintable() : null
  }
  return [choiceOf(pack.id, sheet, paint)]
}

function choiceOf(id: string, data: SpriteSetData, paint: (spriteId: number) => Gdk.Paintable | null): TilesetChoice {
  const floors = floorCandidates(data).flatMap((spriteId) => {
    const paintable = paint(spriteId)
    const name = floorName(data, spriteId)
    return paintable ? [{ spriteId, name: name && terrainLabel(name), paintable }] : []
  })
  return {
    id,
    name: spriteSetLabel(id, data),
    preview: floors[0]?.paintable ?? paint(data.sprites[0]?.id ?? 0),
    floors,
    ground: floorSpriteIdOf(data),
  }
}
