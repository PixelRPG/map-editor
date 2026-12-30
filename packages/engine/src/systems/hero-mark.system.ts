import {
  type Actor,
  type Entity,
  type Query,
  type Scene,
  ScreenElement,
  System,
  SystemPriority,
  SystemType,
  vec,
  type World,
} from 'excalibur'
import { HeroMarkComponent, WORDS_SHOWN_MS } from '../components/hero-mark.component.ts'
import { LearnedComponent } from '../components/learned.component.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { topOf } from '../services/figure-layers.ts'
import { whose } from '../services/hero-arrival.ts'
import { DROP_SIZE, dropPicture, reachOf, WORD_AIR, wordPicture } from '../services/hero-mark.ts'
import { type MarkedHead, type MarkPlace, placeMarks } from '../services/hero-mark-places.ts'
import { heroesIn, sitsOut } from '../services/heroes.ts'
import { HudGraphic } from '../services/hud-raster.ts'
import { looksOn } from '../services/looks-on.ts'
import { areHandsTaken } from '../services/menu-state.ts'
import { inkOf } from '../services/picture-ink.ts'
import { loadPixelFont, pixelFontReady } from '../services/pixel-font.ts'
import { PLAY_ALONG_WORDS } from '../services/play-along-words.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { type SceneSurface, sceneSurface } from '../services/scene-ui.ts'
import { seatsOf } from '../services/seats.ts'
import type { UiRect } from '../services/ui-anchor.ts'
import { heroesByNumber } from '../services/whose-turn.ts'
import { whoPlaysHere } from '../services/whose-eyes.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { uiScale } from '../utils/pixel-scale.ts'
import { isShared } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'

/** Below everything else that is drawn on the screen, above everything on the map. */
const Z = 989
/** In tiles, from middle to middle: side by side is close, a step further apart is not yet. */
const CLOSE = 1.1
const APART = 1.6
/** So long the words of two who met stay at least. */
const CLOSE_LEAST_MS = 1500
const FADE_MS = 200
/** So long words keep away from where something else was, or they would flicker at its edge. */
const WAITS_MS = 500
/** Smaller than this in device pixels nobody makes out the drop. */
const LEAST_DROP_PIXEL = 2
const MAX_PICTURES = 32

export interface HeroMarkWorld {
  readonly mapResource: MapResource
  readonly reducedMotion?: () => boolean
  readonly languages?: ProjectLanguages
  readonly locale?: string
  readonly localPlayerId?: string
}

interface Marked {
  readonly hero: Actor
  readonly mark: HeroMarkComponent
}

/**
 * Says who is who while several play: a drop in the colour of the player over the head of each hero.
 * Their name comes above it, or the number of whoever has none, for as long as one may ask who
 * that is: somebody is new, two stand close, or the run is paused. Whoever plays at a device
 * of their own reads "You" over their hero there, the first time until they have walked.
 *
 * Drawn on the screen and not on the map, so the night does not darken it and it is as large
 * as every other word. All that is drawn there later has its place first: the mark waits.
 */
export class HeroMarkSystem extends System {
  /** After the camera has moved, so the marks do not trail behind the heads. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private scene: Scene | null = null
  private marked: Query<typeof HeroMarkComponent> | null = null
  private readonly pictures = new Map<string, HTMLCanvasElement | null>()
  private readonly putAway = (hero: Entity) => clear(hero.get(HeroMarkComponent))
  private locale?: string

  constructor(private readonly world: HeroMarkWorld) {
    super()
    this.locale = world.locale
  }

  /** Switch the language of "You"; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.marked = world.queryManager.createQuery([HeroMarkComponent])
    this.marked.entityRemoved$.subscribe(this.putAway)
    void loadPixelFont()
  }

  public dispose(): void {
    for (const hero of this.marked?.entities.slice() ?? []) unmark(hero)
    this.marked?.entityRemoved$.unsubscribe(this.putAway)
    this.scene = null
    this.marked = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    if (!scene) return
    const heroes = this.whoIsMarked(scene)
    if (heroes.length === 0) return
    this.count(scene, heroes, elapsedMs)
    const surface = sceneSurface(scene)
    if (surface) this.draw(scene, heroes, surface)
  }

  /** Every hero one sees while several are here, each with their mark; it is gone from all others. */
  private whoIsMarked(scene: Scene): Marked[] {
    const isSeveral = heroesIn(scene).length > 1 && isRuntimeModeActive(scene)
    if (!isSeveral && !this.marked?.entities.length) return []
    const wanted = isSeveral ? heroesByNumber(scene).filter(({ hero }) => hero.isActive && !sitsOut(hero)) : []
    for (const hero of this.marked?.entities.slice() ?? []) {
      const number = wanted.find((one) => one.hero === hero)?.number
      if (number !== hero.get(HeroMarkComponent).number) unmark(hero)
    }
    const isSomebodyNew = wanted.some(({ hero }) => !hero.has(HeroMarkComponent))
    return wanted.map(({ hero, number }) => {
      const mark = hero.get(HeroMarkComponent) ?? new HeroMarkComponent(number)
      if (!hero.has(HeroMarkComponent)) hero.addComponent(mark)
      if (isSomebodyNew) mark.newMs = WORDS_SHOWN_MS
      return { hero, mark }
    })
  }

  /** Let the time go on for each: who is close to whom, and how much of the words is seen. */
  private count(scene: Scene, heroes: readonly Marked[], elapsedMs: number): void {
    const { tileWidth, tileHeight } = this.world.mapResource.mapData
    const isPaused = areHandsTaken(scene)
    const mine = this.whoIsMine(scene)
    const isNewHere = mine !== null && !SessionState.get(scene, LearnedComponent)?.walked.has(mine)
    // Nothing fades, and nothing waits, where no time goes by.
    const step = elapsedMs > 0 && !this.world.reducedMotion?.() ? elapsedMs / FADE_MS : 1
    for (const { hero, mark } of heroes) {
      const away = (other: Actor) =>
        Math.hypot((other.pos.x - hero.pos.x) / tileWidth, (other.pos.y - hero.pos.y) / tileHeight)
      const nearest = Math.min(...heroes.flatMap((other) => (other.hero === hero ? [] : away(other.hero))))
      if (mark.closeMs !== null) mark.closeMs += elapsedMs
      if (nearest <= CLOSE) mark.closeMs ??= 0
      else if (nearest > APART && mark.closeMs !== null && mark.closeMs >= CLOSE_LEAST_MS) mark.closeMs = null
      const isAsked = mark.newMs > 0 || mark.closeMs !== null || isPaused || (isNewHere && whose(hero) === mine)
      mark.newMs = Math.max(0, mark.newMs - elapsedMs)
      mark.waitsMs = elapsedMs > 0 ? Math.max(0, mark.waitsMs - elapsedMs) : 0
      mark.seen = Math.max(0, Math.min(1, mark.seen + (isAsked ? step : -step)))
      if (mark.seen === 0) mark.asNumber = false
    }
  }

  /** The player this device belongs to alone. `null` where several share it, or somebody only watches. */
  private whoIsMine(scene: Scene): string | null {
    if (!looksOn(scene) && isShared(seatsOf(scene.engine))) return null
    return whoPlaysHere(scene, this.world.localPlayerId ?? LOCAL_PLAYER_ID)
  }

  private draw(scene: Scene, heroes: readonly Marked[], surface: SceneSurface): void {
    const { viewport, inset, ratio } = surface
    const k = uiScale(viewport)
    const mapK = Math.max(1, Math.round(scene.camera.zoom * ratio))
    const pixel = Math.max(LEAST_DROP_PIXEL, mapK)
    const mine = this.whoIsMine(scene)
    const texts = heroes.map((one) => this.textsOf(scene, one, mine))
    const word = (number: number, text: string) =>
      this.picture(`${number}|${k}|${text}`, () => wordPicture(number, text, k))
    const heads = heroes.map(
      ({ hero, mark }, i): MarkedHead => ({
        ...headOnScreen(scene, hero, ratio),
        words: texts[i].map((text) => sizeOf(word(mark.number, text))),
        isMine: whose(hero) === mine,
        wasBelow: mark.isBelow,
      }),
    )
    const { x = 0, y = 0 } = viewport
    const places = placeMarks(heads, {
      safe: {
        x: x + inset.left,
        y: y + inset.top,
        width: viewport.width - inset.left - inset.right,
        height: viewport.height - inset.top - inset.bottom,
      },
      taken: whatIsAbove(scene, ratio),
      drop: { width: DROP_SIZE.width * pixel, height: DROP_SIZE.height * pixel },
      number: pixelFontReady() ? sizeOf(word(1, '1')) : { width: 0, height: 0 },
      gap: mapK,
      air: { x: WORD_AIR.x * k, y: WORD_AIR.y * k },
    })
    heroes.forEach(({ hero, mark }, i) => {
      const place = hero.graphics.isVisible ? places[i] : null
      const said = this.wordOf(mark, place, texts[i])
      if (place) mark.isBelow = place.isBelow
      mark.text = said?.text ?? null
      const { number, isBelow } = mark
      const drop = place && this.picture(`${number}|${pixel}|${isBelow}`, () => dropPicture(number, pixel, isBelow))
      mark.drop = show(scene, mark.drop, drop, place?.drop, ratio)
      mark.word = show(scene, mark.word, said && word(number, said.text), said?.at, ratio)
      if (mark.word) mark.word.graphics.opacity = mark.seen
    })
  }

  /** What can be read over a hero now, what says most first. */
  private textsOf(scene: Scene, { hero, mark }: Marked, mine: string | null): string[] {
    if (mark.seen === 0 || !pixelFontReady()) return []
    const number = String(mark.number)
    const playerId = whose(hero)
    if (playerId === mine) {
      const fallback = effectiveLanguages(this.world.languages).default
      return [resolveText(PLAY_ALONG_WORDS.you, this.locale ?? fallback, fallback), number]
    }
    const source = seatsOf(scene.engine).find((seat) => seat.playerId === playerId)?.source
    const name = source?.kind === 'line' && !mark.asNumber ? source.name : undefined
    return name ? [name, number] : [number]
  }

  /** The word for this frame; one that was seen and has lost its room waits a little. */
  private wordOf(mark: HeroMarkComponent, place: MarkPlace | null, texts: readonly string[]) {
    if (texts.length === 0) return null
    if (!place?.word) {
      if (mark.text !== null) mark.waitsMs = WAITS_MS
      return null
    }
    if (mark.waitsMs > 0) return null
    const { at, index } = place.word
    if (index > 0) mark.asNumber = true
    return { at, text: texts[index] }
  }

  private picture(key: string, draw: () => HTMLCanvasElement | null): HTMLCanvasElement | null {
    const kept = this.pictures.get(key)
    if (kept !== undefined) return kept
    const drawn = draw()
    if (this.pictures.size >= MAX_PICTURES) this.pictures.clear()
    this.pictures.set(key, drawn)
    return drawn
  }
}

const sizeOf = (picture: HTMLCanvasElement | null) => ({ width: picture?.width ?? 0, height: picture?.height ?? 0 })

function headOnScreen(scene: Scene, hero: Actor, ratio: number): Pick<MarkedHead, 'x' | 'top' | 'bottom' | 'face'> {
  const { left, top: over, width, height } = hero.graphics.bounds
  const { current } = hero.graphics
  const reach = current ? reachOf(current) : { top: 0, bottom: 1 }
  const ink = current ? inkOf(current) : { x: 0, width: 1 }
  const onScreen = (x: number, y: number) => {
    const at = scene.engine.screen.worldToScreenCoordinates(vec(x, y))
    return { x: Math.round(at.x * ratio), y: Math.round(at.y * ratio) }
  }
  const [head, feet] = [reach.top, reach.bottom].map((share) => onScreen(left + width / 2, over + share * height))
  const { y: top } = onScreen(left, topOf(hero))
  const [from, to] = [ink.x, ink.x + ink.width].map((share) => onScreen(left + share * width, over).x)
  // The upper half: a figure is about as high as two heads.
  const face = { x: from, y: head.y, width: to - from, height: Math.round((feet.y - head.y) / 2) }
  return { x: head.x, top, bottom: feet.y, face }
}

/** The ground of all that is drawn on the screen over the marks. What covers all of it is a border or a backdrop. */
function whatIsAbove(scene: Scene, ratio: number): UiRect[] {
  const { width, height } = scene.engine.screen.resolution
  const rects: UiRect[] = []
  for (const entity of scene.world.entities) {
    if (!(entity instanceof ScreenElement) || entity.z <= Z || !entity.isActive || !entity.graphics.isVisible) continue
    const { current } = entity.graphics
    if (!current || (current.width >= width && current.height >= height)) continue
    const size = { width: current.width * entity.scale.x * ratio, height: current.height * entity.scale.y * ratio }
    rects.push({ x: entity.pos.x * ratio, y: entity.pos.y * ratio, ...size })
  }
  return rects
}

/** `picture` at that place, in `element` or a new one; `null` takes the element off the screen. */
function show(
  scene: Scene,
  element: ScreenElement | null,
  picture: HTMLCanvasElement | null,
  at: UiRect | undefined,
  ratio: number,
): ScreenElement | null {
  if (!picture || !at) {
    element?.kill()
    return null
  }
  const shown = element ?? new ScreenElement({ name: 'hero-mark', x: 0, y: 0, z: Z, anchor: vec(0, 0) })
  if (!element) scene.add(shown)
  const { current } = shown.graphics
  if (!(current instanceof HudGraphic && current.shows(picture, ratio)))
    shown.graphics.use(new HudGraphic(picture, ratio))
  shown.pos = vec(at.x / ratio, at.y / ratio)
  return shown
}

function clear(mark: HeroMarkComponent | undefined): void {
  mark?.drop?.kill()
  mark?.word?.kill()
  if (mark) mark.drop = mark.word = null
}

function unmark(hero: Entity): void {
  clear(hero.get(HeroMarkComponent))
  hero.removeComponent(HeroMarkComponent, true)
}
