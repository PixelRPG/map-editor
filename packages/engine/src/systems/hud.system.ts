import { type Entity, type Scene, ScreenElement, System, SystemPriority, SystemType, vec, type World } from 'excalibur'
import { heroOf } from '../services/heroes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { HudStateComponent, hudValueKey } from '../components/hud-state.component.ts'
import { type HudSlotSpec, withCopies } from '../game-systems/hud-slot-spec.ts'
import { getCoveredAreas } from '../services/covered-areas.ts'
import { chosenHudSlots } from '../services/hud-choices.ts'
import { hudSlotRoom, placeHudSlots } from '../services/hud-layout.ts'
import { HudGraphic, type HudPicture, rasterHudSlot } from '../services/hud-raster.ts'
import { loadPixelFont, pixelFontReady } from '../services/pixel-font.ts'
import { areHandsTaken } from '../services/menu-state.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { type DrawnSkin, sceneSkin } from '../services/scene-skin.ts'
import { sceneTouchLayout } from '../services/scene-touch.ts'
import { hasLargeLetters } from '../services/large-letters.ts'
import { claimedUi, coveredUi, scenePixelRatio, sceneSurface, setOccupiedUi } from '../services/scene-ui.ts'
import { figuresOnScreen } from '../services/talk-place.ts'
import { onRect } from '../services/touch-layout.ts'
import { overlaps, toUiRect, type UiRect, type UiSafeArea, uiSafeArea } from '../services/ui-anchor.ts'
import { getUiInset, type UiInset } from '../services/ui-inset.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import type { UiHud } from '../types/data/ProjectUi.ts'
import { uiScale } from '../utils/pixel-scale.ts'
import { SessionState } from '../utils/session-state.ts'

/** Around an on-screen button, in UI pixels. */
const GAP = 2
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
  readonly large: boolean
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
  paused: boolean
  shown: readonly HudSlotSpec[]
  readonly slots: Map<string, DrawnSlot>
  /** Where each slot is, in UI pixels. */
  places: ReadonlyMap<string, UiRect>
  /** What the slots that are `near` stand beside, in UI pixels. */
  beside: ReadonlyMap<string, UiRect>
  /** Where the lines of news are that are being read, in UI pixels. */
  readonly kept: Map<string, UiRect>
  /** By slot and value, for this screen. */
  readonly pictures: Map<string, DrawnValue>
}

const NO_BUTTONS: readonly UiRect[] = []

const resources = new WeakMap<Scene, HudResource>()

/**
 * Draws the HUD slots the enabled game systems declare, in the game canvas so
 * that a browser export has them too. It knows the kinds of slots and nothing
 * about what a value means.
 *
 * A slot is drawn when its owner wrote a value not drawn lately, all of them when the
 * screen, its safe area, the skin, the font, what is covered or claimed or the project's `ui.hud` changed,
 * and otherwise a frame only compares. A line of news looks for its place when it comes up, and keeps it. The map moves below the slots, so one that comes to lie on what it
 * speaks of moves off it, and one that is `near` goes along with it. On screen during a run only; a `prompt` says what
 * the action key does now and a `line` what has just happened, so they are off the screen while the run is paused or a menu is open over it.
 */
export class HudSystem extends System {
  /** After every system that may write a slot, so a hit shows in the frame it lands. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private scene: Scene | null = null

  /** `choices` is the project's `ui.hud` as it is now, so an edit during a run shows in the next frame. */
  constructor(
    private readonly slots: readonly HudSlotSpec[] = [],
    private readonly choices: () => UiHud | undefined = () => undefined,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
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
    if (!isRuntimeModeActive(scene)) {
      clear(scene)
      return
    }
    const state = SessionState.get(scene, HudStateComponent)
    if (!state) return
    const hud = resources.get(scene)
    const settled =
      hud !== undefined &&
      hud.choices === this.choices() &&
      hud.paused === areHandsTaken(scene) &&
      sameScreen(scene, hud.screen)
    const moved = settled && (coversItsFigures(scene, state, hud) || hasLeftItsThing(scene, state, hud))
    if (settled && !moved && state.dirty.size === 0) return
    if (settled && !moved && !hud.shown.some(({ id }) => state.dirty.has(id))) {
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

    const mine = heroOf(scene, whoseEyes(scene, this.localPlayerId))
    const ground = {
      safe: area.safe,
      fixed: [...coveredUi(scene), ...claimedUi(scene).values()],
      buttons: hud.screen.buttons.map((button) => buttonColumn(button, area, k, ratio)),
      figures: new Map([...state.about.keys()].map((id) => [id, figuresOf(scene, state, id)])),
      beside: besideWhat(scene, state, hud.shown),
      hero: rectsOf(scene, mine ? [mine] : []),
      kept: hud.kept,
    }

    for (const slot of hud.shown) {
      if (settled && !state.dirty.has(slot.id)) continue
      if (state.dirty.has(slot.id)) hud.kept.delete(slot.id)
      const value = state.values.get(slot.id)
      if (value === undefined) {
        show(scene, hud, slot.id, null)
        continue
      }
      const draw = () => rasterHudSlot(hud.screen.skin, slot, value, k, hudSlotRoom(slot, ground))
      show(scene, hud, slot.id, drawnOnce(hud, `${slot.id}|${hudValueKey(value)}`, draw, ratio))
    }
    state.dirty.clear()

    const { places, blocks } = placeHudSlots(hud.shown, (id) => hud.slots.get(id)?.picture, ground)
    for (const [id, at] of places) {
      const element = hud.slots.get(id)?.element
      if (element) element.pos = vec((area.originX + at.x * k) / ratio, (area.originY + at.y * k) / ratio)
    }
    for (const slot of hud.shown) {
      const at = slot.kind === 'line' && slot.news && places.get(slot.id)
      if (at) hud.kept.set(slot.id, at)
    }
    hud.places = places
    hud.beside = ground.beside
    setOccupiedUi(scene, blocks)
  }

  /** Take the screen, the pause and the project's say as they are now; slots that went away go off the screen. */
  private arrange(scene: Scene, before: HudResource | undefined): HudResource {
    const choices = this.choices()
    const paused = areHandsTaken(scene)
    const shown = chosenHudSlots(this.slots, choices)
      .filter(({ kind }) => !paused || (kind !== 'prompt' && kind !== 'line'))
      .flatMap(withCopies)
    const hud: HudResource = {
      screen: screenOf(scene, before?.screen),
      choices,
      paused,
      shown,
      slots: before?.slots ?? new Map(),
      places: before?.places ?? new Map(),
      beside: before?.beside ?? new Map(),
      // Another screen has other places.
      kept: new Map(),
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

/** Who and what on the map the slot `id` speaks of, in UI pixels with a gap around each. */
function figuresOf(scene: Scene, state: HudStateComponent, id: string): UiRect[] {
  return rectsOf(scene, state.about.get(id))
}

function rectsOf(scene: Scene, about: readonly Entity[] | undefined): UiRect[] {
  const surface = about && sceneSurface(scene)
  if (!surface) return []
  const { viewport, inset, ratio } = surface
  const k = uiScale(viewport)
  const area = uiSafeArea(viewport, k, inset)
  return figuresOnScreen(scene, about, ratio).map((figure) => {
    const { x, y, width, height } = toUiRect(figure, area, k, 1)
    return { x: x - GAP, y: y - GAP, width: width + 2 * GAP, height: height + 2 * GAP }
  })
}

/** The thing each slot that is `near` speaks of first; none for one without a picture. */
function besideWhat(scene: Scene, state: HudStateComponent, slots: readonly HudSlotSpec[]): Map<string, UiRect> {
  const beside = new Map<string, UiRect>()
  for (const { id, near } of slots) {
    const [figure] = near ? rectsOf(scene, state.about.get(id)?.slice(0, 1)) : []
    if (figure) beside.set(id, figure)
  }
  return beside
}

function hasLeftItsThing(scene: Scene, state: HudStateComponent, { shown, slots, beside }: HudResource): boolean {
  if (!shown.some(({ id, near }) => near && slots.has(id))) return false
  const now = besideWhat(scene, state, shown)
  if (now.size !== beside.size) return true
  return [...now].some(([id, { x, y, width, height }]) => {
    const was = beside.get(id)
    return was?.x !== x || was.y !== y || was.width !== width || was.height !== height
  })
}

function coversItsFigures(scene: Scene, state: HudStateComponent, hud: HudResource): boolean {
  for (const id of state.about.keys()) {
    const at = hud.slots.has(id) && hud.places.get(id)
    if (at && figuresOf(scene, state, id).some((figure) => overlaps(at, figure))) return true
  }
  return false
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

/** Whether slot `id` is on the screen at that place. */
export function isOnHudSlot(scene: Scene, id: string, { x, y }: { readonly x: number; readonly y: number }): boolean {
  const element = resources.get(scene)?.slots.get(id)?.element
  const picture = element?.graphics.current
  if (!element || !picture) return false
  return onRect({ x: element.pos.x, y: element.pos.y, width: picture.width, height: picture.height }, x, y)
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
    large: hasLargeLetters(scene.engine),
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
    seen.large === hasLargeLetters(scene.engine) &&
    seen.buttons === buttonsOf(scene, seen.buttons) &&
    seen.covered === getCoveredAreas(scene.engine) &&
    seen.claimed === claimedUi(scene)
  )
}
