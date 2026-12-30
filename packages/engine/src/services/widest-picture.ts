import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import type { MapData } from '../types/data/index.ts'
import type { UiScreen } from '../types/data/ProjectUi.ts'
import { widestGroupStep } from '../utils/group-picture.ts'
import { deviceViewport } from '../utils/pixel-scale.ts'
import type { Extent } from '../utils/play-camera.ts'
import { filmedMap } from './group-film.ts'
import { resolveUiScreen } from './ui-screen.ts'

/** Screens people have, in logical pixels, with their device pixels: phones, tablets, laptops, a television, a very wide one. */
const SCREENS: readonly (Extent & { readonly ratio: number })[] = [
  { width: 360, height: 640, ratio: 3 },
  { width: 412, height: 915, ratio: 2.625 },
  { width: 640, height: 360, ratio: 3 },
  { width: 915, height: 412, ratio: 2.625 },
  { width: 800, height: 1280, ratio: 2 },
  { width: 1280, height: 800, ratio: 2 },
  { width: 1280, height: 720, ratio: 1 },
  { width: 1366, height: 768, ratio: 1 },
  { width: 1536, height: 864, ratio: 1.25 },
  { width: 1920, height: 1080, ratio: 1 },
  { width: 1920, height: 1080, ratio: 2 },
  { width: 2560, height: 1440, ratio: 1 },
  { width: 3840, height: 2160, ratio: 1 },
  { width: 3440, height: 1440, ratio: 1 },
  { width: 5120, height: 1440, ratio: 1 },
]

/**
 * Whether two who play at one screen can be `apart` from each other, in tiles
 * from the middle of one to the middle of the other, before the edge of their
 * picture holds them: in the fixed picture of a game, else on any screen people
 * have. Only their middles are asked, so a "no" is sure of what it says.
 */
export function canBeSoFarApart(map: MapData, screen: UiScreen | undefined, apart: Extent): boolean {
  const { area, tile } = filmedMap(map)
  const need = { width: apart.width * tile.width, height: apart.height * tile.height }
  const holds = (view: Extent) => need.width <= view.width && need.height <= view.height
  const fixed = resolveUiScreen(screen)
  if (fixed) return holds(fixed)
  return SCREENS.some(({ ratio, ...resolution }) => {
    const { width, height } = deviceViewport(resolution, ratio)
    const step = widestGroupStep({
      ...{ resolution, pixelRatio: ratio, map: area, tile },
      maxZoom: EDITOR_CONSTANTS.MAX_ZOOM,
    })
    return holds({ width: width / step, height: height / step })
  })
}
