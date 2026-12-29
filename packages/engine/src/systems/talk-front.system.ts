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
import { heroOf } from '../services/heroes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { DrawnInFrontComponent } from '../components/drawn-in-front.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { figuresCalled, isSomebody } from '../services/speaking-figures.ts'
import { hidesFace } from '../services/speaker-in-front.ts'
import { isInTalk } from '../services/talk-place.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'

/** Between the hero and whoever is over them: less than between any two rows of pixels on a map. */
const STEP = 1 / 1024
/** Updates without a box before all is as it was: from one text of a talk to the next there are a few. */
const PATIENCE = 6

/**
 * Draws the person who speaks, asks or sells over a hero who stands before them
 * and hides them: the hero is two tiles high, most people are one.
 * Only the order of drawing changes, so nobody moves when the box opens.
 *
 * Whoever has their face beside or above the hero stays where they are, and so does
 * everything that is nobody: a chest, a sign or a counter over the hero's head looks broken.
 */
export class TalkFrontSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'
  // After `DepthSortSystem`, which is as late and stands before it in the list.
  static priority = SystemPriority.Lowest

  private scene: Scene | null = null
  private runs: Query<typeof ActionRunComponent> | null = null
  private things: Query<typeof PlacementIdComponent> | null = null
  private lifted: Query<typeof DrawnInFrontComponent> | null = null
  private quiet = 0

  /** @param library who everybody on the map is, to find the one who speaks. */
  constructor(
    private readonly library: readonly EntityDefinition[] = [],
    /** Whose talk it is: only the player at this device can have one today. */
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.runs = world.queryManager.createQuery([ActionRunComponent])
    this.things = world.queryManager.createQuery([PlacementIdComponent])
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
    const hero = heroOf(scene, this.localPlayerId)
    if (!hero) return
    const speaking = new Set(
      [
        ...(this.runs?.entities ?? []).filter(isInTalk),
        ...figuresCalled(box.speaker, this.things?.entities ?? [], this.library),
      ].filter((one) => isSomebody(one, this.library)),
    )
    for (const entity of lifted.slice()) if (!speaking.has(entity)) lower(entity as Actor)
    for (const entity of speaking) if (entity.has(DrawnInFrontComponent) || isHidden(entity, hero)) lift(entity, hero)
  }
}

/** Whether the hero stands before `entity` and over their face. */
function isHidden(entity: Entity, hero: Actor): boolean {
  const { graphics, z } = entity as Actor
  if (entity === hero || !graphics?.current || !graphics.isVisible || z > hero.z) return false
  return hidesFace(hero, entity)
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
