import type { Condition, ConditionLeaf, FlagIsCondition } from '@pixelrpg/engine'

/** Somebody or something that was not chosen yet, in a condition that was begun. */
const idOf = (id: string) => id || '(not chosen yet)'

/** A condition of the game in a few words, with the ids the other tools take. */
export function conditionWords(when: Condition): string {
  if (!('type' in when) || !('of' in when)) return leafWords(when)
  if (when.type === 'not') return `not (${leafWords(when.of)})`
  return when.of.map(leafWords).join(when.type === 'all' ? ' and ' : ' or ') || 'always'
}

function leafWords(leaf: ConditionLeaf): string {
  if (!('type' in leaf) || leaf.type === 'flag-is') {
    const { flag, equals = true } = leaf
    if (typeof equals === 'boolean') return equals ? idOf(flag) : `not ${idOf(flag)}`
    return `${idOf(flag)} is ${JSON.stringify(equals)}`
  }
  const words = saidOf(leaf)
  return 'equals' in leaf && leaf.equals === false ? `not (${words})` : words
}

/** All but the first shape a condition ever had, which has no type. */
type TypedLeaf = Extract<ConditionLeaf, { type: string }>

function saidOf(leaf: Exclude<TypedLeaf, FlagIsCondition>): string {
  switch (leaf.type) {
    case 'counter':
      return `${idOf(leaf.flag)} ${leaf.op} ${leaf.value}`
    case 'has-item':
      return `has ${leaf.qty && leaf.qty > 1 ? `${leaf.qty} ` : ''}${idOf(leaf.itemId)}`
    case 'has-gold':
      return `has ${leaf.amount} gold`
    case 'comes-along':
      return `${idOf(leaf.entityId)} comes along`
    case 'talked-to':
      return `talked to ${idOf(leaf.entityId)}`
    case 'task-done':
      return `task ${idOf(leaf.taskId)} is done`
    case 'answered': {
      const question = `question ${idOf(leaf.askId)} of ${idOf(leaf.askedBy.id)}`
      return leaf.optionId === null ? `${question} was not asked` : `${question} was answered ${leaf.optionId}`
    }
    case 'players':
      return `${leaf.atLeast} or more play`
  }
}
