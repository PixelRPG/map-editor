// Pure geometry behind the roster chip's avatar stack: where each
// participant's disc sits and how wide the stack ends up. GTK-free,
// because GTK forbids negative margins — overlapping `Adw.Avatar`s
// would need a `Gtk.Fixed` — so the stack is drawn, and "the discs
// overlap by a third and the width still fits the pill" is a unit test.

/** Diameter of one participant disc. */
export const AVATAR_PX = 22

/** Distance between two neighbouring disc centres — less than the diameter, so they overlap. */
export const AVATAR_PITCH = 14

/** From one disc to the next where the first belongs to somebody who plays: nothing lies over their mark. */
export const PLAYING_PITCH = AVATAR_PX + 2

/** Discs drawn before the "+N" caption takes over: three friends and the assistant all have a face. */
export const AVATAR_MAX = 4

/** Height of the whole stack, leaving a hairline for the outline. */
export const AVATAR_STACK_HEIGHT = AVATAR_PX + 2

/** Where one disc lands, left to right. */
export interface AvatarSlot {
  index: number
  x: number
  y: number
  size: number
}

/** One disc for each participant, who plays or not, capped at {@link AVATAR_MAX}. */
export function avatarSlots(playing: readonly boolean[]): AvatarSlot[] {
  let next = 0
  return playing.slice(0, AVATAR_MAX).map((plays, index) => {
    const x = next
    next += plays ? PLAYING_PITCH : AVATAR_PITCH
    return { index, x, y: 1, size: AVATAR_PX }
  })
}

/** How many participants the "+N" caption stands for (0 = no caption). */
export function overflowCount(count: number): number {
  return Math.max(0, count - AVATAR_MAX)
}

/** Width of the drawn stack, excluding the "+N" caption. */
export function avatarStackWidth(playing: readonly boolean[]): number {
  const last = avatarSlots(playing).at(-1)
  return last ? last.x + last.size : 0
}

/** Where the mark of somebody who plays sits, and the triangle in it. */
export interface PlayMark {
  readonly x: number
  readonly y: number
  readonly size: number
  readonly triangle: readonly { readonly x: number; readonly y: number }[]
}

/** At the lower right of its own disc, away from the one before. */
export function playMark(slot: AvatarSlot): PlayMark {
  const size = Math.round(slot.size / 2)
  const [x, y] = [slot.x + slot.size - size, slot.y + slot.size - size]
  const [cx, cy, r] = [x + size / 2, y + size / 2, size * 0.3]
  // Its three corners are as far from the middle, so it does not look pushed to the left.
  const triangle = [
    { x: cx + r, y: cy },
    { x: cx - r / 2, y: cy - r * 0.87 },
    { x: cx - r / 2, y: cy + r * 0.87 },
  ]
  return { x, y, size, triangle }
}

/**
 * The pause glyph over the AI disc while the assistant is paused —
 * two bars, centred on the first disc.
 */
export function pauseBars(slot: AvatarSlot): { x: number; y: number; w: number; h: number }[] {
  const barW = Math.round(slot.size * 0.09)
  const barH = Math.round(slot.size * 0.36)
  const gap = Math.round(slot.size * 0.11)
  const cx = slot.x + slot.size / 2
  const cy = slot.y + slot.size / 2
  return [
    { x: cx - gap / 2 - barW, y: cy - barH / 2, w: barW, h: barH },
    { x: cx + gap / 2, y: cy - barH / 2, w: barW, h: barH },
  ]
}
