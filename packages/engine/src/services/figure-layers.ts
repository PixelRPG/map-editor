import type { Actor, Graphic } from 'excalibur'
import {
  type FigureLayer,
  type FigureLayerKey,
  FigureLayersComponent,
  type FigureMove,
} from '../components/figure-layers.component.ts'
import { reachOf } from './hero-mark.ts'
import { inkOf } from './picture-ink.ts'
import { areaOf, insideOf } from './placed-picture.ts'

/** Fix `layer` to `actor` in place of what was there; `null` takes it off. */
export function setFigureLayer(actor: Actor, key: FigureLayerKey, layer: FigureLayer | null): void {
  const figure = layer ? figureOf(actor) : actor.get(FigureLayersComponent)
  if (!figure) return
  if (layer) figure.layers[key] = layer
  else delete figure.layers[key]
  dropEmpty(actor, figure)
}

/** Draw `actor` and all that is fixed to it elsewhere than where it stands; `null` puts it back. */
export function moveFigure(actor: Actor, move: FigureMove | null): void {
  const figure = move ? figureOf(actor) : actor.get(FigureLayersComponent)
  if (!figure) return
  figure.move = move
  dropEmpty(actor, figure)
}

/**
 * The height in the world of the highest thing on `actor`: its hair, its hat or what it carries. What
 * stands over a head stands on this. It keeps still while the figure walks (`reachOf`) or strikes.
 */
export function topOf(actor: Actor): number {
  const { current, bounds, localBounds } = actor.graphics
  const hair = current ? reachOf(current).top : 0
  const top = bounds.top + hair * bounds.height
  const layers = actor.get(FigureLayersComponent)?.layers
  if (!layers) return top
  const head = headOf(actor)
  const from = localBounds.top + hair * localBounds.height
  const above = [layers.head, layers.carried, layers.stars].map((layer) => (layer ? topOfLayer(layer, head) - from : 0))
  return top + Math.min(0, ...above) * actor.scale.y
}

/** From the middle of the figure whose head begins at `head`. */
function topOfLayer({ picture, at, y }: FigureLayer, head: number): number {
  return (at === 'head' ? head : 0) + y + (inkOf(picture).y - 0.5) * picture.height
}

/**
 * Where the middle of `picture` goes, from the top of the head of `actor`, so that it rests on
 * the hair or the hat, one px in: else it seems to float.
 */
export function restsOnHead(actor: Actor, picture: Graphic): number {
  const { y, height } = inkOf(picture)
  return 1 - hatOver(actor) - (y + height - 0.5) * picture.height
}

/** How far the hat of `actor` goes up over the hair; 0 without one. */
export function hatOver(actor: Actor): number {
  const hat = actor.get(FigureLayersComponent)?.layers.head
  if (!hat) return 0
  const head = headOf(actor)
  return Math.max(0, head - topOfLayer(hat, head))
}

/** Where the hair of `actor` begins, from where it stands. */
function headOf(actor: Actor): number {
  const [picture, { y, height }] = [insideOf(actor), areaOf(actor)]
  return y + (picture ? reachOf(picture).top : 0) * height
}

function figureOf(actor: Actor): FigureLayersComponent {
  const known = actor.get(FigureLayersComponent)
  if (known) return known
  const figure = new FigureLayersComponent()
  actor.addComponent(figure)
  return figure
}

/** A figure with nothing on it costs nothing in a frame. */
function dropEmpty(actor: Actor, { layers, move }: FigureLayersComponent): void {
  if (!move && Object.keys(layers).length === 0) actor.removeComponent(FigureLayersComponent, true)
}
