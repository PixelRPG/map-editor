import { type PointerEvent, type Scene, ScreenElement, System, SystemType, vec, type World } from 'excalibur'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { PauseWindowComponent } from '../components/pause-window.component.ts'
import { type AskFrame, AskGraphic } from '../services/ask-graphic.ts'
import { getCoveredAreas } from '../services/covered-areas.ts'
import { PAUSE_CONTINUE, PAUSE_TITLE, type PauseLayout, pauseLayout } from '../services/pause-layout.ts'
import { rasterPauseButton, rasterPauseWindow } from '../services/pause-raster.ts'
import { loadPixelFont, pixelAdvance as advance, pixelFontReady } from '../services/pixel-font.ts'
import { resumeRun } from '../services/run-pause.ts'
import { type DrawnSkin, sceneSkin } from '../services/scene-skin.ts'
import { coveredUi, sceneSurface } from '../services/scene-ui.ts'
import { onRect } from '../services/touch-layout.ts'
import type { UiRect } from '../services/ui-anchor.ts'
import { getUiInset, type UiInset } from '../services/ui-inset.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** Over everything else a run draws. */
const Z = 1100

/** What is on screen, and what it was laid out and drawn for. */
interface WindowResource {
  readonly layout: PauseLayout
  readonly ratio: number
  readonly width: number
  readonly height: number
  readonly inset: UiInset
  readonly covered: readonly UiRect[]
  readonly skin: DrawnSkin
  readonly elements: readonly ScreenElement[]
  /** `highlight` 0 shows the button held down. */
  readonly button: AskFrame
}

const resources = new WeakMap<Scene, WindowResource>()

/**
 * The window of a paused run: "Paused" and one button. It is there while
 * `PausedComponent` is, whoever set it, and ends the pause with confirm,
 * cancel, or a press and release on the button.
 *
 * It hears the pointers itself: during a pause `PointerGestureSystem` makes no
 * tap of them, since a tap would reach the game. It appears and goes without
 * motion.
 */
export class PauseWindowSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null

  constructor(
    private readonly languages?: ProjectLanguages,
    private locale?: string,
  ) {
    super()
  }

  /** Switch the language of the words; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
    // Drawn anew in the other language by the next update.
    if (this.scene) erase(this.scene)
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    void loadPixelFont()
    const pointers = scene.engine.input.pointers
    this.subscriptions.add(
      SessionState.subscribe(scene, PausedComponent, (paused) => {
        if (paused) {
          SessionState.set(scene, new PauseWindowComponent())
          this.refit()
          return
        }
        SessionState.unset(scene, PauseWindowComponent)
        erase(scene)
      }),
      pointers.on('down', (event) => this.press(scene, event)),
      pointers.on('move', (event) => this.move(scene, event)),
      pointers.on('up', (event) => this.lift(scene, event)),
      pointers.on('cancel', ({ pointerId }) => {
        const window = SessionState.get(scene, PauseWindowComponent)
        if (window?.press?.pointerId === pointerId) window.press = null
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (!this.scene) return
    SessionState.unset(this.scene, PauseWindowComponent)
    erase(this.scene)
    this.scene = null
  }

  public onUpdate(): void {
    const scene = this.scene
    const window = scene && SessionState.get(scene, PauseWindowComponent)
    if (!scene || !window) return
    this.refit()
    const drawn = resources.get(scene)
    if (drawn) drawn.button.highlight = window.press?.on ? 0 : -1

    const input = SessionState.get(scene, InputSourceComponent)
    const confirm = input?.confirmHeld ?? false
    const cancel = input?.cancelHeld ?? false
    const pressed = (confirm && !window.confirmWasHeld) || (cancel && !window.cancelWasHeld)
    window.confirmWasHeld = confirm
    window.cancelWasHeld = cancel
    if (pressed) resumeRun(scene)
  }

  private press(scene: Scene, event: PointerEvent): void {
    const window = SessionState.get(scene, PauseWindowComponent)
    if (window && !window.press && onButton(scene, event)) window.press = { pointerId: event.pointerId, on: true }
  }

  private move(scene: Scene, event: PointerEvent): void {
    const press = SessionState.get(scene, PauseWindowComponent)?.press
    if (press?.pointerId === event.pointerId) press.on = onButton(scene, event)
  }

  private lift(scene: Scene, event: PointerEvent): void {
    const window = SessionState.get(scene, PauseWindowComponent)
    if (window?.press?.pointerId !== event.pointerId) return
    window.press = null
    if (onButton(scene, event)) resumeRun(scene)
  }

  /** Draw the window, or draw it again when the surface, what covers it or the skin is another one. */
  private refit(): void {
    const scene = this.scene
    if (!scene || !pixelFontReady()) return
    const { width, height } = scene.engine.screen.resolution
    const inset = getUiInset(scene.engine)
    const covered = getCoveredAreas(scene.engine)
    const skin = sceneSkin(scene)
    const last = resources.get(scene)
    const surface = sceneSurface(scene)
    if (!surface) return
    const { ratio } = surface
    if (
      last?.width === width &&
      last.height === height &&
      last.ratio === ratio &&
      last.inset === inset &&
      last.covered === covered &&
      last.skin === skin
    ) {
      return
    }
    erase(scene)
    const words = { title: this.word(PAUSE_TITLE), label: this.word(PAUSE_CONTINUE) }
    const layout = pauseLayout({ ...surface, reserved: coveredUi(scene) }, words, advance)
    const frame = rasterPauseWindow(skin, layout)
    const button = pictureOf(layout.button, rasterPauseButton(skin, layout, false), ratio)
    button.rows[0].highlighted = rasterPauseButton(skin, layout, true)
    const elements = [
      show(scene, 'pause-window', layout.window, pictureOf(layout.window, frame, ratio), Z),
      show(scene, 'pause-continue', layout.button, button, Z + 1),
    ]
    resources.set(scene, { layout, ratio, width, height, inset, covered, skin, elements, button })
  }

  private word(words: typeof PAUSE_TITLE | typeof PAUSE_CONTINUE): string {
    const fallback = effectiveLanguages(this.languages).default
    return resolveText(words, this.locale ?? fallback, fallback)
  }
}

function onButton(scene: Scene, { screenPos }: PointerEvent): boolean {
  const drawn = resources.get(scene)
  return !!drawn && onRect(drawn.layout.button, screenPos.x * drawn.ratio, screenPos.y * drawn.ratio)
}

function pictureOf({ width, height }: UiRect, image: HTMLCanvasElement | null, ratio: number): AskFrame {
  return { rows: [{ idle: image, highlighted: image, y: 0, width, height }], highlight: -1, width, height, ratio }
}

function show(scene: Scene, name: string, { x, y }: UiRect, frame: AskFrame, z: number): ScreenElement {
  const element = new ScreenElement({ name, pos: vec(x / frame.ratio, y / frame.ratio), z, anchor: vec(0, 0) })
  element.graphics.use(new AskGraphic(frame))
  scene.add(element)
  return element
}

function erase(scene: Scene): void {
  for (const element of resources.get(scene)?.elements ?? []) element.kill()
  resources.delete(scene)
}
