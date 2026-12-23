import { type EventEmitter, type Scene, ScreenElement, System, SystemType, vec, type World } from 'excalibur'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { type DialogueFrame, DialogueGraphic } from '../services/dialogue-graphic.ts'
import {
  DIALOGUE_PADDING_X,
  DIALOGUE_PADDING_Y,
  DIALOGUE_TAB_HEIGHT,
  type DialogueGeometry,
  revealWidths,
} from '../services/dialogue-layout.ts'
import { rasterFrame, rasterPage } from '../services/dialogue-raster.ts'
import { PIXEL_LINE_HEIGHT } from '../services/pixel-text.ts'
import {
  advanceReveal,
  confirmDialogue,
  type DialogueData,
  isPageRevealed,
  takeConfirm,
  samePlace,
  visibleChars,
} from '../services/dialogue-state.ts'
import { loadPixelFont, pixelAdvance as advance, pixelFontReady } from '../services/pixel-font.ts'
import { layoutText } from '../services/text-layout.ts'
import { SKIN_ICON_SIZE } from '../services/skin-sheet.ts'
import { type DrawnSkin, sceneSkin, skinWindow } from '../services/scene-skin.ts'
import { sameDialogueGeometry, sceneDialogueGeometry, scenePixelRatio } from '../services/scene-ui.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * What a scene's open box owns that is not data: the screen element and
 * the rasters. Held outside the component (which is data only) and
 * dropped with the scene.
 */
interface BoxResource {
  readonly element: ScreenElement
  readonly frame: DialogueFrame
  geometry: DialogueGeometry
  /** The skin the box is drawn in. */
  drawn: DrawnSkin
  pageRaster: Map<number, HTMLCanvasElement | null>
  speaker: string | null
  /** What the pages are wrapped from. */
  readonly text: string
}

const resources = new WeakMap<Scene, BoxResource>()

/**
 * The in-game text box for `show-text`. Opens on `SHOW_TEXT_REQUESTED`,
 * reveals the current page like a typewriter, and emits
 * `DIALOGUE_CLOSED` when the last page is dismissed — the event the
 * sequencer's `show-text` step waits for.
 *
 * Drawn as a {@link ScreenElement} in the game canvas, like the HUD, so a
 * browser export gets it too. Each page is laid out and rasterised ONCE
 * at a whole number of device pixels per UI pixel (the pixel font stays
 * crisp at any display scale); the typewriter only clips that image.
 *
 * Confirm = `InputSourceComponent.confirmHeld` (Enter, Space, touch A,
 * controller) or a tap anywhere on the view: the first finishes the
 * page's reveal, the next advances or closes.
 */
export class DialogueSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  /** Counts the boxes asked for and taken away, so one that still waits for the font does not open late. */
  private request = 0

  /**
   * @param reducedMotion when it answers `true` a page appears at once
   * instead of typing out.
   */
  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    // The box belongs to the run: Stop and Restart take it with them, unanswered.
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) this.teardown(scene)
      }),
    )
    this.subscriptions.add(
      this.events.on(EngineEvent.SHOW_TEXT_REQUESTED, (p) => this.open(p.text, p.speaker ?? null, p.hold ?? false)),
    )
    this.subscriptions.add(this.events.on(EngineEvent.DIALOGUE_DISMISS_REQUESTED, () => this.close(scene)))
    this.subscriptions.add(
      this.events.on(EngineEvent.ASK_ANSWERED, () => {
        if (SessionState.get(scene, DialogueStateComponent)?.hold) this.teardown(scene)
      }),
    )
    this.subscriptions.add(
      this.events.on(EngineEvent.POINTER_TAP, () => {
        const state = scene && SessionState.get(scene, DialogueStateComponent)
        if (state) state.tapQueued = true
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) this.teardown(this.scene)
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    const state = scene && SessionState.get(scene, DialogueStateComponent)
    const box = scene && resources.get(scene)
    if (!scene || !state || !box) return

    this.refit()
    const data = state as unknown as DialogueData
    const held = SessionState.get(scene, InputSourceComponent)?.confirmHeld ?? false
    if (takeConfirm(data, held)) {
      const result = confirmDialogue(data)
      // A held box (an `ask` prompt) stays; the answer closes it.
      if (result === 'closed' && !state.hold) {
        this.close(scene)
        return
      }
    }
    advanceReveal(data, elapsedMs, this.reducedMotion())
    this.present(box, state)
  }

  /** Put the open box in its place again when the surface or the skin changed. Reads no input, takes no time. */
  public refit(): void {
    const scene = this.scene
    const state = scene && SessionState.get(scene, DialogueStateComponent)
    const box = scene && resources.get(scene)
    const geometry = scene && sceneDialogueGeometry(scene)
    if (!scene || !state || !box || !geometry) return
    if (sameDialogueGeometry(geometry, box.geometry) && box.drawn === sceneSkin(scene)) return
    if (geometry.textWidth !== box.geometry.textWidth) wrapAgain(state, box.text, geometry.textWidth)
    this.rebuild(scene, box, geometry)
    this.present(box, state)
  }

  private open(text: string, speaker: string | null, hold = false): void {
    const scene = this.scene
    if (!scene) return
    // Layout and raster both need the registered font; a page drawn before it loads stays in the fallback sans.
    if (!pixelFontReady()) {
      const request = ++this.request
      void loadPixelFont().then(() => {
        if (request === this.request) this.open(text, speaker, hold)
      })
      return
    }
    this.teardown(scene)
    const geometry = sceneDialogueGeometry(scene)
    const pages = geometry
      ? layoutText(text, { maxWidth: geometry.textWidth, advance }).map((p) => p.lines)
      : layoutText(text, { maxWidth: 296, advance }).map((p) => p.lines)
    // A held prompt with no text still needs its box: the rows hang off it.
    if (hold && pages.length === 0) pages.push([''])
    if (pages.length === 0 || !geometry) {
      this.events.emit(EngineEvent.DIALOGUE_CLOSED, {})
      return
    }
    const state = new DialogueStateComponent(pages, speaker, hold)
    SessionState.set(scene, state)

    const ratio = scenePixelRatio(scene)
    const frame: DialogueFrame = {
      frame: null,
      text: null,
      width: geometry.boxWidth * geometry.k,
      height: (geometry.boxHeight + DIALOGUE_TAB_HEIGHT) * geometry.k,
      textTop: (DIALOGUE_TAB_HEIGHT + DIALOGUE_PADDING_Y) * geometry.k,
      lineHeight: PIXEL_LINE_HEIGHT * geometry.k,
      textLeft: DIALOGUE_PADDING_X * geometry.k,
      clip: [],
      more: null,
      moreShown: false,
      moreLeft: 0,
      moreTop: 0,
      ratio,
    }
    const element = new ScreenElement({ name: 'dialogue-box', x: 0, y: 0, z: 1000, anchor: vec(0, 0) })
    element.graphics.use(new DialogueGraphic(frame))
    scene.add(element)
    const box: BoxResource = { element, frame, geometry, drawn: sceneSkin(scene), pageRaster: new Map(), speaker, text }
    resources.set(scene, box)
    this.rebuild(scene, box, geometry)
    this.present(box, state)
  }

  /** (Re)draw the frame and drop cached pages: the surface or the skin changed. */
  private rebuild(scene: Scene, box: BoxResource, geometry: DialogueGeometry): void {
    box.geometry = geometry
    box.drawn = sceneSkin(scene)
    box.pageRaster.clear()
    const ratio = scenePixelRatio(scene)
    box.frame.ratio = ratio
    box.frame.width = geometry.boxWidth * geometry.k
    box.frame.height = (geometry.boxHeight + DIALOGUE_TAB_HEIGHT) * geometry.k
    box.frame.textTop = (DIALOGUE_TAB_HEIGHT + DIALOGUE_PADDING_Y) * geometry.k
    box.frame.lineHeight = PIXEL_LINE_HEIGHT * geometry.k
    box.frame.textLeft = DIALOGUE_PADDING_X * geometry.k
    box.frame.frame = rasterFrame(box.drawn, geometry, box.speaker, advance)
    box.frame.more = skinWindow(box.drawn, 'more', { width: SKIN_ICON_SIZE, height: SKIN_ICON_SIZE }, geometry.k)
    box.frame.moreLeft = (geometry.boxWidth - DIALOGUE_PADDING_X - SKIN_ICON_SIZE) * geometry.k
    box.frame.moreTop = (DIALOGUE_TAB_HEIGHT + geometry.boxHeight - SKIN_ICON_SIZE / 2) * geometry.k
    box.element.graphics.use(new DialogueGraphic(box.frame))
    box.element.pos = vec(geometry.originX / ratio, geometry.originY / ratio)
  }

  /** Point the box at the current page and clip it to what is revealed. */
  private present(box: BoxResource, state: DialogueStateComponent): void {
    if (!box.pageRaster.has(state.page)) {
      box.pageRaster.set(state.page, rasterPage(box.drawn, box.geometry, state.pages[state.page] ?? []))
    }
    box.frame.text = box.pageRaster.get(state.page) ?? null
    const widths = revealWidths(state.pages[state.page] ?? [], visibleChars(state as unknown as DialogueData), advance)
    box.frame.clip = widths.map((w) => w * box.geometry.k)
    box.frame.moreShown = isPageRevealed(state as unknown as DialogueData) && state.page < state.pages.length - 1
  }

  private close(scene: Scene): void {
    this.teardown(scene)
    this.events.emit(EngineEvent.DIALOGUE_CLOSED, {})
  }

  private teardown(scene: Scene): void {
    this.request++
    const box = resources.get(scene)
    if (box) {
      box.element.kill()
      resources.delete(scene)
    }
    SessionState.unset(scene, DialogueStateComponent)
  }
}

/** Wrap an open text to another width and stay where the reader is; what was shown in full still is. */
function wrapAgain(state: DialogueStateComponent, text: string, maxWidth: number): void {
  const pages = layoutText(text, { maxWidth, advance }).map((page) => page.lines)
  if (pages.length === 0) return
  const read = isPageRevealed(state as unknown as DialogueData)
  state.page = samePlace(state.pages, state.page, pages)
  state.pages = pages
  state.revealed = read ? Number.POSITIVE_INFINITY : 0
}
