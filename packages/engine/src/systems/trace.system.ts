import { Actor, CollisionType, type Graphic, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TraceComponent } from '../components/trace.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { depthSpan, depthZ } from '../services/depth-sort.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { Trace } from '../services/traces.ts'
import type { Facing, SpriteRef } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

export interface TraceWorld {
  readonly mapResource: MapResource
  readonly sprite?: (ref: SpriteRef) => Graphic | undefined
}

const NOTHING: readonly Trace[] = []

/**
 * A trace is drawn as if they went up. Every picture is turned, also a puddle:
 * it lies flat and is seen from above, so there is no wrong way round.
 */
const TURNED: Readonly<Record<Facing, number>> = { up: 0, right: Math.PI / 2, down: Math.PI, left: (3 * Math.PI) / 2 }

/**
 * Shows what lies on the floor of this map (`RunRecord.traces`): on the ground,
 * under everybody who walks there. It looks at the list only when it is another one.
 */
export class TraceSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private seen: readonly Trace[] = NOTHING
  private readonly drawn = new Map<Trace, Actor>()

  constructor(private readonly world: TraceWorld) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    // The editor steps none of this: when the run ends it has to go at once.
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        if (!running) this.show(NOTHING)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.show(NOTHING)
    this.scene = null
  }

  public onUpdate(): void {
    const { scene } = this
    if (!scene) return
    const store = SessionState.get(scene, GameSaveStateComponent)
    const lying = store && isRuntimeModeActive(scene) ? store.traces.lying : NOTHING
    if (lying !== this.seen) this.show(lying)
  }

  private show(lying: readonly Trace[]): void {
    this.seen = lying
    const { mapData } = this.world.mapResource
    const here = new Set(lying.filter(({ mapId }) => mapId === mapData.id))
    for (const [trace, actor] of this.drawn) {
      if (here.has(trace)) continue
      actor.kill()
      this.drawn.delete(trace)
    }
    for (const trace of here) if (!this.drawn.has(trace)) this.draw(trace)
  }

  private draw(trace: Trace): void {
    const picture = this.world.sprite?.(trace.picture)
    if (!picture || !this.scene) return
    const { mapData } = this.world.mapResource
    const actor = new Actor({
      name: 'trace',
      x: (trace.tileX + 0.5) * mapData.tileWidth,
      y: (trace.tileY + 0.5) * mapData.tileHeight,
      z: depthZ({ plane: 'hero', depth: 'behind', footY: 0, map: depthSpan(mapData) }),
      collisionType: CollisionType.PreventCollision,
    })
    actor.addComponent(new TraceComponent())
    actor.graphics.use(picture)
    actor.rotation = TURNED[trace.towards]
    this.scene.add(actor)
    this.drawn.set(trace, actor)
  }
}
