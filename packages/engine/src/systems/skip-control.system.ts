import {
  type EventEmitter,
  type Query,
  type Scene,
  ScreenElement,
  System,
  SystemType,
  vec,
  type World,
} from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SkipOfferComponent } from '../components/skip-offer.component.ts'
import { AskGraphic } from '../services/ask-graphic.ts'
import { pixelAdvance as advance, loadPixelFont, pixelFontReady } from '../services/pixel-font.ts'
import { sceneDialogueGeometry, scenePixelRatio } from '../services/scene-ui.ts'
import { hitSkip, SKIP_LABEL, type SkipLayout, skipLayout } from '../services/skip-layout.ts'
import { SKIP_OFFER_DELAY_MS } from '../services/skip-offer.ts'
import { rasterSkip } from '../services/skip-raster.ts'
import { getUiInset } from '../services/ui-inset.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The control on screen, and the surface it was laid out for. */
interface ControlResource {
  readonly element: ScreenElement
  layout: SkipLayout
  readonly drawnFor: { width: number; height: number; ratio: number; bottom: number }
}

const resources = new WeakMap<Scene, ControlResource>()

/**
 * The Skip control of a running scene: a button in the game canvas, like
 * the text box, so a browser export has it too.
 *
 * On screen while a blocking run has gone on for
 * {@link SKIP_OFFER_DELAY_MS} and passing over the rest would save the
 * player time. A tap on it or `InputSourceComponent.skipHeld` (Escape)
 * asks with `SKIP_REQUESTED`; what a skip then does is the business of
 * `EventActionSystem` alone. It appears and goes without a fade, so there
 * is nothing to leave out for somebody who wants no motion.
 *
 * Drawn once when it appears and again only when the surface changes.
 */
export class SkipControlSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private runs: Query<typeof ActionRunComponent> | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
  ) {
    super()
  }

  /** Switch the language of the label; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
    // Drawn anew in the other language by the next update.
    if (this.scene) this.close(this.scene)
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.runs = world.queryManager.createQuery([ActionRunComponent])
    void loadPixelFont()
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) this.close(scene)
      }),
      // Whoever asked, there is nothing to ask for any more: gone with the tap, not a frame later.
      this.events.on(EngineEvent.SKIP_REQUESTED, () => this.close(scene)),
      this.events.on(EngineEvent.POINTER_TAP, ({ screenPos }) => {
        const control = resources.get(scene)
        const ratio = scenePixelRatio(scene)
        if (control && hitSkip(control.layout, screenPos.x * ratio, screenPos.y * ratio)) this.ask()
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) this.close(this.scene)
  }

  public onUpdate(): void {
    const scene = this.scene
    if (!scene) return
    const offer = SessionState.get(scene, SkipOfferComponent)
    if (!this.wanted(scene)) {
      if (offer) this.close(scene)
      return
    }
    if (!offer) {
      this.open(scene)
      return
    }
    this.fit(scene)
    const held = SessionState.get(scene, InputSourceComponent)?.skipHeld ?? false
    const pressed = held && !offer.skipWasHeld
    offer.skipWasHeld = held
    if (pressed) this.ask()
  }

  private ask(): void {
    this.events.emit(EngineEvent.SKIP_REQUESTED, {})
  }

  private wanted(scene: Scene): boolean {
    for (const entity of this.runs?.entities ?? []) {
      const run = entity.get(ActionRunComponent)
      if (!run?.blocking) continue
      if (run.skipping || run.leaving || run.elapsedMs < SKIP_OFFER_DELAY_MS) return false
      if (run.worthSkipping) return true
      // The page on screen goes with one press, the pages behind it are worth a skip.
      const box = SessionState.get(scene, DialogueStateComponent)
      return box !== null && !box.hold && box.page < box.pages.length - 1
    }
    return false
  }

  private open(scene: Scene): void {
    if (!pixelFontReady()) return
    const layout = this.measure(scene)
    if (!layout) return
    const element = new ScreenElement({ name: 'skip-control', x: 0, y: 0, z: 1001, anchor: vec(0, 0) })
    scene.add(element)
    const control = { element, layout, drawnFor: { width: 0, height: 0, ratio: 0, bottom: 0 } }
    resources.set(scene, control)
    this.draw(scene, control)
    SessionState.set(scene, new SkipOfferComponent())
  }

  private close(scene: Scene): void {
    resources.get(scene)?.element.kill()
    resources.delete(scene)
    SessionState.unset(scene, SkipOfferComponent)
  }

  /** Lay the control out again when the surface is not the one it was drawn for. */
  private fit(scene: Scene): void {
    const control = resources.get(scene)
    if (!control) return
    const { width, height } = scene.engine.screen.resolution
    const { drawnFor } = control
    if (
      width === drawnFor.width &&
      height === drawnFor.height &&
      scenePixelRatio(scene) === drawnFor.ratio &&
      getUiInset(scene.engine).bottom === drawnFor.bottom
    ) {
      return
    }
    const layout = this.measure(scene)
    if (!layout) return
    control.layout = layout
    this.draw(scene, control)
  }

  private measure(scene: Scene): SkipLayout | null {
    const geometry = sceneDialogueGeometry(scene)
    if (!geometry) return null
    const fallback = effectiveLanguages(this.languages).default
    const label = resolveText(SKIP_LABEL, this.locale ?? fallback, fallback)
    return skipLayout(geometry, label, scenePixelRatio(scene), advance)
  }

  private draw(scene: Scene, control: ControlResource): void {
    const { element, layout, drawnFor } = control
    const { width, height } = layout
    const ratio = scenePixelRatio(scene)
    const image = rasterSkip(layout)
    const row = { idle: image, highlighted: image, y: 0, width, height }
    element.graphics.use(new AskGraphic({ rows: [row], highlight: 0, width, height, ratio }))
    element.pos = vec(layout.x / ratio, layout.y / ratio)
    drawnFor.width = scene.engine.screen.resolution.width
    drawnFor.height = scene.engine.screen.resolution.height
    drawnFor.ratio = ratio
    drawnFor.bottom = getUiInset(scene.engine).bottom
  }
}
