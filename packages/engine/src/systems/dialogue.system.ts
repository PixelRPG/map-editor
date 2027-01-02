import {
  type Entity,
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
import { AskStateComponent } from '../components/ask-state.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { TalkPlaceComponent } from '../components/talk-place.component.ts'
import { getCoveredAreas } from '../services/covered-areas.ts'
import { type DialogueFrame, DialogueGraphic } from '../services/dialogue-graphic.ts'
import {
  DIALOGUE_LINES,
  DIALOGUE_PADDING_X,
  DIALOGUE_PADDING_Y,
  DIALOGUE_TAB_HEIGHT,
  type DialogueGeometry,
  hasRoomForAnswers,
  revealWidths,
} from '../services/dialogue-layout.ts'
import { rasterFrame, rasterPage } from '../services/dialogue-raster.ts'
import { HudGraphic, rasterTag } from '../services/hud-raster.ts'
import { looksOn } from '../services/looks-on.ts'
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
import { isMenuOverRun } from '../services/menu-state.ts'
import { loadPixelFont, pixelAdvance as advance, pixelFontReady } from '../services/pixel-font.ts'
import { layoutText } from '../services/text-layout.ts'
import { SKIN_ICON_SIZE } from '../services/skin-sheet.ts'
import { type DrawnSkin, sceneSkin, skinWindow } from '../services/scene-skin.ts'
import { pauseButtonRect } from '../services/scene-touch.ts'
import { occupiedPixels, sameDialogueGeometry, sceneDialogueGeometry, scenePixelRatio } from '../services/scene-ui.ts'
import { figuresCalled, isSomebody } from '../services/speaking-figures.ts'
import { bringSpeakersInFront } from '../services/speaker-in-front.ts'
import { chooseTalkPlace, figuresOnScreen, isInTalk } from '../services/talk-place.ts'
import { scaleRect } from '../services/ui-anchor.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { type LocalizedText, playedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { whenRunIsOver } from '../services/run-over.ts'
import { addPlayerPlate, PLATE_SIZE } from '../services/player-plate.ts'
import { isTheirTurn, replyTo, turnNumber } from '../services/whose-turn.ts'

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
  /** The plate of the only one who reads on, and their number. */
  plate: { readonly number: number; readonly element: ScreenElement | null } | null
  /** `DialogueStateComponent.waitsFor` as it is drawn. */
  tag: { readonly words: string; readonly element: ScreenElement } | null
  /** Updates left in which the place is still looked for, see {@link SETTLE_UPDATES}. */
  settling: number
}

/**
 * The camera moves after the systems of a frame. After a box opened (perhaps
 * in the first frame of a map) or the window changed, the figures are where
 * they will be drawn only an update later.
 */
const SETTLE_UPDATES = 2
/** UI pixels the plate of a player reaches into the frame of the window. */
const PLATE_ON_EDGE = 2
/** UI pixels between the plate and the words over it. */
const TAG_GAP = 2

const resources = new WeakMap<Scene, BoxResource>()

/** See `SHOW_TEXT_REQUESTED`. */
type HowOpen = Pick<EngineEventMap[EngineEvent.SHOW_TEXT_REQUESTED], 'hold' | 'number' | 'isOwn'>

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
 * Confirm = `MenuIntentComponent.confirmHeld` (Enter, Space, touch A,
 * controller) or a tap anywhere on the view: the first finishes the
 * page's reveal, the next advances or closes. Where several play the keys are
 * those of whoever has the turn, and their number is on the box.
 */
export class DialogueSystem extends System {
  public readonly systemType = SystemType.Update
  /** Shows the text, which everybody reads on by themselves; the box closes only where the run is led. */
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  /** Counts the boxes asked for and taken away, so one that still waits for the font does not open late. */
  private request = 0
  private runs: Query<typeof ActionRunComponent> | null = null
  private heroes: Query<typeof PlayerComponent> | null = null
  private things: Query<typeof PlacementIdComponent> | null = null
  /** Takes whoever speaks back to their place among the others. */
  private stepBack: (() => void) | null = null

  /**
   * @param reducedMotion when it answers `true` a page appears at once
   * instead of typing out.
   * @param library who everybody on the map is, to find the one who speaks.
   * @param locale the language this device reads in, of `languages`.
   */
  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
    private readonly library: readonly EntityDefinition[] = [],
    private readonly languages?: ProjectLanguages,
    private locale?: string,
  ) {
    super()
  }

  /** Another language from the next text on; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.runs = world.queryManager.createQuery([ActionRunComponent])
    this.heroes = world.queryManager.createQuery([PlayerComponent])
    this.things = world.queryManager.createQuery([PlacementIdComponent])
    // The box belongs to the run: Stop and Restart take it with them, unanswered.
    this.subscriptions.add(
      whenRunIsOver(scene, () => {
        this.teardown(scene)
        SessionState.unset(scene, TalkPlaceComponent)
      }),
    )
    this.subscriptions.add(
      this.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text, speaker, hold, number, isOwn }) =>
        this.open(this.read(text), this.read(speaker) || null, { hold, number, isOwn }),
      ),
      this.events.on(EngineEvent.TEXT_READ, (said) => {
        const open = SessionState.get(scene, DialogueStateComponent)
        if (open && !open.hold && !looksOn(scene) && isTheirTurn(scene, open, said)) this.close(scene)
      }),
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
    const held = (!isMenuOverRun(scene) && SessionState.get(scene, MenuIntentComponent)?.confirmHeld) || false
    if (takeConfirm(data, held)) {
      const result = confirmDialogue(data)
      state.isRead ||= result === 'closed'
      if (state.isRead && state.isOwn) {
        this.close(scene)
        return
      }
      // A held box (an `ask` prompt) stays; the answer closes it.
      const reply = result === 'closed' && !state.hold ? replyTo(scene, state) : null
      if (reply) {
        this.events.emit(EngineEvent.TEXT_READ, reply)
        // Where the run is only shown the box stays until the one that leads has heard it.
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
    if (!scene || !state || !box) return
    this.putPlate(scene, box, state)
    this.putTag(scene, box, state.waitsFor)
    if (box.settling > 0) {
      box.settling -= 1
      this.findPlace(scene, box, state.hold)
    }
    let geometry = sceneDialogueGeometry(scene)
    if (geometry && !sameSurface(geometry, box.geometry)) {
      box.settling = SETTLE_UPDATES
      this.findPlace(scene, box, state.hold)
      geometry = sceneDialogueGeometry(scene)
    }
    if (!geometry) return
    if (sameDialogueGeometry(geometry, box.geometry) && box.drawn === sceneSkin(scene)) return
    if (geometry.textWidth !== box.geometry.textWidth) wrapAgain(state, box.text, geometry.textWidth)
    this.rebuild(scene, box, geometry)
    this.present(box, state)
  }

  /**
   * Put the talk where it leaves the hero, whoever they talk to and whoever speaks in sight. The box of a
   * question is no higher than the question: its answers need the room.
   */
  private findPlace(scene: Scene, { text, speaker }: Pick<BoxResource, 'text' | 'speaker'>, isQuestion: boolean): void {
    if (!scene.engine?.screen) return
    const ratio = scenePixelRatio(scene)
    const inTalk: Entity[] = (this.runs?.entities ?? []).filter(isInTalk)
    const speaking = figuresCalled(speaker, this.things?.entities ?? [], this.library)
    const pause = pauseButtonRect(scene)
    const lines = isQuestion ? linesOf(text, sceneDialogueGeometry(scene)?.textWidth) : undefined
    const place = chooseTalkPlace({
      geometryAt: (at) => {
        const geometry = sceneDialogueGeometry(scene, { ...at, lines })
        return geometry && hasRoomForAnswers(geometry) ? geometry : null
      },
      figures: figuresOnScreen(scene, new Set([...(this.heroes?.entities ?? []), ...inTalk, ...speaking]), ratio),
      labels: SessionState.get(scene, AskStateComponent)?.labels ?? [],
      advance,
      keepOff: [
        ...[...(pause ? [pause] : []), ...getCoveredAreas(scene.engine)].map((rect) => scaleRect(rect, ratio)),
        ...occupiedPixels(scene),
      ],
    })
    const now = SessionState.get(scene, TalkPlaceComponent)
    const at = lines === undefined ? place : { ...place, lines }
    if (now) now.place = at
    else SessionState.set(scene, new TalkPlaceComponent(at))
  }

  /** Nobody stands before the face of whoever speaks. A chest or a sign that says something stays where it is. */
  private showSpeaker(speaker: string | null): void {
    const things = this.things?.entities ?? []
    const called = figuresCalled(speaker, things, this.library)
    const speaking = called.length > 0 ? called : (this.runs?.entities ?? []).filter(isInTalk)
    const people = speaking.filter((one) => isSomebody(one, this.library))
    this.stepBack = bringSpeakersInFront(people, new Set([...things, ...(this.heroes?.entities ?? [])]))
  }

  private read(text: LocalizedText | undefined): string {
    return playedText(text, this.languages, this.locale)
  }

  private open(text: string, speaker: string | null, { hold = false, number = 0, isOwn = false }: HowOpen): void {
    const scene = this.scene
    if (!scene) return
    // Layout and raster both need the registered font; a page drawn before it loads stays in the fallback sans.
    if (!pixelFontReady()) {
      const request = ++this.request
      void loadPixelFont().then(() => {
        if (request === this.request) this.open(text, speaker, { hold, number, isOwn })
      })
      return
    }
    this.teardown(scene)
    this.findPlace(scene, { text, speaker }, hold)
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
    const state = new DialogueStateComponent(pages, speaker, hold, number)
    state.isOwn = isOwn
    SessionState.set(scene, state)
    this.showSpeaker(speaker)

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
    const box: BoxResource = {
      element,
      frame,
      geometry,
      drawn: sceneSkin(scene),
      pageRaster: new Map(),
      speaker,
      text,
      plate: null,
      tag: null,
      settling: SETTLE_UPDATES,
    }
    resources.set(scene, box)
    this.rebuild(scene, box, geometry)
    this.putPlate(scene, box, state)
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
    this.takePlate(box)
    this.takeTag(box)
  }

  /** Stands on the window at the right, as the name does at the left, so no line of text and no button comes there. It stays while answers hide the box. */
  private putPlate(scene: Scene, box: BoxResource, { isOwn }: DialogueStateComponent): void {
    const number = isOwn ? undefined : turnNumber(scene)
    if (number === box.plate?.number) return
    this.takePlate(box)
    if (number === undefined) return
    const { k, originX, originY, boxWidth } = box.geometry
    const x = originX + (boxWidth - DIALOGUE_PADDING_X - PLATE_SIZE) * k
    const y = originY + (DIALOGUE_TAB_HEIGHT + PLATE_ON_EDGE - PLATE_SIZE) * k
    box.plate = { number, element: addPlayerPlate(scene, number, { x, y, k, ratio: scenePixelRatio(scene), z: 1002 }) }
  }

  private takePlate(box: BoxResource): void {
    box.plate?.element?.kill()
    box.plate = null
  }

  /** Over the plate of whom it speaks: there one looks who presses. Under the edge of the screen it lies beside it instead. */
  private putTag(scene: Scene, box: BoxResource, words: string | null): void {
    if (words === (box.tag?.words ?? null)) return
    this.takeTag(box)
    if (words === null) return
    const { k, originX, originY, boxWidth, safeTop } = box.geometry
    const picture = rasterTag(box.drawn, words, k)
    if (!picture) return
    const ratio = scenePixelRatio(scene)
    const above = originY + (DIALOGUE_TAB_HEIGHT + PLATE_ON_EDGE - PLATE_SIZE - TAG_GAP - picture.height) * k
    const right = above >= safeTop ? 0 : DIALOGUE_PADDING_X + PLATE_SIZE + TAG_GAP
    const x = Math.max(originX, originX + (boxWidth - right - picture.width) * k)
    const pos = vec(x / ratio, Math.max(safeTop, above) / ratio)
    const element = new ScreenElement({ name: 'dialogue-waits-for', pos, z: 1003, anchor: vec(0, 0) })
    element.graphics.use(new HudGraphic(picture.canvas, ratio))
    scene.add(element)
    box.tag = { words, element }
  }

  private takeTag(box: BoxResource): void {
    box.tag?.element.kill()
    box.tag = null
  }

  /** Point the box at the current page and clip it to what is revealed. */
  private present(box: BoxResource, state: DialogueStateComponent): void {
    const ask = this.scene && SessionState.get(this.scene, AskStateComponent)
    box.element.graphics.isVisible = !(state.hold && ask?.hidesBox && isPageRevealed(state as unknown as DialogueData))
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
    this.stepBack?.()
    this.stepBack = null
    const box = resources.get(scene)
    if (box) {
      box.element.kill()
      this.takePlate(box)
      this.takeTag(box)
      resources.delete(scene)
    }
    SessionState.unset(scene, DialogueStateComponent)
  }
}

/** Lines on the fullest page of `text`. */
function linesOf(text: string, maxWidth: number | undefined): number {
  if (maxWidth === undefined) return DIALOGUE_LINES
  return Math.max(1, ...layoutText(text, { maxWidth, advance }).map((page) => page.lines.length))
}

/** Whether two layouts are for the same surface, wherever the box is on it. */
function sameSurface(a: DialogueGeometry, b: DialogueGeometry): boolean {
  return a.k === b.k && a.boxWidth === b.boxWidth && a.safeTop === b.safeTop && a.safeBottom === b.safeBottom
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
