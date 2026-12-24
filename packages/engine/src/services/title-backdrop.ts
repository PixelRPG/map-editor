import { Color, type ImageSource, type Scene, ScreenElement, vec } from 'excalibur'
import type { Extent } from '../utils/play-camera.ts'
import { BarsGraphic } from './bars-graphic.ts'
import { sceneSkin } from './scene-skin.ts'

/** Over everything a run draws, below the menu (1100). */
const Z = 1090

export interface TitleBackdrop {
  readonly elements: readonly ScreenElement[]
  readonly width: number
  readonly height: number
  readonly colour: string
  readonly picture: ImageSource | null
}

/** The middle part of a picture that has the shape of `surface`, as large as it can be. Pure. */
export function coverCrop(picture: Extent, surface: Extent): { x: number; y: number; width: number; height: number } {
  const scale = Math.max(surface.width / picture.width, surface.height / picture.height)
  const width = surface.width / scale
  const height = surface.height / scale
  return { x: (picture.width - width) / 2, y: (picture.height - height) / 2, width, height }
}

/**
 * Cover the whole surface in `colour`, by default the skin's `shadow`, the one
 * around a fixed picture, with `picture` over it once it has loaded. Returns `last` when
 * nothing about it is another one.
 */
export function drawTitleBackdrop(
  scene: Scene,
  picture: ImageSource | null,
  last: TitleBackdrop | null,
  colour: string = sceneSkin(scene).skin.palette.shadow,
): TitleBackdrop | null {
  const { width, height } = scene.engine.screen.resolution
  if (!(width > 0) || !(height > 0)) return last
  const same = last?.width === width && last.height === height && last.colour === colour && last.picture === picture
  if (last && same) return last
  if (last) eraseTitleBackdrop(last)

  const element = (name: string, z: number) => new ScreenElement({ name, x: 0, y: 0, z, anchor: vec(0, 0) })
  const ground = element('title-ground', Z)
  ground.graphics.use(new BarsGraphic({ width, height }, [{ at: vec(0, 0), width, height }], Color.fromHex(colour)))
  const elements = [ground]
  if (picture) {
    const image = element('title-picture', Z + 1)
    const sprite = picture.toSprite()
    sprite.sourceView = coverCrop(picture, { width, height })
    sprite.destSize = { width, height }
    image.graphics.use(sprite)
    elements.push(image)
  }
  for (const each of elements) scene.add(each)
  return { elements, width, height, colour, picture }
}

export function eraseTitleBackdrop({ elements }: TitleBackdrop): void {
  for (const element of elements) element.kill()
}
