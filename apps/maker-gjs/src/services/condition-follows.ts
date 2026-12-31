import {
  type Condition,
  type ConditionLeaf,
  type CounterCondition,
  type FlagIsCondition,
  isCondition,
  sameJsonValue,
} from '@pixelrpg/engine'

/** A comparison, and whether it has to be so or not so. */
interface Asked {
  readonly leaf: ConditionLeaf
  readonly isSo: boolean
}

/**
 * Whether `above` is certainly so whenever `below` is. `false` says nothing:
 * it may be so by how the story goes, and that is not looked at.
 */
export function follows(above: Condition, below: Condition): boolean {
  if (!isCondition(above) || !isCondition(below)) return false
  const [wanted, given] = [partsOf(above), partsOf(below)]
  // A list with nothing in it is one somebody has not filled in yet.
  if (wanted.all.length === 0 || given.all.length === 0) return false
  const isGiven = (one: Asked) =>
    given.isAny
      ? given.all.every((other) => leafFollows(one, other))
      : given.all.some((other) => leafFollows(one, other))
  if (!wanted.isAny) return wanted.all.every(isGiven)
  return given.isAny
    ? given.all.every((other) => wanted.all.some((one) => leafFollows(one, other)))
    : wanted.all.some(isGiven)
}

function partsOf(condition: Condition): { readonly isAny: boolean; readonly all: readonly Asked[] } {
  const type = 'type' in condition ? condition.type : undefined
  if (type === 'all' || type === 'any') {
    const { of } = condition as { of: ConditionLeaf[] }
    return { isAny: type === 'any', all: of.map((leaf) => plain(leaf, true)) }
  }
  if (type === 'not') return { isAny: false, all: [plain((condition as { of: ConditionLeaf }).of, false)] }
  return { isAny: false, all: [plain(condition as ConditionLeaf, true)] }
}

/** Every way to write the same comparison as one: "not yet" is the opposite, and a flag has its type and its value. */
function plain(leaf: ConditionLeaf, isSo: boolean): Asked {
  if (!('type' in leaf) || leaf.type === 'flag-is') {
    const { flag, equals = true } = leaf
    return { leaf: { type: 'flag-is', flag, equals }, isSo }
  }
  if (!('equals' in leaf)) return { leaf, isSo }
  const { equals, ...rest } = leaf
  return { leaf: rest as ConditionLeaf, isSo: equals === false ? !isSo : isSo }
}

/** Whether `one` is so whenever `other` is. */
function leafFollows(one: Asked, other: Asked): boolean {
  if (one.isSo && other.isSo) return isWithin(one.leaf, other.leaf)
  // Not three apples: then not five either.
  if (!one.isSo && !other.isSo) return isWithin(other.leaf, one.leaf)
  // The gate is open: then it is not shut.
  return !one.isSo && other.isSo && isOtherValue(one.leaf, other.leaf)
}

const isFlag = (leaf: ConditionLeaf): leaf is FlagIsCondition => 'type' in leaf && leaf.type === 'flag-is'
const isCounter = (leaf: ConditionLeaf): leaf is CounterCondition => 'op' in leaf

const isOtherValue = (a: ConditionLeaf, b: ConditionLeaf): boolean =>
  isFlag(a) && isFlag(b) && a.flag === b.flag && a.equals !== b.equals

/** Whether everything that fits `narrow` fits `wide`. */
function isWithin(wide: ConditionLeaf, narrow: ConditionLeaf): boolean {
  if ('itemId' in wide && 'itemId' in narrow)
    return wide.itemId === narrow.itemId && (wide.qty ?? 1) <= (narrow.qty ?? 1)
  if ('amount' in wide && 'amount' in narrow) return wide.amount <= narrow.amount
  if ('atLeast' in wide && 'atLeast' in narrow) return wide.atLeast <= narrow.atLeast
  if (isCounter(wide) && isCounter(narrow)) return wide.flag === narrow.flag && isCountWithin(wide, narrow)
  return sameJsonValue(wide, narrow)
}

function isCountWithin(wide: CounterCondition, narrow: CounterCondition): boolean {
  const [w, n] = [wide.value, narrow.value]
  if (narrow.op === '=') return COMPARE[wide.op](n, w)
  if (wide.op === narrow.op && w === n) return true
  switch (wide.op) {
    case '≥':
      return (narrow.op === '≥' || narrow.op === '>') && n >= w
    case '>':
      return (narrow.op === '>' && n >= w) || (narrow.op === '≥' && n > w)
    case '≤':
      return (narrow.op === '≤' || narrow.op === '<') && n <= w
    case '<':
      return (narrow.op === '<' && n <= w) || (narrow.op === '≤' && n < w)
    case '≠':
      return !COMPARE[narrow.op](w, n)
    case '=':
      return false
  }
}

const COMPARE: Readonly<Record<CounterCondition['op'], (count: number, value: number) => boolean>> = {
  '=': (count, value) => count === value,
  '≠': (count, value) => count !== value,
  '<': (count, value) => count < value,
  '≤': (count, value) => count <= value,
  '>': (count, value) => count > value,
  '≥': (count, value) => count >= value,
}
