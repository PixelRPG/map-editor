import type { CheckupLink, CheckupRow } from '../checkup/row.ts'
import { type UsageOwnerRow, type UsageOwnersInput, type UsagePlace, usageOwnerLookup } from '../usage-owner.model.ts'
import { questionChoices } from '../question-choices.ts'
import type { EndAnswer, ShutGate } from './can-be-finished.ts'
import { effectiveLanguages, questionKey, resolveText } from '@pixelrpg/engine'

/** What a gate or somebody waits for on the way to the end. */
export type WaitsFor = 'item' | 'flag' | 'talked-to' | 'comes-along' | 'answered'

/** Who waits in vain, and for what. */
export interface WaitsFact {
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

/** What there is to say about the end of a game, with the names of what is in the way. */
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
  | ({ readonly kind: 'no-end'; readonly why: 'waits' } & WaitsFact)
  /** Nobody ends the game, which is no fault. */
  | { readonly kind: 'no-end-yet' }
  /** A gate that never opens, though the game can be finished or has no end. */
  | { readonly kind: 'stays-shut'; readonly name: string; readonly mapName: string; readonly waits: WaitsFact }
  /** Somebody with a step to another place that never comes to it. */
  | { readonly kind: 'takes-nowhere'; readonly name: string; readonly mapName: string; readonly waits: WaitsFact }

/** What there is to tell, and what other rows would say of the same thing. */
export interface EndFinding {
  /** That the game cannot be finished or has no end. */
  readonly row?: CheckupRow
  /** `walled-in` has the same place. */
  readonly place?: UsagePlace
  /** `item-nobody-gives` has the same item. */
  readonly itemName?: string
  /** `map-unreachable` has the same map. */
  readonly mapId?: string
  /** The row about a gate that stays shut. */
  readonly shut?: CheckupRow
}

/** The Checkup's rows for a game nobody can finish, one without an end, and a gate beside the way; `null` for none. */
export function endFinding(reason: EndAnswer, input: UsageOwnersInput & Named): EndFinding | null {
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

  if (reason.why === 'side-gate') return { shut: shutRow(reason.shut, input) }
  if (reason.why === 'none-yet') {
    const note = { id: 'no-end-yet', fact: { kind: 'no-end-yet' }, severity: 'note', link: null } as const
    return { row: note, ...(reason.shut && { shut: shutRow(reason.shut, input) }) }
  }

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

  const { asker, fact, from } = waitsIn(reason, input)
  return {
    // Either of the two can be moved to mend it.
    row: row({ kind: 'no-end', why: 'waits', ...fact }, asker.link, from && [asker, from]),
    ...(fact.waitsFor === 'item' && fact.giver === 'nobody' && { itemName: fact.name }),
  }
}

/** Only a hint: a gate may be meant to stay shut. */
function shutRow({ gate, waits, isByStep }: ShutGate, input: UsageOwnersInput & Named): CheckupRow {
  const { ownerName: name, mapName } = usageOwnerLookup(input)(gate)
  const { asker, fact, from } = waitsIn(waits, input)
  const kind = isByStep ? 'takes-nowhere' : 'stays-shut'
  return {
    id: kind,
    fact: { kind, name, mapName: mapName ?? '', waits: fact },
    severity: 'hint',
    link: asker.link,
    ...(from && { places: [asker, from] }),
  }
}

/** The names in it. `from`: whoever gives or does it, if that can be moved to mend it. */
function waitsIn(
  { leaf, giver, givenAt, asker: place, row }: Waits,
  input: UsageOwnersInput & Named,
): { asker: UsageOwnerRow; fact: WaitsFact; from?: UsageOwnerRow } {
  const ownerOf = usageOwnerLookup(input)
  const found = ownerOf(place)
  const asker = row && found.link ? { ...found, link: { ...found.link, row } } : found
  const from = givenAt && ownerOf(givenAt)
  const { waitsFor, name, answer } = waitedFor(leaf, input)
  const fact = {
    ...{ asker, waitsFor, name, giver },
    ...(answer !== undefined && { answer }),
    ...(from && { giverName: from.ownerName }),
  }
  return { asker, fact, ...(from && giver !== 'nobody' && { from }) }
}

type Waits = ShutGate['waits']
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
