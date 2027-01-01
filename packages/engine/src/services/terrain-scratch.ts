import type { CellSprites } from '../commands/paint-tile.command.ts'
import type { MapEditorComponent } from '../components/map-editor.component.ts'
import type { TerrainData } from '../types/data/index.ts'
import { copyTileSprite, getSpritesAt, type TileSprite } from './map-editor-shadow.service.ts'
import type { TerrainCatalog } from './terrain-catalog.ts'

/** A cell an edit has laid something in, or taken something from. */
export interface ScratchCell {
  readonly x: number
  readonly y: number
  readonly sprites: CellSprites
}

/** What a {@link TerrainScratch} lies over. */
export interface TerrainScratchBase {
  readonly editor: MapEditorComponent
  readonly layerId: string
  readonly catalog: TerrainCatalog
}

/**
 * One layer while an edit of it is planned: what the edit has laid so far,
 * over what the map holds. The map itself stays as it is, so both can be asked.
 */
export class TerrainScratch {
  private readonly laid = new Map<string, ScratchCell>()

  constructor(private readonly base: TerrainScratchBase) {}

  /** What the cell holds by now. */
  read(x: number, y: number): CellSprites {
    return this.laid.get(`${x},${y}`)?.sprites ?? this.readMap(x, y)
  }

  /** What the cell holds on the map, before the edit. */
  readMap(x: number, y: number): CellSprites {
    return getSpritesAt(this.base.editor, x, y, this.base.layerId).map(copyTileSprite)
  }

  write(x: number, y: number, sprites: CellSprites): void {
    this.laid.set(`${x},${y}`, { x, y, sprites })
  }

  /** The cells written so far. A list of its own: writing goes on while somebody walks through it. */
  written(): ScratchCell[] {
    return [...this.laid.values()]
  }

  terrainOf(sprite: TileSprite): TerrainData | undefined {
    return this.base.catalog.terrainOfSprite(sprite.spriteSetId, sprite.spriteId)
  }

  /** Whether a piece of `terrain` lies in the cell by now. */
  isTerrain(x: number, y: number, terrain: TerrainData): boolean {
    return this.read(x, y).some((sprite) => this.terrainOf(sprite) === terrain)
  }

  /** Whether one lay there before the edit. */
  wasTerrain(x: number, y: number, terrain: TerrainData): boolean {
    const { editor, layerId } = this.base
    return getSpritesAt(editor, x, y, layerId).some((sprite) => this.terrainOf(sprite) === terrain)
  }
}
