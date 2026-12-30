import {
  type Actor,
  type Graphic,
  type Query,
  type Scene,
  Sprite,
  System,
  SystemPriority,
  SystemType,
  type World,
} from 'excalibur'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { FigureLayersComponent } from '../components/figure-layers.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { HeldThingComponent } from '../components/held-thing.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { setFigureLayer } from '../services/figure-layers.ts'
import { figurePoints } from '../services/figure-points.ts'
import { type HeldPicture, heldLayer, heldPicture } from '../services/held-picture.ts'
import { reachOf } from '../services/hero-mark.ts'

/**
 * What a hero holds is seen in their hand, also when they do not swing: the picture of the item, smaller,
 * and always behind the figure, so it never lies on a face.
 *
 * A swing shows the same thing in its own way (`LungeSystem`) and takes it off at its end. So this one
 * leaves a hand alone in which somebody else put something, and fills it again once it is empty.
 *
 * Whoever swims or lies on the ground holds nothing one can see.
 */
export class HeldThingSystem extends System {
  /** After whoever swings, so that no frame is without the thing. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private heroes: Query<typeof PlayerActorComponent> | null = null
  /** By item and by the height of who holds it. */
  private readonly pictures = new Map<string, HeldPicture | null>()

  constructor(private readonly pictureOf: (itemId: string) => Graphic | undefined) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.heroes = world.queryManager.createQuery([PlayerActorComponent])
  }

  public dispose(): void {
    for (const hero of this.heroes?.entities ?? []) putAway(hero as Actor)
    this.heroes = null
  }

  public onUpdate(_elapsedMs: number): void {
    for (const entity of this.heroes?.entities ?? []) this.look(entity as Actor)
  }

  private look(hero: Actor): void {
    const itemId = hero.get(EquippedHandComponent)?.itemId
    const { current, localBounds } = hero.graphics
    if (itemId === undefined || !current || isBusy(hero)) {
      putAway(hero)
      return
    }
    const { facing } = hero.get(PlayerActorComponent)
    const now = hero.get(HeldThingComponent)
    const isAsBefore = now?.itemId === itemId && now.facing === facing && now.figureHeight === localBounds.height
    if (!isAsBefore) {
      putAway(hero)
      const { top, bottom } = reachOf(current)
      const held = this.small(itemId, Math.round((bottom - top) * localBounds.height))
      if (!held) return
      const layer = heldLayer(held, facing, figurePoints(hero))
      hero.addComponent(new HeldThingComponent(itemId, facing, localBounds.height, layer))
    }
    if (!hero.get(FigureLayersComponent)?.layers.held)
      setFigureLayer(hero, 'held', hero.get(HeldThingComponent)?.layer ?? null)
  }

  private small(itemId: string, height: number): HeldPicture | null {
    const key = `${height}|${itemId}`
    let held = this.pictures.get(key)
    if (held === undefined) {
      const picture = this.pictureOf(itemId)
      // Its sheet comes in a moment.
      if (picture instanceof Sprite && !picture.image.isLoaded) return null
      held = picture ? heldPicture(picture, height) : null
      this.pictures.set(key, held)
    }
    return held
  }
}

const isBusy = (hero: Actor): boolean =>
  (hero.get(GroundEffectComponent)?.sunkPx ?? 0) > 0 || (hero.get(FigureLayersComponent)?.move?.turn ?? 0) !== 0

function putAway(hero: Actor): void {
  const held = hero.get(HeldThingComponent)
  if (!held) return
  if (hero.get(FigureLayersComponent)?.layers.held === held.layer) setFigureLayer(hero, 'held', null)
  hero.removeComponent(HeldThingComponent, true)
}
