import type { Graphic } from 'excalibur'

import type { LayerData, MapData } from '../types/data/index.ts'
import type { SpriteIndex } from '../types/SpriteIndex.ts'
import { isLayerDataVisible } from './layer-visibility.ts'
import { isOpaque } from './sheet-pixels.ts'
import { isInk, type ItemPixels, itemPixels } from './small-picture.ts'

/** A picture where it lies in its sheet. */
export type CutPicture = Pick<ItemPixels, 'pixels' | 'area'>

interface PictureRef {
  readonly spriteSetId: string
  readonly spriteId: number
}

/** The sheets of a game, by their ids. */
export interface SheetsById {
  get(id: string): Pick<SpriteIndex<Graphic>, 'sprites'> | undefined
}

/** Whether what looks like `picture` is hidden at this tile. */
export type HiddenTest = (at: { readonly tileX: number; readonly tileY: number }, picture: PictureRef) => boolean

/** Whoever sees less than this share of a thing does not know that it is there. */
const NOTICED_FROM = 1 / 3

function isCovered({ pixels, area }: CutPicture, x: number, y: number): boolean {
  const [left, top] = [Math.floor(x * area.width), Math.floor(y * area.height)]
  return isOpaque(pixels.words[(area.y + top) * pixels.width + area.x + left])
}

/**
 * How much of `picture` one sees below `covers`, from 0 to 1.
 * Each fills the same tile, whatever its size in the sheet. A faint glow counts for little.
 */
export function shareSeen({ pixels, area }: CutPicture, covers: readonly CutPicture[]): number {
  let [drawn, seen] = [0, 0]
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const word = pixels.words[(area.y + y) * pixels.width + area.x + x]
      if (!isInk(word)) continue
      const strength = word >>> 24
      drawn += strength
      const [atX, atY] = [(x + 0.5) / area.width, (y + 0.5) / area.height]
      if (!covers.some((cover) => isCovered(cover, atX, atY))) seen += strength
    }
  }
  return drawn === 0 ? 1 : seen / drawn
}

const placeKey = (x: number, y: number): string => `${x},${y}`

function aboveTheHero(layers: readonly LayerData[]): ReadonlyMap<string, readonly PictureRef[]> {
  const sprites = layers
    .filter((layer) => layer.plane === 'overlay' && isLayerDataVisible(layer))
    .flatMap(({ sprites = [] }) => sprites)
  return Map.groupBy(sprites, ({ x, y }) => placeKey(x, y))
}

/**
 * What the layers over the hero hide on `map`: a mushroom behind a treetop, but not a pot behind glass or below a thin
 * vine. The pictures themselves say it. Nothing is hidden by a picture that did not load.
 */
export function hiddenOn({ layers }: Pick<MapData, 'layers'>, sheets: SheetsById): HiddenTest {
  const above = aboveTheHero(layers)
  const cutOf = ({ spriteSetId, spriteId }: PictureRef): CutPicture | null => {
    const sprite = sheets.get(spriteSetId)?.sprites[spriteId]
    return sprite ? itemPixels(sprite) : null
  }
  return ({ tileX, tileY }, picture) => {
    const covers = above.get(placeKey(tileX, tileY))?.flatMap((cover) => cutOf(cover) ?? [])
    const own = covers?.length ? cutOf(picture) : null
    return covers !== undefined && own !== null && shareSeen(own, covers) < NOTICED_FROM
  }
}
