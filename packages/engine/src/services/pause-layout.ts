import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { type UiViewport, uiScale } from '../utils/pixel-scale.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { TOUCH_MIN_TARGET } from './touch-layout.ts'
import { placeUi, type UiRect, uiSafeArea } from './ui-anchor.ts'
import type { UiInset } from './ui-inset.ts'

/** The words of the window, in the languages the game's own words exist in (like `SKIP_LABEL`). */
export const PAUSE_TITLE = { en: 'Paused', de: 'Pause' } as const satisfies LocalizedText
export const PAUSE_CONTINUE = { en: 'Continue', de: 'Weiter' } as const satisfies LocalizedText

/** UI pixels. */
export const PAUSE_PADDING = 12
export const PAUSE_GAP = 8
/** Left and right of the word on the button; the mark of the selected row sits in it. */
export const PAUSE_BUTTON_PADDING_X = 20
export const PAUSE_BUTTON_MIN_WIDTH = 112

export interface PauseLayout {
  /** Device pixels per UI pixel. */
  readonly k: number
  readonly title: string
  readonly label: string
  /** Device pixels on the drawing surface. */
  readonly window: UiRect
  /** What is drawn is what can be hit. */
  readonly button: UiRect
  /** Top left of the title inside the window, UI pixels. */
  readonly titleAt: { readonly x: number; readonly y: number }
  /** Left end of the word inside the button, UI pixels. */
  readonly labelX: number
}

export interface PauseLayoutRequest {
  readonly viewport: UiViewport
  readonly inset?: Partial<UiInset>
  readonly ratio: number
  readonly reserved?: readonly UiRect[]
}

/**
 * A title over one button in the middle of the safe area, off everything
 * `reserved` where there is room. `viewport` and `inset` in device pixels,
 * `ratio` of them per CSS pixel, `reserved` in UI pixels. Pure.
 */
export function pauseLayout(
  { viewport, inset, ratio, reserved = [] }: PauseLayoutRequest,
  words: { title: string; label: string },
  advance: (char: string) => number,
): PauseLayout {
  const k = uiScale(viewport)
  const { safe, originX, originY } = uiSafeArea(viewport, k, inset)
  const widthOf = (word: string): number => {
    let width = 0
    for (const char of word) width += advance(char)
    return Math.ceil(width)
  }
  const title = widthOf(words.title)
  const label = widthOf(words.label)
  const target = Math.ceil((TOUCH_MIN_TARGET * ratio) / k)
  const button = {
    width: Math.max(target, PAUSE_BUTTON_MIN_WIDTH, label + 2 * PAUSE_BUTTON_PADDING_X),
    height: Math.max(target, PIXEL_LINE_HEIGHT + 2 * PAUSE_GAP),
  }
  const at = placeUi(
    'center',
    {
      width: Math.max(button.width, title) + 2 * PAUSE_PADDING,
      height: 2 * PAUSE_PADDING + PIXEL_LINE_HEIGHT + PAUSE_GAP + button.height,
    },
    { x: 0, y: 0 },
    safe,
    reserved,
  )
  const device = (rect: UiRect): UiRect => ({
    x: originX + rect.x * k,
    y: originY + rect.y * k,
    width: rect.width * k,
    height: rect.height * k,
  })
  return {
    k,
    ...words,
    window: device(at),
    button: device({
      ...button,
      x: at.x + Math.floor((at.width - button.width) / 2),
      y: at.y + PAUSE_PADDING + PIXEL_LINE_HEIGHT + PAUSE_GAP,
    }),
    titleAt: { x: Math.floor((at.width - title) / 2), y: PAUSE_PADDING },
    labelX: Math.floor((button.width - label) / 2),
  }
}
