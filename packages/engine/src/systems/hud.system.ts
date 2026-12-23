import {
  type ExcaliburGraphicsContext,
  Graphic,
  type Scene,
  ScreenElement,
  System,
  SystemPriority,
  SystemType,
  vec,
  type World,
} from 'excalibur'
import { type HudSlotValue, HudStateComponent } from '../components/hud-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { HudAnchor, HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import { getCoveredAreas } from '../services/covered-areas.ts'
import { chosenHudSlots } from '../services/hud-choices.ts'
import { type HudPicture, rasterHudSlot } from '../services/hud-raster.ts'
import { loadPixelFont, pixelFontReady } from '../services/pixel-font.ts'
import { type DrawnSkin, sceneSkin } from '../services/scene-skin.ts'
import { sceneTouchLayout } from '../services/scene-touch.ts'
import { claimedUi, coveredUi, scenePixelRatio, sceneSurface, setOccupiedUi } from '../services/scene-ui.ts'
import {
  overlaps,
  placeUi,
  toUiRect,
  type UiOffset,
  type UiRect,
  type UiSafeArea,
  uiSafeArea,
} from '../services/ui-anchor.ts'
import { getUiInset, type UiInset } from '../services/ui-inset.ts'
import type { UiHud } from '../types/data/ProjectUi.ts'
import { uiScale } from '../utils/pixel-scale.ts'
import type { Extent } from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'

/** Distance to the edge of the safe area and between two slots, in UI pixels. */
const MARGIN = 8
const GAP = 2
/** One row of pips with its plate, and the narrowest row worth squeezing in beside something. */
const PIP_ROW = 24
const PIP_ROOM = 88
/** Drawn values kept, because a prompt shows the same few words again and again. */
const MAX_PICTURES = 16

/** Everything but the values that a drawn slot depends on. */
interface HudScreen {
  readonly width: number
  readonly height: number
  readonly ratio: number
  readonly inset: UiInset
  readonly skin: DrawnSkin
  readonly font: boolean
  /** The on-screen buttons a slot keeps off, in CSS pixels. */
  readonly buttons: readonly UiRect[]
  /** What the host covers and what the engine draws beside the slots. */
  readonly covered: readonly UiRect[]
  readonly claimed: ReadonlyMap<string, UiRect>
}

/** A value drawn once, with the graphic that holds its texture. */
interface DrawnValue {
  readonly picture: HudPicture
  readonly graphic: HudGraphic
}

interface DrawnSlot {
  readonly element: ScreenElement
  readonly picture: HudPicture
}

interface HudResource {
  screen: HudScreen
  /** What the project says about the slots, and the slots that leaves. A new object is a new say. */
  choices: UiHud | undefined
  shown: readonly HudSlotSpec[]
  readonly slots: Map<string, DrawnSlot>
  /** By slot and value, for this screen. */
  readonly pictures: Map<string, DrawnValue>
}

const NO_BUTTONS: readonly UiRect[] = []

const resources = new WeakMap<Scene, HudResource>()

/** One pre-drawn picture, one device pixel to one device pixel. */
class HudGraphic extends Graphic {
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ratio: number,
  ) {
    super({ width: canvas.width / ratio, height: canvas.height / ratio })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const { width, height } = this.canvas
    ctx.drawImage(this.canvas, 0, 0, width, height, x, y, width / this.ratio, height / this.ratio)
  }

  clone(): HudGraphic {
    return new HudGraphic(this.canvas, this.ratio)
  }
}

/**
 * Draws the HUD slots the enabled game systems declare, in the game canvas so
 * that a browser export has them too. It knows the kinds of slots and nothing
 * about what a value means.
 *
 * A slot is drawn when its owner wrote a value not drawn lately, all of them when the
 * screen, its safe area, the skin, the font, what is covered or claimed or the project's `ui.hud` changed,
 * and otherwise a frame only compares. On screen during a run only.
 */
export class HudSystem extends System {
  /** After every system that may write a slot, so a hit shows in the frame it lands. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update

  private scene: Scene | null = null

  /** `choices` is the project's `ui.hud` as it is now, so an edit during a run shows in the next frame. */
  constructor(
    private readonly slots: readonly HudSlotSpec[] = [],
    private readonly choices: () => UiHud | undefined = () => undefined,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    void loadPixelFont()
  }

  public dispose(): void {
    if (this.scene) clear(this.scene)
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene) return
    if (!SessionState.get(scene, RuntimeModeComponent)) {
      clear(scene)
      return
    }
    const state = SessionState.get(scene, HudStateComponent)
    if (!state) return
    const hud = resources.get(scene)
    const settled = hud !== undefined && hud.choices === this.choices() && sameScreen(scene, hud.screen)
    if (settled && state.dirty.size === 0) return
    if (settled && !hud.shown.some(({ id }) => state.dirty.has(id))) {
      // Only slots nobody sees were written.
      state.dirty.clear()
      return
    }
    this.draw(scene, state, hud, settled)
  }

  private draw(scene: Scene, state: HudStateComponent, before: HudResource | undefined, settled: boolean): void {
    const surface = sceneSurface(scene)
    if (!surface) return
    const { viewport, inset, ratio } = surface
    const k = uiScale(viewport)
    const area = uiSafeArea(viewport, k, inset)
    const hud = settled && before ? before : this.arrange(scene, before)

    const fixed = [...coveredUi(scene), ...claimedUi(scene).values()]
    const taken = [...fixed, ...hud.screen.buttons.map((button) => buttonColumn(button, area, k, ratio))]

    for (const slot of hud.shown) {
      if (settled && !state.dirty.has(slot.id)) continue
      const value = state.values.get(slot.id)
      const room = slot.kind === 'pips' ? pipRoom(slot.anchor, area.safe, taken) : area.safe.width - 2 * MARGIN
      if (value === undefined) {
        show(scene, hud, slot.id, null)
        continue
      }
      const draw = () => rasterHudSlot(scene, slot, value, k, room)
      show(scene, hud, slot.id, drawnOnce(hud, pictureKey(slot.id, value), draw, ratio))
    }
    state.dirty.clear()

    const depth = new Map<HudAnchor, number>()
    // A stack counts as one block, so nothing squeezes in beside its shorter slots.
    const blocks = new Map<HudAnchor, UiRect>()
    for (const { id, anchor } of hud.shown) {
      const drawn = hud.slots.get(id)
      if (!drawn) continue
      const x = anchor === 'top' || anchor === 'bottom' ? 0 : MARGIN
      const y = clearOf(fixed, anchor, drawn.picture, { x, y: depth.get(anchor) ?? MARGIN }, area.safe)
      const at = placeUi(anchor, drawn.picture, { x, y }, area.safe, taken)
      drawn.element.pos = vec((area.originX + at.x * k) / ratio, (area.originY + at.y * k) / ratio)
      taken.push(at)
      blocks.set(anchor, around(blocks.get(anchor) ?? at, at))
      depth.set(anchor, y + drawn.picture.height + GAP)
    }
    setOccupiedUi(scene, [...blocks.values()])
  }

  /** Take the screen and the project's say as they are now; slots that went away go off the screen. */
  private arrange(scene: Scene, before: HudResource | undefined): HudResource {
    const choices = this.choices()
    const shown = chosenHudSlots(this.slots, choices)
    const hud: HudResource = {
      screen: screenOf(scene, before?.screen),
      choices,
      shown,
      slots: before?.slots ?? new Map(),
      pictures: new Map(),
    }
    for (const [id, { element }] of hud.slots) {
      if (shown.some((slot) => slot.id === id)) continue
      element.kill()
      hud.slots.delete(id)
    }
    resources.set(scene, hud)
    return hud
  }
}

function pictureKey(id: string, value: HudSlotValue): string {
  return typeof value === 'object' ? `${id}|${value.filled}/${value.total}` : `${id}|${value}`
}

function drawnOnce(hud: HudResource, key: string, draw: () => HudPicture | null, ratio: number): DrawnValue | null {
  const kept = hud.pictures.get(key)
  if (kept) return kept
  const picture = draw()
  if (!picture) return null
  const drawn = { picture, graphic: new HudGraphic(picture.canvas, ratio) }
  if (hud.pictures.size >= MAX_PICTURES) hud.pictures.delete(hud.pictures.keys().next().value as string)
  hud.pictures.set(key, drawn)
  return drawn
}

function show(scene: Scene, hud: HudResource, id: string, value: DrawnValue | null): void {
  const drawn = hud.slots.get(id)
  if (!value) {
    drawn?.element.kill()
    hud.slots.delete(id)
    return
  }
  const element = drawn?.element ?? new ScreenElement({ name: `hud-${id}`, x: 0, y: 0, z: 999, anchor: vec(0, 0) })
  element.graphics.use(value.graphic)
  if (!drawn) scene.add(element)
  hud.slots.set(id, { element, picture: value.picture })
}

function around(a: UiRect, b: UiRect): UiRect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

function clear(scene: Scene): void {
  const hud = resources.get(scene)
  if (!hud) return
  for (const { element } of hud.slots.values()) element.kill()
  resources.delete(scene)
  setOccupiedUi(scene, [])
}

/**
 * The on-screen buttons as they are now. While the controls are taken they are off
 * the screen for a moment only, so the slots stay where they were.
 */
function buttonsOf(scene: Scene, seen: readonly UiRect[]): readonly UiRect[] {
  const layout = sceneTouchLayout(scene)
  return layout?.buttons.length ? layout.buttons : seen
}

/** The ground of a button in UI pixels, down to the edge because a thumb rests there. */
function buttonColumn(button: UiRect, area: UiSafeArea, k: number, ratio: number): UiRect {
  const { x, y, width } = toUiRect(button, area, k, ratio)
  const { safe } = area
  return { x: x - GAP, y: y - GAP, width: width + 2 * GAP, height: safe.y + safe.height - y + GAP }
}

/**
 * How far from its edge a slot starts, past everything `fixed` in its way. It moves along
 * its stack first: a slot at the top right hangs under a toolbar there, not beside it.
 */
function clearOf(fixed: readonly UiRect[], anchor: HudAnchor, size: Extent, offset: UiOffset, safe: UiRect): number {
  let y = offset.y
  for (const _ of fixed) {
    const at = placeUi(anchor, size, { x: offset.x, y }, safe)
    const hit = fixed.find((rect) => overlaps(rect, at))
    if (!hit) break
    y = anchor.startsWith('top') ? hit.y + hit.height - safe.y : safe.y + safe.height - hit.y
  }
  return y
}

/**
 * How wide a row of pips may be. It keeps to its half of the screen, because the other
 * corner has slots too, and wraps earlier beside something in its way. Where that leaves
 * no row worth having, `placeUi` moves the slot instead.
 */
function pipRoom(anchor: HudAnchor, safe: UiRect, taken: readonly UiRect[]): number {
  const half = Math.floor(safe.width / 2) - MARGIN
  if (anchor === 'top' || anchor === 'bottom') return half
  const y = anchor.startsWith('top') ? safe.y + MARGIN : safe.y + safe.height - MARGIN - PIP_ROW
  const beside = taken
    .filter((rect) => rect.y < y + PIP_ROW && rect.y + rect.height > y)
    .map((rect) =>
      anchor.endsWith('left') ? rect.x - safe.x - MARGIN : safe.x + safe.width - MARGIN - rect.x - rect.width,
    )
    .filter((room) => room >= PIP_ROOM)
  return Math.min(half, ...beside)
}

function screenOf(scene: Scene, before?: HudScreen): HudScreen {
  const { width, height } = scene.engine.screen.resolution
  const ratio = scenePixelRatio(scene)
  return {
    width,
    height,
    ratio,
    inset: getUiInset(scene.engine),
    skin: sceneSkin(scene),
    font: pixelFontReady(),
    buttons: buttonsOf(scene, before?.buttons ?? NO_BUTTONS),
    covered: getCoveredAreas(scene.engine),
    claimed: claimedUi(scene),
  }
}

/** {@link screenOf} compared without building it: this runs every frame. */
function sameScreen(scene: Scene, seen: HudScreen): boolean {
  const { width, height } = scene.engine.screen.resolution
  return (
    seen.width === width &&
    seen.height === height &&
    seen.ratio === scenePixelRatio(scene) &&
    seen.inset === getUiInset(scene.engine) &&
    seen.skin === sceneSkin(scene) &&
    seen.font === pixelFontReady() &&
    seen.buttons === buttonsOf(scene, seen.buttons) &&
    seen.covered === getCoveredAreas(scene.engine) &&
    seen.claimed === claimedUi(scene)
  )
}
