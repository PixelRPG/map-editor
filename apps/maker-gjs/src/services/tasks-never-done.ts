import {
  type ActionData,
  blockBodies,
  type Condition,
  type ConditionLeaf,
  conditionLeaves,
  effectiveGameSystems,
  effectiveLanguages,
  evaluateCondition,
  type FlagValue,
  type GameProjectData,
  isPersonCondition,
  type PersonCondition,
  peopleOf,
  placementOwner,
  resolveText,
} from '@pixelrpg/engine'

import { conditionCan } from './condition-can.ts'
import { type InGameInput, itemsGiven, type ListsInGame, listsInGame } from './lists-in-game.ts'
import { placementChoices } from './project-store-entities.ts'

/** A task the player can never finish. */
export interface TaskNeverDone {
  readonly taskId: string
  /** The task's title in the project's own language. */
  readonly title: string
  /** The item it waits for, when that is all that is in the way: nobody in the game gives it. */
  readonly itemNobodyGives?: string
}

export interface TasksNeverDoneInput extends InGameInput {
  readonly project: InGameInput['project'] & Pick<GameProjectData, 'flags' | 'gameSystems'>
}

/** What the whole game can do to flags and bags, wherever it happens. */
interface Reach {
  readonly values: Map<string, Set<FlagValue>>
  /** Number flags something counts up or down: they may get anywhere. */
  readonly counted: Set<string>
  readonly items: Set<string>
  /** Whom each condition about people can be true for; `null` = it may be anybody. */
  readonly people: Readonly<Record<PersonCondition['type'], ReadonlySet<string> | null>>
}

/**
 * Tasks whose "done when" nothing in the game can make true: no step sets the
 * flag, nobody gives, sells or drops the item, no step brings the person along,
 * or the person has nothing to say on any map. Only what is certain is named;
 * whether the hero ever gets to such a step is not asked. A task that asks for
 * a flag, an item, a person or a task that is gone has a row of its own (`lostTaskRefs`).
 */
export function tasksNeverDone(input: TasksNeverDoneInput): TaskNeverDone[] {
  const { project } = input
  if (!project.tasks?.length || !effectiveGameSystems(project).some(({ id }) => id === 'tasks')) return []
  const reach = reachOf(input)
  const items = new Map((project.items ?? []).map((item) => [item.id, item]))
  const people = peopleOf(project, input.maps)
  const tasks = new Set(project.tasks.map(({ id }) => id))
  const done = new Set<string>()
  // An id the project does not have is the other row's business, so it counts as reached.
  const leafCan = (leaf: ConditionLeaf): boolean => {
    if ('itemId' in leaf) return !items.has(leaf.itemId) || reach.items.has(leaf.itemId)
    if ('taskId' in leaf) return leaf.equals === false || !tasks.has(leaf.taskId) || done.has(leaf.taskId)
    if (isPersonCondition(leaf)) {
      return (
        leaf.equals === false || !people.has(leaf.entityId) || (reach.people[leaf.type]?.has(leaf.entityId) ?? true)
      )
    }
    const values = reach.values.get(leaf.flag)
    if (!values || reach.counted.has(leaf.flag)) return true
    return [...values].some((value) => evaluateCondition(leaf, { flags: { [leaf.flag]: value }, bag: {}, gold: 0 }))
  }
  const { default: locale } = effectiveLanguages(project.languages)
  // From none at all, as in the game: two that wait for each other never begin.
  for (let known = -1; known < done.size; ) {
    known = done.size
    for (const { id, doneWhen } of project.tasks) if (conditionCan(doneWhen, leafCan)) done.add(id)
  }
  return project.tasks
    .filter(({ id }) => !done.has(id))
    .map(({ id, title, doneWhen }) => {
      const isMissed = (leaf: ConditionLeaf) => 'itemId' in leaf && !leafCan(leaf)
      const missed = conditionLeaves(doneWhen).find(isMissed)
      const item = missed && 'itemId' in missed ? items.get(missed.itemId) : undefined
      return {
        taskId: id,
        title: resolveText(title, locale, locale),
        ...(item &&
          conditionCan(doneWhen, (leaf) => isMissed(leaf) || leafCan(leaf)) && {
            itemNobodyGives: resolveText(item.name, locale, locale),
          }),
      }
    })
}

/** Everybody a "Comes along" step names; `null` as soon as one is told by whoever calls the list. */
function friendsIn(input: TasksNeverDoneInput, inGame: readonly ListsInGame[]): Set<string> | null {
  const placed = new Map(
    input.maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map((p) => [p.id, placementOwner(p).id])),
  )
  const friends = new Set<string>()
  let isAnybody = false
  for (const { place, lists } of inGame) {
    const visit = (action: ActionData): void => {
      for (const body of blockBodies(action)) body.forEach(visit)
      if (action.type !== 'friend-join') return
      if (action.target === 'placement') friends.add(placed.get(action.targetPlacementId ?? '') ?? '')
      else if (place.owner.kind === 'thing') friends.add(place.owner.id)
      else isAnybody = true
    }
    for (const list of lists) list.forEach(visit)
  }
  return isAnybody ? null : friends
}

/** Everybody on a map who says something there. */
function talkersIn({ project, maps }: TasksNeverDoneInput): Set<string> {
  const things = placementChoices(maps, project.entityLibrary ?? [], project.routines)
  return new Set(things.flatMap(({ talks, entityId }) => (talks && entityId ? [entityId] : [])))
}

function reachOf(input: TasksNeverDoneInput): Reach {
  const inGame = listsInGame(input)
  const reach: Reach = {
    values: new Map((input.project.flags ?? []).map(({ id, initial }) => [id, new Set([initial])])),
    counted: new Set(),
    items: itemsGiven(inGame),
    people: { 'comes-along': friendsIn(input, inGame), 'talked-to': talkersIn(input) },
  }
  const visit = (action: ActionData): void => {
    if (action.type === 'set-flag') reach.values.get(action.flag)?.add(action.value)
    else if (action.type === 'change-counter') reach.counted.add(action.flag)
    for (const body of blockBodies(action)) body.forEach(visit)
  }
  for (const { lists } of inGame) for (const list of lists) list.forEach(visit)
  return reach
}
