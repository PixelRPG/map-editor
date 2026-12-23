import { DIALOGUE_FONT_SIZE } from './dialogue-layout.ts'
import { DIALOGUE_FONT_FAMILY } from './dialogue-raster.ts'
import { SKIP_ICON_WIDTH, SKIP_PADDING_X, type SkipLayout } from './skip-layout.ts'

/** The text box's own colours: a light border around a dark panel stands out on any map. */
const PANEL = '#15192b'
const BORDER = '#f2e8cf'
const TEXT = '#fff8e6'
/** UI pixels the font leaves free above its capitals; without them the word hangs below the icon. */
const CAP_OFFSET = 2

/** Two arrow heads and a bar, as columns of UI pixels: [x, height]. */
const ICON: readonly (readonly [number, number])[] = [
  [0, 7],
  [1, 5],
  [2, 3],
  [3, 1],
  [4, 7],
  [5, 5],
  [6, 3],
  [7, 1],
  [8, 7],
  [9, 7],
]

/** The whole control drawn once, a device-pixel canvas of the layout's size. */
export function rasterSkip(layout: SkipLayout): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = layout.width
  canvas.height = layout.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const { k, width, height } = layout
  ctx.fillStyle = BORDER
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = PANEL
  ctx.fillRect(2 * k, 2 * k, width - 4 * k, height - 4 * k)
  ctx.fillStyle = TEXT
  ctx.font = `${DIALOGUE_FONT_SIZE * k}px ${DIALOGUE_FONT_FAMILY}`
  ctx.textBaseline = 'top'
  ctx.fillText(layout.label, SKIP_PADDING_X * k, Math.round((height - DIALOGUE_FONT_SIZE * k) / 2) - CAP_OFFSET * k)
  const left = width - (SKIP_PADDING_X + SKIP_ICON_WIDTH) * k
  const middle = Math.round(height / 2)
  for (const [x, tall] of ICON) ctx.fillRect(left + x * k, middle - Math.floor((tall * k) / 2), k, tall * k)
  return canvas
}
