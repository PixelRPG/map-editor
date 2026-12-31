import {
  type Actor,
  type Entity,
  type ExcaliburGraphicsContext,
  GraphicsComponent,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import {
  FIGURE_LAYERS,
  type FigureLayer,
  type FigureLayerKey,
  FigureLayersComponent,
} from '../components/figure-layers.component.ts'
import { figurePoints } from '../services/figure-points.ts'
import { insideOf, middleInside } from '../services/placed-picture.ts'

/**
 * Draws what is fixed to a figure: a thing in its hand, on its head or over it.
 *
 * A figure has one `graphics.onPreDraw` and one `onPostDraw`, and whoever writes them erases what
 * was there. So this is the only one who does. Everybody else says what they want seen with
 * `setFigureLayer` and `moveFigure`.
 *
 * Both hands are busy while something is carried, so what is held is not seen then.
 */
export class FigureLayersSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private figures: Query<typeof FigureLayersComponent> | null = null

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.figures = world.queryManager.createQuery([FigureLayersComponent])
    this.figures.entityAdded$.subscribe(begin)
    this.figures.entityRemoved$.subscribe(end)
    for (const figure of this.figures.entities) begin(figure)
  }

  public dispose(): void {
    this.figures?.entityAdded$.unsubscribe(begin)
    this.figures?.entityRemoved$.unsubscribe(end)
    for (const figure of this.figures?.entities ?? []) end(figure)
    this.figures = null
  }

  public onUpdate(_elapsedMs: number): void {
    // Drawn where the figure is drawn, from what its component says by then.
  }
}

function begin(entity: Entity): void {
  const actor = entity as Actor
  const graphics = entity.get(GraphicsComponent)
  const figure = entity.get(FigureLayersComponent)
  if (!graphics || !figure) return
  graphics.onPreDraw = (ctx) => {
    const { move } = figure
    // Whole px: the picture is pixel art.
    if (move) ctx.translate(Math.round(move.x), Math.round(move.y))
    if (move?.turn) ctx.rotate(move.turn)
    draw(ctx, actor, figure, true)
  }
  graphics.onPostDraw = (ctx) => draw(ctx, actor, figure, false)
}

function end(entity: Entity): void {
  const graphics = entity.get(GraphicsComponent)
  if (!graphics) return
  graphics.onPreDraw = undefined
  graphics.onPostDraw = null
}

function draw(ctx: ExcaliburGraphicsContext, actor: Actor, { layers }: FigureLayersComponent, isBehind: boolean): void {
  for (const key of FIGURE_LAYERS) {
    const layer = layers[key]
    if (layer && (layer.isBehind ?? false) === isBehind && !isPutAway(key, layers)) drawLayer(ctx, actor, layer)
  }
}

const isPutAway = (key: FigureLayerKey, { carried }: FigureLayersComponent['layers']) =>
  key === 'held' && carried !== undefined

function drawLayer(ctx: ExcaliburGraphicsContext, actor: Actor, layer: FigureLayer): void {
  const { at, x, turn, isMirrored } = layer
  const shown = layer.ofStep ? layer.ofStep(actor) : layer
  if (!shown) return
  const { picture, y } = shown
  const from = at === 'middle' ? middleInside(actor) : figurePoints(actor)[at]
  ctx.save()
  ctx.translate(onWholePx(from.x + x, picture.width), onWholePx(from.y + y, picture.height))
  if (turn) ctx.rotate(turn)
  if (isMirrored) ctx.scale(-1, 1)
  // Excalibur makes the figure fainter only after `onPreDraw`: what is behind it would not blink with it.
  if (layer.isBehind) ctx.opacity *= opacityOf(actor)
  // Whoever is not always there is fainter in the editor.
  ctx.opacity *= insideOf(actor)?.opacity ?? 1
  picture.draw(ctx, -picture.width / 2, -picture.height / 2)
  ctx.restore()
}

/** Where the middle of something `size` px long goes so that its ends are on whole px: that of an odd one is between two. */
const onWholePx = (middle: number, size: number) => Math.round(middle - size / 2) + size / 2

/** As Excalibur does it: a figure is as faint as itself and all it belongs to. */
const opacityOf = (actor: Actor) =>
  actor.getAncestors().reduce((all, one) => all * (one.get(GraphicsComponent)?.opacity ?? 1), 1)
