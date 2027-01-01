import { rawBlockBodies } from '../types/data/ActionData.ts'
import type { EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'

/** What a placed thing is to somebody who plays, in the words a model reads. */
export enum ThingRole {
  Door = 'door',
  Enemy = 'enemy',
  Shop = 'shop',
  Inn = 'inn',
  Item = 'item',
  Talks = 'talks',
  /** Somebody who comes along with a hero. Of a run only: nobody is placed as one. */
  Friend = 'friend',
  /** The same, and goes for enemies near the hero. */
  Helper = 'helper',
  /** Something happens there, without a word. */
  Acts = 'acts',
  /** Where the hero begins. */
  Start = 'start',
  Scenery = 'scenery',
}

/** The first that is true of a thing: a merchant who also says something is a shop. */
const BY_COMPONENT: ReadonlyArray<readonly [type: string, role: ThingRole]> = [
  ['teleport', ThingRole.Door],
  ['hostile', ThingRole.Enemy],
  ['shop', ThingRole.Shop],
  ['inn', ThingRole.Inn],
  ['item', ThingRole.Item],
  ['dialogue', ThingRole.Talks],
  ['spawn-point', ThingRole.Start],
]

/** Whether a thing is only there: nobody does anything with it. */
export const isOnlyThere = ({
  role,
  canBeLifted,
}: {
  readonly role: ThingRole
  readonly canBeLifted: boolean
}): boolean => role === ThingRole.Scenery && !canBeLifted

/** Whether it is somebody who came along with a hero. */
export const comesAlong = ({ role }: { readonly role: ThingRole }): boolean =>
  role === ThingRole.Friend || role === ThingRole.Helper

/** What `definition` is. Who only leads elsewhere in a talk of theirs talks; {@link PlaceThing.leadsTo} says the rest. */
export function roleOf(
  { components }: Pick<EntityDefinition, 'components'>,
  { routines }: Pick<GameProjectData, 'routines'>,
): ThingRole {
  const known = BY_COMPONENT.find(([type]) => components.some((component) => component.type === type))
  if (known) return known[1]
  const steps = components.flatMap((component) => (component.type === 'actions' ? [...stepsIn(component.actions)] : []))
  if (steps.length === 0) return ThingRole.Scenery
  const said = steps.flatMap((step) =>
    step.type === 'call-routine'
      ? [...stepsIn(routines?.find(({ id }) => id === step.routineId)?.actions)].map(({ type }) => type)
      : [step.type],
  )
  if (said.includes('show-text') || said.includes('ask')) return ThingRole.Talks
  return said.includes('teleport') ? ThingRole.Door : ThingRole.Acts
}

type RawStep = { readonly type?: unknown; readonly routineId?: unknown }

function* stepsIn(actions: unknown): Generator<RawStep> {
  if (!Array.isArray(actions)) return
  for (const step of actions as (RawStep | null)[]) {
    if (step) yield step
    for (const body of rawBlockBodies(step)) yield* stepsIn(body)
  }
}
