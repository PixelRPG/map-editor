import { effectiveLanguages, resolveText } from '@pixelrpg/engine'

import type { CheckupRow } from '../game-checkup.model.ts'
import { type UsageOwnerRow, type UsageOwnersInput, usageOwnerLookup } from '../usage-owner.model.ts'
import type { GoneTooEarly } from './gone-too-early.ts'

/** Somebody has something that is needed, and may be gone for good before the hero gets it. */
export interface GoneFact {
  readonly kind: 'gone-too-early'
  readonly name: string
  readonly mapName: string
  readonly itemName: string
  /** Who sends them away, when it is not their own talk. */
  readonly sender?: string
  /** How many more are like that. */
  readonly others: number
}

/** The Checkup's row about them, a hint: to lose something that way may be meant. It leads to the step that sends them away. */
export function goneFinding(gone: readonly GoneTooEarly[], input: UsageOwnersInput): CheckupRow | null {
  const [first] = gone
  if (!first) return null
  const ownerOf = usageOwnerLookup(input)
  const places = gone.map(({ giver, place, row }): UsageOwnerRow => {
    const { link } = ownerOf(place)
    return { ...ownerOf(giver), link: link && { ...link, row } }
  })
  const [{ ownerName: name, mapName }] = places
  const { default: locale } = effectiveLanguages(input.project.languages)
  const item = input.project.items?.find(({ id }) => id === first.itemId)
  const isOwn = first.sender.placementId === first.giver.placementId && first.sender.mapId === first.giver.mapId
  return {
    id: 'gone-too-early',
    fact: {
      ...{ kind: 'gone-too-early', name, mapName: mapName ?? '' },
      itemName: resolveText(item?.name ?? first.itemId, locale, locale),
      ...(!isOwn && { sender: ownerOf(first.sender).ownerName }),
      others: gone.length - 1,
    },
    severity: 'hint',
    link: places[0].link,
    ...(places.length > 1 && { places }),
  }
}
