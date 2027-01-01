import {
  type Actor,
  PointerType,
  type Query,
  type Scene,
  System,
  SystemPriority,
  SystemType,
  type World,
} from 'excalibur'
import { FigureComponent } from '../components/figure.component.ts'
import { HeldByHandComponent } from '../components/held-by-hand.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { standFigure, walkFigure } from '../services/figure-picture.ts'
import { isBuiltInRun, whenToolsTurn } from '../services/runtime-mode.ts'
import { bodySeenAt } from '../services/things-seen.ts'
import { tileUnder } from '../services/tile-hit.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Whoever builds presses on somebody who walks, and that one stands still until the finger or the button
 * is up again: else nobody could catch them for a menu. A hero goes on, somebody plays them.
 *
 * After every system that lets somebody walk: the way they want to go waits in {@link HeldByHandComponent}.
 */
export class HoldWalkerSystem extends System {
  static priority = SystemPriority.Lowest
  public readonly systemType = SystemType.Update

  private held: Query<typeof HeldByHandComponent> | null = null
  private scene: MapScene | null = null
  private readonly subscriptions = new SubscriptionScope()

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene as MapScene
    this.held = world.queryManager.createQuery([HeldByHandComponent])
    const { pointers } = scene.engine.input
    const letGo = ({ pointerId }: { pointerId: number }) => this.letGo(pointerId)
    this.subscriptions.add(
      pointers.on('down', ({ pointerId, pointerType, screenPos }) => {
        // Its release was never heard.
        this.letGo(pointerId)
        const hit = isBuiltInRun(scene) ? tileUnder(scene as MapScene, screenPos) : null
        const body = hit && bodySeenAt(scene as MapScene, { ...hit, isByFinger: pointerType === PointerType.Touch })
        if (body?.has(MovementComponent) && !body.has(HeldByHandComponent))
          body.addComponent(new HeldByHandComponent(pointerId))
      }),
      pointers.on('up', letGo),
      pointers.on('cancel', letGo),
      whenToolsTurn(scene, () => this.letGo()),
    )
  }

  public dispose(): void {
    this.letGo()
    this.subscriptions.closeAll()
    this.held = null
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    for (const entity of this.held?.entities ?? []) {
      const walker = entity as Actor
      // A step they begin meanwhile waits, too.
      if (walker.vel.x !== 0 || walker.vel.y !== 0) walker.vel.clone(walker.get(HeldByHandComponent)?.velocity)
      walker.vel.setTo(0, 0)
      standFigure(walker)
    }
  }

  /** Let go whomever this pointer holds, or everybody. */
  private letGo(pointerId?: number): void {
    for (const entity of [...(this.held?.entities ?? [])]) {
      const walker = entity as Actor
      const hold = walker.get(HeldByHandComponent)
      if (!hold || (pointerId !== undefined && hold.pointerId !== pointerId)) continue
      walker.removeComponent(HeldByHandComponent, true)
      const { x, y } = hold.velocity
      if (x === 0 && y === 0) continue
      walker.vel.setTo(x, y)
      const facing = walker.get(FigureComponent)?.facing
      if (facing && this.scene) walkFigure(walker, this.scene.mapResource, facing)
    }
  }
}
