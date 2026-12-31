import {
  askLayout,
  chooseTalkPlace,
  DIALOGUE_LINES,
  type DialogueGeometry,
  type DrawnSkin,
  dialogueGeometry,
  drawPixelText,
  type HudPicture,
  type HudSlotSpec,
  type HudSlotValue,
  hudSlotRoom,
  layoutText,
  PIXEL_LINE_HEIGHT,
  pixelAdvance,
  placeHudSlots,
  rasterAskRow,
  rasterFrame,
  rasterHudSlot,
  rasterPage,
  SKIN_PIECES,
  SKIN_SHEET_SIZE,
  skinPieceRect,
  skinWindow,
  uiSafeArea,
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

/** What the preview shows of the running game. */
export interface LookScene {
  /** Somebody talks to the player, or the player walks about. */
  readonly talking: LookSample | null
  /** The fixed picture in game pixels, `null` = the game fills the screen. */
  readonly picture: Extent | null
  readonly tileSize: number
  readonly slots: readonly HudSlotSpec[]
  /** How many play: several have a row of hearts each. */
  readonly players: number
  /** The word beside a `prompt`. */
  readonly prompt: string
  /** The line an enemy brings up. */
  readonly attackHint: string
  /** The word beside a sign that can be pulled out. */
  readonly liftHint: string
  /** The line that says how one walks. */
  readonly walkHint: string
  /** The news about a task. */
  readonly taskDone: string
  /** The line about what the hero got. */
  readonly gained: string
  readonly saved: string
  readonly playsAlong: string
  /** What several who play together read at the edge of the picture. */
  readonly together: string
}

interface Extent {
  readonly width: number
  readonly height: number
}

/** Neither the light nor the dark skins get lost on it. */
const BACKDROP = '#6f7d74'
/** Tells one part of the sheet from the next. */
const BACKDROP_BESIDE = '#87958c'
/** Every other tile of a fixed picture, so that a bigger one is seen to show more of them. */
const BACKDROP_TILE = '#788679'

/** Least border around a fixed picture, in UI pixels. */
const BORDER = 8

/**
 * The preview's size. With a fixed picture it is the same for every resolution: the rows below it must not
 * move away under the finger that picks one.
 */
export function lookPreviewSize(frame: LookFrame, picture: Extent | null): Extent {
  return picture ? { width: LOOK_FRAMES.computer.width, height: LOOK_FRAMES[frame].height } : LOOK_FRAMES[frame]
}

/** Where a fixed picture sits in the preview: at the scale of its own text unless it does not fit. */
export function lookPictureBox(frame: LookFrame, picture: Extent): Extent & { x: number; y: number } {
  const surface = lookPreviewSize(frame, picture)
  // A phone has the rest of its screen below the picture.
  const top = frame === 'phone' ? 0 : BORDER
  const room = { width: surface.width - 2 * BORDER, height: surface.height - top - BORDER }
  const fit = Math.min(1, room.width / picture.width, room.height / picture.height)
  const [width, height] = [Math.round(picture.width * fit), Math.round(picture.height * fit)]
  const y = frame === 'phone' ? 0 : Math.round((surface.height - height) / 2)
  return { x: Math.round((surface.width - width) / 2), y, width, height }
}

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

/** A screen of the running game, `k` device pixels per UI pixel. */
export function paintLookPreview(
  ctx: CanvasRenderingContext2D,
  drawn: DrawnSkin,
  frame: LookFrame,
  scene: LookScene,
  k: number,
): void {
  const { picture } = scene
  if (!picture) {
    ctx.fillStyle = BACKDROP
    ctx.fillRect(0, 0, LOOK_FRAMES[frame].width * k, LOOK_FRAMES[frame].height * k)
    paintUi(ctx, drawn, LOOK_FRAMES[frame], scene, k)
    return
  }
  const canvas = document.createElement('canvas')
  canvas.width = picture.width * k
  canvas.height = picture.height * k
  const inner = canvas.getContext('2d')
  if (!inner) return
  paintTiles(inner, picture, scene.tileSize, k)
  // One device pixel per UI pixel, said out loud: the text belongs to the picture.
  paintUi(inner, drawn, { ...picture, k: 1 }, scene, k)
  const surface = lookPreviewSize(frame, picture)
  const box = lookPictureBox(frame, picture)
  ctx.fillStyle = drawn.skin.palette.shadow
  ctx.fillRect(0, 0, surface.width * k, surface.height * k)
  ctx.drawImage(canvas, box.x * k, box.y * k, box.width * k, box.height * k)
}

function paintTiles(ctx: CanvasRenderingContext2D, { width, height }: Extent, tile: number, k: number): void {
  ctx.fillStyle = BACKDROP
  ctx.fillRect(0, 0, width * k, height * k)
  ctx.fillStyle = BACKDROP_TILE
  for (let row = 0; row * tile < height; row++) {
    for (let column = row % 2; column * tile < width; column += 2) {
      ctx.fillRect(column * tile * k, row * tile * k, tile * k, tile * k)
    }
  }
}

/** Laid out at one device pixel per UI pixel: the frame, not its size on this display, stands for the screen. */
function paintUi(
  ctx: CanvasRenderingContext2D,
  drawn: DrawnSkin,
  surface: Extent & { k?: number },
  scene: LookScene,
  k: number,
): void {
  const { talking, slots } = scene
  // As in a run: while somebody talks there is nothing in reach to name.
  paintSlots(
    ctx,
    drawn,
    surface,
    talking ? slots.filter(({ kind }) => kind !== 'prompt' && kind !== 'line') : slots,
    scene,
    k,
  )
  if (!talking) return
  const place = chooseTalkPlace({
    geometryAt: (at) => dialogueGeometry(surface, {}, at),
    figures: [],
    labels: talking.answers,
    advance: pixelAdvance,
  })
  const at = dialogueGeometry(surface, {}, place)
  const geometry = { ...at, k, originX: at.originX * k, originY: at.originY * k, safeTop: at.safeTop * k }
  for (const row of askLayout(geometry, talking.answers, pixelAdvance).rows) {
    const image = rasterAskRow(drawn, row, k, row.index === 0)
    if (image) ctx.drawImage(image, row.x, row.y)
  }
  drawBox(ctx, drawn, geometry, talking.speaker, talking.text)
}

/** The displays with something in them, where a run puts them. */
function paintSlots(
  ctx: CanvasRenderingContext2D,
  drawn: DrawnSkin,
  surface: Extent,
  slots: readonly HudSlotSpec[],
  words: SampleWords,
  k: number,
): void {
  const ground = { safe: uiSafeArea(surface, 1).safe }
  const pictures = new Map<string, HudPicture>()
  for (const slot of slots) {
    const picture = rasterHudSlot(drawn, slot, sampleValue(slot, words), k, hudSlotRoom(slot, ground))
    if (picture) pictures.set(slot.id, picture)
  }
  for (const [id, { x, y }] of placeHudSlots(slots, (id) => pictures.get(id), ground).places) {
    const canvas = pictures.get(id)?.canvas
    if (canvas) ctx.drawImage(canvas, x * k, y * k)
  }
}

/** How many of three are full, for each player: every row another one. */
const HEARTS_OF_SEVERAL = [3, 2, 1, 3]

type SampleWords = Pick<
  LookScene,
  | 'players'
  | 'prompt'
  | 'attackHint'
  | 'liftHint'
  | 'walkHint'
  | 'taskDone'
  | 'gained'
  | 'saved'
  | 'playsAlong'
  | 'together'
>

function sampleValue({ id, kind }: HudSlotSpec, words: SampleWords): HudSlotValue {
  const isForSeveral = words.players > 1
  if (id === 'gains') return { icon: 'coin', text: words.gained }
  if (id === 'save-news') return { text: words.saved }
  if (id === 'player-news') return { text: words.playsAlong }
  if (id === 'walk-hint') return { text: words.walkHint, ...(isForSeveral && { players: [1] }) }
  if (id === 'together') return { text: words.together }
  if (kind === 'line') return { icon: 'done', text: words.taskDone }
  if (kind === 'pips') {
    if (words.players < 2) return { filled: 3, total: 5 }
    const rows = HEARTS_OF_SEVERAL.slice(0, words.players)
    return { rows: rows.map((filled, i) => ({ number: i + 1, filled, total: 3 })) }
  }
  if (kind === 'counter') return words.players < 2 ? 25 : { count: 25, player: 1 }
  const text = { 'attack-hint': words.attackHint, 'other-prompt': words.liftHint }[id] ?? words.prompt
  return isForSeveral ? { lines: [{ text, players: [1] }] } : text
}

/** A small text box, {@link SKIN_SAMPLE} large. */
export function paintSkinSample(ctx: CanvasRenderingContext2D, drawn: DrawnSkin, k: number): void {
  const { width, height } = SKIN_SAMPLE
  const geometry = { ...dialogueGeometry({ width, height }), k, originX: 0, originY: 0, boxWidth: width, boxHeight: 28 }
  drawBox(ctx, drawn, geometry, 'Aa', 'Abc 123')
}

/** The sheet twice as large, with a line of numbers above and below. */
const MAP_ZOOM = 2
const NUMBER_BAND = '#2b332f'
const NUMBER_INK = '#ffffff'
const NUMBER_ROOM = PIXEL_LINE_HEIGHT + 2
export const SKIN_MAP = {
  width: SKIN_SHEET_SIZE.width * MAP_ZOOM,
  height: SKIN_SHEET_SIZE.height * MAP_ZOOM + 2 * NUMBER_ROOM,
} as const

/** The whole sheet with its parts numbered in the order of `SKIN_PIECES`. */
export function paintSkinMap(ctx: CanvasRenderingContext2D, drawn: DrawnSkin, k: number): void {
  ctx.fillStyle = NUMBER_BAND
  ctx.fillRect(0, 0, SKIN_MAP.width * k, SKIN_MAP.height * k)
  SKIN_PIECES.forEach((piece, index) => {
    const { x, y, width, height } = skinPieceRect(piece)
    const [left, top, w, h] = [x, y, width, height].map((side) => side * MAP_ZOOM)
    ctx.fillStyle = index % 2 === 0 ? BACKDROP : BACKDROP_BESIDE
    ctx.fillRect(left * k, (top + NUMBER_ROOM) * k, w * k, h * k)
    const picture = skinWindow(drawn, piece, { width, height }, MAP_ZOOM * k)
    if (picture) ctx.drawImage(picture, left * k, (top + NUMBER_ROOM) * k)
    const number = String(index + 1)
    const wide = [...number].reduce((sum, digit) => sum + pixelAdvance(digit), 0)
    ctx.fillStyle = NUMBER_INK
    const line = y === 0 ? 0 : NUMBER_ROOM + SKIN_SHEET_SIZE.height * MAP_ZOOM + 2
    drawPixelText(ctx, number, Math.round(left + (w - wide) / 2), line, k, w)
  })
}
