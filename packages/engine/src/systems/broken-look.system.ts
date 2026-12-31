import { Actor, CollisionType, type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { FigureLayersComponent } from '../components/figure-layers.component.ts'
import { bodyOf } from '../services/body-name.ts'
import { type PiecesGraphic, PIECES_MS, piecesOf } from '../services/pieces-graphic.ts'
import { insideOf, middleOf } from '../services/placed-picture.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

interface Broken {
  readonly picture: PiecesGraphic
  ageMs: number
}

/**
 * Shows a thing that went to pieces: four of them fly apart and are gone. Only what one sees; that
 * the thing is gone, and what was in it, is the work of `CarrySystem`.
 */
export class BrokenLookSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private readonly broken = new Map<Actor, Broken>()
  private scene: Scene | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      this.events.on(EngineEvent.THING_BROKE, ({ placementId }) => {
        const thing = bodyOf(scene, { placementId })
        if (thing?.has(CarriableComponent)) this.show(scene, thing as Actor)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.clear()
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    if (this.broken.size === 0) return
    if (!this.scene || !isRuntimeModeActive(this.scene)) {
      this.clear()
      return
    }
    for (const [pieces, broken] of this.broken) {
      broken.ageMs += elapsedMs
      broken.picture.done = Math.min(1, broken.ageMs / PIECES_MS)
      if (broken.ageMs >= PIECES_MS) this.remove(pieces)
    }
  }

  private show(scene: Scene, thing: Actor): void {
    const inside = insideOf(thing)
    const picture = inside && piecesOf(inside, this.reducedMotion())
    if (!picture || !thing.graphics.isVisible) return
    // One that hit somebody is still in the air.
    const move = thing.get(FigureLayersComponent)?.move
    const middle = middleOf(thing)
    const [x, y] = [middle.x + (move?.x ?? 0), middle.y + (move?.y ?? 0)]
    const pieces = new Actor({ name: 'pieces', x, y, z: thing.z, collisionType: CollisionType.PreventCollision })
    pieces.graphics.use(picture)
    this.broken.set(pieces, { picture, ageMs: 0 })
    scene.add(pieces)
  }

  private remove(pieces: Actor): void {
    this.broken.delete(pieces)
    this.scene?.world.remove(pieces, false)
  }

  private clear(): void {
    for (const pieces of [...this.broken.keys()]) this.remove(pieces)
  }
}
