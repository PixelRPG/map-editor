import { type EntityDefinition, isCharacterEntity } from '@pixelrpg/engine'

import type { LinkRow } from '../link-row.ts'
import type { Lacking } from '../mend-library.ts'
import type { UsageOwnerRow } from '../usage-owner.model.ts'
import type { CheckupFact, CheckupLink, CheckupRow, CheckupSeverity } from './row.ts'

/**
 * How many rows of one repeating kind the group lists before collapsing
 * the rest into a single "and N more" row pointing at the World view,
 * where every dangling door is already drawn (§ 6.2). A project that
 * broke forty doors at once needs one sentence, not forty rows.
 */
export const CHECKUP_MAX_ROWS_PER_KIND = 5

/** Findings that say no more than who it is about, and how many more are like that. */
type OwnersKind = Extract<
  CheckupFact['kind'],
  | 'asks-for-nobody'
  | 'asks-for-absent'
  | 'asks-for-gone-task'
  | 'asks-for-gone-answer'
  | 'asks-for-gold'
  | 'needs-gone-thing'
  | 'leads-beyond'
  | 'picture-gone'
>

/** The same for somebody on a map, named with the map. */
type PlacedKind = Extract<
  CheckupFact['kind'],
  | 'half-enemy-here'
  | 'silent-here'
  | 'beyond-map'
  | 'out-of-reach'
  | 'on-wall'
  | 'without-words'
  | 'empty-line'
  | 'never-lifted'
  | 'gold-in-vain'
  | 'seen-at-start'
>

/** A row about several opens to name each; one about a single place leads there itself. */
export const ifSeveral = (places: readonly UsageOwnerRow[]): Pick<CheckupRow, 'places'> =>
  places.length > 1 ? { places } : {}

/** The one row about all of `owners`, which names the first; none when there are none. */
export function ownersRow(
  kind: OwnersKind,
  owners: readonly UsageOwnerRow[] = [],
  severity: CheckupSeverity = 'hint',
): CheckupRow[] {
  const [owner, ...others] = owners
  if (!owner) return []
  const fact = { kind, owner, others: others.length }
  return [{ id: kind, fact, severity, link: owner.link, ...ifSeveral(owners) }]
}

/** The same about `places` on maps. */
export function placedRow(
  kind: PlacedKind,
  places: readonly UsageOwnerRow[],
  severity: CheckupSeverity = 'hint',
): CheckupRow[] {
  const [first, ...others] = places
  if (!first) return []
  const fact = { kind, name: first.ownerName, mapName: first.mapName ?? '', others: others.length }
  return [{ id: kind, fact, severity, link: first.link, ...ifSeveral(places) }]
}

/** Everything beyond the rows a kind has of its own, as one row that opens to all of them. */
export function moreRow(
  kind: Extract<CheckupFact, { readonly count: number }>['kind'] & `more-${string}`,
  severity: CheckupSeverity,
  all: readonly UsageOwnerRow[],
): CheckupRow[] {
  const places = all.slice(CHECKUP_MAX_ROWS_PER_KIND)
  return places.length > 0 ? [{ id: kind, fact: { kind, count: places.length }, severity, link: null, places }] : []
}

/** Somebody or something on a map, as the services that look for them say it. */
export interface Placed {
  readonly mapId: string
  readonly placementId: string
  readonly name: string
}

/** What the maps are called, and who stands on them. */
export class MapNames {
  /** By id; a map without a name goes by that. */
  readonly byId: ReadonlyMap<string, string>

  constructor(maps: readonly { readonly id: string; readonly name?: string }[]) {
    this.byId = new Map(maps.map(({ id, name }) => [id, name?.trim() || id]))
  }

  readonly of = (mapId: string): string => this.byId.get(mapId) ?? mapId

  readonly place = ({ mapId, placementId, name }: Placed): UsageOwnerRow => ({
    ownerKind: 'thing',
    ownerName: name,
    mapName: this.of(mapId),
    link: { action: 'win.focus-placement', target: [mapId, placementId] },
  })
}

/** `row`: what the finding is about on the page of each. */
export const leadingTo = (place: UsageOwnerRow, row: LinkRow): UsageOwnerRow => ({
  ...place,
  link: place.link && { ...place.link, row },
})

export const inLibrary = (entity: Lacking['library'][number]): UsageOwnerRow => ({
  ownerKind: 'thing',
  ownerName: entity.name,
  mapName: null,
  link: {
    action: isCharacterEntity(entity as EntityDefinition) ? 'win.open-character' : 'win.open-object',
    target: entity.id,
  },
})

export const aMap = (name: string, link: CheckupLink): UsageOwnerRow => ({
  ownerKind: 'map',
  ownerName: name,
  mapName: null,
  link,
})
