import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, evaluateCondition, isActionData } from '@pixelrpg/engine'

import {
  canBeLocked,
  isLockedByHand,
  type LockableThing,
  lockedLike,
  lockedWith,
  lockOf,
  staysOpen,
} from './door-lock.model.ts'

const OPEN: ActionData = { id: 'a-open', type: 'set-flag', flag: 'door-open', value: true }
const GATE: ActionData[] = [
  {
    id: 'a-if',
    type: 'if',
    condition: { type: 'has-item', itemId: 'ticket' },
    // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
    then: [
      { id: 'a-take', type: 'take-item', itemId: 'ticket', qty: 1 },
      { id: 'a-open', type: 'set-flag', flag: 'gate-open', value: true },
    ],
    otherwise: [{ id: 'a-shut', type: 'show-text', text: 'It is locked.' }],
  },
]

const door = (actions: ActionData[] = [OPEN]): LockableThing => ({
  components: [
    { type: 'actions', actions },
    { type: 'teleport', targetMapId: '' },
  ],
  states: [{ id: 'open', when: { flag: 'door-open' }, components: [{ type: 'actions', actions: [] }] }],
})

export default async () => {
  await describe('Locking a door', async () => {
    await it('is offered for every way that opens for everybody', async () => {
      expect([canBeLocked(door()), staysOpen(door())]).toStrictEqual([true, true])
      const hidden = { components: [{ type: 'teleport', targetMapId: '' }] }
      for (const other of [hidden, { components: door().components }, door([])]) {
        expect([canBeLocked(other), staysOpen(other)]).toStrictEqual([true, false])
      }
      expect(canBeLocked({ ...door(), components: [{ type: 'actions', actions: [OPEN] }] })).toBe(false)
    })

    await it('takes the key of a hidden way once, and remembers it', async () => {
      const way = (actions: ActionData[]): LockableThing => ({ ...door(actions), states: undefined })
      const block = lockedLike([], GATE, true) as Extract<ActionData, { type: 'if' }>
      expect(isActionData(block)).toBe(true)
      const has = (bag: Record<string, number>, flags: Record<string, boolean>) =>
        evaluateCondition(block.condition, { flags, bag, gold: 0 })
      expect([has({}, {}), has({ ticket: 1 }, {}), has({}, { 'gate-open': true })]).toStrictEqual([false, true, true])
      expect(block.then.map(({ type, once }) => [type, once])).toStrictEqual([
        ['take-item', true],
        ['set-flag', undefined],
      ])
      expect(lockOf(way([block]))).toStrictEqual({ itemId: 'ticket', inside: [], flag: 'gate-open' })
      const gate = JSON.parse(JSON.stringify(GATE).replaceAll('ticket', 'key')) as ActionData[]
      const next = lockedWith(way([block]), gate) ?? []
      expect(lockOf(way([...next]))).toStrictEqual({ itemId: 'key', inside: [], flag: 'gate-open' })
      // One that takes the key every time is somebody's own.
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      const own = { ...block, then: block.then.map(({ once: _once, ...step }) => step as ActionData) }
      expect([lockOf(way([own])), isLockedByHand(way([own]))]).toStrictEqual([null, true])
    })

    await it('is not offered twice, nor for a door that asks by itself', async () => {
      const locked = lockedLike([OPEN], GATE)
      expect(canBeLocked(door(locked ? [locked] : []))).toBe(false)
      expect(canBeLocked(door([OPEN, ...GATE]))).toBe(false)
    })

    await it('does what the door did for whoever has the item, and stops everybody else', async () => {
      const sound: ActionData = { id: 'a-take', type: 'show-text', text: 'Creak!' }
      const block = lockedLike([sound, OPEN], GATE)
      expect(block?.condition).toStrictEqual({ type: 'has-item', itemId: 'ticket' })
      expect(block?.then.map(({ type }) => type)).toStrictEqual(['take-item', 'show-text', 'set-flag'])
      expect((block?.then[2] as { flag?: string }).flag).toBe('door-open')
      expect(block?.otherwise?.map(({ type }) => type)).toStrictEqual(['show-text', 'stop'])
      expect(isActionData(block)).toBe(true)
      const ids = [block, ...(block?.then ?? []), ...(block?.otherwise ?? [])].map((a) => a?.id)
      expect(new Set(ids).size).toBe(ids.length)
    })

    const locked = (): ActionData[] => {
      const block = lockedLike([OPEN], GATE)
      return block ? [block] : []
    }

    await it('can be taken back, with what the door did before', async () => {
      const lock = lockOf(door(locked()))
      expect(lock?.itemId).toBe('ticket')
      expect(lock?.inside.map(({ type }) => type)).toStrictEqual(['set-flag'])
      expect(canBeLocked(door([...(lock?.inside ?? [])]))).toBe(true)
    })

    await it('knows a lock with other words, and no longer one that was rebuilt', async () => {
      const [block] = locked() as Extract<ActionData, { type: 'if' }>[]
      const [words, stop] = block.otherwise ?? []
      const other = { ...block, otherwise: [{ ...words, text: 'Bring me a ticket!' } as ActionData, stop] }
      expect(lockOf(door([other]))?.itemId).toBe('ticket')
      const rebuilt = [
        [...locked(), OPEN],
        [{ ...block, otherwise: [stop] }],
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        [{ ...block, then: block.then.slice(1) }],
        GATE,
      ]
      for (const list of rebuilt) {
        expect([lockOf(door(list)), isLockedByHand(door(list))]).toStrictEqual([null, true])
      }
      expect([isLockedByHand(door()), isLockedByHand(door(locked()))]).toStrictEqual([false, false])
    })

    await it('takes another item and keeps the rest', async () => {
      const gate = JSON.parse(JSON.stringify(GATE).replaceAll('ticket', 'key')) as ActionData[]
      const next = lockedWith(door(locked()), gate) ?? []
      expect(lockOf(door([...next]))).toStrictEqual({
        itemId: 'key',
        inside: lockOf(door(locked()))?.inside ?? [],
        flag: null,
      })
      expect(lockedWith(door(), gate)).toBe(null)
    })
  })
}
