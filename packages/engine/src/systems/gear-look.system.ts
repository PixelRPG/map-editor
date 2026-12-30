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
import { type FigureLayer, type FigureLayerKey, FigureLayersComponent } from '../components/figure-layers.component.ts'
import { GearLookComponent } from '../components/gear-look.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { WornGearComponent } from '../components/worn-gear.component.ts'
import { setFigureLayer } from '../services/figure-layers.ts'
import { figurePoints } from '../services/figure-points.ts'
import { hatLayer } from '../services/hat-picture.ts'
import { type HeldPicture, heldLayer, heldPicture } from '../services/held-picture.ts'
import { reachOf } from '../services/hero-mark.ts'

/**
 * What a hero holds and has on their head is seen on them: the picture of the item, smaller. What is
 * held is always behind the figure, so it never lies on a face; a hat sits in the hair.
 *
 * A swing shows the thing in the hand in its own way (`LungeSystem`) and takes it off at its end. So this
 * one leaves a layer alone on which somebody else put something, and fills it again once it is empty.
 *
 * Whoever swims or lies on the ground holds nothing one can see, but keeps the hat on.
 */
export class GearLookSystem extends System {
  /** After whoever swings, so that no frame is without the thing. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private heroes: Query<typeof PlayerActorComponent> | null = null
  /** By item and by the size of who holds or wears it; `null` = nobody can look into the picture. */
  private readonly held = new Map<string, HeldPicture | null>()
  private readonly hats = new Map<string, FigureLayer | null>()

  constructor(private readonly pictureOf: (itemId: string) => Graphic | undefined) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.heroes = world.queryManager.createQuery([PlayerActorComponent])
  }

  public dispose(): void {
    for (const hero of this.heroes?.entities ?? [])
      for (const key of ['held', 'head'] as const) putAway(hero as Actor, key)
    this.heroes = null
  }

  public onUpdate(_elapsedMs: number): void {
    for (const entity of this.heroes?.entities ?? []) {
      const hero = entity as Actor
      this.show(hero, 'held', isHandBusy(hero) ? undefined : hero.get(EquippedHandComponent)?.itemId)
      this.show(hero, 'head', hero.get(WornGearComponent)?.itemIds.head)
    }
  }

  private show(hero: Actor, key: 'held' | 'head', itemId: string | undefined): void {
    const { current, localBounds } = hero.graphics
    if (itemId === undefined || !current) {
      putAway(hero, key)
      return
    }
    const { facing } = hero.get(PlayerActorComponent)
    const { height: figureHeight } = localBounds
    const now = hero.get(GearLookComponent)?.shown[key]
    if (now?.itemId !== itemId || now.facing !== facing || now.figureHeight !== figureHeight) {
      putAway(hero, key)
      const layer = key === 'held' ? this.inHand(hero, current, itemId) : this.onHead(hero, itemId)
      if (!layer) return
      if (!hero.has(GearLookComponent)) hero.addComponent(new GearLookComponent())
      hero.get(GearLookComponent).shown[key] = { itemId, facing, figureHeight, layer }
    }
    if (!hero.get(FigureLayersComponent)?.layers[key])
      setFigureLayer(hero, key, hero.get(GearLookComponent)?.shown[key]?.layer ?? null)
  }

  private inHand(hero: Actor, current: Graphic, itemId: string): FigureLayer | null {
    const { top, bottom } = reachOf(current)
    const height = Math.round((bottom - top) * hero.graphics.localBounds.height)
    const held = this.once(this.held, itemId, height, heldPicture)
    return held && heldLayer(held, hero.get(PlayerActorComponent).facing, figurePoints(hero))
  }

  private onHead(hero: Actor, itemId: string): FigureLayer | null {
    // Of the head seen from the front, or the hat would shrink with each turn.
    return this.once(this.hats, itemId, figurePoints(hero, 'down').headWidth, hatLayer)
  }

  /** `make` of the picture of the item, once for each `size`. A sheet may come later, so nothing is kept before it is there. */
  private once<T>(
    known: Map<string, T | null>,
    itemId: string,
    size: number,
    make: (picture: Graphic, size: number) => T | null,
  ): T | null {
    const key = `${size}|${itemId}`
    const seen = known.get(key)
    if (seen !== undefined) return seen
    const picture = this.pictureOf(itemId)
    if (!picture || (picture instanceof Sprite && !picture.image.isLoaded)) return null
    const made = make(picture, size)
    known.set(key, made)
    return made
  }
}

const isHandBusy = (hero: Actor): boolean =>
  (hero.get(GroundEffectComponent)?.sunkPx ?? 0) > 0 || (hero.get(FigureLayersComponent)?.move?.turn ?? 0) !== 0

function putAway(hero: Actor, key: FigureLayerKey): void {
  const look = hero.get(GearLookComponent)
  const mine = look?.shown[key]
  if (!mine) return
  if (hero.get(FigureLayersComponent)?.layers[key] === mine.layer) setFigureLayer(hero, key, null)
  delete look.shown[key]
  if (Object.keys(look.shown).length === 0) hero.removeComponent(GearLookComponent, true)
}
