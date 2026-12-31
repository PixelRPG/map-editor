/**
 * The Checkup group's model — "what stops this game from working",
 * REDESIGN.md § 4.5 step 2: the validator's output with a face.
 *
 * Pure, GTK-free and string-free on purpose. Two reasons:
 *
 * 1. The interesting cases are all absences — exactly the shape a fixture
 *    test can state and a running editor cannot.
 * 2. Every row carries a map or door NAME, so the sentence needs
 *    interpolation. The model emits a FACT and the widget formats it
 *    with `_()`, the same split `dormantComponentFacts` uses — a model
 *    that returned finished sentences would either hard-code English or
 *    pull gettext into a unit test.
 *
 * The checkup is derived read-only state: it syncs itself, because
 * everything it reads is already synced (§ 8 — no `Command`, no
 * `__project/*` op of its own).
 *
 * Its parts are in `checkup/`, one file for each concern; what a row is, is in
 * `checkup/row.ts`, and where it stands on the page in `checkup/order.ts`.
 */

import { type DoorsInput, doorRows } from './checkup/doors.ts'
import { type LeftOverInput, leftOverRows } from './checkup/left-over.ts'
import { mapRows, type MapsInput } from './checkup/maps.ts'
import { needRows, type NeedsInput } from './checkup/needs.ts'
import { type NotOpenInput, notOpenRows } from './checkup/not-open.ts'
import { inOrder } from './checkup/order.ts'
import { type PeopleAndThingsInput, peopleAndThingsRows } from './checkup/people-and-things.ts'
import type { CheckupRow } from './checkup/row.ts'
import { MapNames } from './checkup/rows.ts'
import { startAndEnd, type StartAndEndInput } from './checkup/start-and-end.ts'
import { type WholeGameInput, wholeGameRows } from './checkup/whole-game.ts'

export type { CheckupDoor } from './checkup/doors.ts'
export type { CheckupFact, CheckupLink, CheckupRow, CheckupSeverity } from './checkup/row.ts'
export { CHECKUP_MAX_ROWS_PER_KIND } from './checkup/rows.ts'

/** What {@link buildGameCheckup} reads — narrow, so a test passes literals. */
export interface GameCheckupInput
  extends WholeGameInput,
    StartAndEndInput,
    NotOpenInput,
    DoorsInput,
    MapsInput,
    PeopleAndThingsInput,
    NeedsInput,
    LeftOverInput {}

/**
 * Build the Checkup rows for a project: problems first, then hints, and
 * a single `ready` row when there is neither. What is no fault stands
 * below, and is never in the way of "Ready to play".
 */
export function buildGameCheckup(input: GameCheckupInput = {}): CheckupRow[] {
  const names = new MapNames(input.maps ?? [])
  const { rows: aboutTheEnd, end } = startAndEnd(input, names)
  const rows = [
    ...wholeGameRows(input, names),
    ...aboutTheEnd,
    ...notOpenRows(input, names),
    ...doorRows(input, names, end),
    ...mapRows(input, names, end),
    ...peopleAndThingsRows(input, names),
    ...needRows(input, names, end),
    ...leftOverRows(input),
  ]
  if (rows.every(({ severity }) => severity === 'note')) {
    rows.push({ id: 'ready', fact: { kind: 'ready' }, severity: 'ready', link: null })
  }
  return inOrder(rows)
}
