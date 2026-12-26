import {
  type Actor,
  type Entity,
  type Query,
  type Scene,
  System,
  SystemPriority,
  SystemType,
  type World,
} from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { DrawnInFrontComponent } from '../components/drawn-in-front.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { figuresCalled } from '../services/speaking-figures.ts'
import { isInTalk } from '../services/talk-place.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'

/** Between the hero and whoever is over them: less than between any two rows of pixels on a map. */
const STEP = 1 / 1024
/** More than so much of a picture behind the hero, and one does not see who it is. */
const HIDDEN_SHARE = 0.4
/** Updates without a box before all is as it was: from one text of a talk to the next there are a few. */
const PATIENCE = 6

/**
 * Draws who speaks, asks or sells over a hero who stands before them and hides
 * them: the hero is two tiles high, most people and every counter are one.
 * Only the order of drawing changes, so nobody moves when the box opens.
 *
 * Whoever can be seen beside or above the hero stays where they are, and so does
 * what the hero stands on.
 */
export class TalkFrontSystem extends System {
  public readonly systemType = SystemType.Update
  // After `DepthSortSystem`, which is as late and stands before it in the list.
  static priority = SystemPriority.Lowest

  private scene: Scene | null = null
  private runs: Query<typeof ActionRunComponent> | null = null
  private things: Query<typeof PlacementIdComponent> | null = null
  private heroes: Query<typeof PlayerComponent> | null = null
  private lifted: Query<typeof DrawnInFrontComponent> | null = null
  private quiet = 0

  /** @param library who everybody on the map is, to find the one who speaks. */
  constructor(private readonly library: readonly EntityDefinition[] = []) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.runs = world.queryManager.createQuery([ActionRunComponent])
    this.things = world.queryManager.createQuery([PlacementIdComponent])
    this.heroes = world.queryManager.createQuery([PlayerComponent])
    this.lifted = world.queryManager.createQuery([DrawnInFrontComponent])
  }

  public onUpdate(): void {
    const scene = this.scene
    if (!scene) return
    const box = SessionState.get(scene, DialogueStateComponent)
    const lifted = this.lifted?.entities ?? []
    if (!box) {
      if (lifted.length === 0) return
      this.quiet += 1
      if (this.quiet > PATIENCE) for (const entity of lifted.slice()) lower(entity as Actor)
      return
    }
    this.quiet = 0
    const hero = this.heroes?.entities[0] as Actor | undefined
    if (!hero) return
    const speaking = new Set<Entity>([
      ...(this.runs?.entities ?? []).filter(isInTalk),
      ...figuresCalled(box.speaker, this.things?.entities ?? [], this.library),
    ])
    for (const entity of lifted.slice()) if (!speaking.has(entity)) lower(entity as Actor)
    for (const entity of speaking) if (entity.has(DrawnInFrontComponent) || isHidden(entity, hero)) lift(entity, hero)
  }
}

/** Whether the hero stands before `entity` and over most of its picture. */
function isHidden(entity: Entity, hero: Actor): boolean {
  const { graphics, z } = entity as Actor
  if (entity === hero || !graphics?.current || !graphics.isVisible || z > hero.z) return false
  const picture = graphics.bounds
  // A mat, a switch, a door the hero stands in. People do not lie under one, however close they are.
  const isUnderfoot = actorFoot(hero).y - actorFoot(entity as Actor).y < picture.width / 2
  if (isUnderfoot && !entity.has(MovementComponent)) return false
  const cover = hero.graphics.bounds
  const width = Math.min(picture.right, cover.right) - Math.max(picture.left, cover.left)
  const height = Math.min(picture.bottom, cover.bottom) - Math.max(picture.top, cover.top)
  return width > 0 && height > 0 && width * height > HIDDEN_SHARE * picture.width * picture.height
}

function lift(entity: Entity, hero: Actor): void {
  const actor = entity as Actor
  const z = hero.z + STEP
  const front = entity.get(DrawnInFrontComponent)
  if (!front) {
    entity.addComponent(new DrawnInFrontComponent(actor.z, z))
  } else {
    if (actor.z !== front.frontZ) front.ownZ = actor.z
    front.frontZ = z
  }
  if (actor.z !== z) actor.z = z
}

function lower(actor: Actor): void {
  const front = actor.get(DrawnInFrontComponent)
  if (front && actor.z === front.frontZ) actor.z = front.ownZ
  actor.removeComponent(DrawnInFrontComponent, true)
}
