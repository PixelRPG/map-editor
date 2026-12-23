import { context2d } from './canvas-2d.ts'
import type { Scene } from 'excalibur'
import { type AskFrame, AskGraphic } from './ask-graphic.ts'
import { sceneSkin } from './scene-skin.ts'
import { SKIN_ICON_SIZE, type SkinPiece } from './skin-sheet.ts'
import type { TouchLayout } from './touch-layout.ts'
import { rasterWindow } from './window-raster.ts'

/**
 * A square of `css` CSS pixels in the skin, `scale` device pixels per sheet
 * pixel. Straight from the picture: the window cache holds one scale at a time.
 */
function rasterSquare(scene: Scene, layout: TouchLayout, piece: SkinPiece, css: number): HTMLCanvasElement | null {
  const { picture, skin } = sceneSkin(scene)
  const size = Math.round((css * layout.ratio) / layout.scale)
  return rasterWindow(picture, skin, piece, { width: size, height: size }, layout.scale)
}

function withIcon(scene: Scene, layout: TouchLayout, square: HTMLCanvasElement | null, icon: SkinPiece, drop: number) {
  const ctx = square && context2d(square)
  if (!square || !ctx) return null
  const { picture, skin } = sceneSkin(scene)
  const image = rasterWindow(picture, skin, icon, { width: SKIN_ICON_SIZE, height: SKIN_ICON_SIZE }, layout.scale)
  const at = Math.floor((square.width / layout.scale - SKIN_ICON_SIZE) / 2) * layout.scale
  if (image) ctx.drawImage(image, at, at + drop * layout.scale)
  return square
}

/** A control's picture; `frame.highlight` 0 shows it pressed, anything else at rest. */
export interface TouchPicture {
  readonly graphic: AskGraphic
  readonly frame: AskFrame
}

function picture(rest: HTMLCanvasElement | null, pressed: HTMLCanvasElement | null, ratio: number): TouchPicture {
  const { width, height } = rest ?? { width: 1, height: 1 }
  const frame: AskFrame = {
    rows: [{ idle: rest, highlighted: pressed, y: 0, width, height }],
    highlight: -1,
    width,
    height,
    ratio,
  }
  return { graphic: new AskGraphic(frame), frame }
}

/** A button with its icon, at rest and pressed. Pressed it sits lower and has lost its edge. */
export function rasterTouchButton(scene: Scene, layout: TouchLayout, icon: SkinPiece, css: number): TouchPicture {
  const rest = withIcon(scene, layout, rasterSquare(scene, layout, 'button', css), icon, -1)
  const pressed = withIcon(scene, layout, rasterSquare(scene, layout, 'button-down', css), icon, 1)
  return picture(rest, pressed, layout.ratio)
}

export function rasterTouchPiece(scene: Scene, layout: TouchLayout, piece: SkinPiece, css: number): TouchPicture {
  const image = rasterSquare(scene, layout, piece, css)
  return picture(image, image, layout.ratio)
}
