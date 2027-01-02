import type Gdk from '@girs/gdk-4.0'
import { floorSpriteIdOf, type GameProjectResource, type SpriteSetData } from '@pixelrpg/engine'
import { GdkSprite, GdkSpriteSetResource, type SheetPart, terrainLabel } from '@pixelrpg/gjs'

import { coverOfDrawn } from '../../services/drawn-cover.ts'
import { spriteSetLabel } from '../../services/figures.ts'
import { floorCandidates, floorName } from '../../services/project-store-maps.ts'
import { loadTilesetPacks, sheetOfPack, type StarterPackEntry } from '../../services/starter-pack-catalog.ts'
import { cellOfPicture, coverOf } from '../../services/starter-packs.ts'

/** A tileset the Tiles of "New map" offers, with the pictures its Floor row shows. */
export interface TilesetChoice {
  id: string
  name: string
  /** Its whole picture. */
  sheet: Gdk.Texture | null
  /** The part of it that says what it is about, as on the card of a pack, or the last picture somebody drew; all of it without one. */
  cover?: SheetPart
  /** `name` is `null` for a tile nobody gave one. */
  floors: readonly { spriteId: number; name: string | null; paintable: Gdk.Paintable }[]
  /** The floor chosen to begin with: the ground the set declares, else Empty. */
  ground?: number
}

/** A sheet of the game as a choice; `null` for figures and clothes, or when it cannot be read. */
export async function choiceOfSheet(resource: GameProjectResource | null, id: string): Promise<TilesetChoice | null> {
  try {
    const sheet = await resource?.getSpriteSet(id)
    if (!sheet || (sheet.data.kind ?? 'tileset') !== 'tileset') return null
    return choiceOfRead(id, await GdkSpriteSetResource.fromEngineResource(sheet))
  } catch (error) {
    console.warn(`[TilesetChoice] the pictures of "${id}" cannot be read:`, error)
    return null
  }
}

function choiceOfRead(id: string, sheet: GdkSpriteSetResource): TilesetChoice {
  const pack = loadTilesetPacks().find((entry) => entry.pack.id === id)?.pack
  return {
    ...choiceOf(id, sheet.data, (spriteId) => sheet.getSprite(spriteId)?.createPaintable() ?? null),
    sheet: sheet.imageTexture?.texture ?? null,
    cover: pack ? coverOf(pack, sheet.data) : coverOfDrawn(id, sheet.data),
  }
}

/**
 * The packs the game does not have yet, `spriteSetIds` being its own. Nothing is copied before a map is made with one.
 * One with things alone has no ground to begin a map with.
 */
export function choicesOfPacks(spriteSetIds: ReadonlySet<string>): TilesetChoice[] {
  return loadTilesetPacks()
    .filter(({ pack }) => !spriteSetIds.has(pack.id))
    .flatMap(choiceOfPack)
}

function choiceOfPack(entry: StarterPackEntry): TilesetChoice[] {
  const { pack, preview, cover } = entry
  const sheet = sheetOfPack(entry)
  if (!sheet || !preview || floorSpriteIdOf(sheet) === undefined) return []
  const paint = (spriteId: number) => {
    const cell = cellOfPicture(sheet, spriteId)
    return cell ? GdkSprite.fromSubTexture(preview, cell.x, cell.y, cell.width, cell.height).createPaintable() : null
  }
  return [{ ...choiceOf(pack.id, sheet, paint), sheet: preview, cover }]
}

function choiceOf(
  id: string,
  data: SpriteSetData,
  paint: (spriteId: number) => Gdk.Paintable | null,
): Omit<TilesetChoice, 'sheet' | 'cover'> {
  const floors = floorCandidates(data).flatMap((spriteId) => {
    const paintable = paint(spriteId)
    const name = floorName(data, spriteId)
    return paintable ? [{ spriteId, name: name && terrainLabel(name), paintable }] : []
  })
  return {
    id,
    name: spriteSetLabel(id, data),
    floors,
    ground: floorSpriteIdOf(data),
  }
}
