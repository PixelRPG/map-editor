import { parsePixelrpgUrl } from './pixelrpg-url.ts'
import type { RecentProjectEntry } from './recent-projects.ts'

/**
 * What the welcome column renders from the persisted recents list:
 * the Continue card, the rows below it, how many bookmarks point
 * at files that are gone (the "Tidy up" count), and the way to all games.
 *
 * `continueProject` is the entry the Continue card previews; it is
 * deliberately NOT repeated in `rows`, because the design stacks the
 * two sections directly on top of each other (REDESIGN § 4.1) and the
 * same project twice in a row reads as a bug.
 */
export interface WelcomeRecents {
  readonly continueProject: RecentProjectEntry | null
  readonly rows: readonly RecentProjectEntry[]
  readonly missingCount: number
  /** How many games there are in all, when some of them are not on the first screen; else `0`. */
  readonly allCount: number
}

/** The join field accepts the same token shape `pixelrpg://join/<id>` carries. */
const JOIN_CODE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/**
 * Split the recents list into the welcome view's two sections.
 *
 * Expects newest-first order — `recordRecentProject` prepends, so the
 * first entry that still exists on disk is "the project you were last
 * working on" and becomes the Continue card.
 *
 * Missing entries never get a row (a bookmark to an unmounted drive
 * cannot be opened); they are only counted, for the Tidy-up row. Unless the app
 * still has the game as it was on an earlier day.
 */
export function buildWelcomeRecents(
  recents: readonly RecentProjectEntry[],
  maxRows: number,
  games = 0,
): WelcomeRecents {
  const present = markNamesakes(recents.filter(({ missing, earlier }) => !missing || earlier))
  // The big card opens a game. One whose files are gone has only its earlier days.
  const continueProject = present.find(({ missing }) => !missing)
  const rest = present.filter((recent) => recent !== continueProject)
  const rows = rest.slice(0, Math.max(0, maxRows))
  return {
    continueProject: continueProject ?? null,
    rows,
    missingCount: recents.length - present.length,
    allCount: games > rows.length + (continueProject ? 1 : 0) ? games : 0,
  }
}

/**
 * Two games called the same are told apart by the moment each was changed. Not
 * by their folder: a renamed game keeps the one it was made in, so that would
 * show a second name that says something else.
 */
export function markNamesakes(recents: readonly RecentProjectEntry[]): RecentProjectEntry[] {
  // A version of one's own carries that in its title.
  const title = ({ name, ownVersion }: RecentProjectEntry) => JSON.stringify([name, ownVersion ?? 0])
  const counts = new Map<string, number>()
  for (const recent of recents) counts.set(title(recent), (counts.get(title(recent)) ?? 0) + 1)
  return recents.map((recent) => ((counts.get(title(recent)) ?? 0) > 1 ? { ...recent, namesake: true } : recent))
}

/**
 * Normalise what the user pasted into the join dialog to a room id, or
 * `null` when it cannot be one. Accepts a full
 * `pixelrpg://join/<roomid>` URL as well as a bare code, and tolerates
 * the punctuation a chat client wraps a pasted code in.
 */
export function normaliseJoinCode(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const intent = parsePixelrpgUrl(trimmed)
  const roomId = intent?.kind === 'join' ? intent.roomId : trimmed.replace(/^\W+|\W+$/g, '')
  return JOIN_CODE_PATTERN.test(roomId) ? roomId : null
}
