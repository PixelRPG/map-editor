import {
  BEAT_MS,
  changeBetween,
  type Drawing,
  DrawingError,
  drawingOf,
  mayMove,
  movedBy,
  type Movement,
  type MovingSpeed,
  type MovingWay,
  type Picture,
  pictureOf,
  waysToMove,
  type WayToMove,
} from '@pixelrpg/drawing'

/** One step of something that moves, and how long it stays. */
export interface Moment {
  readonly picture: Picture
  readonly ms: number
}

/** What one chooses: that it stands still, a ready-made way, or the steps somebody drew for it. */
export type ChosenWay = MovingWay | 'still' | 'own'

export interface ChosenMovement {
  readonly way: ChosenWay
  /** Steps somebody drew have times of their own. */
  readonly speed: MovingSpeed
}

/** How a picture of the game moves, as whoever looks after it gives it. */
export interface MovesInGame {
  read(): ChosenMovement
  /** One step, and the picture's own Undo takes it back. */
  choose(movement: ChosenMovement): void
  /** The steps somebody drew, also while it moves in another way, so that one can go back to them. Empty without any. */
  own(): readonly Moment[]
  /** Of a picture that is a piece of a ground made with a brush. */
  readonly ground?: GroundOfPicture
}

/** A pond is many pictures, and somebody who chooses a movement for one of them means the pond. */
export interface GroundOfPicture {
  readonly name: string
  /** Whether somebody drew it in the app, and it may be lava. */
  readonly isOwn: boolean
  /** Whether what one chooses goes to all of its pictures. */
  isWhole(): boolean
  /** One step, as a choice is. Left alone again, the others do what they did before they went along. */
  setWhole(isWhole: boolean): void
  /** How many of its other pictures stand still: in the sand around a pond nothing can flow. */
  standing(): number
  /** Three by three of its pictures, as the brush lays them, row by row. */
  sample(): readonly (Picture | null)[]
}

/** On a card nobody waits long for the next breath of wind. */
const LONGEST_REST_MS = 600

/** All ready-made ways somebody would believe of the picture, the likeliest first. */
export function waysOf(picture: Picture, isOwnGround = false): readonly WayToMove[] {
  const drawing = inLetters(picture)
  return drawing ? waysToMove(drawing, isOwnGround) : []
}

/** The steps for a picture that is to move like that from now on. None where {@link waysOf} would not offer it either. */
export function momentsToChoose(
  picture: Picture,
  { way, speed }: { readonly way: MovingWay; readonly speed: MovingSpeed },
  isOwnGround: boolean,
): readonly Moment[] {
  const drawing = inLetters(picture)
  return drawing && mayMove(drawing, way, isOwnGround) ? readyMoments(picture, way, speed) : []
}

/** The steps of a ready-made way, as long as they are in the game. None where nothing in the picture can move like that. */
export function readyMoments(picture: Picture, way: MovingWay, speed: MovingSpeed): readonly Moment[] {
  const drawing = inLetters(picture)
  const movement = drawing && movedBy(drawing, way)
  return movement ? momentsOf(picture, movement, speed) : []
}

export function momentsOf(picture: Picture, { pictures, steps }: Movement, speed: MovingSpeed): readonly Moment[] {
  const all = [picture, ...pictures.map(pictureOf)]
  return steps.map((step) => ({ picture: all[step.picture], ms: step.beats * BEAT_MS[speed] }))
}

/** The same for a card: it begins with the movement, and `picture` itself never stands long. */
export function forCard(moments: readonly Moment[], picture: Picture): readonly Moment[] {
  const isRest = moments.map((moment) => looksLike(moment.picture, picture))
  const first = isRest.indexOf(false)
  if (first < 0) return moments
  const turned = [...moments.keys()].map((at) => (at + first) % moments.length)
  return turned.reduce<Moment[]>((all, at) => {
    const last = all.at(-1)
    const ms = (isRest[at] && last && looksLike(last.picture, picture) ? last.ms : 0) + moments[at].ms
    const before = ms === moments[at].ms ? all : all.slice(0, -1)
    return [...before, { picture: moments[at].picture, ms: isRest[at] ? Math.min(ms, LONGEST_REST_MS) : ms }]
  }, [])
}

/** `null` for a photo somebody brought: it has more colours than there are letters, and stands still in the game as well. */
function inLetters(picture: Picture): Drawing | null {
  try {
    return drawingOf(picture)
  } catch (error) {
    if (error instanceof DrawingError) return null
    throw error
  }
}

const looksLike = (one: Picture, other: Picture): boolean =>
  one === other || changeBetween(one, other).cells.length === 0
