/**
 * One picture for everybody who plays on one screen: where the camera stands
 * and how much it shows, from where the heroes are.
 *
 * It looks at the middle of the BOX around them, not at the mean of their
 * places: with three on the left and one on the right the mean stands near the
 * three, and the one is pushed out of a picture that has room for all.
 *
 * It goes further out as soon as somebody comes near the edge, and nearer again
 * only when there has been plenty of room for a while, so that it does not
 * flutter around one place. It never goes further than {@link widestGroupStep};
 * whoever wants to go on from there is held ({@link mayStepInGroup}).
 *
 * One hero alone gets exactly the camera of `runtime/play-camera.strategy.ts`:
 * on their centre, on the step the player chose.
 *
 * See `docs/concepts/runtime-modes.md` § One picture for a group.
 */

import { deviceViewport, pixelScale, zoomForPixelScale } from './pixel-scale.ts'
import {
  clampCameraAxis,
  easeProgress,
  type Extent,
  type Focus,
  type MapArea,
  PLAY_ZOOM_MS,
  type PlayStepsRequest,
  playSteps,
  restCameraAxis,
  transitionScale,
} from './play-camera.ts'

/** How long the camera takes to somewhere else when somebody comes or goes. */
export const GROUP_GLIDE_MS = 300

/** How long there has to be plenty of room before the camera comes nearer again. */
export const GROUP_NEARER_MS = 1000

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

/** Where the camera is, carried from frame to frame by {@link advanceGroupCamera}. */
export interface GroupCamera {
  /** The answer: the middle of the view in world pixels, and device pixels per game pixel. */
  x: number
  y: number
  scale: number
  /** The whole step it stands on or is on its way to. 0 = nothing filmed yet. */
  step: number
  /** The wish `step` was found for. */
  wish: number
  fromScale: number
  zoomMs: number
  /** How long a nearer step has had plenty of room. */
  roomMs: number
  /** How far beside its place the running glide began. */
  glideX: number
  glideY: number
  glideMs: number
  /** Whom it filmed in the last frame. Nobody = it is nowhere yet, and the next place is a cut. */
  readonly ids: string[]
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** A camera that has filmed nothing yet: its first frame is a cut. So is the first one after a new map or surface. */
export function newGroupCamera(): GroupCamera {
  return {
    ...{ x: 0, y: 0, scale: 0, step: 0, wish: 0, fromScale: 0, zoomMs: PLAY_ZOOM_MS, roomMs: 0 },
    ...{ glideX: 0, glideY: 0, glideMs: GROUP_GLIDE_MS, ids: [] },
  }
}

/** Forget all: the next frame is a cut. */
export function resetGroupCamera(camera: GroupCamera): void {
  camera.ids.length = 0
  camera.step = 0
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
function boxAround(members: readonly GroupMember[], { map, tile }: GroupStage, margin: number): Box {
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
function stepFor(members: readonly GroupMember[], stage: GroupStage, margin: number): number {
  const { resolution, pixelRatio, wish, widest } = stage
  // The camera stands on the middle of the box and only leaves it for the edge of the map,
  // where the box ends, too. So a box that is no larger than the view is inside it.
  const { left, top, right, bottom } = boxAround(members, stage, margin)
  const viewport = deviceViewport(resolution, pixelRatio)
  const fits = Math.floor(Math.min(viewport.width / (right - left), viewport.height / (bottom - top)))
  return Math.min(wish, Math.max(widest, fits))
}

function nextStep(camera: GroupCamera, members: readonly GroupMember[], stage: GroupStage, elapsedMs: number): number {
  if (members.length < 2) return stage.wish
  const roomy = stepFor(members, stage, GROUP_MARGIN.nearer)
  // A step the player asks for, and the first one of a run, does not wait.
  if (camera.step === 0 || camera.wish !== stage.wish) return roomy
  const needed = stepFor(members, stage, GROUP_MARGIN.out)
  if (needed < camera.step) return needed
  camera.roomMs = roomy > camera.step ? camera.roomMs + elapsedMs : 0
  return camera.roomMs >= GROUP_NEARER_MS ? roomy : camera.step
}

/** The first half of a frame: how much it shows, which is the wish while nobody is there. Tells whether it set out for another step. */
export function zoomGroupCamera(
  camera: GroupCamera,
  members: readonly GroupMember[],
  stage: GroupStage,
  elapsedMs: number,
  isAtOnce = false,
): boolean {
  const before = camera.step
  zoom(camera, nextStep(camera, members, stage, elapsedMs), elapsedMs, isAtOnce || before === 0)
  camera.wish = stage.wish
  return camera.step !== before
}

function zoom(camera: GroupCamera, step: number, elapsedMs: number, isAtOnce: boolean): void {
  if (step !== camera.step) {
    camera.fromScale = camera.scale
    camera.zoomMs = 0
    camera.roomMs = 0
    camera.step = step
  }
  if (isAtOnce) camera.zoomMs = PLAY_ZOOM_MS
  else camera.zoomMs = Math.min(camera.zoomMs + elapsedMs, PLAY_ZOOM_MS)
  camera.scale = transitionScale(camera.fromScale, step, camera.zoomMs)
}

const isSameGroup = (ids: readonly string[], members: readonly GroupMember[]): boolean =>
  ids.length === members.length && members.every(({ id }, i) => id === ids[i])

/**
 * One frame: write into `camera` where it stands now. `isAtOnce` is for whoever
 * wants no motion: every zoom and glide is a cut. Nobody to film = it stays.
 */
export function advanceGroupCamera(
  camera: GroupCamera,
  members: readonly GroupMember[],
  stage: GroupStage,
  elapsedMs: number,
  isAtOnce = false,
): GroupCamera {
  if (members.length === 0) return camera
  zoomGroupCamera(camera, members, stage, elapsedMs, isAtOnce)
  standGroupCamera(camera, members, stage, elapsedMs, isAtOnce)
  return camera
}

/** Is nobody's id, so whoever is filmed next is another group. */
const SOMEBODY_ELSE = ''

/** From here on it glides to wherever the group is: somebody was put somewhere else. */
export function letGroupGlide(camera: GroupCamera): void {
  if (camera.ids.length > 0) camera.ids.splice(0, camera.ids.length, SOMEBODY_ELSE)
}

/** The next place is a cut, on the step it is on: another hero is looked at. */
export function letGroupCut(camera: GroupCamera): void {
  camera.ids.length = 0
}

/** The second half of a frame, after everybody has moved: where it stands. */
export function standGroupCamera(
  camera: GroupCamera,
  members: readonly GroupMember[],
  stage: GroupStage,
  elapsedMs: number,
  isAtOnce = false,
): void {
  if (members.length === 0) return
  // Nobody filmed yet = nowhere to glide from.
  const isCut = isAtOnce || camera.ids.length === 0
  const { map, resolution, pixelRatio } = stage
  const { left, top, right, bottom } = boxAround(members, stage, 0)
  const [only] = members.length === 1 ? members : []
  const perPixel = zoomForPixelScale(camera.scale, pixelRatio)
  const x: Axis = {
    ...{ focus: only?.x ?? (left + right) / 2, from: left, to: right },
    ...{ mapSize: map.width, mapStart: map.left, view: resolution.width / perPixel },
  }
  const y: Axis = {
    ...{ focus: only?.y ?? (top + bottom) / 2, from: top, to: bottom },
    ...{ mapSize: map.height, mapStart: map.top, view: resolution.height / perPixel },
  }
  if (!isSameGroup(camera.ids, members)) {
    camera.ids.splice(0, camera.ids.length, ...members.map(({ id }) => id))
    camera.glideX = camera.x - onMap(x, x.focus)
    camera.glideY = camera.y - onMap(y, y.focus)
    camera.glideMs = 0
  }
  camera.glideMs = isCut ? GROUP_GLIDE_MS : Math.min(camera.glideMs + elapsedMs, GROUP_GLIDE_MS)

  if (camera.glideMs < GROUP_GLIDE_MS) {
    const rest = 1 - easeProgress(camera.glideMs, GROUP_GLIDE_MS)
    camera.x = glideOn(x, camera.glideX * rest)
    camera.y = glideOn(y, camera.glideY * rest)
  } else {
    const isAtRest = camera.zoomMs >= PLAY_ZOOM_MS
    camera.x = isAtRest ? restCameraAxis(x.focus, x.mapSize, x.view, camera.step, x.mapStart) : onMap(x, x.focus)
    camera.y = isAtRest ? restCameraAxis(y.focus, y.mapSize, y.view, camera.step, y.mapStart) : onMap(y, y.focus)
  }
}

/** One direction of the picture: where the camera wants to be, from where to where the group is, and the view. */
interface Axis {
  readonly focus: number
  readonly from: number
  readonly to: number
  readonly mapSize: number
  readonly mapStart?: number
  readonly view: number
}

const onMap = ({ mapSize, view, mapStart }: Axis, at: number): number => clampCameraAxis(at, mapSize, view, mapStart)

/** `beside` its place, but never so far that somebody is out of a view they fit into. */
function glideOn(axis: Axis, beside: number): number {
  const { from, to, view } = axis
  const at = onMap(axis, axis.focus) + beside
  return onMap(axis, to - from > view ? at : Math.min(Math.max(at, to - view / 2), from + view / 2))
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
