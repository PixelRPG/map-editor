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
 * flutter around one place. How far it goes, and who is held at the edge of the
 * widest picture, is in `group-picture.ts`.
 *
 * One hero alone gets exactly the camera of `runtime/play-camera.strategy.ts`:
 * on their centre, on the step the player chose.
 *
 * See `docs/concepts/runtime-modes.md` § One picture for a group.
 */

import { boxAround, GROUP_MARGIN, type GroupMember, type GroupStage, stepFor } from './group-picture.ts'
import { zoomForPixelScale } from './pixel-scale.ts'
import { clampCameraAxis, easeProgress, PLAY_ZOOM_MS, restCameraAxis, transitionScale } from './play-camera.ts'

/** How long the camera takes to somewhere else when somebody comes or goes. */
export const GROUP_GLIDE_MS = 300

/** How long there has to be plenty of room before the camera comes nearer again. */
export const GROUP_NEARER_MS = 1000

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
