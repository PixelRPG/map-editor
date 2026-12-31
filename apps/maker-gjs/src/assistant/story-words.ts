import {
  effectiveLanguages,
  findFlagUsages,
  findItemUsages,
  type FlagData,
  type FlagKind,
  type ItemDefinition,
  type ItemUsageVia,
  resolveText,
  type TaskData,
} from '@pixelrpg/engine'

import { conditionWords } from './condition-words.ts'
import { type GameFacts, ownersTold } from './game-facts.ts'
import { called } from './game-names.ts'

const KINDS: Readonly<Record<FlagKind, string>> = { 'yes-no': 'yes or no', number: 'a number', text: 'a text' }

/** What the game remembers: who makes it come true, and who asks for it. */
export function flagWords(facts: GameFacts, only?: FlagData): string {
  const usages = findFlagUsages(facts.data, facts.maps)
  const told = ownersTold(facts)
  const flags = only ? [only] : (facts.data.flags ?? [])
  const lines = flags.map((flag) => {
    const used = usages.get(flag.id) ?? []
    const by = (access: string) => told(used.filter((usage) => usage.access === access)) || 'NOBODY'
    const own = flag.scope === 'thing' ? ', each thing has its own' : ''
    return `${called(flag)}, ${KINDS[flag.kind]}, ${JSON.stringify(flag.initial)} at first${own}: set by ${by('write')}. Asked by ${by('read')}.`
  })
  const known = new Set(facts.data.flags?.map(({ id }) => id))
  const lost = only ? [] : [...usages.keys()].filter((id) => !known.has(id))
  return [
    ...(lines.length > 0 ? lines : ['The game has no flags.']),
    ...(lost.length > 0 ? [`Used, and not in the list of flags: ${lost.join(', ')}.`] : []),
  ].join('\n')
}

/** How an item comes to somebody, and what it is good for, told in this order. */
const VIA: Readonly<Record<ItemUsageVia, string>> = {
  'item-component': 'lies there as',
  'give-item': 'given by',
  'hostile-drop': 'dropped by',
  inside: 'is in',
  outfit: 'seen on',
  shop: 'sold by',
  'take-item': 'taken by',
  'has-item': 'asked for by',
  equip: 'put on by',
}

export function itemWords(facts: GameFacts, only?: ItemDefinition): string {
  const usages = findItemUsages(facts.data, facts.maps)
  const told = ownersTold(facts)
  const items = only ? [only] : (facts.data.items ?? [])
  const lines = items.map((item) => {
    const used = usages.get(item.id) ?? []
    const ways = Object.entries(VIA).flatMap(([via, words]) => {
      const owners = told(used.filter((usage) => usage.via === via))
      return owners ? [`${words} ${owners}`] : []
    })
    const price = item.price === undefined ? '' : `, costs ${item.price}`
    return `${called(item)}, ${item.kind}${item.slot ? ` for the ${item.slot}` : ''}${price}: ${ways.join('. ') || 'used NOWHERE'}.`
  })
  return lines.join('\n') || 'The game has no items.'
}

export function taskWords({ data }: GameFacts, only?: TaskData): string {
  const { default: first } = effectiveLanguages(data.languages)
  const tasks = only ? [only] : (data.tasks ?? [])
  const lines = tasks.map(({ id, title, note, showWhen, doneWhen }) => {
    const help = note ? `, help "${resolveText(note, first, first)}"` : ''
    const from = showWhen ? `while ${conditionWords(showWhen)}` : 'from the start'
    return `${id} "${resolveText(title, first, first)}"${help}: shown ${from}. Done when ${conditionWords(doneWhen)}.`
  })
  return lines.join('\n') || 'The game has no tasks.'
}
