import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { DialogueGeometry } from './dialogue-layout.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'

/** The word on the control, in the languages the game's own words exist in (like `paged-ask.ts`). */
export const SKIP_LABEL = { en: 'Skip', de: 'Überspringen' } as const satisfies LocalizedText

/** Smallest side of the control in CSS pixels, whatever the UI scale: a thumb has to hit it. */
export const SKIP_MIN_TARGET = 48
/** UI pixels. */
export const SKIP_PADDING_X = 10
export const SKIP_ICON_WIDTH = 10
export const SKIP_ICON_GAP = 6
/** Room between the control and the text box under it. */
export const SKIP_GAP = 6

export interface SkipLayout {
  readonly label: string
  /** Device pixels per UI pixel. */
  readonly k: number
  /** Device pixels on the drawing surface. What is drawn is what can be hit. */
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * The Skip control sits on the text box's top right corner, whether a box
 * is open or not: it stays put for the whole scene. There it clears what
 * the box clears (the device's edges, the host's sheet) and the corners at
 * the top (hearts, the host's own buttons). The on-screen controls are gone
 * for as long as it shows. `ratio` = device pixels per CSS pixel. Pure.
 */
export function skipLayout(
  geometry: DialogueGeometry,
  label: string,
  ratio: number,
  advance: (char: string) => number,
): SkipLayout {
  const { k } = geometry
  // A window is a whole number of UI pixels.
  const target = Math.ceil((SKIP_MIN_TARGET * ratio) / k) * k
  let text = 0
  for (const char of label) text += advance(char)
  const content = Math.ceil(text) + SKIP_ICON_GAP + SKIP_ICON_WIDTH + 2 * SKIP_PADDING_X
  const width = Math.max(target, content * k)
  const height = Math.max(target, (PIXEL_LINE_HEIGHT + 2 * SKIP_GAP) * k)
  return {
    label,
    k,
    x: Math.max(0, geometry.originX + geometry.boxWidth * k - width),
    y: Math.max(geometry.safeTop, geometry.originY - SKIP_GAP * k - height),
    width,
    height,
  }
}

/** Whether the device-pixel point (x, y) is on the control. */
export function hitSkip(layout: SkipLayout, x: number, y: number): boolean {
  return x >= layout.x && x < layout.x + layout.width && y >= layout.y && y < layout.y + layout.height
}
