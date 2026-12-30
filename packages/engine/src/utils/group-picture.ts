/**
 * What fits into the one picture for everybody who plays on one screen: how far the
 * camera has to go out for them, how far it may, and what becomes of whoever
 * wants to leave it. How the camera moves is in `group-camera.ts`.
 *
 * See `docs/concepts/runtime-modes.md` § One picture for a group.
 */

import { deviceViewport, pixelScale, zoomForPixelScale } from './pixel-scale.ts'
import { type Extent, type Focus, type MapArea, type PlayStepsRequest, playSteps } from './play-camera.ts'

/**
 * Ground in tiles kept free around the group. `out`: with less than this the
 * camera goes further out; a hero runs a tile while it does. `nearer`: what has
 * to be free on the nearer step before it comes back. `held`: what is still
 * free where somebody is held at the edge.
 */
export const GROUP_MARGIN = { out: 1, nearer: 2.5, held: 0.25 } as const

/** The smallest a tile gets for a group, in logical pixels. Smaller, a child does not find their hero. */
const GROUP_MIN_TILE = 16

/** A hero in world pixels: the centre the camera follows, and what is seen of them. */
export interface GroupMember {
  /** A stable id: somebody else in the group makes the camera glide. */
  readonly id: string
  readonly x: number
  readonly y: number
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** What the camera films, on what, and how far it may go. */
export interface GroupStage {
  readonly map: MapArea
  readonly tile: Extent
  /** What is drawn on, in logical pixels: the surface, or the fixed picture (with a ratio of 1). */
  readonly resolution: Extent
  readonly pixelRatio: number
  /** The step the player chose. The group is never seen from nearer. */
  readonly wish: number
  /** The step furthest out, see {@link widestGroupStep}. */
  readonly widest: number
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * The step furthest out a group may push the camera to. A number of steps would
 * not do: one step is a third more ground on a small window and a twelfth on a
 * 4K screen. So it is about twice the ground of the resting step in each
 * direction, but never tiles too small to find a hero, nor beyond the whole map.
 */
export function widestGroupStep(request: PlayStepsRequest): number {
  const ratio = request.pixelRatio ?? 1
  const { rest } = playSteps(request)
  const wholeMap = pixelScale({ viewport: deviceViewport(request.resolution, ratio), content: request.map })
  const clear = Math.ceil((GROUP_MIN_TILE * ratio) / Math.max(request.tile.width, request.tile.height))
  return Math.min(rest, Math.max(wholeMap, Math.ceil(rest / 2), clear))
}

/** The box around everybody, grown by `margin` tiles, as far as there is map. */
export function boxAround(members: readonly GroupMember[], { map, tile }: GroupStage, margin: number): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const { left, top, right, bottom } of members) {
    box.left = Math.min(box.left, left)
    box.top = Math.min(box.top, top)
    box.right = Math.max(box.right, right)
    box.bottom = Math.max(box.bottom, bottom)
  }
  const [mapLeft, mapTop] = [map.left ?? 0, map.top ?? 0]
  box.left = Math.max(box.left - margin * tile.width, map.width > 0 ? mapLeft : -Infinity)
  box.top = Math.max(box.top - margin * tile.height, map.height > 0 ? mapTop : -Infinity)
  box.right = Math.min(box.right + margin * tile.width, map.width > 0 ? mapLeft + map.width : Infinity)
  box.bottom = Math.min(box.bottom + margin * tile.height, map.height > 0 ? mapTop + map.height : Infinity)
  return box
}

/** Where the camera looks for several: the middle of the box around them. */
export function middleOfGroup(members: readonly GroupMember[]): Focus {
  const [left, right] = [Math.min(...members.map((one) => one.left)), Math.max(...members.map((one) => one.right))]
  const [top, bottom] = [Math.min(...members.map((one) => one.top)), Math.max(...members.map((one) => one.bottom))]
  return { x: (left + right) / 2, y: (top + bottom) / 2 }
}

/** The nearest whole step up to the wish at which everybody has `margin` tiles around them, or the widest. */
export function stepFor(members: readonly GroupMember[], stage: GroupStage, margin: number): number {
  const { resolution, pixelRatio, wish, widest } = stage
  // The camera stands on the middle of the box and only leaves it for the edge of the map,
  // where the box ends, too. So a box that is no larger than the view is inside it.
  const { left, top, right, bottom } = boxAround(members, stage, margin)
  const viewport = deviceViewport(resolution, pixelRatio)
  const fits = Math.floor(Math.min(viewport.width / (right - left), viewport.height / (bottom - top)))
  return Math.min(wish, Math.max(widest, fits))
}

/** Whether the widest picture of all shows the whole group, with `margin` tiles around it. */
export function fitsInPicture(members: readonly GroupMember[], stage: GroupStage, margin: number): boolean {
  const { left, top, right, bottom } = boxAround(members, stage, margin)
  const { width, height } = widestView(stage)
  return right - left <= width && bottom - top <= height
}

/** What the picture shows at most, in world pixels. */
function widestView({ wish, widest, pixelRatio, resolution }: GroupStage): Extent {
  const perPixel = zoomForPixelScale(Math.min(wish, widest), pixelRatio)
  return { width: resolution.width / perPixel, height: resolution.height / perPixel }
}

/** Move `x`, `y`, where a camera stands that shows `view`, no further than all of the group stays in sight. */
export function keepGroupInSight(
  members: readonly GroupMember[],
  stage: GroupStage,
  view: Extent,
  from: Focus,
  to: Focus,
): Focus {
  const { left, top, right, bottom } = boxAround(members, stage, 0)
  return {
    x: between(to.x, Math.min(from.x, right - view.width / 2), Math.max(from.x, left + view.width / 2)),
    y: between(to.y, Math.min(from.y, bottom - view.height / 2), Math.max(from.y, top + view.height / 2)),
  }
}

const between = (at: number, least: number, most: number): number => Math.min(Math.max(at, least), most)

/** Which part of a step a hero may take. */
export interface GroupStep {
  readonly x: boolean
  readonly y: boolean
}

/**
 * Whether the picture allows `members[index]` to go from where they are to
 * `next`. Each axis is asked by itself, so whoever is held at the side still
 * walks along it. Only a step that parts the group further than the widest
 * picture is refused: back to the others, and past them, is always allowed.
 */
export function mayStepInGroup(
  members: readonly GroupMember[],
  index: number,
  next: GroupMember,
  stage: GroupStage,
): GroupStep {
  if (members.length < 2) return { x: true, y: true }
  const widest = widestView(stage)
  const now = boxAround(members, stage, GROUP_MARGIN.held)
  const then = boxAround(
    members.map((member, i) => (i === index ? next : member)),
    stage,
    GROUP_MARGIN.held,
  )
  const isWithin = (size: number, before: number, view: number) => size <= view || size <= before
  return {
    x: isWithin(then.right - then.left, now.right - now.left, widest.width),
    y: isWithin(then.bottom - then.top, now.bottom - now.top, widest.height),
  }
}
