import { ActionRunComponent } from '../components/action-run.component.ts'
import { type Entity, GraphicsComponent, type Scene } from 'excalibur'
import { ASK_STACK_GAP, type AskLayout, askLayout } from './ask-layout.ts'
import {
  DEFAULT_TALK_PLACE,
  DIALOGUE_TAB_HEIGHT,
  type DialogueGeometry,
  TALK_PLACES,
  type TalkPlace,
} from './dialogue-layout.ts'
import type { AdvanceFn } from './text-layout.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

/** What {@link chooseTalkPlace} looks at. All rectangles in device pixels. */
export interface TalkPlaceRequest {
  /** The layout for a place, `null` where the surface has no room for it. */
  readonly geometryAt: (place: TalkPlace) => DialogueGeometry | null
  /** Who and what has to stay in sight: the hero, and whoever they talk to. */
  readonly figures: readonly UiRect[]
  /** The answers that will follow, none for a plain text. */
  readonly labels: readonly string[]
  readonly advance: AdvanceFn
  /** What the answers keep off. */
  readonly keepOff?: readonly UiRect[]
}

/** More than any figure has: answers on top of their own question. */
const COVERS_ITS_BOX = 1e9

/**
 * The first of {@link TALK_PLACES} that leaves every figure in sight and every
 * answer whole; else the one that covers least of them, and of those the one
 * that cuts the fewest answers. The answers count with the box, so it
 * need not move when they appear. At the bottom the question is lifted over its
 * answers, to be read first; where that hides something, the answers may still
 * stand on it. Pure.
 */
export function chooseTalkPlace(request: TalkPlaceRequest): TalkPlace {
  let best = DEFAULT_TALK_PLACE
  let least: Harm = { covered: Number.POSITIVE_INFINITY, cut: 0 }
  for (const place of TALK_PLACES.flatMap((at) => questionFirst(at, request))) {
    const geometry = request.geometryAt(place)
    if (!geometry) continue
    const harm = harmOf(geometry, request)
    if (harm.covered <= 0 && harm.cut === 0) return place
    if (harm.covered < least.covered || (harm.covered === least.covered && harm.cut < least.cut)) {
      best = place
      least = harm
    }
  }
  return best
}

/** `place` with the question over its answers, and after it `place` as it is. */
function questionFirst(place: TalkPlace, request: TalkPlaceRequest): TalkPlace[] {
  const { geometryAt, labels, advance, keepOff = [] } = request
  if (labels.length === 0 || place.edge !== 'bottom' || place.answers !== 'stack') return [place]
  const geometry = geometryAt(place)
  if (!geometry) return []
  const heights = labels.map((_, chosen) => askLayout(geometry, labels, advance, [], chosen).height)
  const lifted = { ...place, room: Math.ceil(Math.max(...heights) / geometry.k) + ASK_STACK_GAP }
  const box = geometryAt(lifted)
  const isFree = box !== null && box.originY >= box.safeTop && !keepOff.some((rect) => overlaps(boxRect(box), rect))
  return isFree ? [lifted, place] : [place]
}

/** What a place hides: device pixels of the figures, and answers that lose words. */
interface Harm {
  readonly covered: number
  readonly cut: number
}

function harmOf(geometry: DialogueGeometry, { figures, labels, advance, keepOff }: TalkPlaceRequest): Harm {
  const over = (rects: readonly UiRect[]): number =>
    rects.reduce((sum, rect) => figures.reduce((total, figure) => total + sharedArea(rect, figure), sum), 0)
  const box = over([boxRect(geometry)])
  if (labels.length === 0) return { covered: box, cut: 0 }
  // The chosen answer is shown in full, so the stack is not equally high for each.
  const cost = (ask: AskLayout): number => over(ask.rows) + (ask.fits ? 0 : COVERS_ITS_BOX)
  const layouts = labels.map((_, chosen) => askLayout(geometry, labels, advance, keepOff, chosen))
  return { covered: box + Math.max(...layouts.map(cost)), cut: Math.max(...layouts.map(({ cut }) => cut)) }
}

/** The box with its speaker tab, in device pixels. */
export function boxRect({ originX, originY, boxWidth, boxHeight, k }: DialogueGeometry): UiRect {
  return { x: originX, y: originY, width: boxWidth * k, height: (boxHeight + DIALOGUE_TAB_HEIGHT) * k }
}

function sharedArea(a: UiRect, b: UiRect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return width > 0 && height > 0 ? width * height : 0
}

/** Where the pictures of `entities` are on the screen now, in device pixels; nothing for one without a picture. */
export function figuresOnScreen(scene: Scene, entities: Iterable<Entity>, ratio: number): UiRect[] {
  const rects: UiRect[] = []
  for (const entity of entities) {
    const graphics = entity.get(GraphicsComponent)
    if (!graphics?.current || !graphics.isVisible) continue
    const { topLeft, bottomRight } = graphics.bounds
    const from = scene.engine.screen.worldToScreenCoordinates(topLeft)
    const to = scene.engine.screen.worldToScreenCoordinates(bottomRight)
    rects.push({
      x: from.x * ratio,
      y: from.y * ratio,
      width: (to.x - from.x) * ratio,
      height: (to.y - from.y) * ratio,
    })
  }
  return rects
}

/** Whether `entity` is what the talk on screen is about: its list holds the hero. */
export function isInTalk(entity: Entity): boolean {
  return entity.get(ActionRunComponent)?.blocking ?? false
}
