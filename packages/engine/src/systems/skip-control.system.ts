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
import { LedSkipComponent } from '../components/led-skip.component.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { SkipOfferComponent } from '../components/skip-offer.component.ts'
import { AskGraphic } from '../services/ask-graphic.ts'
import type { DialogueGeometry } from '../services/dialogue-layout.ts'
import { looksOn } from '../services/looks-on.ts'
import { isMenuOverRun } from '../services/menu-state.ts'
import { pixelAdvance as advance, loadPixelFont, pixelFontReady } from '../services/pixel-font.ts'
import { type DrawnSkin, sceneSkin } from '../services/scene-skin.ts'
import { sameDialogueGeometry, sceneDialogueGeometry, scenePixelRatio } from '../services/scene-ui.ts'
import { hitSkip, SKIP_LABEL, type SkipLayout, skipLayout } from '../services/skip-layout.ts'
import { skippableRun } from '../services/skip-offer.ts'
import { rasterSkip } from '../services/skip-raster.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { whenRunIsOver } from '../services/run-over.ts'
import { isTurnHere } from '../services/whose-turn.ts'

/** The control on screen, and what it was laid out and drawn for. */
interface ControlResource {
  readonly element: ScreenElement
  layout: SkipLayout
  drawnFor: { geometry: DialogueGeometry; ratio: number; skin: DrawnSkin } | null
}

const resources = new WeakMap<Scene, ControlResource>()

/**
 * The Skip control of a running scene: a button in the game canvas, like
 * the text box, so a browser export has it too.
 *
 * On screen while a blocking run has gone on for
 * `SKIP_OFFER_DELAY_MS`, passing over the rest would save the
 * player time and it is up to somebody at this device ({@link isTurnHere}). A tap on it or `MenuIntentComponent.skipHeld` (Escape)
 * asks with `SKIP_REQUESTED`; what a skip then does is the business of
 * `EventActionSystem` alone, on the device that leads the run. It appears and goes without a fade, so there
 * is nothing to leave out for somebody who wants no motion.
 *
 * Drawn once when it appears and again only when the surface or the skin changes.
 */
export class SkipControlSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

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
      whenRunIsOver(scene, () => this.close(scene)),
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
    this.refit()
    const held = (!isMenuOverRun(scene) && SessionState.get(scene, MenuIntentComponent)?.skipHeld) || false
    const pressed = held && !offer.skipWasHeld
    offer.skipWasHeld = held
    if (pressed) this.ask()
  }

  private ask(): void {
    this.events.emit(EngineEvent.SKIP_REQUESTED, {})
  }

  private wanted(scene: Scene): boolean {
    const isWorth = looksOn(scene)
      ? SessionState.get(scene, LedSkipComponent)?.isWorth
      : skippableRun(this.runs?.entities ?? [])?.worthSkipping
    // The scene of somebody at another device is theirs to skip.
    if (isWorth === undefined || !isTurnHere(scene)) return false
    if (isWorth) return true
    // The page on screen goes with one press, the pages behind it are worth a skip.
    const box = SessionState.get(scene, DialogueStateComponent)
    return box !== null && !box.hold && box.page < box.pages.length - 1
  }

  private open(scene: Scene): void {
    if (!pixelFontReady()) return
    const geometry = sceneDialogueGeometry(scene)
    if (!geometry) return
    const element = new ScreenElement({ name: 'skip-control', x: 0, y: 0, z: 1001, anchor: vec(0, 0) })
    scene.add(element)
    const control: ControlResource = { element, layout: this.measure(scene, geometry), drawnFor: null }
    resources.set(scene, control)
    this.draw(scene, control, geometry)
    SessionState.set(scene, new SkipOfferComponent())
  }

  private close(scene: Scene): void {
    resources.get(scene)?.element.kill()
    resources.delete(scene)
    SessionState.unset(scene, SkipOfferComponent)
  }

  /** Lay the control out again when the box it sits on has moved, the display scale or the skin changed. */
  public refit(): void {
    const scene = this.scene
    if (!scene) return
    const control = resources.get(scene)
    const geometry = sceneDialogueGeometry(scene)
    if (!control || !geometry) return
    const drawn = control.drawnFor
    if (
      drawn &&
      drawn.skin === sceneSkin(scene) &&
      drawn.ratio === scenePixelRatio(scene) &&
      sameDialogueGeometry(drawn.geometry, geometry)
    ) {
      return
    }
    control.layout = this.measure(scene, geometry)
    this.draw(scene, control, geometry)
  }

  private measure(scene: Scene, geometry: DialogueGeometry): SkipLayout {
    const fallback = effectiveLanguages(this.languages).default
    const label = resolveText(SKIP_LABEL, this.locale ?? fallback, fallback)
    return skipLayout(geometry, label, scenePixelRatio(scene), advance)
  }

  private draw(scene: Scene, control: ControlResource, geometry: DialogueGeometry): void {
    const { element, layout } = control
    const { width, height } = layout
    const ratio = scenePixelRatio(scene)
    const image = rasterSkip(sceneSkin(scene), layout)
    const row = { idle: image, highlighted: image, y: 0, width, height }
    element.graphics.use(new AskGraphic({ rows: [row], highlight: 0, width, height, ratio }))
    element.pos = vec(layout.x / ratio, layout.y / ratio)
    control.drawnFor = { geometry, ratio, skin: sceneSkin(scene) }
  }
}
