import { type Query, System, SystemPriority, SystemType, type Scene, type World } from 'excalibur'
import { EditWaitsComponent } from '../components/edit-waits.component.ts'
import { RemovedFromMapComponent } from '../components/removed-from-map.component.ts'
import { TakenAwayComponent } from '../components/taken-away.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { type HeroWorld, renewAbilities } from '../services/come-in.ts'
import { placementById } from '../services/map-lookup.ts'
import { whenWorldTurns } from '../services/runtime-mode.ts'
import { isInUse, renewInRun } from '../services/thing-in-run.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * What was edited while it was in use, once it is free: a thing that was over a head or in the middle of a list is
 * built again, and a hero who walked, fought or talked can do from now on what their entry in the library says.
 */
export class WaitingEditsSystem extends System {
  static priority = SystemPriority.Highest
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private scene: Scene | null = null
  private waiting: Query<typeof EditWaitsComponent> | null = null
  private stopHearing: (() => void) | null = null

  constructor(private readonly world: HeroWorld) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.waiting = world.queryManager.createQuery([EditWaitsComponent])
    // In the next run everybody begins anew.
    this.stopHearing = whenWorldTurns(scene, (isAlive) => {
      if (!isAlive) SessionState.unset(scene, TakenAwayComponent)
    })
  }

  public dispose(): void {
    this.stopHearing?.()
    this.stopHearing = null
    this.scene = null
    this.waiting = null
  }

  public onUpdate(): void {
    const { scene, waiting } = this
    if (!scene || !waiting) return
    renewAbilities(scene, this.world)
    if (waiting.entities.length === 0) return
    for (const body of [...waiting.entities]) {
      if (body.has(RemovedFromMapComponent) || isInUse(scene, body)) continue
      const { before } = body.get(EditWaitsComponent)
      body.removeComponent(EditWaitsComponent, true)
      const now = placementById(this.world.mapResource.mapData, before.id)
      if (now) renewInRun(scene as MapScene, before, now)
    }
  }
}
