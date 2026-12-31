import {
  type Actor,
  type Entity,
  type Graphic,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { DroppedThingComponent } from '../components/dropped-thing.component.ts'
import { SpriteRefComponent } from '../components/sprite-ref.component.ts'

/**
 * Gives what was left behind the picture of its item, where nothing of the library is called like
 * the item: else nobody would see what they can take.
 */
export class DroppedLookSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private dropped: Query<typeof DroppedThingComponent> | null = null

  constructor(private readonly pictureOf: (itemId: string) => Graphic | undefined) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.dropped = world.queryManager.createQuery([DroppedThingComponent])
    this.dropped.entityAdded$.subscribe(this.dress)
  }

  public dispose(): void {
    this.dropped?.entityAdded$.unsubscribe(this.dress)
    this.dropped = null
  }

  public onUpdate(): void {
    // Everything happens when something is left behind.
  }

  private readonly dress = (entity: Entity): void => {
    if (entity.has(SpriteRefComponent)) return
    const picture = this.pictureOf(entity.get(DroppedThingComponent).thing.itemId)
    if (picture) (entity as Actor).graphics.use(picture)
  }
}
