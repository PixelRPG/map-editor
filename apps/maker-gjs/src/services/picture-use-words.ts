import { gettext as _, ngettext } from 'gettext'

import type { PictureUse } from './sheet-users.ts'

/** Where a picture is seen, in one line. What it says is what changes with the picture. */
export function useWords({ maps, times, things, items }: Omit<PictureUse, 'choices'>): string {
  const onMaps = [
    // Translators: where a picture is seen in the game. Often followed by how many times: "On 2 maps, 38 times".
    counted(ngettext('On %d map', 'On %d maps', maps), maps),
    // Translators: how often a picture is seen on the maps, behind "On 2 maps".
    ...(times > 1 ? [counted(ngettext('%d time', '%d times', times), times)] : []),
  ].join(', ')
  const places = [
    ...(maps > 0 ? [onMaps] : []),
    // One on a map is counted there.
    ...(maps === 0 && things > 0 ? [counted(ngettext('For %d thing', 'For %d things', things), things)] : []),
    // Translators: a picture is what this many items of the game look like.
    ...(items > 0 ? [counted(ngettext('For %d item', 'For %d items', items), items)] : []),
  ]
  return places.length > 0 ? places.join(' · ') : _('Not in use yet')
}

/** Who changes with the picture, nothing for one alone: "Seen on: Child, Robin". */
export function seenOn(names: readonly string[]): string | undefined {
  if (names.length < 2) return undefined
  // Translators: who wears the clothes or has the look one is about to change: "Seen on: Child, Robin".
  return _('Seen on: %s').replace('%s', () => names.join(', '))
}

/**
 * Why somebody is asked before a picture changes everywhere: how often there is one. `isOnGround`: they came from
 * the ground of the open map, so where it is on one map only, it is on this one.
 */
export function whyAsked(use: PictureUse, isOnGround: boolean): string {
  const { maps, times, things, items, choices } = use
  if (isOnGround && maps === 1 && choices <= times) {
    // Translators: why the game asks before a picture is changed.
    return counted(
      ngettext('This picture is on this map already.', 'This picture is on this map %d times.', times),
      times,
    )
  }
  const all = Math.max(choices, times + items + (maps === 0 ? things : 0))
  // Translators: why the game asks before a picture is changed. It counts places on maps, and items.
  return counted(ngettext('This picture is in the game already.', 'This picture is in the game %d times.', all), all)
}

const counted = (words: string, count: number): string => words.replace('%d', String(count))
