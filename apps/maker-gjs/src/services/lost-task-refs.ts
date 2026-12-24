import {
  type Condition,
  conditionLeaves,
  effectiveGameSystems,
  effectiveLanguages,
  type GameProjectData,
  resolveText,
} from '@pixelrpg/engine'

/** A flag or an item a task asks about and the project does not have any more. */
export interface LostTaskRef {
  readonly taskId: string
  /** The task's title in the project's own language. */
  readonly title: string
  readonly kind: 'flag' | 'item'
  readonly refId: string
}

/**
 * What the tasks of `project` ask about in vain. A run takes such a condition
 * for "no" and goes on, so only the Checkup can say why a task never opens or
 * is never done. Nothing while tasks are switched off: they sleep.
 */
export function lostTaskRefs(
  project: Pick<GameProjectData, 'tasks' | 'flags' | 'items' | 'languages' | 'gameSystems'>,
): LostTaskRef[] {
  if (!project.tasks || !effectiveGameSystems(project).some(({ id }) => id === 'tasks')) return []
  const flags = new Set((project.flags ?? []).map(({ id }) => id))
  const items = new Set((project.items ?? []).map(({ id }) => id))
  const { default: locale } = effectiveLanguages(project.languages)
  return project.tasks.flatMap(({ id: taskId, title, showWhen, doneWhen }) => {
    const lost = new Map<string, LostTaskRef>()
    const leaves = [showWhen, doneWhen].flatMap((when?: Condition) => (when ? conditionLeaves(when) : []))
    for (const leaf of leaves) {
      const [kind, refId] = 'itemId' in leaf ? (['item', leaf.itemId] as const) : (['flag', leaf.flag] as const)
      if ((kind === 'item' ? items : flags).has(refId)) continue
      lost.set(`${kind}:${refId}`, { taskId, title: resolveText(title, locale, locale), kind, refId })
    }
    return [...lost.values()]
  })
}
