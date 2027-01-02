import { type TileNumbers, type TileStamp, tileNumbers } from '@pixelrpg/engine'
import {
  pushRecent,
  RECENT_TILES_MAX,
  type RecentBrushDescriptor,
  type TerrainChipDescriptor,
  type TileDescriptor,
} from '@pixelrpg/gjs'
import { isPieceKey, terrainIdOfBrushKey, tileBrushKey, tileIdOfBrushKey } from '../../services/brush-keys.ts'
import { pieceName } from '../../services/piece-words.ts'
import { type BrushMemory, storedBrushMemory } from '../../services/recent-brushes-store.ts'
import type { HeldPieces } from './held-pieces.ts'
import type { SheetBlocks } from './sheet-blocks.ts'

/** A brush for a kind of ground. */
export interface GroundBrush extends TerrainChipDescriptor {
  readonly spriteSetId: string
  /** What its sheet calls it. `id` is what the page and the keys call it: with its sheet where that is not the open one. */
  readonly terrainId: string
}

/** The sheet the brushes are taken from, on the map that is open. */
export interface SheetToPaintWith {
  readonly projectPath: string
  readonly spriteSetId: string
  /** The numbers of its tiles on this map. The engine counts through all sheets of a map, a brush only through its own. */
  readonly numbers: TileNumbers
  readonly tiles: readonly TileDescriptor[]
  readonly blocks: Pick<SheetBlocks, 'spanOf' | 'stampOf' | 'pictureOf'>
}

/**
 * What there is to paint with: the sheet, its tiles, blocks and terrains, the
 * pieces of a map, and which of them were used last, newest first. Knows what
 * stays of that list when another sheet comes, and keeps it for the next visit.
 * Decides only: which brush the next stroke lays is the engine's to know, and
 * the view writes it there.
 */
export class BrushHand {
  /** Where the brushes of a sheet are kept between two visits. */
  memory: BrushMemory = storedBrushMemory
  private _recent: readonly string[] = []
  private _sheet: SheetToPaintWith | null = null
  private _hasSheet = false
  private _numbers = tileNumbers('')
  /** Those of the open sheet, and after them the grounds somebody made. */
  private _terrains: ReadonlyMap<string, GroundBrush> = new Map()

  constructor(private readonly _pieces: Pick<HeldPieces, 'get' | 'keyOf'>) {}

  /** The keys of the brushes used last (`brush-keys.ts`), the newest first. */
  get recent(): readonly string[] {
    return this._recent
  }

  /** The sheet on the page, `null` when there is none. */
  get sheetId(): string | null {
    return this._hasSheet ? (this._sheet?.spriteSetId ?? null) : null
  }

  get terrains(): ReadonlyMap<string, GroundBrush> {
    return this._terrains
  }

  /** The brush for a ground of a sheet. Two sheets may call theirs the same. */
  groundOf(ground: Pick<GroundBrush, 'spriteSetId' | 'terrainId'> | null): GroundBrush | undefined {
    if (!ground) return undefined
    const isIt = (one: GroundBrush) => one.spriteSetId === ground.spriteSetId && one.terrainId === ground.terrainId
    return [...this._terrains.values()].find(isIt)
  }

  /** Another sheet. Its terrains come with {@link takeTerrains}, its brushes with {@link takeUp}. */
  takeSheet(sheet: SheetToPaintWith): void {
    this._sheet = sheet
    this._numbers = sheet.numbers
    this._hasSheet = true
  }

  /** The same sheet has other numbers on this map now. */
  moveSheet(numbers: TileNumbers): void {
    this._numbers = numbers
  }

  /** The map has no sheet any more. */
  dropSheet(): void {
    this._hasSheet = false
  }

  takeTerrains(terrains: readonly GroundBrush[]): void {
    this._terrains = new Map(terrains.map((terrain) => [terrain.id, terrain]))
  }

  /**
   * Take up the brushes last used with the sheet, and answer the newest: that
   * one goes into the hand. A sheet nobody painted with yet starts with its first
   * tiles. The pieces of a map stay in the list, for they carry their own sheets;
   * `keepPiece`: one in the hand stays there too.
   */
  takeUp(keepPiece: boolean): string | null {
    if (!this._sheet) return null
    const { projectPath, spriteSetId, tiles } = this._sheet
    const pieces = this._recent.filter((key) => isPieceKey(key) && this.has(key))
    const before = keepPiece && this.pieceInHand !== null ? 0 : 1
    const kept = this.memory.load(projectPath, spriteSetId).filter((key) => this.has(key))
    const own = kept.length > 0 ? kept : tiles.slice(0, RECENT_TILES_MAX).map(({ id }) => tileBrushKey(id))
    this._recent = [...own.slice(0, before), ...pieces, ...own.slice(before)].slice(0, RECENT_TILES_MAX)
    return this._recent[0] ?? null
  }

  /** The key of the piece last taken up, if nothing else was since. */
  get pieceInHand(): string | null {
    const [newest] = this._recent
    return newest !== undefined && isPieceKey(newest) && this.has(newest) ? newest : null
  }

  /** Whether the brush behind `key` is still there. */
  has(key: string): boolean {
    const terrainId = terrainIdOfBrushKey(key)
    if (terrainId !== null) return this._terrains.has(terrainId)
    if (isPieceKey(key)) return this._pieces.get(key) !== undefined
    return this.spanOf(key) !== null || this.tile(tileIdOfBrushKey(key)) !== undefined
  }

  /** Put the brush just taken in front, `instead` of another one, and keep the list for the next visit. */
  use(key: string, instead?: string): void {
    const [newest] = this._recent
    this._recent = pushRecent(
      this._recent.filter((kept) => kept !== instead),
      key,
    )
    const { _sheet: sheet } = this
    if (key === newest || !sheet || !this._hasSheet) return
    // A piece lives only as long as the project is open.
    const own = this._recent.filter((kept) => !isPieceKey(kept))
    this.memory.save(sheet.projectPath, sheet.spriteSetId, own)
  }

  forget(key: string): void {
    this._recent = this._recent.filter((kept) => kept !== key)
  }

  /** The tile of the sheet with this number, counted from 0. */
  tile(tileId: number | null): TileDescriptor | undefined {
    return tileId === null ? undefined : this._sheet?.tiles.find(({ id }) => id === tileId)
  }

  /** The number the engine has for a tile of the sheet. */
  toMap(tileId: number): number {
    return this._numbers.toMap(tileId)
  }

  /** The other way round; `null` for a tile of another sheet. */
  toSheet(globalTileId: number): number | null {
    return this._numbers.toSheet(globalTileId)
  }

  /** Where the block of `key` lies on the sheet, `null` when it is none of it. */
  spanOf(key: string): ReturnType<SheetBlocks['spanOf']> {
    return this._sheet?.blocks.spanOf(key) ?? null
  }

  /** The block of `key` as the engine lays it on this map. */
  stampOf(key: string): TileStamp | null {
    return this._sheet?.blocks.stampOf(key, this._numbers) ?? null
  }

  pictureOf(key: string): ReturnType<SheetBlocks['pictureOf']> {
    return this._sheet?.blocks.pictureOf(key) ?? null
  }

  /** Which of the last brushes is the block in `stamp`, `null` for none. */
  blockKeyOf(stamp: TileStamp): string | null {
    const ids = stamp.spriteIds.join()
    const isIt = (key: string) => {
      const held = this.stampOf(key)
      return held?.columns === stamp.columns && held.spriteIds.join() === ids
    }
    return this._recent.find(isIt) ?? null
  }

  /** The strip of the last brushes. One the sheet does not have is left out and not drawn blank. */
  strip(): RecentBrushDescriptor[] {
    return this._recent.flatMap((key) => this._swatchOf(key) ?? [])
  }

  private _swatchOf(key: string): RecentBrushDescriptor | null {
    const terrainId = terrainIdOfBrushKey(key)
    if (terrainId !== null) {
      const terrain = this._terrains.get(terrainId)
      return terrain ? { kind: 'terrain', key, name: terrain.name, tiles: terrain.tiles, tilePx: terrain.tilePx } : null
    }
    const piece = this._pieces.get(key)
    if (piece) return { kind: 'tile', key, tile: { id: 0, name: piece.name, paintable: piece.picture } }
    const span = this.spanOf(key)
    if (span) return { kind: 'tile', key, tile: { id: 0, name: pieceName(span), paintable: this.pictureOf(key) } }
    const tile = this.tile(tileIdOfBrushKey(key))
    return tile ? { kind: 'tile', key, tile } : null
  }
}
