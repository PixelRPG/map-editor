import { type UiViewport, uiScale } from '../utils/pixel-scale.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { TOUCH_MIN_TARGET } from './touch-layout.ts'
import { placeUi, type UiRect, uiSafeArea } from './ui-anchor.ts'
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
const DIALOGUE_MAX_WIDTH = 400
const MIN_WIDTH = 64
/** Answers in a column at one side: at most so wide, and no less than the second number. UI pixels. */
const ASK_COLUMN_WIDTH = 200
const ASK_COLUMN_MIN_WIDTH = 120
/** Of the width there is, so the middle stays free. */
const ASK_COLUMN_SHARE = 0.4
/** The columns stay this close together on a very wide screen. */
const TALK_MAX_WIDTH = 640

/** Where a talk is on the screen: the edge its box hangs on, and where the answers stand to it. */
export interface TalkPlace {
  readonly edge: 'bottom' | 'top'
  /** As wide as the box, or a column at one side of the screen. */
  readonly answers: 'stack' | 'left' | 'right'
  /** Lines of text the box is high enough for; absent = {@link DIALOGUE_LINES}. */
  readonly lines?: number
  /** The answers are only as high as their words, not as a finger likes them. */
  readonly low?: boolean
  /** Of low answers: still as high as a finger needs. */
  readonly finger?: boolean
  /** UI pixels a box at the bottom leaves under it, for the answers to stand there; absent = they stand on the box. */
  readonly room?: number
}

export const DEFAULT_TALK_PLACE: TalkPlace = { edge: 'bottom', answers: 'stack' }

/** Every place, the usual one first. A column comes before the other edge, so the box moves as rarely as it can. */
export const TALK_PLACES: readonly TalkPlace[] = [
  DEFAULT_TALK_PLACE,
  { edge: 'bottom', answers: 'right' },
  { edge: 'bottom', answers: 'left' },
  { edge: 'top', answers: 'stack' },
  { edge: 'top', answers: 'right' },
  { edge: 'top', answers: 'left' },
  { edge: 'bottom', answers: 'stack', low: true, finger: true },
  { edge: 'top', answers: 'stack', low: true, finger: true },
  { edge: 'bottom', answers: 'stack', low: true },
  { edge: 'top', answers: 'stack', low: true },
]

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
  /** Device pixels from the top edge that nothing below the box may reach past. */
  readonly safeBottom: number
  readonly edge: TalkPlace['edge']
  /** Where the answers go: left edge in device pixels, width in UI pixels. */
  readonly rowsX: number
  readonly rowsWidth: number
  /** See {@link TalkPlace.low}. */
  readonly rowsLow: boolean
  /** A low answer is at least this high, in UI pixels; see {@link TalkPlace.finger}. */
  readonly rowsLeast: number
  /** The answers stand under the box, so one reads the question first. */
  readonly rowsBelow: boolean
}

/**
 * The box for a drawing surface of `viewport` device pixels. `inset` is what
 * the box keeps off at each edge (device pixels), `reserved` what a box at
 * the top keeps off besides (UI pixels: the hearts, the host's buttons),
 * `ratio` how many device pixels a finger's pixel has.
 */
export function dialogueGeometry(
  viewport: UiViewport,
  inset: Partial<UiInset> = {},
  place: TalkPlace = DEFAULT_TALK_PLACE,
  reserved: readonly UiRect[] = [],
  ratio = 1,
): DialogueGeometry {
  const k = uiScale(viewport)
  const { safe, originX, originY } = uiSafeArea(viewport, k, inset)
  const boxWidth = Math.max(MIN_WIDTH, Math.min(DIALOGUE_MAX_WIDTH, safe.width - 2 * DIALOGUE_MARGIN))
  const boxHeight = (place.lines ?? DIALOGUE_LINES) * PIXEL_LINE_HEIGHT + 2 * DIALOGUE_PADDING_Y
  // A fixed picture (it says where it is) is low, and answers need the room above the box.
  const bottomMargin = viewport.x === undefined ? DIALOGUE_BOTTOM_MARGIN : DIALOGUE_MARGIN
  const picture = { width: boxWidth, height: boxHeight + DIALOGUE_TAB_HEIGHT }
  const at =
    place.edge === 'bottom'
      ? placeUi('bottom', picture, { x: 0, y: bottomMargin + (place.room ?? 0) }, safe)
      : placeUi('top', picture, { x: 0, y: DIALOGUE_MARGIN }, safe, reserved)
  const rows = rowsSpan(place.answers, { x: at.x, width: boxWidth }, safe)
  return {
    k,
    boxWidth,
    boxHeight,
    textWidth: boxWidth - 2 * DIALOGUE_PADDING_X,
    originX: originX + at.x * k,
    originY: originY + at.y * k,
    safeTop: originY + safe.y * k,
    safeBottom: originY + (safe.y + safe.height) * k,
    edge: place.edge,
    rowsX: originX + rows.x * k,
    rowsWidth: rows.width,
    rowsLow: place.low ?? false,
    rowsLeast: place.finger ? Math.ceil((TOUCH_MIN_TARGET * ratio) / k) : 0,
    rowsBelow: place.edge === 'top' || place.room !== undefined,
  }
}

interface Span {
  readonly x: number
  readonly width: number
}

function rowsSpan(answers: TalkPlace['answers'], box: Span, safe: Span): Span {
  if (answers === 'stack') return box
  const width = columnWidth(safe.width)
  const wide = Math.min(safe.width, TALK_MAX_WIDTH)
  const left = safe.x + Math.floor((safe.width - wide) / 2)
  return { x: answers === 'left' ? left + DIALOGUE_MARGIN : left + wide - DIALOGUE_MARGIN - width, width }
}

const columnWidth = (safeWidth: number): number => Math.min(ASK_COLUMN_WIDTH, Math.floor(safeWidth * ASK_COLUMN_SHARE))

/** Whether a column of answers on `geometry` is wide enough to hold a few words. */
export function hasRoomForAnswers({ rowsWidth, boxWidth }: DialogueGeometry): boolean {
  return rowsWidth >= Math.min(ASK_COLUMN_MIN_WIDTH, boxWidth)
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
