import type { AnimationFrame, CharacterAnimation } from '../types/data/index.ts'

/** The two sides of a figure that are each other's mirror image. */
export type MirrorSide = 'left' | 'right'

const SIDES: readonly MirrorSide[] = ['left', 'right']
const DIRECTIONS = ['up', 'down', ...SIDES] as const
const ACTIONS = ['idle', 'walk'] as const

type Animations = readonly CharacterAnimation[]

/** Two frames that look the same have the same key, however long they stand. */
export function pictureKey({ spriteId, mirrored }: Pick<AnimationFrame, 'spriteId' | 'mirrored'>): string {
  return mirrored ? `${spriteId}m` : String(spriteId)
}

/** The different pictures `anims` show in one direction, standing and walking. */
export function picturesOfDirection(anims: Animations, direction: string): Set<string> {
  const ids = ACTIONS.map((action) => `${action}-${direction}`)
  return new Set(anims.filter(({ id }) => ids.includes(id)).flatMap(({ frames }) => frames.map(pictureKey)))
}

/**
 * The list with standing and walking to `side` made out of the other side, or
 * `null` when that would change nothing. No picture is made: the frames say
 * that theirs is turned round. An action the other side lacks stays as it is.
 */
export function mirrorSide(anims: Animations, side: MirrorSide): CharacterAnimation[] | null {
  const made = ACTIONS.flatMap((action) => {
    const source = anims.find(({ id }) => id === `${action}-${otherSide(side)}`)
    if (!source || source.frames.length === 0) return []
    return [{ ...source, id: `${action}-${side}`, frames: source.frames.map(turnedRound) }]
  })
  const changed = made.filter((anim) => !isSame(anims.find(({ id }) => id === anim.id)?.frames, anim.frames))
  if (changed.length === 0) return null
  const added = changed.filter(({ id }) => !anims.some((anim) => anim.id === id))
  return [...anims.map((anim) => changed.find(({ id }) => id === anim.id) ?? anim), ...added]
}

/**
 * The sides worth offering to {@link mirrorSide}: those nobody has drawn yet.
 * That is one without pictures, with the single picture an import puts
 * everywhere, with the very pictures of the other side, or mirrored before.
 */
export function sidesToMirror(anims: Animations): MirrorSide[] {
  return SIDES.filter((side) => !isDrawn(anims, side) && mirrorSide(anims, side) !== null)
}

function isDrawn(anims: Animations, side: MirrorSide): boolean {
  const own = picturesOfDirection(anims, side)
  if ([...own].every((key) => key.endsWith('m'))) return false
  if (isOnlyImported(anims, side)) return false
  const other = picturesOfDirection(anims, otherSide(side))
  return own.size !== other.size || [...own].some((key) => !other.has(key))
}

/**
 * Whether nobody chose pictures for `direction` yet. An imported sheet starts
 * with one and the same picture in all eight roles.
 */
export function isOnlyImported(anims: Animations, direction: string): boolean {
  const own = picturesOfDirection(anims, direction)
  if (own.size !== 1) return own.size === 0
  const [only] = own
  return DIRECTIONS.some((other) => other !== direction && picturesOfDirection(anims, other).has(only))
}

const otherSide = (side: MirrorSide): MirrorSide => (side === 'left' ? 'right' : 'left')

/** `mirrored` is only there where it is true, so turning back leaves the frame as it was. */
function turnedRound({ mirrored, ...frame }: AnimationFrame): AnimationFrame {
  return mirrored ? frame : { ...frame, mirrored: true }
}

function isSame(a: readonly AnimationFrame[] | undefined, b: readonly AnimationFrame[]): boolean {
  return a?.length === b.length && a.every((f, i) => pictureKey(f) === pictureKey(b[i]) && f.duration === b[i].duration)
}
