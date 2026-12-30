import { answerId, answersOf } from './answers-asked-for.ts'
import {
  type Condition,
  type ConditionLeaf,
  conditionLeaves,
  effectiveGameSystems,
  effectiveLanguages,
  type GameProjectData,
  isPersonCondition,
  type MapData,
  type HasGoldCondition,
  type PlayersCondition,
  peopleOf,
  resolveText,
} from '@pixelrpg/engine'

/** A flag, an item, a person, a question or another task a task asks about and the project does not have any more. */
export interface LostTaskRef {
  readonly taskId: string
  /** The task's title in the project's own language. */
  readonly title: string
  readonly kind: 'flag' | 'item' | 'person' | 'task' | 'question'
  readonly refId: string
}

/**
 * What the tasks of `project` ask about in vain. A run takes such a condition
 * for "no" and goes on, so only the Checkup can say why a task never opens or
 * is never done. Nothing while tasks are switched off: they sleep.
 */
export function lostTaskRefs(
  project: Pick<
    GameProjectData,
    'tasks' | 'flags' | 'items' | 'languages' | 'gameSystems' | 'entityLibrary' | 'routines'
  >,
  maps: readonly MapData[] = [],
): LostTaskRef[] {
  if (!project.tasks || !effectiveGameSystems(project).some(({ id }) => id === 'tasks')) return []
  const known = {
    flag: new Set((project.flags ?? []).map(({ id }) => id)),
    item: new Set((project.items ?? []).map(({ id }) => id)),
    person: peopleOf(project, maps),
    task: new Set(project.tasks.map(({ id }) => id)),
    question: answersOf(project, maps),
  }
  const { default: locale } = effectiveLanguages(project.languages)
  return project.tasks.flatMap(({ id: taskId, title, showWhen, doneWhen }) => {
    const lost = new Map<string, LostTaskRef>()
    const leaves = [showWhen, doneWhen].flatMap((when?: Condition) => (when ? conditionLeaves(when) : []))
    for (const leaf of leaves) {
      // For more than can play, and for coins nobody gives, there are rows of their own.
      if ('atLeast' in leaf || 'amount' in leaf) continue
      const [kind, refId] = askedBy(leaf)
      if (known[kind].has(refId)) continue
      lost.set(`${kind}:${refId}`, { taskId, title: resolveText(title, locale, locale), kind, refId })
    }
    return [...lost.values()]
  })
}

function askedBy(
  leaf: Exclude<ConditionLeaf, PlayersCondition | HasGoldCondition>,
): readonly [LostTaskRef['kind'], string] {
  if (isPersonCondition(leaf)) return ['person', leaf.entityId]
  if ('askId' in leaf) return ['question', leaf.askId && leaf.optionId !== '' ? answerId(leaf) : '']
  if ('taskId' in leaf) return ['task', leaf.taskId]
  return 'itemId' in leaf ? ['item', leaf.itemId] : ['flag', leaf.flag]
}
