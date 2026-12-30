import type { SkinIcon } from '../services/skin-sheet.ts'
import type { UiAnchor } from '../services/ui-anchor.ts'

/** Where a slot can hang. Slots stack away from the edge, so the middle of the screen is none. */
export const HUD_ANCHORS = [
  'top-left',
  'top',
  'top-right',
  'bottom-left',
  'bottom',
  'bottom-right',
] as const satisfies readonly UiAnchor[]
export type HudAnchor = (typeof HUD_ANCHORS)[number]

/** Icons that come with an empty twin, so full and empty differ in shape and not in colour alone. */
export type PipIcon = { [I in SkinIcon]: `${I}-empty` extends SkinIcon ? I : never }[SkinIcon]

interface HudSlotBase {
  /** Stable id, unique across all game systems. */
  readonly id: string
  readonly anchor: HudAnchor
  /** Slots at one anchor stack in ascending order, the lowest nearest the edge. */
  readonly order: number
  /** It stands beside what on the map it speaks of, where there is room; `anchor` is for where there is none. */
  readonly near?: boolean
  /**
   * So many of it can be up at once, one for each player ({@link slotOfPlayer}).
   * What the project says about the slot counts for all of them.
   */
  readonly copies?: number
  /** Only a game for more than one player has it. */
  readonly forSeveral?: boolean
}

/**
 * One thing a game system shows at the edge of the screen. Data only: the
 * system writes the value with `setHudSlot`, `HudSystem` draws it.
 */
export type HudSlotSpec = HudSlotBase &
  (
    | { /** So many of a total, one icon each. */ readonly kind: 'pips'; readonly icon: PipIcon }
    | {
        /** An icon and a number, or an icon and one short line. */ readonly kind: 'counter' | 'prompt'
        readonly icon: SkinIcon
      }
    | {
        /** A few words, over more than one line where the screen is narrow. Off the screen in a pause. */
        readonly kind: 'line'
        /** It says what has just happened: it comes up off the hero, and stays there while one reads it. */
        readonly news?: boolean
      }
  )

/** The slot `id` as the player with that number has it. The first one's is the slot itself. */
export function slotOfPlayer(id: string, number: number): string {
  return number === 1 ? id : `${id}:${number}`
}

/** `slot` and its copies, each a slot by itself for whoever draws them. */
export function withCopies(slot: HudSlotSpec): HudSlotSpec[] {
  const { copies = 1 } = slot
  return Array.from({ length: copies }, (_, i) => (i === 0 ? slot : { ...slot, id: slotOfPlayer(slot.id, i + 1) }))
}
