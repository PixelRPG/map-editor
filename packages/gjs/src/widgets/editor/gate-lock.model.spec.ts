import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, LOCKED_BY_SWITCH_WORDS, LOCKED_WORDS } from '@pixelrpg/engine'

import type { LockableThing } from './door-lock.model.ts'
import { gateOpenerOf, gateWith, isGateByHand } from './gate-lock.model.ts'

const asking = (itemId: string, more: ActionData[] = [], text: unknown = { ...LOCKED_WORDS }) =>
  [
    {
      id: 'a-if',
      type: 'if',
      condition: { type: 'has-item', itemId },
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      then: [
        { id: 'a-take', type: 'take-item', itemId, qty: 1 },
        { id: 'a-open', type: 'set-flag', flag: 'gate-open', value: true },
        ...more,
      ],
      otherwise: [{ id: 'a-shut', type: 'show-text', text }],
    },
  ] as ActionData[]

/** The list of a gate for a switch, as the maker hands it over. */
const switched = (flag: string) =>
  [
    // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
    { id: 'a-if', type: 'if', condition: { type: 'flag-is', flag, equals: true }, then: [], otherwise: [] },
  ] as unknown as ActionData[]

const gate = (actions: ActionData[], flag = 'gate-open'): LockableThing => ({
  components: [{ type: 'collision' }, { type: 'trigger', on: 'action-button' }, { type: 'actions', actions }],
  states: [
    {
      id: 'open',
      when: { flag },
      components: [
        { type: 'collision', blocking: false },
        { type: 'actions', actions: [] },
      ],
    },
  ],
})
const byLever = (text: unknown = { ...LOCKED_BY_SWITCH_WORDS }) =>
  gate([{ id: 'a-shut', type: 'show-text', text }] as ActionData[], 'lever')

const actionsOf = (thing: Pick<LockableThing, 'components'> | null) =>
  thing?.components.find(({ type }) => type === 'actions')?.actions as ActionData[]
const creak = { id: 'creak', type: 'play-sfx', sfxId: 'creak' } as unknown as ActionData

export default async () => {
  await describe('What opens a gate that is there', async () => {
    await it('is read out of its list or its state', async () => {
      expect(gateOpenerOf(gate(asking('key')))).toStrictEqual({ itemId: 'key' })
      expect(gateOpenerOf(gate(asking('key', [creak])))).toStrictEqual({ itemId: 'key' })
      expect(gateOpenerOf(byLever())).toStrictEqual({ switchFlag: 'lever' })
    })

    await it('is not said for a door, a sign and a gate made by hand', async () => {
      const door = gate(asking('key'))
      const others: LockableThing[] = [
        { ...door, components: [...door.components, { type: 'teleport', targetMapId: '' }] },
        { components: door.components },
      ]
      expect(others.map((thing) => [gateOpenerOf(thing), isGateByHand(thing)])).toStrictEqual([
        [null, false],
        [null, false],
      ])
      const opensItself = gate([{ id: 'open', type: 'set-flag', flag: 'gate-open', value: true }])
      const twice = gate([...asking('key'), creak])
      expect([opensItself, twice].map((thing) => [gateOpenerOf(thing), isGateByHand(thing)])).toStrictEqual([
        [null, false],
        [null, true],
      ])
    })
  })

  await describe('Another opener for a gate', async () => {
    await it('is another key, and everything else stays', async () => {
      const before = gate(asking('key', [creak], 'Go away.'))
      const after = gateWith(before, asking('ticket'))
      expect(after).toStrictEqual({ ...gate(asking('ticket', [creak], 'Go away.')), lost: [] })
    })

    await it('is a switch instead of a key, and back', async () => {
      const after = gateWith(gate(asking('key', [creak])), switched('lever'))
      expect(after && { components: after.components, states: after.states }).toStrictEqual(byLever())
      expect(after?.lost).toStrictEqual([creak])

      const back = gateWith(byLever(), asking('key'))
      expect(back && gateOpenerOf(back)).toStrictEqual({ itemId: 'key' })
      const [question] = actionsOf(back)
      if (question?.type !== 'if') throw new Error('it asks nothing')
      expect(question.then.map(({ type }) => type)).toStrictEqual(['take-item', 'set-flag'])
      expect(question.otherwise).toStrictEqual([{ id: 'a-shut', type: 'show-text', text: { ...LOCKED_WORDS } }])
    })

    await it('keeps words that somebody wrote', async () => {
      const own = gateWith(byLever({ en: 'No!', de: LOCKED_BY_SWITCH_WORDS.de }), asking('key'))
      const [question] = actionsOf(own)
      expect(question?.type === 'if' && question.otherwise?.[0]).toStrictEqual({
        id: 'a-shut',
        type: 'show-text',
        text: { en: 'No!', de: LOCKED_WORDS.de },
      })
    })

    await it('is another switch', async () => {
      const after = gateWith(byLever(), switched('bell'))
      expect(after && gateOpenerOf(after)).toStrictEqual({ switchFlag: 'bell' })
      expect(actionsOf(after)).toStrictEqual(actionsOf(byLever()))
    })
  })
}
