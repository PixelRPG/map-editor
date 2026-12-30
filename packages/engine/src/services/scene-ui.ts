import type { Scene } from 'excalibur'
import { TalkPlaceComponent } from '../components/talk-place.component.ts'
import { deviceViewport, type UiViewport, uiScale } from '../utils/pixel-scale.ts'
import { SessionState } from '../utils/session-state.ts'
import { getCoveredAreas } from './covered-areas.ts'
import { DEFAULT_TALK_PLACE, type DialogueGeometry, dialogueGeometry, type TalkPlace } from './dialogue-layout.ts'
import { enginePicture, enginePixelRatio, type GamePicture } from './game-picture.ts'
import { readableSurface } from './large-letters.ts'
import { toUiRect, type UiRect, uiSafeArea } from './ui-anchor.ts'
import { EMPTY_UI_INSET, getHostInset, type UiInset } from './ui-inset.ts'

/** Device pixels per logical pixel of the surface `scene` is drawn on; 1 where nobody says. */
export function scenePixelRatio(scene: Scene): number {
  return enginePixelRatio(scene.engine)
}

/** The picture a run of the open project shows, or `null` when it fills the whole surface. */
export function scenePicture(scene: Scene): GamePicture | null {
  return scene.engine ? enginePicture(scene.engine, getHostInset(scene.engine)) : null
}

/** Something to lay out on, and what to keep off at its edges, both in device pixels. */
export interface SceneSurface {
  readonly viewport: UiViewport
  readonly inset: UiInset
  /** Device pixels per CSS pixel. */
  readonly ratio: number
}

/** The part of a surface where nothing of the device covers the picture, in device pixels. */
export function clearGround({ viewport, inset }: SceneSurface): UiRect {
  return {
    x: (viewport.x ?? 0) + inset.left,
    y: (viewport.y ?? 0) + inset.top,
    width: viewport.width - inset.left - inset.right,
    height: viewport.height - inset.top - inset.bottom,
  }
}

/**
 * Where the in-game UI of `scene` goes: the fixed picture, or the whole
 * surface; `null` before there is one. Everything drawn on the screen asks
 * here, so nothing else has to know that a picture may be smaller.
 */
export function sceneSurface(scene: Scene): SceneSurface | null {
  const device = deviceSurface(scene)
  const picture = device && scenePicture(scene)
  return picture
    ? { viewport: readableSurface(scene.engine, picture.ui), inset: EMPTY_UI_INSET, ratio: device.ratio }
    : device
}

/** The whole drawing surface, border included: for what belongs to the device and not to the game's picture. */
export function deviceSurface(scene: Scene): SceneSurface | null {
  const screen = scene.engine?.screen
  if (!screen) return null
  const ratio = scenePixelRatio(scene)
  const viewport = deviceViewport(screen.resolution, ratio)
  if (!(viewport.width > 0) || !(viewport.height > 0)) return null
  const { top, right, bottom, left } = getHostInset(scene.engine)
  const inset = { top: top * ratio, right: right * ratio, bottom: bottom * ratio, left: left * ratio }
  return { viewport: readableSurface(scene.engine, viewport), inset, ratio }
}

/** Where the text box goes on the surface as it is now, at `place` or where the talk is; `null` before there is one. */
export function sceneDialogueGeometry(scene: Scene, place = talkPlace(scene)): DialogueGeometry | null {
  const surface = sceneSurface(scene)
  // Only a box at the top meets the hearts and the host's buttons.
  const reserved = place.edge === 'top' ? reservedUi(scene) : []
  return surface && dialogueGeometry(surface.viewport, surface.inset, place, reserved, surface.ratio)
}

function talkPlace(scene: Scene): TalkPlace {
  return SessionState.get(scene, TalkPlaceComponent)?.place ?? DEFAULT_TALK_PLACE
}

/** Whether two layouts put the box, and what stacks on it, in the same place at the same size. */
export function sameDialogueGeometry(a: DialogueGeometry, b: DialogueGeometry | null): boolean {
  return (
    !!b &&
    a.k === b.k &&
    a.boxWidth === b.boxWidth &&
    a.boxHeight === b.boxHeight &&
    a.originX === b.originX &&
    a.originY === b.originY &&
    a.safeTop === b.safeTop &&
    a.safeBottom === b.safeBottom &&
    a.rowsX === b.rowsX &&
    a.rowsWidth === b.rowsWidth &&
    a.rowsLow === b.rowsLow &&
    a.rowsLeast === b.rowsLeast &&
    a.rowsBelow === b.rowsBelow
  )
}

const NOTHING: readonly UiRect[] = []
const occupied = new WeakMap<Scene, readonly UiRect[]>()

/** The ground of the HUD slots, in UI pixels. */
export function occupiedUi(scene: Scene): readonly UiRect[] {
  return occupied.get(scene) ?? NOTHING
}

/** Say what {@link occupiedUi} is from now on. */
export function setOccupiedUi(scene: Scene, rects: readonly UiRect[]): void {
  occupied.set(scene, rects)
}

/** {@link occupiedUi} in device pixels, for what is laid out in those. */
export function occupiedPixels(scene: Scene): readonly UiRect[] {
  const rects = occupiedUi(scene)
  const surface = rects.length > 0 && sceneSurface(scene)
  if (!surface) return NOTHING
  const k = uiScale(surface.viewport)
  const { originX, originY } = uiSafeArea(surface.viewport, k, surface.inset)
  return rects.map(({ x, y, width, height }) => ({
    x: originX + x * k,
    y: originY + y * k,
    width: width * k,
    height: height * k,
  }))
}

/** Between the slots and what they keep off, in UI pixels. */
const GAP = 2
const withGap = ({ x, y, width, height }: UiRect): UiRect => ({
  x: x - GAP,
  y: y - GAP,
  width: width + 2 * GAP,
  height: height + 2 * GAP,
})

/** The host's `setCoveredAreas` in UI pixels, with a gap around each. What a thing that claims its place keeps off. */
export function coveredUi(scene: Scene): readonly UiRect[] {
  const areas = getCoveredAreas(scene.engine)
  const surface = areas.length > 0 && sceneSurface(scene)
  if (!surface) return NOTHING
  const { viewport, inset, ratio } = surface
  const k = uiScale(viewport)
  const area = uiSafeArea(viewport, k, inset)
  return areas.map((rect) => withGap(toUiRect(rect, area, k, ratio)))
}

const NO_CLAIMS: ReadonlyMap<string, UiRect> = new Map()
const claims = new WeakMap<Scene, ReadonlyMap<string, UiRect>>()

/**
 * Take `rect` (UI pixels, as `placeUi` gives it) for something the engine draws over a run
 * and that is no HUD slot. The slots make room in the next frame, until the same `owner`
 * claims another place or `null`. Place it off {@link coveredUi}, not off
 * {@link reservedUi}: the slots go around it, not it around them.
 */
export function claimUi(scene: Scene, owner: string, rect: UiRect | null): void {
  const next = new Map(claims.get(scene))
  if (rect) next.set(owner, withGap(rect))
  else if (!next.delete(owner)) return
  claims.set(scene, next)
}

/** The places of {@link claimUi} with a gap around each, the same object until one changes. */
export function claimedUi(scene: Scene): ReadonlyMap<string, UiRect> {
  return claims.get(scene) ?? NO_CLAIMS
}

/**
 * Everything taken now, in UI pixels: what the host covers, what is claimed and the HUD
 * slots. For what comes and goes and may hang anywhere, such as a caption.
 */
export function reservedUi(scene: Scene): readonly UiRect[] {
  return [...coveredUi(scene), ...claimedUi(scene).values(), ...occupiedUi(scene)]
}
