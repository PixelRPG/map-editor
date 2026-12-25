// Pure model behind the "who" picker of a condition. GTK- and gettext-free so it can be specced.

import type { PersonCondition } from '@pixelrpg/engine'
import type { ThingChoice } from './thing-picker.model.ts'

/** One row of the picker: a condition is about the person, so whoever stands on two maps is one row. */
export interface PersonEntry {
  readonly value: string
  readonly label: string
  /** The maps they are on. */
  readonly detail: string
}

/** Whether asking `question` about somebody can ever be answered with "yes". */
const FITS: Record<PersonCondition['type'], (thing: ThingChoice) => boolean> = {
  'comes-along': ({ walks }) => walks === true,
  'talked-to': ({ talks }) => talks === true,
}

/** Who can be picked for `question`, by name. */
export function personEntries(
  things: readonly ThingChoice[],
  question: PersonCondition['type'],
  unnamed: string,
): PersonEntry[] {
  const maps = new Map<string, Set<string>>()
  for (const thing of things) {
    if (!thing.entityId || !FITS[question](thing)) continue
    const on = maps.get(thing.entityId) ?? new Set()
    maps.set(thing.entityId, on.add(thing.mapName))
  }
  return [...maps]
    .map(([value, on]) => ({ value, label: personName(things, value) || unnamed, detail: [...on].join(', ') }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
}

/** What the library calls `entityId`; `null` for somebody who is on no map. */
export function personName(things: readonly ThingChoice[], entityId: string): string | null {
  const found = findPerson(things, entityId)
  return found ? (found.entityName ?? found.label) : null
}

/** `entityId` as any map shows them. */
export function findPerson(things: readonly ThingChoice[], entityId: string): ThingChoice | null {
  return things.find((thing) => thing.entityId === entityId) ?? null
}
