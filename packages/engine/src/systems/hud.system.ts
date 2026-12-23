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
import { HudStateComponent } from '../components/hud-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { HudAnchor, HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import { type HudPicture, rasterHudSlot } from '../services/hud-raster.ts'
import { loadPixelFont, pixelFontReady } from '../services/pixel-font.ts'
import { type DrawnSkin, sceneSkin } from '../services/scene-skin.ts'
import { scenePixelRatio, sceneSurface } from '../services/scene-ui.ts'
import { placeUi, type UiRect, uiSafeArea } from '../services/ui-anchor.ts'
import { getUiInset, type UiInset } from '../services/ui-inset.ts'
import { uiScale } from '../utils/pixel-scale.ts'
import { SessionState } from '../utils/session-state.ts'

/** Distance to the edge of the safe area and between two slots, in UI pixels. */
const MARGIN = 8
const GAP = 2

/** Everything but the values that a drawn slot depends on. */
interface HudScreen {
  readonly width: number
  readonly height: number
  readonly ratio: number
  readonly inset: UiInset
  readonly skin: DrawnSkin
  readonly font: boolean
}

interface DrawnSlot {
  readonly element: ScreenElement
  readonly picture: HudPicture
}

interface HudResource {
  screen: HudScreen
  readonly slots: Map<string, DrawnSlot>
}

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
 * A slot is drawn when its owner wrote another value, all of them when the
 * screen, its safe area, the skin or the font changed, and otherwise a frame
 * only compares. On screen during a run only.
 */
export class HudSystem extends System {
  /** After every system that may write a slot, so a hit shows in the frame it lands. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update

  private scene: Scene | null = null
  private readonly slots: readonly HudSlotSpec[]

  constructor(slots: readonly HudSlotSpec[] = []) {
    super()
    this.slots = [...slots].sort((a, b) => a.order - b.order)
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
    const settled = hud !== undefined && sameScreen(scene, hud.screen)
    if (settled && state.dirty.size === 0) return
    this.draw(scene, state, hud, settled)
  }

  private draw(scene: Scene, state: HudStateComponent, before: HudResource | undefined, settled: boolean): void {
    const surface = sceneSurface(scene)
    if (!surface) return
    const { viewport, inset, ratio } = surface
    const k = uiScale(viewport)
    const area = uiSafeArea(viewport, k, inset)
    const hud = before ?? { screen: screenOf(scene), slots: new Map<string, DrawnSlot>() }
    if (!settled) hud.screen = screenOf(scene)
    resources.set(scene, hud)

    for (const slot of this.slots) {
      if (settled && !state.dirty.has(slot.id)) continue
      const value = state.values.get(slot.id)
      // Pips keep to their half of the screen: the other corner has slots too.
      const room = (slot.kind === 'pips' ? Math.floor(area.safe.width / 2) : area.safe.width - MARGIN) - MARGIN
      const picture = value === undefined ? null : rasterHudSlot(scene, slot, value, k, room)
      show(scene, hud, slot.id, picture, ratio)
    }
    state.dirty.clear()

    const taken: UiRect[] = []
    const depth = new Map<HudAnchor, number>()
    for (const { id, anchor } of this.slots) {
      const drawn = hud.slots.get(id)
      if (!drawn) continue
      const y = depth.get(anchor) ?? MARGIN
      const x = anchor === 'top' || anchor === 'bottom' ? 0 : MARGIN
      const at = placeUi(anchor, drawn.picture, { x, y }, area.safe, taken)
      drawn.element.pos = vec((area.originX + at.x * k) / ratio, (area.originY + at.y * k) / ratio)
      taken.push(at)
      depth.set(anchor, y + drawn.picture.height + GAP)
    }
  }
}

function show(scene: Scene, hud: HudResource, id: string, picture: HudPicture | null, ratio: number): void {
  const drawn = hud.slots.get(id)
  if (!picture) {
    drawn?.element.kill()
    hud.slots.delete(id)
    return
  }
  const element = drawn?.element ?? new ScreenElement({ name: `hud-${id}`, x: 0, y: 0, z: 999, anchor: vec(0, 0) })
  element.graphics.use(new HudGraphic(picture.canvas, ratio))
  if (!drawn) scene.add(element)
  hud.slots.set(id, { element, picture })
}

function clear(scene: Scene): void {
  const hud = resources.get(scene)
  if (!hud) return
  for (const { element } of hud.slots.values()) element.kill()
  resources.delete(scene)
}

function screenOf(scene: Scene): HudScreen {
  const { width, height } = scene.engine.screen.resolution
  const ratio = scenePixelRatio(scene)
  return { width, height, ratio, inset: getUiInset(scene.engine), skin: sceneSkin(scene), font: pixelFontReady() }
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
    seen.font === pixelFontReady()
  )
}
