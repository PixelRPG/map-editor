import { type EventEmitter, type Scene, ScreenElement, System, SystemType, vec, type World } from 'excalibur'
import { AskStateComponent } from '../components/ask-state.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { type AskFrame, AskGraphic } from '../services/ask-graphic.ts'
import { type AskLayout, askLayout, hitRow } from '../services/ask-layout.ts'
import { rasterAskRow } from '../services/ask-raster.ts'
import { type AskRowsShown, optionsOpen, stepAsk, tapAsk } from '../services/ask-state.ts'
import { getCoveredAreas } from '../services/covered-areas.ts'
import type { DialogueGeometry } from '../services/dialogue-layout.ts'
import { looksOn } from '../services/looks-on.ts'
import { isMenuOverRun } from '../services/menu-state.ts'
import { loadPixelFont, pixelAdvance as advance } from '../services/pixel-font.ts'
import { type DrawnSkin, sceneSkin } from '../services/scene-skin.ts'
import { pauseButtonRect } from '../services/scene-touch.ts'
import {
  occupiedPixels,
  occupiedUi,
  sameDialogueGeometry,
  sceneDialogueGeometry,
  scenePixelRatio,
} from '../services/scene-ui.ts'
import { playedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { scaleRect, type UiRect } from '../services/ui-anchor.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { isTheirTurn, replyTo } from '../services/whose-turn.ts'
import { whenRunIsOver } from '../services/run-over.ts'

interface RowsResource {
  readonly element: ScreenElement
  readonly frame: AskFrame
  geometry: DialogueGeometry | null
  layout: AskLayout | null
  /** The pause button the rows keep off, in CSS pixels. */
  pause: UiRect | null
  /** The ground of the HUD slots the rows keep off, as {@link occupiedUi} says it. */
  slots: readonly UiRect[]
  /** What the host draws over the game, in CSS pixels. */
  covered: readonly UiRect[]
  /** The row that was laid out as the chosen one. */
  chosen: number
  /** `AskData.read` the rows were laid out for. */
  read: number | null
  /** See {@link AskRowsShown.isLong}. */
  isLong: boolean
  /** The skin the rows are drawn in. */
  drawn: DrawnSkin | null
  /** A tap that landed on a row, waiting for the next tick. */
  tap: { x: number; y: number } | null
}

const resources = new WeakMap<Scene, RowsResource>()

/**
 * The answers of an `ask` step. The prompt rides the ordinary text box
 * (`DialogueSystem`, held open past its last page); this system draws the
 * rows beside it and turns input into a pick.
 *
 * Rows appear once the prompt is fully shown. Up/down move the highlight,
 * confirm picks it, a tap on a row picks that row, cancel picks the
 * authored cancel option when there is one. There is no timer. An answer that
 * ends in "…" is opened first, over the question, and picked once its end is read.
 */
export class AskSystem extends System {
  public readonly systemType = SystemType.Update
  /** Shows the answers; which one it is is settled only where the run is led. */
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
  ) {
    super()
  }

  /** Another language from the next question on; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    void loadPixelFont()
    this.subscriptions.add(
      whenRunIsOver(scene, () => this.teardown(scene)),
      this.events.on(EngineEvent.ASK_REQUESTED, (p) => this.open(p)),
      this.events.on(EngineEvent.ANSWER_PICKED, (said) => {
        const open = SessionState.get(scene, AskStateComponent)
        if (!open || looksOn(scene) || !open.ids.includes(said.optionId)) return
        if (isTheirTurn(scene, open, said)) this.answer(scene, said.optionId)
      }),
      // Our own answer has closed it already; that of the device that leads has not.
      this.events.on(EngineEvent.ASK_ANSWERED, () => this.teardown(scene)),
      this.events.on(EngineEvent.ASK_LEAVE_REQUESTED, () => this.leave(scene)),
      this.events.on(EngineEvent.POINTER_TAP, ({ screenPos }) => {
        const res = resources.get(scene)
        if (res) res.tap = { x: screenPos.x, y: screenPos.y }
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) this.teardown(this.scene)
  }

  public onUpdate(): void {
    const scene = this.scene
    const state = scene && SessionState.get(scene, AskStateComponent)
    const res = scene && resources.get(scene)
    const box = scene && SessionState.get(scene, DialogueStateComponent)
    if (!scene || !state || !res || !box) return

    this.refit()
    const open = optionsOpen(box)
    // The tap that finished the prompt fell on no row: they were not there yet.
    const tap = res.element.graphics.isVisible ? res.tap : null
    res.element.graphics.isVisible = open
    res.tap = null

    const input = isMenuOverRun(scene) ? null : SessionState.get(scene, MenuIntentComponent)
    const held = input?.confirmHeld ?? false
    const cancel = input?.cancelHeld ?? false
    const isOurs = replyTo(scene, state) !== null
    if (!open || !isOurs) {
      // The press that finished the prompt, or was made while others had their turn, must be released before it can pick.
      state.confirmWasHeld = held
      state.cancelWasHeld = cancel
      state.menuWas = Math.sign(input?.menuY ?? 0)
      res.frame.highlight = state.highlight
      if (open) this.refit()
      return
    }

    const shown: AskRowsShown = { next: res.layout?.next ?? null, isLong: res.isLong }
    const { highlight, read } = state
    let picked = stepAsk(state, { menuY: input?.menuY ?? 0, confirmHeld: held, cancelHeld: cancel }, shown)
    // One thing a frame: `shown` says how the rows stood before the keys changed them.
    if (tap && res.layout && picked === null && state.highlight === highlight && state.read === read) {
      const ratio = scenePixelRatio(scene)
      const row = hitRow(res.layout, tap.x * ratio, tap.y * ratio)
      if (row >= 0) picked = tapAsk(state, row, shown)
    }
    res.frame.highlight = picked ?? state.highlight
    if (picked !== null) this.pick(scene, state, picked)
    // The newly chosen row gets its lines in this frame, not the next.
    else this.refit()
  }

  /** Put the rows in their place again when the surface or the skin changed. Reads no input, takes no time. */
  public refit(): void {
    const scene = this.scene
    const state = scene && SessionState.get(scene, AskStateComponent)
    const res = scene && resources.get(scene)
    const geometry = scene && sceneDialogueGeometry(scene)
    if (!scene || !state || !res || !geometry) return
    const pause = pauseButtonRect(scene)
    const slots = occupiedUi(scene)
    const covered = getCoveredAreas(scene.engine)
    const same =
      sameDialogueGeometry(geometry, res.geometry) &&
      res.pause === pause &&
      res.slots === slots &&
      res.covered === covered &&
      res.chosen === state.highlight &&
      res.read === state.read
    if (same && res.drawn === sceneSkin(scene)) return
    res.pause = pause
    res.slots = slots
    res.covered = covered
    this.rebuild(scene, state, res, geometry)
  }

  /**
   * A host's back gesture. It answers at once, rows on screen or not: the
   * host decided on the state it saw at the press, and the next press
   * must find the question gone.
   */
  private leave(scene: Scene): void {
    const state = SessionState.get(scene, AskStateComponent)
    if (!state || state.cancelIndex === null) return
    this.pick(scene, state, state.cancelIndex)
  }

  /** The hands at this device answer. */
  private pick(scene: Scene, state: AskStateComponent, index: number): void {
    const reply = replyTo(scene, state)
    if (reply) this.events.emit(EngineEvent.ANSWER_PICKED, { ...reply, optionId: state.ids[index] })
  }

  private answer(scene: Scene, optionId: string): void {
    this.teardown(scene)
    this.events.emit(EngineEvent.ASK_ANSWERED, { optionId })
  }

  private open({ prompt, options, cancelId, speaker, number }: EngineEventMap[EngineEvent.ASK_REQUESTED]): void {
    const scene = this.scene
    if (!scene) return
    this.teardown(scene)
    const state = new AskStateComponent(
      options.map((o) => o.id),
      options.map((o) => playedText(o.label, this.languages, this.locale)),
      cancelId,
      number,
    )
    SessionState.set(scene, state)
    const frame: AskFrame = { rows: [], highlight: 0, width: 1, height: 1, ratio: scenePixelRatio(scene) }
    const element = new ScreenElement({ name: 'ask-rows', x: 0, y: 0, z: 1001, anchor: vec(0, 0) })
    element.graphics.isVisible = false
    element.graphics.use(new AskGraphic(frame))
    scene.add(element)
    resources.set(scene, {
      element,
      frame,
      geometry: null,
      layout: null,
      pause: null,
      slots: [],
      covered: [],
      chosen: 0,
      read: null,
      isLong: false,
      drawn: null,
      tap: null,
    })
    this.events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: prompt, speaker, hold: true })
  }

  /** Lay the rows out for the current surface and rasterise each look once. */
  private rebuild(scene: Scene, state: AskStateComponent, res: RowsResource, geometry: DialogueGeometry): void {
    const ratio = scenePixelRatio(scene)
    const inTheWay = [...(res.pause ? [res.pause] : []), ...res.covered].map((rect) => scaleRect(rect, ratio))
    res.chosen = state.highlight
    res.read = state.read
    const keepOff = [...inTheWay, ...occupiedPixels(scene)]
    const layout = askLayout(geometry, state.labels, advance, keepOff, res.chosen, res.read)
    res.isLong = state.labels.some((_, i) => askLayout(geometry, state.labels, advance, keepOff, i).cut > 0)
    res.geometry = geometry
    res.layout = layout
    state.hidesBox = layout.hidesBox
    res.drawn = sceneSkin(scene)
    res.frame.ratio = ratio
    res.frame.width = layout.width
    res.frame.height = layout.height
    res.frame.rows = layout.rows.map((row) => ({
      idle: rasterAskRow(sceneSkin(scene), row, geometry.k, false),
      highlighted: rasterAskRow(sceneSkin(scene), row, geometry.k, true),
      y: row.y - layout.y,
      width: row.width,
      height: row.height,
    }))
    res.element.graphics.use(new AskGraphic(res.frame))
    res.element.pos = vec(layout.x / ratio, layout.y / ratio)
  }

  private teardown(scene: Scene): void {
    const res = resources.get(scene)
    if (res) {
      res.element.kill()
      resources.delete(scene)
    }
    SessionState.unset(scene, AskStateComponent)
  }
}
