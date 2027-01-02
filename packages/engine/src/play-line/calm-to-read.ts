import type { Query, Scene, World } from 'excalibur'
import { SightComponent } from '../components/sight.component.ts'
import { isInDanger } from '../services/calm-moment.ts'
import { heroOf } from '../services/heroes.ts'

/** So long nobody may have been near them or hurt them: one who goes back and forth would make the text flicker. */
const CALM_MS = 1500

/**
 * Whether a guest has the time to read what is theirs alone. A text that everybody reads keeps all
 * heroes safe (`HostileAiSystem`), but of this one the leader knows nothing, and the fight goes on behind it.
 */
export class CalmToRead {
  private enemies: { readonly world: World; readonly query: Query<typeof SightComponent> } | null = null
  private dangerAt = Number.NEGATIVE_INFINITY

  constructor(private readonly now: () => number) {}

  /** Something took a heart from them. */
  hurt(): void {
    this.dangerAt = this.now()
  }

  /** Ask in every frame in which there is something to read. */
  isCalm(scene: Scene, playerId: string): boolean {
    const { world } = scene
    if (this.enemies?.world !== world) this.enemies = { world, query: world.queryManager.createQuery([SightComponent]) }
    const hero = heroOf(scene, playerId)
    if (hero && isInDanger(hero, this.enemies.query.entities)) this.dangerAt = this.now()
    return this.now() - this.dangerAt > CALM_MS
  }
}
