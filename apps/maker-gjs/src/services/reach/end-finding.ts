import type { CheckupLink, CheckupRow } from '../game-checkup.model.ts'
import { type UsageOwnerRow, type UsageOwnersInput, type UsagePlace, usageOwnerLookup } from '../usage-owner.model.ts'
import { questionChoices } from '../question-choices.ts'
import type { EndOutOfReach } from './can-be-finished.ts'
import { effectiveLanguages, questionKey, resolveText } from '@pixelrpg/engine'

/** What a gate or somebody waits for on the way to the end. */
export type WaitsFor = 'item' | 'flag' | 'talked-to' | 'comes-along' | 'answered'

/** That a game cannot be finished, with the names of what is in the way. */
export type EndFact =
  | { readonly kind: 'no-end'; readonly why: 'wall'; readonly name: string; readonly mapName: string }
  /** The door towards the map the end is on. */
  | {
      readonly kind: 'no-end'
      readonly why: 'door'
      readonly name: string
      readonly mapName: string
      readonly endMapName: string
    }
  | { readonly kind: 'no-end'; readonly why: 'no-way'; readonly endMapName: string; readonly lastMapName: string }
  | {
      readonly kind: 'no-end'
      readonly why: 'waits'
      readonly asker: UsageOwnerRow
      readonly waitsFor: WaitsFor
      /** Of an answer: the words of the question. */
      readonly name: string
      /** The answer it waits for. */
      readonly answer?: string
      readonly giver: 'nobody' | 'behind' | 'apart'
      /** Who gives or does it, if somebody. */
      readonly giverName?: string
    }

/** The row, and what other rows would say of the same thing. */
export interface EndFinding {
  readonly row: CheckupRow
  /** `walled-in` has the same place. */
  readonly place?: UsagePlace
  /** `item-nobody-gives` has the same item. */
  readonly itemName?: string
  /** `map-unreachable` has the same map. */
  readonly mapId?: string
}

/** The Checkup's row for a game nobody can finish; `null` for one somebody can. */
export function endFinding(reason: EndOutOfReach | null, input: UsageOwnersInput & Named): EndFinding | null {
  if (!reason) return null
  const ownerOf = usageOwnerLookup(input)
  const mapNameOf = (id: string) => input.maps.find((map) => map.id === id)?.name?.trim() || id
  const row = (fact: EndFact, link: CheckupLink | null, places?: readonly UsageOwnerRow[]): CheckupRow => ({
    id: 'no-end',
    fact,
    severity: 'problem',
    link,
    ...(places && { places }),
  })

  if (reason.why === 'no-way') {
    const { endMapId, lastMapId } = reason
    const names = { endMapName: mapNameOf(endMapId), lastMapName: mapNameOf(lastMapId) }
    const link = { action: 'win.show-in-world', target: endMapId }
    return { row: row({ kind: 'no-end', why: 'no-way', ...names }, link), mapId: endMapId }
  }
  if (reason.why === 'wall') {
    const { place, endMapId } = reason
    const { ownerName: name, mapName, link } = ownerOf(place)
    const at = { name, mapName: mapName ?? '' }
    const fact: EndFact = endMapId
      ? { kind: 'no-end', why: 'door', ...at, endMapName: mapNameOf(endMapId) }
      : { kind: 'no-end', why: 'wall', ...at }
    return { row: row(fact, link), place }
  }

  const { leaf, giver, givenAt } = reason
  const found = ownerOf(reason.asker)
  const asker = reason.row && found.link ? { ...found, link: { ...found.link, row: reason.row } } : found
  const from = givenAt && ownerOf(givenAt)
  const { waitsFor, name, answer } = waitedFor(leaf, input)
  const fact: EndFact = {
    ...{ kind: 'no-end', why: 'waits', asker, waitsFor, name, giver },
    ...(answer !== undefined && { answer }),
    ...(from && { giverName: from.ownerName }),
  }
  return {
    // Either of the two can be moved to mend it.
    row: row(fact, asker.link, from && giver !== 'nobody' ? [asker, from] : undefined),
    ...(waitsFor === 'item' && giver === 'nobody' && { itemName: name }),
  }
}

type Waits = Extract<EndOutOfReach, { why: 'waits' }>
type Named = { readonly project: { readonly flags?: readonly { readonly id: string; readonly name?: string }[] } }

function waitedFor(
  leaf: Waits['leaf'],
  { project, maps }: UsageOwnersInput & Named,
): { waitsFor: WaitsFor; name: string; answer?: string } {
  if ('itemId' in leaf) {
    const { default: locale } = effectiveLanguages(project.languages)
    const item = project.items?.find(({ id }) => id === leaf.itemId)
    return { waitsFor: 'item', name: item ? resolveText(item.name, locale, locale) : leaf.itemId }
  }
  if ('entityId' in leaf) {
    const placed = maps.flatMap(({ objectPlacements = [] }) => objectPlacements.flatMap(({ inline }) => inline ?? []))
    const person = [...(project.entityLibrary ?? []), ...placed].find(({ id }) => id === leaf.entityId)
    return { waitsFor: leaf.type, name: person?.name ?? leaf.entityId }
  }
  if ('askId' in leaf) {
    const asked = questionKey(leaf.askedBy, leaf.askId)
    const question = questionChoices(project, maps).find(({ value }) => value === asked)
    const answer = question?.answers.find(({ value }) => value === leaf.optionId)
    return { waitsFor: 'answered', name: question?.label ?? '', answer: answer?.label ?? '' }
  }
  const id = 'flag' in leaf ? leaf.flag : leaf.taskId
  return { waitsFor: 'flag', name: project.flags?.find((flag) => flag.id === id)?.name || id }
}
