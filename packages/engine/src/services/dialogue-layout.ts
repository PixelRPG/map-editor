import { type UiViewport, uiScale } from '../utils/pixel-scale.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { placeUi, uiSafeArea } from './ui-anchor.ts'
import type { UiInset } from './ui-inset.ts'

/**
 * Where the text box sits and how big it is, in UI pixels (one UI pixel
 * is `k` whole device pixels, so the pixel font stays crisp at every
 * display scale). Pure: the viewport goes in, rectangles come out.
 */

export const DIALOGUE_LINES = 3
export const DIALOGUE_PADDING_X = 8
export const DIALOGUE_PADDING_Y = 6
export const DIALOGUE_MARGIN = 6
/** Gap under the box, so it reads as a box and not a strip. */
export const DIALOGUE_BOTTOM_MARGIN = 14
export const DIALOGUE_TAB_HEIGHT = 14
export const DIALOGUE_TAB_PADDING_X = 6
export const DIALOGUE_MAX_WIDTH = 400
const MIN_WIDTH = 64

export interface DialogueGeometry {
  /** Device pixels per UI pixel (a whole number ≥ 1). */
  readonly k: number
  /** Box size in UI pixels. */
  readonly boxWidth: number
  readonly boxHeight: number
  /** Inner text width in UI pixels, what the text wraps to. */
  readonly textWidth: number
  /** Top-left of the speaker tab (the whole picture) in DEVICE pixels. */
  readonly originX: number
  readonly originY: number
  /** Device pixels from the top edge that nothing above the box may reach into. */
  readonly safeTop: number
}

/**
 * The box for a drawing surface of `viewport` device pixels. `inset` is what
 * the box keeps off at each edge (device pixels).
 */
export function dialogueGeometry(viewport: UiViewport, inset: Partial<UiInset> = {}): DialogueGeometry {
  const k = uiScale(viewport)
  const { safe, originX, originY } = uiSafeArea(viewport, k, inset)
  const boxWidth = Math.max(MIN_WIDTH, Math.min(DIALOGUE_MAX_WIDTH, safe.width - 2 * DIALOGUE_MARGIN))
  const boxHeight = DIALOGUE_LINES * PIXEL_LINE_HEIGHT + 2 * DIALOGUE_PADDING_Y
  // A fixed picture is low, and answers need the room above the box.
  const bottomMargin = viewport.k === undefined ? DIALOGUE_BOTTOM_MARGIN : DIALOGUE_MARGIN
  const picture = { width: boxWidth, height: boxHeight + DIALOGUE_TAB_HEIGHT }
  const at = placeUi('bottom', picture, { x: 0, y: bottomMargin }, safe)
  return {
    k,
    boxWidth,
    boxHeight,
    textWidth: boxWidth - 2 * DIALOGUE_PADDING_X,
    originX: originX + at.x * k,
    originY: originY + at.y * k,
    safeTop: originY + safe.y * k,
  }
}

/**
 * Width in UI pixels of each line's visible part when `visible`
 * characters of the page are shown. Lines before the cut are whole, the
 * line holding it is cut after the last visible glyph, later lines are 0.
 * This is what the typewriter clips the pre-drawn page with.
 */
export function revealWidths(lines: readonly string[], visible: number, advance: (char: string) => number): number[] {
  let left = Math.max(0, Math.floor(visible))
  return lines.map((line) => {
    let width = 0
    for (const ch of line) {
      if (left <= 0) break
      width += advance(ch)
      left -= 1
    }
    return width
  })
}
