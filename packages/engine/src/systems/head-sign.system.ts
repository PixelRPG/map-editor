import {
  type Actor,
  type Entity,
  type EventEmitter,
  Graphic,
  type Query,
  type Scene,
  ScreenElement,
  System,
  SystemPriority,
  SystemType,
  vec,
  type World,
} from 'excalibur'
import { BesideBodyComponent } from '../components/beside-body.component.ts'
import { HeadSignComponent } from '../components/head-sign.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { bodyOf } from '../services/body-name.ts'
import { barPlace } from '../services/enemy-hearts.ts'
import { SIGN_PICTURES } from '../services/head-signs.ts'
import { headOnScreen } from '../services/head-on-screen.ts'
import { HudGraphic } from '../services/hud-raster.ts'
import { inkOf } from '../services/picture-ink.ts'
import { pixelCanvas } from '../services/pixel-picture.ts'
import { clearGround, type SceneSurface, sceneSurface } from '../services/scene-ui.ts'
import { whenWorldTurns } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap, type SpriteRef } from '../types/index.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** Long enough to see what it is, and over before one waits for it. */
export const SIGN_SHOWN_MS = 1300
const COMES_MS = 120
const GOES_MS = 220
/** So far it comes up from the head, in pixels of the map. */
const RISES_PX = 3
/** Smaller than this in device pixels nobody makes out what it is. */
const LEAST_PIXEL = 2
/** A larger picture of one's own is made smaller: in tiles. */
const LARGEST = 2

export interface HeadSignWorld {
  readonly mapResource: MapResource
  readonly events: EventEmitter<EngineEventMap>
  readonly sprite?: (ref: SpriteRef) => Graphic | undefined
  readonly reducedMotion?: () => boolean
}

/**
 * Shows the sign a `show-sign` step asks for over the head of whoever it means, and
 * takes it away by itself. A second one over the same head takes the place of the first.
 *
 * Drawn on the screen and not on the map, so the night does not darken it. The marks of
 * the players make way for it (`HeroMarkSystem`).
 */
export class HeadSignSystem extends System {
  /** After the camera has moved, so they do not trail behind the heads. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private shown: Query<typeof HeadSignComponent> | null = null

  constructor(private readonly world: HeadSignWorld) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.shown = world.queryManager.createQuery([HeadSignComponent])
    // Whoever goes away takes it along.
    const { entityRemoved$ } = this.shown
    entityRemoved$.subscribe(putAway)
    this.subscriptions.add(
      () => entityRemoved$.unsubscribe(putAway),
      this.world.events.on(EngineEvent.SIGN_REQUESTED, ({ who, sign, picture: own }) => {
        const body = bodyOf(scene, who)
        const picture = sign === 'own' ? own && this.world.sprite?.(own) : SIGN_PICTURES[sign]
        if (!body?.isActive || !picture) return
        remove(body)
        body.addComponent(new HeadSignComponent(picture))
      }),
      whenWorldTurns(scene, (isAlive) => {
        if (!isAlive) this.clear()
      }),
    )
  }

  public dispose(): void {
    this.clear()
    this.subscriptions.closeAll()
    this.scene = null
    this.shown = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    if (!scene || !this.shown?.entities.length) return
    const surface = sceneSurface(scene)
    for (const body of this.shown.entities.slice() as Actor[]) {
      const sign = body.get(HeadSignComponent)
      sign.ageMs += elapsedMs
      if (sign.ageMs >= SIGN_SHOWN_MS) remove(body)
      else if (surface) this.show(scene, body, sign, surface)
    }
  }

  private show(scene: Scene, body: Actor, sign: HeadSignComponent, surface: SceneSurface): void {
    const { ratio } = surface
    const onMap = Math.max(1, Math.round(scene.camera.zoom * ratio))
    const element = sign.element ?? elementBeside(scene, body)
    sign.element = element
    const size = this.draw(element, sign, onMap, ratio)
    const head = headOnScreen(scene, body, ratio)
    const ground = { safe: clearGround(surface), figures: [], taken: [], gap: onMap, wasBelow: sign.isBelow }
    const place = size && body.graphics.isVisible ? barPlace(head, size, ground) : null
    element.graphics.isVisible = place !== null
    if (!place) return
    sign.isBelow = place.isBelow
    const isStill = this.world.reducedMotion?.() ?? false
    const come = isStill ? 1 : Math.min(1, sign.ageMs / COMES_MS)
    const go = isStill ? 1 : Math.min(1, (SIGN_SHOWN_MS - sign.ageMs) / GOES_MS)
    element.graphics.opacity = Math.min(come, go)
    const rise = Math.round((1 - come) * RISES_PX) * onMap * (place.isBelow ? -1 : 1)
    element.pos = vec(place.x / ratio, (place.y + rise) / ratio)
  }

  /** The picture of `sign` for this zoom, in its element; how much room it takes, in device pixels. */
  private draw(element: ScreenElement, sign: HeadSignComponent, onMap: number, ratio: number) {
    const { picture } = sign
    if (picture instanceof Graphic) {
      const { tileHeight } = this.world.mapResource.mapData
      const scale = onMap * Math.min(1, (LARGEST * tileHeight) / picture.height)
      element.graphics.use(picture)
      element.scale = vec(scale / ratio, scale / ratio)
      // What is open below the picture is no distance to the head.
      const { y, height } = inkOf(picture)
      return { width: picture.width * scale, height: picture.height * scale * (height > 0 ? y + height : 1) }
    }
    const pixel = Math.max(LEAST_PIXEL, onMap)
    const key = `${pixel}:${ratio}`
    if (sign.drawn !== key) {
      const canvas = pixelCanvas(picture, pixel)
      if (!canvas) return null
      sign.drawn = key
      element.graphics.use(new HudGraphic(canvas, ratio))
    }
    return { width: picture.rows[0].length * pixel, height: picture.rows.length * pixel }
  }

  private clear(): void {
    for (const body of this.shown?.entities.slice() ?? []) remove(body)
  }
}

function elementBeside(scene: Scene, body: Entity): ScreenElement {
  // Below the hero's own hearts and every box, above the marks of the players and the hearts of an enemy.
  const element = new ScreenElement({ name: 'head-sign', x: 0, y: 0, z: 991, anchor: vec(0, 0) })
  element.addComponent(new BesideBodyComponent(body))
  scene.add(element)
  return element
}

function remove(body: Entity): void {
  putAway(body)
  body.removeComponent(HeadSignComponent, true)
}

function putAway(body: Entity): void {
  const sign = body.get(HeadSignComponent)
  sign?.element?.kill()
  if (sign) sign.element = null
}
