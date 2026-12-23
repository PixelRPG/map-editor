import {
  askLayout,
  DIALOGUE_LINES,
  type DialogueGeometry,
  type DrawnSkin,
  dialogueGeometry,
  type HudSlotSpec,
  layoutText,
  pixelAdvance,
  rasterAskRow,
  rasterFrame,
  rasterPage,
  rasterSkinHudSlot,
} from '@pixelrpg/engine'

/** The screens the preview can stand for, in UI pixels. Both are small enough for a 360 px wide window. */
export const LOOK_FRAMES = {
  phone: { width: 208, height: 264 },
  computer: { width: 336, height: 226 },
} as const

export type LookFrame = keyof typeof LOOK_FRAMES

/** Size of a skin's sample on its card, in UI pixels. */
export const SKIN_SAMPLE = { width: 104, height: 42 } as const

export interface LookSample {
  readonly speaker: string
  readonly text: string
  readonly answers: readonly string[]
}

const HEARTS: HudSlotSpec = { id: 'hearts', kind: 'pips', icon: 'heart', anchor: 'top-left', order: 0 }
/** As far from the edges as a run hangs them, in UI pixels. */
const HEARTS_MARGIN = 8

/** Neither the light nor the dark skins get lost on it. */
const BACKDROP = '#6f7d74'

function drawBox(
  ctx: CanvasRenderingContext2D,
  drawn: DrawnSkin,
  geometry: DialogueGeometry,
  speaker: string,
  text: string,
): void {
  const layout = { maxWidth: geometry.textWidth, maxLines: DIALOGUE_LINES, advance: pixelAdvance }
  const lines = layoutText(text, layout)[0]?.lines ?? []
  for (const image of [rasterFrame(drawn, geometry, speaker, pixelAdvance), rasterPage(drawn, geometry, lines)]) {
    if (image) ctx.drawImage(image, geometry.originX, geometry.originY)
  }
}

/** The running game's hearts, text box and question on a plain screen, `k` device pixels per UI pixel. */
export function paintLookPreview(
  ctx: CanvasRenderingContext2D,
  drawn: DrawnSkin,
  frame: LookFrame,
  sample: LookSample,
  k: number,
): void {
  const { width, height } = LOOK_FRAMES[frame]
  // Laid out at one device pixel per UI pixel: the frame, not its size on this display, stands for the screen.
  const at = dialogueGeometry({ width, height })
  const geometry = { ...at, k, originX: at.originX * k, originY: at.originY * k, safeTop: at.safeTop * k }
  ctx.fillStyle = BACKDROP
  ctx.fillRect(0, 0, width * k, height * k)
  // What else a run draws on the screen (touch buttons) belongs here, under the text.
  const hearts = rasterSkinHudSlot(drawn, HEARTS, { filled: 3, total: 5 }, k, width / 2 - HEARTS_MARGIN)
  if (hearts) ctx.drawImage(hearts.canvas, HEARTS_MARGIN * k, HEARTS_MARGIN * k)
  for (const row of askLayout(geometry, sample.answers, pixelAdvance).rows) {
    const image = rasterAskRow(drawn, row, k, row.index === 0)
    if (image) ctx.drawImage(image, row.x, row.y)
  }
  drawBox(ctx, drawn, geometry, sample.speaker, sample.text)
}

/** A small text box, {@link SKIN_SAMPLE} large. */
export function paintSkinSample(ctx: CanvasRenderingContext2D, drawn: DrawnSkin, k: number): void {
  const { width, height } = SKIN_SAMPLE
  const geometry = { ...dialogueGeometry({ width, height }), k, originX: 0, originY: 0, boxWidth: width, boxHeight: 28 }
  drawBox(ctx, drawn, geometry, 'Aa', 'Abc 123')
}
