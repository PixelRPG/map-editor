import GLib from '@girs/glib-2.0'
import {
  type ColourRamp,
  coloursIn,
  drawingOf,
  type Drawing,
  partOf,
  type Picture,
  pictureOf,
  rampsOf,
} from '@pixelrpg/drawing'
import { EDITOR_CONSTANTS, floorSpriteIdOf, type SpriteSetData } from '@pixelrpg/engine'
import { openStage, type Stage, StageError, type StageOptions } from '@pixelrpg/engine/stage'
import { pixelsOf, readPictureFile } from '@pixelrpg/gjs/drawing-picture'

import { listCharacterViewModels } from '../services/cast-controller-view-model.ts'
import type { ProjectStore } from '../services/project-store.ts'
import type { Pieces } from './building/pieces.ts'
import type { GameOnDisk } from './game-on-disk.ts'
import type { KeptPictures } from './keep-for-figure.ts'
import type { Moments } from './moments.ts'
import type { Papers } from './papers.ts'
import type { KeptProposals } from './propose.ts'
import { type Pictures, Refusal } from './tool.ts'

/** A sheet of the game with its pixels. */
export interface SheetOfGame {
  readonly id: string
  readonly data: SpriteSetData
  readonly picture: Picture
}

/** A meadow for a game that has no ground yet: the first shade of the grass of our games. */
const GRASS = '#6fb552'

/** The open game as the tools of the assistant see it, with a window or without one. */
export class Workbench {
  constructor(
    readonly game: GameOnDisk,
    readonly papers: Papers,
    readonly moments: Moments,
    readonly pieces: Pieces,
    readonly kept: KeptPictures,
    readonly proposals: KeptProposals,
    readonly pictures: Pictures,
  ) {}

  get store(): ProjectStore {
    return this.game.store
  }

  async sheets(): Promise<SheetOfGame[]> {
    const ids = [...(this.store.resource?.spriteSets.keys() ?? [])]
    return (await Promise.all(ids.map((id) => this.sheet(id)))).flatMap((sheet) => sheet ?? [])
  }

  /** `null` for one that is not there or whose picture cannot be read. */
  async sheet(id: string): Promise<SheetOfGame | null> {
    const set = this.store.resource?.spriteSets.get(id)
    if (!set?.data?.image) return null
    // From the file each time: a sheet grows while one draws, and nothing of GTK is needed for it.
    const path = GLib.build_filenamev([GLib.path_get_dirname(set.path), set.data.image.path])
    const file = readPictureFile(path)
    return file && { id, data: set.data, picture: pixelsOf(file.texture) }
  }

  async ramps(): Promise<ColourRamp[]> {
    return rampsOf(coloursIn((await this.sheets()).map(({ picture }) => picture)))
  }

  /** The hero as they stand on the ground looking at us, `null` in a game that has none to see. */
  async hero(): Promise<Drawing | null> {
    const id = listCharacterViewModels(this.store.data).find(({ isPlayer }) => isPlayer)?.spriteSetId
    const sheet = id ? await this.sheet(id) : null
    return sheet && drawingOf(cellOf(sheet, standingCell(sheet.data, 'down')))
  }

  /** A tile of what one walks on. */
  async ground(): Promise<Picture> {
    for (const sheet of await this.sheets()) {
      const id = floorSpriteIdOf(sheet.data)
      if (id !== undefined) return cellOf(sheet, id)
    }
    const { width, height } = this.tile()
    return pictureOf({ rows: new Array<string>(height).fill('g'.repeat(width)), colours: { g: GRASS } })
  }

  /** How large a tile of the game is. */
  tile(): { width: number; height: number } {
    const [map] = this.store.mapDatas()
    const usual = EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    return { width: map?.tileWidth ?? usual, height: map?.tileHeight ?? usual }
  }

  /** Plays the game as it is now, without a window, for as long as `look` takes. What the stage refuses is a refusal. */
  async onStage<T>(look: (stage: Stage) => Promise<T>, options: StageOptions = {}): Promise<T> {
    const stage = await openStage(this.store.resource?.path ?? '', options)
    try {
      return await look(stage)
    } catch (error) {
      throw error instanceof StageError ? new Refusal(error.message) : error
    } finally {
      stage.close()
    }
  }
}

/** The pixels of one cell. */
export function cellOf({ data, picture }: SheetOfGame, id: number): Picture {
  const { spriteWidth: width, spriteHeight: height, margin = 0, spacing = 0 } = data
  const { col, row } = data.sprites.find((sprite) => sprite.id === id) ?? {
    col: id % data.columns,
    row: Math.floor(id / data.columns),
  }
  const place = { row: margin + row * (height + spacing), column: margin + col * (width + spacing) }
  return partOf(picture, place, { width, height })
}

/** The cell in which a figure stands looking that way, the first one of a sheet without such a role. */
export function standingCell(data: SpriteSetData, way: string): number {
  const role = data.characterAnimations?.find(({ id }) => id === `idle-${way}`)
  return role?.frames[0]?.spriteId ?? data.sprites[0]?.id ?? 0
}
