import {
  Actor,
  type Entity,
  type Graphic,
  GraphicsGroup,
  type Query,
  type Scene,
  Raster,
  Sprite,
  System,
  SystemPriority,
  SystemType,
  type World,
} from 'excalibur'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { FigureComponent } from '../components/figure.component.ts'
import { type FigureLayer, type FigureLayerKey, FigureLayersComponent } from '../components/figure-layers.component.ts'
import { GearLookComponent } from '../components/gear-look.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { OutfitComponent } from '../components/outfit.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { WornGearComponent, type WornPlace } from '../components/worn-gear.component.ts'
import { setFigureLayer } from '../services/figure-layers.ts'
import { shownFacing, figurePoints, isPosed } from '../services/figure-points.ts'
import { knownFigure, renewFigure } from '../services/figure-picture.ts'
import { hatLayer } from '../services/hat-picture.ts'
import { type HeldPicture, heldLayer, heldPicture } from '../services/held-picture.ts'
import { reachOf } from '../services/hero-mark.ts'
import { areaOf, insideOf } from '../services/placed-picture.ts'
import { wornLayer } from '../services/worn-picture.ts'
import type { GearPictures } from '../game-systems/gear-picture.ts'
import type { MapResource } from '../resource/MapResource.ts'

type GearLayerKey = 'held' | WornPlace

/** Each on the layer of its name. */
const WORN_PLACES = ['body', 'charm', 'head'] as const satisfies readonly WornPlace[]
const LAYERS = ['held', ...WORN_PLACES] as const satisfies readonly GearLayerKey[]

/**
 * What somebody holds and wears is seen on them: a hero what is in their slots, anybody else what their author
 * gave them (`OutfitComponent`), also on the map in the editor. A thing in the hand and a hat are the picture of the item,
 * smaller: what is held is always behind the figure, so it never lies on a face; a hat sits in the hair.
 * Clothes, a charm and a hat of its own shape have a sheet drawn for the figure. Without one for this
 * figure clothes are not seen at all: an icon stuck on a belly looks worse than nothing.
 *
 * A swing shows the thing in the hand in its own way (`LungeSystem`) and takes it off at its end. So this
 * one leaves a layer alone on which somebody else put something, and fills it again once it is empty.
 *
 * Whoever swims or lies on the ground holds nothing one can see, but keeps on what they wear. Somebody with
 * a picture of their own, like one asleep, has no clothes on: they are drawn for walking and standing.
 */
export class GearLookSystem extends System {
  /** After whoever swings, so that no frame is without the thing. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private heroes: Query<typeof PlayerActorComponent> | null = null
  private others: Query<typeof OutfitComponent> | null = null
  /** By item and by the size of who holds or wears it; `null` = nobody can look into the picture. */
  private readonly held = new Map<string, HeldPicture | null>()
  private readonly hats = new Map<string, FigureLayer | null>()

  /** By the way they look, item and figure; `null` = the sheet has nothing for that side. */
  private readonly worn = new Map<string, FigureLayer | null>()

  constructor(
    private pictures: GearPictures,
    private readonly mapResource: MapResource,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.heroes = world.queryManager.createQuery([PlayerActorComponent])
    this.others = world.queryManager.createQuery([OutfitComponent])
  }

  public dispose(): void {
    this.putAllAway()
    this.heroes = null
    this.others = null
  }

  /** The items are others now, or look different: the editor shows them at once. */
  public takePictures(pictures: GearPictures): void {
    this.putAllAway()
    this.pictures = pictures
    // Where their hand is may have been put right meanwhile.
    for (const one of this.others?.entities ?? []) renewFigure(one as Actor, this.mapResource)
    for (const known of [this.held, this.hats, this.worn]) known.clear()
  }

  private putAllAway(): void {
    for (const { entities = [] } of [this.heroes ?? {}, this.others ?? {}] as { entities?: Entity[] }[])
      for (const one of entities) for (const key of LAYERS) putAway(one as Actor, key)
  }

  public onUpdate(_elapsedMs: number): void {
    for (const entity of this.heroes?.entities ?? []) {
      const hero = entity as Actor
      const worn = hero.get(WornGearComponent)?.itemIds
      this.show(hero, 'held', isHandBusy(hero) ? undefined : hero.get(EquippedHandComponent)?.itemId)
      for (const place of WORN_PLACES) this.show(hero, place, worn?.[place])
    }
    for (const one of this.others?.entities ?? []) {
      if (!(one instanceof Actor) || one.has(PlayerActorComponent)) continue
      const { itemIds } = one.get(OutfitComponent)
      knownFigure(one, this.mapResource)
      this.show(one, 'held', isHandBusy(one) ? undefined : itemIds.hand)
      for (const place of WORN_PLACES) this.show(one, place, itemIds[place])
    }
  }

  private show(hero: Actor, key: GearLayerKey, itemId: string | undefined): void {
    const current = insideOf(hero)
    if (itemId === undefined || !isPicture(current)) {
      putAway(hero, key)
      return
    }
    const [facing, sheetId, posed] = [shownFacing(hero), sheetOf(hero), isPosed(hero)]
    const { height: figureHeight } = areaOf(hero)
    const now = hero.get(GearLookComponent)?.shown[key]
    const isSameFigure = now?.facing === facing && now.figureHeight === figureHeight
    if (!isSameFigure || now.itemId !== itemId || now.sheetId !== sheetId || now.isPosed !== posed) {
      putAway(hero, key)
      const layer = key === 'held' ? this.inHand(hero, current, itemId) : this.wornAt(hero, key, itemId)
      if (!layer) return
      if (!hero.has(GearLookComponent)) hero.addComponent(new GearLookComponent())
      hero.get(GearLookComponent).shown[key] = { itemId, facing, figureHeight, sheetId, isPosed: posed, layer }
    }
    if (!hero.get(FigureLayersComponent)?.layers[key])
      setFigureLayer(hero, key, hero.get(GearLookComponent)?.shown[key]?.layer ?? null)
  }

  private inHand(hero: Actor, current: Graphic, itemId: string): FigureLayer | null {
    const { top, bottom } = reachOf(current)
    const height = Math.round((bottom - top) * areaOf(hero).height)
    const held = this.once(this.held, itemId, height, heldPicture)
    return held && heldLayer(held, shownFacing(hero), figurePoints(hero))
  }

  /** From the sheet drawn for the figure; else a hat is its icon, and nothing else is seen. */
  private wornAt(hero: Actor, place: WornPlace, itemId: string): FigureLayer | null {
    const [facing, sheetId] = [shownFacing(hero), isPosed(hero) ? null : sheetOf(hero)]
    const key = `${facing}|${itemId}|${sheetId}`
    const seen = this.worn.get(key)
    if (seen !== undefined) return seen
    const sheet = sheetId === null ? null : this.pictures.sheet(itemId, sheetId)
    if (sheet === null) return place === 'head' ? this.onHead(hero, itemId) : null
    // It may come later, so nothing is kept before it is there.
    if (!sheet?.isLoaded) return null
    const layer = wornLayer(sheet, facing)
    this.worn.set(key, layer)
    return layer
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
    const picture = this.pictures.icon(itemId)
    if (!picture || (picture instanceof Sprite && !picture.image.isLoaded)) return null
    const made = make(picture, size)
    known.set(key, made)
    return made
  }
}

/** The sheet of the pictures `actor` walks and stands with; `null` for one without any. */
function sheetOf(actor: Actor): string | null {
  const hero = actor.get(PlayerActorComponent)
  if (hero) return hero.sheetId
  const { pictures, sheet } = actor.get(FigureComponent) ?? {}
  return pictures && sheet ? sheet.sheetId : null
}

/** Not nothing, nor the sign the editor draws for a thing that has no picture. */
const isPicture = (graphic: Graphic | null): graphic is Graphic =>
  graphic !== null && !(graphic instanceof GraphicsGroup) && !(graphic instanceof Raster)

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
