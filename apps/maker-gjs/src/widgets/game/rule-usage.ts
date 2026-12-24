import { gettext as _, ngettext } from 'gettext'

import { type GameRuleUsage, isUnused, type OtherUser } from '../../services/game-rules-model.ts'

/** "3 objects · 12 placed on 2 maps · 1 routine", or "Nothing uses it yet". */
export function describeUsage(usage: GameRuleUsage): string {
  if (isUnused(usage)) return _('Nothing uses it yet')
  const { things, placements, maps, others } = usage
  const parts = things > 0 ? [ngettext('%d object', '%d objects', things).replace('%d', String(things))] : []
  if (placements > 0) {
    const placed = ngettext('%d placed', '%d placed', placements).replace('%d', String(placements))
    parts.push(`${placed} ${ngettext('on %d map', 'on %d maps', maps).replace('%d', String(maps))}`)
  }
  return [...parts, ...others.map(({ kind, count }) => counted(kind, count))].join(' · ')
}

function counted(kind: OtherUser, count: number): string {
  const words: Record<OtherUser, () => string> = {
    item: () => ngettext('%d item', '%d items', count),
    routine: () => ngettext('%d routine', '%d routines', count),
    task: () => ngettext('%d task', '%d tasks', count),
    map: () => ngettext('%d map', '%d maps', count),
    area: () => ngettext('%d zone', '%d zones', count),
  }
  return words[kind]().replace('%d', String(count))
}
