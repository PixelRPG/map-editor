import { type Query, System, SystemPriority, SystemType, type Scene, type World } from 'excalibur'
import { EditWaitsComponent } from '../components/edit-waits.component.ts'
import { RemovedFromMapComponent } from '../components/removed-from-map.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { placementById } from '../services/map-lookup.ts'
import { isInUse, renewInRun } from '../services/thing-in-run.ts'

/** Builds a thing again that was edited while it was over a head or in the middle of a list, once it is free. */
export class WaitingEditsSystem extends System {
  static priority = SystemPriority.Highest
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private scene: Scene | null = null
  private waiting: Query<typeof EditWaitsComponent> | null = null

  constructor(private readonly mapResource: MapResource) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.waiting = world.queryManager.createQuery([EditWaitsComponent])
  }

  public dispose(): void {
    this.scene = null
    this.waiting = null
  }

  public onUpdate(): void {
    const { scene, waiting } = this
    if (!scene || !waiting || waiting.entities.length === 0) return
    for (const body of [...waiting.entities]) {
      if (body.has(RemovedFromMapComponent) || isInUse(scene, body)) continue
      const { before } = body.get(EditWaitsComponent)
      body.removeComponent(EditWaitsComponent, true)
      const now = placementById(this.mapResource.mapData, before.id)
      if (now) renewInRun(scene as MapScene, before, now)
    }
  }
}
