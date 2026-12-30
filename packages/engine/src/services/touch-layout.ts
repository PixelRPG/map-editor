import { uiScale } from '../utils/pixel-scale.ts'
import type { Extent } from '../utils/play-camera.ts'
import { SKIN_ICON_SIZE } from './skin-sheet.ts'
import { placeUi, toUiRect, type UiRect, uiSafeArea } from './ui-anchor.ts'
import type { UiInset } from './ui-inset.ts'

/**
 * Where the on-screen controls of a run sit. Pure: a surface goes in,
 * rectangles come out.
 *
 * Sizes are for thumbs, so they are given in CSS pixels, whatever the UI
 * scale, and rounded up to whole UI pixels.
 */

/** What a button does; its icon on the skin sheet has the same name. */
export type TouchVerb = 'attack' | 'action'

/** Every button there is: the verbs of the game systems, and pause, which any run has. */
export type TouchButton = TouchVerb | 'pause'

/** A button a game system puts on screen while it is on. */
export interface TouchButtonSpec {
  readonly verb: TouchVerb
  /** The lowest of all enabled systems is the button the thumb rests on. */
  readonly order: number
}

export type TouchHand = 'right' | 'left'

/** Smallest side of anything a thumb has to hit. */
export const TOUCH_MIN_TARGET = 48
/** In sheet pixels, the least a button needs to show its icon inside its border. A mouse hits that. */
const ICON_BUTTON_SIZE = SKIN_ICON_SIZE + 4
/** The button the thumb rests on, and the one up and inwards from it. */
export const TOUCH_BUTTON_SIZES = [64, 56] as const
export const TOUCH_SIDE_MARGIN = 24
export const TOUCH_BOTTOM_MARGIN = 32
export const TOUCH_BUTTON_GAP = 12
/** Between the pause button and the edges of its corner, or what the host has in it. */
const TOUCH_PAUSE_MARGIN = 8
/**
 * The part of the safe area, from its lower corner, where a thumb summons the
 * stick. A fraction, because the reach of a thumb grows with the device.
 */
const STICK_REGION = { width: 0.55, height: 0.45 } as const

export interface TouchLayoutRequest {
  /** The drawing surface in device pixels. */
  readonly viewport: Extent
  /** What the host or the device covers at each edge, in device pixels. */
  readonly inset?: Partial<UiInset>
  /** What the host draws over, in CSS pixels. The buttons go above whatever is in their corner. */
  readonly covered?: readonly UiRect[]
  /** The game's picture where it does not fill the surface, in device pixels. */
  readonly picture?: UiRect | null
  /** Device pixels per CSS pixel. */
  readonly ratio: number
  /** The verb used most first; there is room for two. */
  readonly verbs: readonly TouchVerb[]
  /** The hand on the buttons; the stick is under the other one. */
  readonly handed?: TouchHand
  /** The player's controls are taken: there is nothing to press but pause. */
  readonly locked?: boolean
  /** Nobody has touched the screen: there is the pause button alone, in its smaller size. */
  readonly mouse?: boolean
}

export interface TouchButtonRect extends UiRect {
  readonly verb: TouchVerb
}

/** Rectangles in CSS pixels, what pointer events and screen elements are measured in. */
export interface TouchLayout {
  /** Where a thumb summons the stick. */
  readonly stick: UiRect | null
  readonly buttons: readonly TouchButtonRect[]
  /**
   * The pause button: top right, whichever hand steers, and there while the controls
   * are taken. `null` in the run of another device, which nobody can pause from here.
   */
  readonly pause: UiRect | null
  /** Device pixels per sheet pixel of everything drawn here, so a big button is as coarse as its icon. */
  readonly scale: number
  /** Device pixels per CSS pixel. */
  readonly ratio: number
}

export function touchLayout(request: TouchLayoutRequest): TouchLayout & { readonly pause: UiRect } {
  const { viewport, picture, ratio, verbs, handed = 'right', mouse = false } = request
  const locked = mouse || request.locked
  const k = uiScale(viewport)
  const area = uiSafeArea(viewport, k, request.inset)
  const { safe, originX, originY } = area
  const ui = (css: number) => Math.ceil((css * ratio) / k)
  /** Everything is laid out for the right hand; this swaps the sides for the left one. */
  const sided = (rect: UiRect): number => (handed === 'left' ? 2 * safe.x + safe.width - rect.x - rect.width : rect.x)
  const mirrored = (rect: UiRect): UiRect => ({ ...rect, x: sided(rect) })
  const toCss = (rect: UiRect): UiRect => ({
    x: (originX + rect.x * k) / ratio,
    y: (originY + rect.y * k) / ratio,
    width: (rect.width * k) / ratio,
    height: (rect.height * k) / ratio,
  })

  // A button of the resting size is twice as wide as its icon.
  const grain = Math.max(1, Math.round(ui(TOUCH_BUTTON_SIZES[0]) / (2 * SKIN_ICON_SIZE)))
  // Diagonally apart, corner to corner, so the thumb rolls from one to the other.
  const step = Math.ceil(ui(TOUCH_BUTTON_GAP) / Math.SQRT2)
  const sizes = TOUCH_BUTTON_SIZES.slice(0, locked ? 0 : verbs.length).map((css) => Math.ceil(ui(css) / grain) * grain)
  const areas = (request.covered ?? []).map((css) => toUiRect(css, area, k, ratio))
  const covered = areas.map(mirrored)
  let lift = 0
  let placed = arrange()
  // Each pass clears at least one more covered area, or was the last.
  for (const _ of covered) {
    const inTheWay = covered.filter((rect) => placed.some((button) => reachesUnder(rect, button)))
    const next = Math.max(lift, ...inTheWay.map((rect) => safe.y + safe.height - rect.y))
    if (next === lift) break
    lift = next
    placed = arrange()
  }
  const buttons = placed.map((rect, i) => ({ ...toCss(mirrored(rect)), verb: verbs[i] }))
  return { stick: locked ? null : stickRegion(), buttons, pause: pauseButton(), scale: grain * k, ratio }

  function pauseButton(): UiRect {
    const size = Math.max(ICON_BUTTON_SIZE, mouse ? 0 : Math.ceil(ui(TOUCH_MIN_TARGET) / grain)) * grain
    const margin = ui(TOUCH_PAUSE_MARGIN)
    const reserved = areas.map(({ x, y, width, height }) => ({
      x: x - margin,
      y: y - margin,
      width: width + 2 * margin,
      height: height + 2 * margin,
    }))
    const at = placeUi('top-right', { width: size, height: size }, { x: margin, y: margin }, safe, reserved)
    if (!picture) return toCss(at)
    // Pushed down into a low picture it would lie on the text; there is room below the picture then.
    const half = (picture.y + picture.height / 2 - originY) / k
    const y = Math.ceil((picture.y + picture.height - originY) / k) + margin
    const floor = Math.min(safe.y + safe.height, ...placed.map((button) => button.y))
    return toCss(at.y + size > half && at.y < y && y + size <= floor ? { ...at, y } : at)
  }

  /** The buttons over a bottom edge that is `lift` higher in their corner. */
  function arrange(): UiRect[] {
    const rects: UiRect[] = []
    let fromSide = ui(TOUCH_SIDE_MARGIN)
    let fromBottom = ui(TOUCH_BOTTOM_MARGIN) + lift
    for (const size of sizes) {
      rects.push(placeUi('bottom-right', { width: size, height: size }, { x: fromSide, y: fromBottom }, safe, rects))
      fromSide += size + step
      fromBottom += size + step
    }
    return rects
  }

  function stickRegion(): UiRect | null {
    const height = Math.ceil(safe.height * STICK_REGION.height)
    const reach = Math.floor(safe.width * STICK_REGION.width)
    const width = Math.min(reach, ...placed.map((button) => button.x - ui(TOUCH_BUTTON_GAP) - safe.x))
    if (width <= 0 || height <= 0) return null
    return toCss(mirrored({ x: safe.x, y: safe.y + safe.height - height, width, height }))
  }
}

/** Whether `rect` lies on `button` or below it. */
function reachesUnder(rect: UiRect, button: UiRect): boolean {
  return rect.x < button.x + button.width && button.x < rect.x + rect.width && rect.y + rect.height > button.y
}

/** Whether the point (x, y) is on `rect`. */
export function onRect(rect: UiRect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height
}

/** The control under a point in CSS pixels. */
export function touchControlAt(layout: TouchLayout, x: number, y: number): TouchButton | 'stick' | null {
  if (layout.pause && onRect(layout.pause, x, y)) return 'pause'
  const button = layout.buttons.find((rect) => onRect(rect, x, y))
  if (button) return button.verb
  return layout.stick && onRect(layout.stick, x, y) ? 'stick' : null
}
